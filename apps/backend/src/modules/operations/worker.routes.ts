// ============================================================
// Field Worker Job Execution & Completion Routes
// Mounted at /api/worker and /api/v1/worker
// ============================================================

import { Router, type Request, type Response, type NextFunction } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requireJobOwnership,
  requirePermission,
  requireRole,
} from '../../middleware/authorize.js';
import * as lifecycle from './jobLifecycle.service.js';

const router = Router();

router.use(
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('field_worker'),
);

router.get(
  '/jobs',
  requirePermission(PERMISSIONS.JOBS_READ_ASSIGNED),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.listWorkerJobs(req.user!, req.query.jobStatus as string | undefined);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/:jobId',
  requirePermission(PERMISSIONS.JOBS_READ_ASSIGNED),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.getWorkerJobDetail(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/accept',
  requirePermission(PERMISSIONS.JOBS_ACCEPT),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.acceptWorkerJob(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/decline',
  requirePermission(PERMISSIONS.JOBS_DECLINE),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.declineWorkerJob(req.user!, req.params.jobId as string, req.body?.reason);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/start',
  requirePermission(PERMISSIONS.JOBS_START),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.startWorkerJob(req.user!, req.params.jobId as string, req.body?.notes);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/pause',
  requirePermission(PERMISSIONS.JOBS_PAUSE),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.pauseWorkerJob(req.user!, req.params.jobId as string, req.body?.reason);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/resume',
  requirePermission(PERMISSIONS.JOBS_RESUME),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.resumeWorkerJob(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/block',
  requirePermission(PERMISSIONS.JOBS_BLOCK),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.blockWorkerJob(req.user!, req.params.jobId as string, req.body?.reason);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/progress',
  requirePermission(PERMISSIONS.JOBS_UPDATE_PROGRESS),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.addWorkerProgress(req.user!, req.params.jobId as string, req.body);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/jobs/:jobId/submit-completion',
  requirePermission(PERMISSIONS.JOBS_SUBMIT_COMPLETION),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.submitWorkerCompletion(req.user!, req.params.jobId as string, req.body);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/jobs/:jobId/work-history',
  requirePermission(PERMISSIONS.JOBS_READ_ASSIGNED),
  requireJobOwnership('jobId'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await lifecycle.getWorkerJobHistory(req.user!, req.params.jobId as string);
      res.json({ success: true, data, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
