// ============================================================
// Manager Job Assignment, Eligible Workers & Completion Review Routes
// Mounted at /api/manager and /api/v1/manager
// ============================================================

import { Router, type Request, type Response, type NextFunction } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requireAnyPermission,
  requireJobOwnership,
  requirePermission,
  requireRole,
  requireTenantAccess,
} from '../../middleware/authorize.js';
import * as lifecycle from './jobLifecycle.service.js';

const router = Router();

router.use(
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  requireTenantAccess,
);

router.get(
  '/jobs',
  requireAnyPermission(PERMISSIONS.JOBS_READ_DEPARTMENT, PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listManagerJobs(req.user!, {
        jobStatus: req.query.jobStatus as string | undefined,
        priority: req.query.priority as string | undefined,
        departmentId: req.query.departmentId as string | undefined,
        category: req.query.category as string | undefined,
        search: req.query.search as string | undefined,
        sla: req.query.sla as 'overdue' | 'on_track' | 'all' | undefined,
      });
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/analytics',
  requireAnyPermission(PERMISSIONS.ANALYTICS_READ, PERMISSIONS.JOBS_READ_DEPARTMENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.getManagerAnalytics(req.user!);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/unassigned',
  requireAnyPermission(PERMISSIONS.JOBS_READ_DEPARTMENT, PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listUnassignedJobs(req.user!);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/overdue',
  requireAnyPermission(PERMISSIONS.JOBS_READ_DEPARTMENT, PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listOverdueJobs(req.user!);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/workers/eligible',
  requireAnyPermission(PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.JOBS_REASSIGN, PERMISSIONS.USERS_READ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listEligibleWorkersForIncident(req.user!, {
        incidentId: req.query.incidentId as string | undefined,
        departmentId: req.query.departmentId as string | undefined,
      });
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/assign',
  requirePermission(PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.assignJob(req.user!, req.params.jobId as string, req.body);
      res.status(201).json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/reassign',
  requirePermission(PERMISSIONS.JOBS_REASSIGN),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.reassignJob(req.user!, req.params.jobId as string, req.body);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/:jobId/assignment-history',
  requireAnyPermission(PERMISSIONS.JOBS_READ_DEPARTMENT, PERMISSIONS.JOBS_ASSIGN),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.getJobAssignmentHistory(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/completion-reviews',
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.JOBS_READ_DEPARTMENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listCompletionReviews(req.user!);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/:jobId/completion',
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.JOBS_READ_DEPARTMENT),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.getJobCompletionDetail(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/approve-completion',
  requirePermission(PERMISSIONS.JOBS_REVIEW_COMPLETION),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await lifecycle.approveJobCompletion(
        req.user!,
        req.params.jobId as string,
        req.body?.reviewRemarks || req.body?.reviewNotes,
      );
      res.json({
        success: true,
        data: {
          resolutionDocument: result.resolutionDocument,
          incident: result.incident,
          emailDispatched: result.emailDispatched,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/request-rework',
  requirePermission(PERMISSIONS.JOBS_REVIEW_COMPLETION),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.requestJobRework(
        req.user!,
        req.params.jobId as string,
        req.body?.instructions || req.body?.reason,
      );
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/cancel',
  requirePermission(PERMISSIONS.JOBS_CANCEL),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.cancelJob(
        req.user!,
        req.params.jobId as string,
        req.body?.reason || 'Cancelled by Department Manager',
      );
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

import { Types } from 'mongoose';
import { AIAnalysisJob } from '../ai/aiAnalysisJob.model.js';
import { Assignment } from './assignment.model.js';
import { aiService } from '../ai/ai.service.js';

router.post(
  '/jobs/:jobId/reopen',
  requirePermission(PERMISSIONS.JOBS_REOPEN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.reopenJob(
        req.user!,
        req.params.jobId as string,
        req.body?.reason || 'Reopened for field re-inspection',
      );
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/:jobId/verification',
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.JOBS_READ_DEPARTMENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jobId = String(req.params.jobId || '');
      if (!Types.ObjectId.isValid(jobId)) {
        res.status(400).json({ success: false, error: { message: 'Invalid jobId' } });
        return;
      }
      const assignment = await Assignment.findById(jobId).lean();
      if (!assignment) {
        res.status(404).json({ success: false, error: { message: 'Assignment not found' } });
        return;
      }
      const latest = await AIAnalysisJob.findOne({
        $or: [{ assignmentId: assignment._id }, { reportId: assignment.incidentId }],
        jobType: 'RESOLUTION_VERIFICATION',
      })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        success: true,
        data: {
          jobId,
          reportId: String(assignment.incidentId),
          verification: latest?.verificationResult || null,
          analysisJob: latest || null,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/verification/run',
  requireAnyPermission(PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.JOBS_READ_DEPARTMENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jobId = String(req.params.jobId || '');
      const assignment = Types.ObjectId.isValid(jobId) ? await Assignment.findById(jobId).lean() : null;
      const reportId = assignment ? String(assignment.incidentId) : req.body?.reportId;
      const result = await aiService.verifyResolutionEvidence({
        organizationId: req.user!.org,
        requestedBy: req.user!.sub,
        reportId,
        assignmentId: assignment ? String(assignment._id) : undefined,
      });
      res.json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
