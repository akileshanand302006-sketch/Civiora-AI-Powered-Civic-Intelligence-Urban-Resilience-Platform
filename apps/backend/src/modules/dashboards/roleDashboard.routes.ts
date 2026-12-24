// ============================================================
// Civiora — Role-Specific Dashboard API Endpoints
// Enforces server-side authentication, account status, RBAC,
// tenant isolation, and department/ownership filtering.
// ============================================================

import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import * as dashService from './roleDashboard.service.js';

export function buildRoleDashboardRouter(): Router {
  const router = Router();
  const guard = [authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess];

  router.get(
    '/admin/dashboard',
    ...guard,
    requireRole('system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getSystemAdminDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tenant/dashboard',
    ...guard,
    requireRole('tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getTenantAdminDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/manager/dashboard',
    ...guard,
    requireRole('manager', 'tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getManagerDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/officer/dashboard',
    ...guard,
    requireRole('officer', 'manager', 'tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getOfficerDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/worker/dashboard',
    ...guard,
    requireRole('field_worker'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getWorkerDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/citizen/dashboard',
    ...guard,
    requireRole('citizen', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getCitizenDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/emergency/dashboard',
    ...guard,
    requireRole('emergency_operator', 'manager', 'tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getEmergencyDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/moderator/dashboard',
    ...guard,
    requireRole('moderator', 'tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getModeratorDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/auditor/dashboard',
    ...guard,
    requireRole('security_auditor', 'tenant_admin', 'system_admin'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await dashService.getAuditorDashboardData(req.user!);
        res.json({ success: true, data, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
