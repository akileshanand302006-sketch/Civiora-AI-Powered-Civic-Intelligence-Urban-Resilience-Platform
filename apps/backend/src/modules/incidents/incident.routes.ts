// ============================================================
// Incident Routes
// ============================================================

import { Router } from 'express';
import * as incidentController from './incident.controller.js';
import * as reportController from '../reports/report.controller.js';
import { aiController } from '../ai/ai.controller.js';
import {
  authenticate,
  optionalAuthenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requireAnyPermission,
  requireReportOwnership,
  requireRole,
} from '../../middleware/authorize.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import {
  PERMISSIONS,
  createIncidentSchema,
  verificationVoteSchema,
} from '@civicpulse/shared';

const router = Router();

// Public / Citizen / Dashboard read routes
router.get('/', optionalAuthenticate, incidentController.list);
router.get('/nearby', optionalAuthenticate, incidentController.getNearby);
router.get('/metrics', optionalAuthenticate, incidentController.metrics);

// Stage 1 Deduplication & Clustering routes (must precede /:id)
router.post('/check-duplicates', authenticate, checkSessionRevocation, requireActiveAccount, incidentController.checkDuplicates);
router.get('/clusters', authenticate, checkSessionRevocation, requireActiveAccount, incidentController.listClusters);
router.get('/clusters/:clusterId', authenticate, checkSessionRevocation, requireActiveAccount, incidentController.getClusterById);
router.post(
  '/clusters/:clusterId/link',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('moderator', 'officer', 'manager', 'tenant_admin', 'system_admin'),
  incidentController.linkClusterReport,
);
router.post(
  '/clusters/:clusterId/unlink',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('moderator', 'officer', 'manager', 'tenant_admin', 'system_admin'),
  incidentController.unlinkClusterReport,
);

// Incident Dossier & Authorised Dispatch routes
router.get('/:id/report.pdf', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.getReportPdf);
router.post('/:id/report/pdf', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.getReportPdf);
router.get('/:id/resolution.pdf', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.getResolutionPdf);
router.get('/:id/resolution/export', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.exportResolution);
router.get('/:id/resolution', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.getResolutionDocument);
router.get('/:id/report/export', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.exportReport);
router.get('/:id/export', authenticate, checkSessionRevocation, requireActiveAccount, requireReportOwnership('id'), reportController.exportReport);
router.post(
  '/:id/dispatch',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('officer', 'manager', 'emergency_operator', 'tenant_admin', 'system_admin'),
  reportController.dispatchReport,
);
router.post(
  '/:id/dispatch/retry',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('officer', 'manager', 'emergency_operator', 'tenant_admin', 'system_admin'),
  reportController.dispatchReport,
);
router.get('/:id/dispatch/status', authenticate, checkSessionRevocation, requireActiveAccount, reportController.getDispatchStatus);
router.get('/:id/dispatch-status', authenticate, checkSessionRevocation, requireActiveAccount, reportController.getDispatchStatus);
router.get('/:id/audit-chain', authenticate, checkSessionRevocation, requireActiveAccount, incidentController.getAuditChain);
router.get('/:id/sla', optionalAuthenticate, incidentController.getSla);

router.get('/:id', optionalAuthenticate, incidentController.getById);

// Protected mutation routes
router.post(
  '/',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireAnyPermission(PERMISSIONS.REPORTS_CREATE, PERMISSIONS.INCIDENT_CREATE),
  validateRequest({ body: createIncidentSchema }),
  incidentController.create,
);

router.patch(
  '/:id/verify-official',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('officer', 'manager', 'emergency_operator', 'moderator', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.REPORTS_VERIFY, PERMISSIONS.INCIDENT_TRIAGE),
  incidentController.verifyOfficial,
);

router.patch(
  '/:id/status',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole(
    'officer',
    'manager',
    'field_worker',
    'emergency_operator',
    'moderator',
    'tenant_admin',
    'system_admin',
  ),
  incidentController.updateStatus,
);

router.post(
  '/:id/assign',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.INCIDENT_ASSIGN),
  incidentController.assign,
);

router.patch(
  '/:id/assign',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.INCIDENT_ASSIGN),
  incidentController.assign,
);

router.post(
  '/:id/resolve',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.INCIDENT_RESOLVE),
  incidentController.resolve,
);

router.post(
  '/:id/reopen',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireReportOwnership('id'),
  incidentController.reopenReport,
);

router.post(
  '/:id/verify',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  validateRequest({ body: verificationVoteSchema }),
  incidentController.verifyVote,
);

// Stage 1: Per-report AI detections & human confirmation/correction
router.get(
  '/:id/detections',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req, res, next) => aiController.getPredictionForReport({ ...req, params: { ...req.params, reportId: String(req.params.id || '') } } as any, res, next),
);

router.post(
  '/:id/confirm-detection',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req, res, next) => aiController.confirmReportDetection(req, res, next),
);

router.post(
  '/:id/correct-detection',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req, res, next) => aiController.confirmReportDetection(req, res, next),
);

router.post(
  '/:id/check-duplicates',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  incidentController.checkDuplicates,
);

router.get(
  '/:id/similar-incidents',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  incidentController.getSimilarIncidents,
);

export default router;
