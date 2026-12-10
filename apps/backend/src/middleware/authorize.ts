// ============================================================
// Authorization Middleware (RBAC + Resource Ownership & Scope)
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import {
  type Permission,
  type Role,
  hasAnyPermission,
  hasAllPermissions,
  normalizeRole,
} from '@civicpulse/shared';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { requireActiveAccount } from './authenticate.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { recordAuditLog, recordSecurityEvent } from '../modules/security/audit.service.js';

export { requireActiveAccount };

async function logForbiddenAccess(req: Request, reason: string, resource = 'api_endpoint', resourceId?: string): Promise<void> {
  if (!req.user) return;
  await Promise.allSettled([
    recordAuditLog({
      organizationId: req.user.org,
      userId: req.user.sub,
      actorRole: req.user.role,
      action: 'FORBIDDEN_ACCESS_ATTEMPT',
      resource,
      resourceId,
      reason,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.requestId,
      status: 'forbidden',
    }),
    recordSecurityEvent({
      organizationId: req.user.org,
      type: 'unauthorized_access',
      severity: 'medium',
      userId: req.user.sub,
      ip: req.ip,
      details: { path: req.originalUrl, method: req.method, role: req.user.role, reason },
    }),
  ]);
}

/**
 * Require the user to have ALL of the specified permissions.
 */
export function requirePermissions(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }

    const delegated = req.user.delegatedPermissions || [];
    if (!hasAllPermissions(req.user.role, permissions, delegated)) {
      const reason = `Missing required permissions: ${permissions.join(', ')}`;
      void logForbiddenAccess(req, reason);
      return next(new ForbiddenError(reason));
    }

    next();
  };
}

export const requirePermission = requirePermissions;

/**
 * Require the user to have ANY of the specified permissions.
 */
export function requireAnyPermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }

    const delegated = req.user.delegatedPermissions || [];
    if (!hasAnyPermission(req.user.role, permissions, delegated)) {
      const reason = `Requires one of permissions: ${permissions.join(', ')}`;
      void logForbiddenAccess(req, reason);
      return next(new ForbiddenError(reason));
    }

    next();
  };
}

/**
 * Require the user to have one of the specified roles.
 */
export function requireRole(...roles: Array<Role | string>) {
  const allowed = new Set(roles.map((r) => normalizeRole(r) || r));
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }

    const actorRole = normalizeRole(req.user.role) || req.user.role;
    if (!allowed.has(actorRole)) {
      const reason = `This action requires one of roles: ${Array.from(allowed).join(', ')}`;
      void logForbiddenAccess(req, reason);
      return next(new ForbiddenError(reason));
    }

    next();
  };
}

/**
 * Multi-tenant isolation guard.
 * System admins can access across tenants; all other roles are locked to req.user.org.
 */
export function requireTenantAccess(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(new UnauthorizedError());
  }

  if (req.user.role === 'system_admin') {
    return next();
  }

  const orgIdParam =
    req.params.organizationId ||
    req.params.tenantId ||
    (typeof req.query?.orgId === 'string' ? req.query.orgId : undefined) ||
    (typeof req.query?.organizationId === 'string' ? req.query.organizationId : undefined) ||
    req.body?.organizationId ||
    req.body?.orgId ||
    req.body?.tenantId;

  if (orgIdParam && String(orgIdParam) !== String(req.user.org)) {
    void logForbiddenAccess(req, 'Cross-tenant access denied', 'tenant', String(orgIdParam));
    return next(new ForbiddenError('Access denied: wrong tenant organization'));
  }

  next();
}

/**
 * Department membership scope guard for department-bound roles (officer, manager, field_worker).
 */
export function requireDepartmentAccess(
  resolveDeptId?: (req: Request) => string | undefined,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }

    const privilegedAll = new Set<Role>([
      'system_admin',
      'tenant_admin',
      'emergency_operator',
      'security_auditor',
      'moderator',
    ]);
    if (privilegedAll.has(req.user.role)) {
      return next();
    }

    const targetDeptId =
      resolveDeptId?.(req) ||
      req.params.departmentId ||
      (typeof req.query?.departmentId === 'string' ? req.query.departmentId : undefined) ||
      req.body?.departmentId;

    if (targetDeptId && req.user.departmentId && String(targetDeptId) !== String(req.user.departmentId)) {
      void logForbiddenAccess(req, 'Cross-department access denied', 'department', String(targetDeptId));
      return next(new ForbiddenError('Access denied: outside your authorized department'));
    }

    next();
  };
}

/**
 * Verifies tenant ownership and job/assignment ownership for worker actions
 * or department scoping for managers/officers.
 */
export function requireJobOwnership(paramName = 'jobId') {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) return next(new UnauthorizedError());

    const jobId = req.params[paramName] || req.params.id;
    if (!jobId) return next();

    try {
      const assignment: any = await Assignment.findById(jobId)
        .select('organizationId departmentId assignedTo incidentId')
        .lean();

      if (!assignment) {
        return next(new NotFoundError('Job Assignment', jobId));
      }

      if (req.user.role !== 'system_admin' && String(assignment.organizationId) !== String(req.user.org)) {
        void logForbiddenAccess(req, 'Cross-tenant job access denied', 'job', jobId);
        return next(new ForbiddenError('Access denied: job belongs to another tenant'));
      }

      if (req.user.role === 'field_worker' && String(assignment.assignedTo) !== String(req.user.sub)) {
        void logForbiddenAccess(req, 'Worker attempted access to unassigned job', 'job', jobId);
        return next(new ForbiddenError('Access denied: job is not assigned to you'));
      }

      if (
        (req.user.role === 'manager' || req.user.role === 'officer') &&
        req.user.departmentId &&
        assignment.departmentId &&
        String(assignment.departmentId) !== String(req.user.departmentId)
      ) {
        void logForbiddenAccess(req, 'Cross-department job access denied', 'job', jobId);
        return next(new ForbiddenError('Access denied: job belongs to another department'));
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Verifies report ownership for citizens or tenant/department scope for staff.
 */
export function requireReportOwnership(paramName = 'id') {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) return next(new UnauthorizedError());

    const reportId = req.params[paramName];
    if (!reportId) return next();

    try {
      const isObjectId = /^[a-f\d]{24}$/i.test(reportId);
      const escapedNum = reportId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const incident: any = await Incident.findOne(
        isObjectId
          ? { _id: reportId }
          : { incidentNumber: { $regex: new RegExp(`^${escapedNum}$`, 'i') } },
      )
        .select('organizationId departmentId reportedBy assignedTo status')
        .lean();

      if (!incident) {
        return next(new NotFoundError('Incident Report', reportId));
      }

      if (req.user.role !== 'system_admin' && String(incident.organizationId) !== String(req.user.org)) {
        void logForbiddenAccess(req, 'Cross-tenant report access denied', 'report', reportId);
        return next(new ForbiddenError('Access denied: report belongs to another tenant'));
      }

      if (req.user.role === 'citizen' && String(incident.reportedBy) !== String(req.user.sub)) {
        void logForbiddenAccess(req, 'Citizen attempted access to private report', 'report', reportId);
        return next(new ForbiddenError('Access denied: you can only modify your own reports'));
      }

      if (req.user.role === 'field_worker' && String(incident.assignedTo || '') !== String(req.user.sub) && String(incident.reportedBy) !== String(req.user.sub)) {
        void logForbiddenAccess(req, 'Worker attempted access to unrelated report', 'report', reportId);
        return next(new ForbiddenError('Access denied: incident is not assigned to you'));
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Separation of duties guard: prevents self-approval of one's own job or report.
 */
export function requireIndependentReviewer(getSubjectUserId: (req: Request) => Promise<string | undefined>) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) return next(new UnauthorizedError());

    try {
      const subjectId = await getSubjectUserId(req);
      if (subjectId && String(subjectId) === String(req.user.sub)) {
        void logForbiddenAccess(req, 'Self-approval blocked by separation of duties', 'review');
        return next(new ForbiddenError('Separation of duties: you cannot approve or review your own work'));
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
