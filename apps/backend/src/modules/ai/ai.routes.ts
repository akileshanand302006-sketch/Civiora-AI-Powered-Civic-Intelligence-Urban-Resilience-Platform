// ============================================================
// Civiora AI Routes
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { aiController } from './ai.controller.js';
import { Types } from 'mongoose';
import {
  authenticate,
  checkSessionRevocation,
  optionalAuthenticate,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { AIPredictionMetadata } from './aiPredictionMetadata.model.js';
import { requireRole } from '../../middleware/authorize.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB max file size
  },
  fileFilter: (_req, file, cb) => {
    const allowedMime = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (allowedMime.includes(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG, and WebP images are permitted.'));
    }
  },
});

function handleImageUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'File upload validation failed';
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_UPLOAD', message: msg },
      });
      return;
    }
    next();
  });
}

router.get('/models', (req: Request, res: Response) => aiController.getModelsStatus(req, res));

router.post(
  '/analyze-image',
  optionalAuthenticate,
  handleImageUpload,
  (req: Request, res: Response, next: NextFunction) => aiController.analyzeImage(req, res, next)
);

router.post(
  '/predict',
  optionalAuthenticate,
  handleImageUpload,
  (req: Request, res: Response, next: NextFunction) => aiController.analyzeImage(req, res, next)
);

router.post(
  '/feedback',
  authenticate,
  (req: Request, res: Response, next: NextFunction) => aiController.submitFeedback(req, res, next)
);

router.get(
  '/predictions/:reportId',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req: Request, res: Response, next: NextFunction) => aiController.getPredictionForReport(req, res, next)
);

router.get(
  '/predictions/:predictionId/stream',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  async (req: Request, res: Response) => {
    const predId = String(req.params.predictionId || '');
    const actor = req.user!;
    if (!Types.ObjectId.isValid(predId)) {
      res.status(400).json({ success: false, error: { message: 'Invalid predictionId' } });
      return;
    }

    const meta = await AIPredictionMetadata.findById(predId).lean();
    if (!meta) {
      res.status(404).json({ success: false, error: { message: 'Prediction record not found' } });
      return;
    }
    if (actor.role !== 'system_admin' && String((meta as any).organizationId) !== String(actor.org)) {
      res.status(403).json({ success: false, error: { message: 'Cross-tenant prediction stream denied' } });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const stages = ['UPLOADED', 'VALIDATING', 'SCANNING', 'AI_PROCESSING', 'CLASSIFYING'];
    const currentStage = (meta as any).reviewStatus === 'failed' ? 'FAILED' : 'READY';
    let idx = 0;

    for (const st of stages) {
      res.write(`id: ${++idx}\ndata: ${JSON.stringify({ stage: st, predictionId: predId })}\n\n`);
    }
    res.write(
      `id: ${++idx}\ndata: ${JSON.stringify({
        stage: currentStage,
        predictionId: predId,
        suggestedCategory: (meta as any).suggestedCategory,
        confidence: (meta as any).confidence,
      })}\n\n`,
    );

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': heartbeat\n\n');
    }, 15_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    });
    setTimeout(() => {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }, 250);
  },
);

router.get(
  '/feedback/queue',
  authenticate,
  requireRole('manager', 'tenant_admin', 'system_admin'),
  (req: Request, res: Response, next: NextFunction) => aiController.listFeedbackQueue(req, res, next)
);

router.patch(
  '/feedback/:id/review',
  authenticate,
  requireRole('manager', 'tenant_admin', 'system_admin'),
  (req: Request, res: Response, next: NextFunction) => aiController.reviewFeedbackSample(req, res, next)
);

router.post(
  '/find-similar-incidents',
  optionalAuthenticate,
  (req: Request, res: Response) => aiController.findSimilarIncidents(req, res)
);

router.post(
  '/detection-jobs',
  optionalAuthenticate,
  handleImageUpload,
  (req: Request, res: Response, next: NextFunction) => aiController.createDetectionJob(req, res, next)
);

router.get(
  '/detection-jobs/:jobId',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req: Request, res: Response, next: NextFunction) => aiController.getAnalysisJob(req, res, next)
);

router.post(
  '/verification-jobs',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('manager', 'officer', 'field_worker', 'tenant_admin', 'system_admin'),
  upload.fields([
    { name: 'beforeFile', maxCount: 1 },
    { name: 'afterFile', maxCount: 1 },
  ]),
  (req: Request, res: Response, next: NextFunction) => aiController.createVerificationJob(req, res, next)
);

router.get(
  '/verification-jobs/:jobId',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  (req: Request, res: Response, next: NextFunction) => aiController.getAnalysisJob(req, res, next)
);

export default router;
