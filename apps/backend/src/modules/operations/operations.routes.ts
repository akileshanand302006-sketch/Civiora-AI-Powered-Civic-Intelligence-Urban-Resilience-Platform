// ============================================================
// Operations & Assignments Routes
// ============================================================

import { Router } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  getAssignments,
  createAssignment,
  updateAssignmentStatus,
  getSLAPolicies,
  upsertSLAPolicy,
  updateWorkerHeartbeat,
  startWorkSession,
  pauseWorkSession,
  resumeWorkSession,
  completeWorkSession,
  getIncidentWorkSession,
  approveIncidentResolution,
  rejectIncidentResolution,
} from './operations.controller.js';
import {
  requireAnyPermission,
  requireJobOwnership,
  requirePermission,
  requireRole,
  requireTenantAccess,
} from '../../middleware/authorize.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

// Work Orders & Assignments
router.get(
  '/assignments',
  requireAnyPermission(
    PERMISSIONS.JOBS_READ_ASSIGNED,
    PERMISSIONS.JOBS_READ_DEPARTMENT,
    PERMISSIONS.ASSIGNMENT_MANAGE,
  ),
  getAssignments,
);
router.post(
  '/assignments',
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.JOBS_ASSIGN),
  createAssignment,
);
router.patch(
  '/assignments/:id/status',
  requireRole('field_worker', 'manager', 'tenant_admin', 'system_admin'),
  requireJobOwnership('id'),
  updateAssignmentStatus,
);
router.get('/sla-policies', getSLAPolicies);
router.post(
  '/sla-policies',
  requireRole('manager', 'tenant_admin', 'system_admin'),
  upsertSLAPolicy,
);
router.post(
  '/workers/heartbeat',
  requireRole('field_worker'),
  updateWorkerHeartbeat,
);

// Work Session Tracking (Field Workers & Authorised Staff)
router.post('/work/start', requireRole('field_worker', 'manager', 'officer', 'system_admin'), startWorkSession);
router.post('/work/:id/pause', requireRole('field_worker', 'manager', 'system_admin'), pauseWorkSession);
router.post('/work/:id/resume', requireRole('field_worker', 'manager', 'system_admin'), resumeWorkSession);
router.post('/work/:id/complete', requireRole('field_worker', 'manager', 'system_admin'), completeWorkSession);
router.get('/work/incident/:incidentId', getIncidentWorkSession);

// Resolution Review & Verification (Managers & Delegated Officers; never Field Workers)
router.post(
  '/incidents/:id/approve-resolution',
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.INCIDENT_RESOLVE),
  approveIncidentResolution,
);
router.post(
  '/incidents/:id/reject-resolution',
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.INCIDENT_RESOLVE),
  rejectIncidentResolution,
);

export default router;
