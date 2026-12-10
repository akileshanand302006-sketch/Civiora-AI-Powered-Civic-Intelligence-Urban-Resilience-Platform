// ============================================================
// Civiora AI Routes
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { aiController } from './ai.controller.js';
import { authenticate, optionalAuthenticate } from '../../middleware/authenticate.js';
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
  (req: Request, res: Response, next: NextFunction) => aiController.getPredictionForReport(req, res, next)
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

export default router;
