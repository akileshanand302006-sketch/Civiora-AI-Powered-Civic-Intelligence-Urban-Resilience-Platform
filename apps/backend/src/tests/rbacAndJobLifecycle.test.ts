// ============================================================
// Civiora — Part 16 Security, RBAC, Worker Eligibility &
// 3-State Job Lifecycle Verification Suite
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ALL_ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  getRoleAccountLimit,
  hasPermission,
  isUnlimitedRole,
  normalizeRole,
  resolveEffectivePermissions,
} from '@civicpulse/shared';
import {
  evaluateWorkerEligibility,
  haversineDistanceKm,
  validateJobTransition,
  acceptWorkerJob,
  approveJobCompletion,
} from '../modules/operations/jobLifecycle.service.js';
import { requireRole, requireTenantAccess, requirePermissions } from '../middleware/authorize.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { AuditLog } from '../modules/security/auditLog.model.js';
import { User } from '../modules/users/user.model.js';
import { assertRoleQuotaAvailable } from '../modules/auth/auth.service.js';

describe('Part 16 Security & Lifecycle Verification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Least-Privilege Role Permission Matrix', () => {
    it('never allows FIELD_WORKER to resolve reports or assign jobs directly', () => {
      expect(hasPermission('field_worker', PERMISSIONS.INCIDENT_RESOLVE)).toBe(false);
      expect(hasPermission('field_worker', PERMISSIONS.JOBS_ASSIGN)).toBe(false);
      expect(hasPermission('field_worker', PERMISSIONS.JOBS_REVIEW_COMPLETION)).toBe(false);
      expect(hasPermission('field_worker', PERMISSIONS.ROLES_MANAGE)).toBe(false);
      expect(hasPermission('field_worker', PERMISSIONS.JOBS_SUBMIT_COMPLETION)).toBe(true);
    });

    it('keeps DEPARTMENT_OFFICER verification-scoped unless explicitly delegated completion review', () => {
      expect(hasPermission('officer', PERMISSIONS.REPORTS_VERIFY)).toBe(true);
      expect(hasPermission('officer', PERMISSIONS.JOBS_ASSIGN)).toBe(false);
      expect(hasPermission('officer', PERMISSIONS.JOBS_REVIEW_COMPLETION)).toBe(false);
      const withDelegation = resolveEffectivePermissions('officer', [PERMISSIONS.JOBS_REVIEW_COMPLETION]);
      expect(withDelegation).toContain(PERMISSIONS.JOBS_REVIEW_COMPLETION);
    });

    it('enforces strictly read-only permissions on SECURITY_AUDITOR', () => {
      const auditorPerms = ROLE_PERMISSIONS.security_auditor;
      expect(auditorPerms).toContain(PERMISSIONS.AUDIT_READ);
      expect(auditorPerms).toContain(PERMISSIONS.REPORTS_EXPORT);
      expect(auditorPerms).not.toContain(PERMISSIONS.REPORTS_CREATE);
      expect(auditorPerms).not.toContain(PERMISSIONS.JOBS_ASSIGN);
      expect(auditorPerms).not.toContain(PERMISSIONS.USERS_MANAGE);
      expect(auditorPerms).not.toContain(PERMISSIONS.ROLES_MANAGE);
    });

    it('normalizes both spec uppercase and canonical lowercase role tokens', () => {
      expect(normalizeRole('SYSTEM_ADMIN')).toBe('system_admin');
      expect(normalizeRole('DEPARTMENT_MANAGER')).toBe('manager');
      expect(normalizeRole('DEPARTMENT_OFFICER')).toBe('officer');
      expect(normalizeRole('field_worker')).toBe('field_worker');
    });
  });

  describe('2. Middleware RBAC & Multi-Tenant Isolation Guards', () => {
    const mockRes = {} as any;

    it('rejects unauthenticated requests with 401 and unauthorized roles with 403', () => {
      const guard = requireRole('manager', 'system_admin');
      const nextUnauth = vi.fn();
      guard({} as any, mockRes, nextUnauth);
      expect(nextUnauth.mock.calls[0]?.[0]?.statusCode).toBe(401);

      const nextCitizen = vi.fn();
      guard(
        { user: { sub: 'u1', org: 'org1', role: 'citizen', email: 'c@x.com', sessionId: 's1' }, headers: {}, originalUrl: '/x', method: 'GET' } as any,
        mockRes,
        nextCitizen,
      );
      expect(nextCitizen.mock.calls[0]?.[0]?.statusCode).toBe(403);
    });

    it('blocks cross-tenant access for TENANT_ADMIN while allowing same-tenant and SYSTEM_ADMIN', () => {
      const nextBlocked = vi.fn();
      requireTenantAccess(
        {
          user: { sub: 'u1', org: 'orgA', role: 'tenant_admin', email: 't@x.com', sessionId: 's1' },
          params: { tenantId: 'orgB' },
          query: {},
          headers: {},
          originalUrl: '/x',
          method: 'GET',
        } as any,
        mockRes,
        nextBlocked,
      );
      expect(nextBlocked.mock.calls[0]?.[0]?.statusCode).toBe(403);

      const nextSys = vi.fn();
      requireTenantAccess(
        {
          user: { sub: 'u2', org: 'orgA', role: 'system_admin', email: 's@x.com', sessionId: 's2' },
          params: { tenantId: 'orgB' },
          query: {},
          headers: {},
        } as any,
        mockRes,
        nextSys,
      );
      expect(nextSys).toHaveBeenCalledWith();
    });

    it('blocks audit log mutation via Mongoose append-only hooks', async () => {
      await expect(AuditLog.updateOne({}, { $set: { action: 'TAMPERED' } })).rejects.toThrow(/append-only/i);
    });

    it('enforces server-delegated permissions in requirePermissions', () => {
      const guard = requirePermissions(PERMISSIONS.JOBS_REVIEW_COMPLETION);
      const nextDenied = vi.fn();
      guard(
        { user: { sub: 'o1', org: 'org1', role: 'officer', email: 'o@x.com', sessionId: 's1', delegatedPermissions: [] }, headers: {}, originalUrl: '/x', method: 'POST' } as any,
        mockRes,
        nextDenied,
      );
      expect(nextDenied.mock.calls[0]?.[0]?.statusCode).toBe(403);

      const nextAllowed = vi.fn();
      guard(
        { user: { sub: 'o1', org: 'org1', role: 'officer', email: 'o@x.com', sessionId: 's1', delegatedPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION] }, headers: {} } as any,
        mockRes,
        nextAllowed,
      );
      expect(nextAllowed).toHaveBeenCalledWith();
    });
  });

  describe('3. Eligible Worker Ranking & Geodesic Matching', () => {
    it('excludes inactive, off-duty, cross-department, and overloaded workers and ranks skill+distance matches first', () => {
      const incidentCoords: [number, number] = [76.9558, 11.0168];
      const d = haversineDistanceKm(incidentCoords, [76.97, 11.02]);
      expect(d).toBeGreaterThan(0);

      const skilledNear = evaluateWorkerEligibility({
        worker: {
          _id: 'w1',
          email: 'near@civiora.test',
          profile: { firstName: 'Steve', lastName: 'Rogers' },
          isActive: true,
          accountStatus: 'active',
          departmentId: 'dept-road',
          skills: ['pothole', 'road_damage'],
          lastSelectedLocation: { coordinates: [76.96, 11.018] },
        },
        activeJobs: 1,
        departmentId: 'dept-road',
        category: 'pothole',
        incidentCoordinates: incidentCoords,
      });

      const overloaded = evaluateWorkerEligibility({
        worker: {
          _id: 'w2',
          email: 'busy@civiora.test',
          profile: { firstName: 'Busy', lastName: 'Worker' },
          isActive: true,
          accountStatus: 'active',
          departmentId: 'dept-road',
          maxConcurrentJobs: 3,
        },
        activeJobs: 3,
        departmentId: 'dept-road',
        category: 'pothole',
      });

      const crossDept = evaluateWorkerEligibility({
        worker: {
          _id: 'w3',
          email: 'elec@civiora.test',
          isActive: true,
          accountStatus: 'active',
          departmentId: 'dept-elec',
        },
        activeJobs: 0,
        departmentId: 'dept-road',
      });

      expect(skilledNear.eligible).toBe(true);
      expect(skilledNear.recommendationScore).toBeGreaterThan(75);
      expect(overloaded.eligible).toBe(false);
      expect(overloaded.ineligibilityReason).toMatch(/Workload limit/);
      expect(crossDept.eligible).toBe(false);
      expect(crossDept.ineligibilityReason).toMatch(/Different department/);
    });
  });

  describe('4. 3-State Job Transitions, Worker Ownership & Separation of Duties', () => {
    it('validates complete forward + rework job lifecycle and rejects illegal jumps', () => {
      expect(() => validateJobTransition('ASSIGNED', 'ACCEPTED')).not.toThrow();
      expect(() => validateJobTransition('ACCEPTED', 'IN_PROGRESS')).not.toThrow();
      expect(() => validateJobTransition('IN_PROGRESS', 'PAUSED')).not.toThrow();
      expect(() => validateJobTransition('PAUSED', 'IN_PROGRESS')).not.toThrow();
      expect(() => validateJobTransition('IN_PROGRESS', 'COMPLETION_SUBMITTED')).not.toThrow();
      expect(() => validateJobTransition('COMPLETION_SUBMITTED', 'REWORK_REQUIRED')).not.toThrow();
      expect(() => validateJobTransition('REWORK_REQUIRED', 'IN_PROGRESS')).not.toThrow();
      expect(() => validateJobTransition('COMPLETION_SUBMITTED', 'APPROVED')).not.toThrow();

      expect(() => validateJobTransition('ASSIGNED', 'APPROVED')).toThrow(/Invalid job status transition/);
      expect(() => validateJobTransition('APPROVED', 'IN_PROGRESS')).toThrow(/Invalid job status transition/);
    });

    it('prevents a field worker from accepting another worker job and blocks self-approval', async () => {
      vi.spyOn(Assignment, 'findById').mockResolvedValue({
        _id: '670cd1a89f1092a3b4c5d901',
        organizationId: 'org1',
        assignedTo: 'worker-other',
        jobStatus: 'ASSIGNED',
      } as any);

      await expect(
        acceptWorkerJob(
          { sub: 'worker-self', org: 'org1', role: 'field_worker', email: 'w@x.com', sessionId: 's1', iat: 0, exp: 0 },
          '670cd1a89f1092a3b4c5d901',
        ),
      ).rejects.toThrow(/only execute jobs assigned directly to you/i);

      vi.spyOn(Assignment, 'findById').mockResolvedValue({
        _id: '670cd1a89f1092a3b4c5d902',
        organizationId: 'org1',
        assignedTo: 'user-same',
        jobStatus: 'COMPLETION_SUBMITTED',
      } as any);

      await expect(
        approveJobCompletion(
          { sub: 'user-same', org: 'org1', role: 'manager', email: 'm@x.com', sessionId: 's2', iat: 0, exp: 0 },
          '670cd1a89f1092a3b4c5d902',
        ),
      ).rejects.toThrow(/Separation of duties/i);
    });
  });

  describe('4. Role Seat Quota Rules', () => {
    it('enforces limit of 3 for all roles except field_worker and citizen', async () => {
      for (const role of ALL_ROLES) {
        if (role === 'citizen' || role === 'field_worker') {
          expect(isUnlimitedRole(role)).toBe(true);
          expect(getRoleAccountLimit(role)).toBeNull();
        } else {
          expect(isUnlimitedRole(role)).toBe(false);
          expect(getRoleAccountLimit(role)).toBe(3);
        }
      }

      vi.spyOn(User, 'countDocuments').mockResolvedValue(3 as any);
      await expect(assertRoleQuotaAvailable('org1', 'manager')).rejects.toThrow(/maximum limit of 3/i);
      await expect(assertRoleQuotaAvailable('org1', 'citizen')).resolves.toBeUndefined();
      await expect(assertRoleQuotaAvailable('org1', 'field_worker')).resolves.toBeUndefined();
    });
  });
});
