// ============================================================
// Security Routes
// ============================================================

import { Router } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import { authenticate, checkSessionRevocation, requireActiveAccount } from '../../middleware/authenticate.js';
import { requireAnyPermission, requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import {
  getAuditLogs,
  getSecurityEvents,
  getSecuritySummary,
  exportAuditLogs,
} from './security.controller.js';

const router = Router();

router.use(
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('security_auditor', 'system_admin', 'tenant_admin'),
  requireTenantAccess,
);

router.get('/audit-logs', requireAnyPermission(PERMISSIONS.AUDIT_READ, PERMISSIONS.AUDIT_VIEW), getAuditLogs);
router.get('/events', requireAnyPermission(PERMISSIONS.AUDIT_READ, PERMISSIONS.SECURITY_VIEW), getSecurityEvents);
router.get('/summary', requireAnyPermission(PERMISSIONS.AUDIT_READ, PERMISSIONS.SECURITY_VIEW), getSecuritySummary);
router.get('/audit-logs/export', requireAnyPermission(PERMISSIONS.AUDIT_READ, PERMISSIONS.REPORTS_EXPORT), exportAuditLogs);

export default router;
