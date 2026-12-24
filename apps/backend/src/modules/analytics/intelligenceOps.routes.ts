// ============================================================
// Intelligence Operations Routes: Grounded Summarization & Anomaly Detection
// Mounted on /api/analytics & /api/v1/analytics
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import { generateGroundedSummary } from './summarization.service.js';
import { reviewAnomalyRecord, runAnomalyScanAndFetch } from './anomalyDetection.service.js';
import type { AnomalyDomain } from './anomaly.model.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

router.post('/summarize', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawType = String(req.body?.targetType || 'WORKLOAD').toUpperCase();
    if (!['INCIDENT', 'CLUSTER', 'ASSET', 'WORKLOAD'].includes(rawType)) {
      res.status(400).json({
        success: false,
        error: { message: 'targetType must be INCIDENT, CLUSTER, ASSET, or WORKLOAD' },
      });
      return;
    }
    const summary = await generateGroundedSummary({
      actor: req.user!,
      targetType: rawType as any,
      targetId: req.body?.targetId ? String(req.body.targetId) : undefined,
    });
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/anomalies',
  requireRole('officer', 'manager', 'tenant_admin', 'auditor', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dom = req.query.domain ? (String(req.query.domain).toUpperCase() as AnomalyDomain) : undefined;
      const items = await runAnomalyScanAndFetch({
        actor: req.user!,
        domain: dom,
      });
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/anomalies/:id/review',
  requireRole('manager', 'tenant_admin', 'auditor', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = String(req.body?.reviewStatus || '').toUpperCase();
      if (!['UNDER_REVIEW', 'RESOLVED_BENIGN', 'ESCALATED'].includes(status)) {
        res.status(400).json({
          success: false,
          error: { message: 'reviewStatus must be UNDER_REVIEW, RESOLVED_BENIGN, or ESCALATED' },
        });
        return;
      }
      const updated = await reviewAnomalyRecord({
        anomalyId: String(req.params.id || ''),
        actor: req.user!,
        reviewStatus: status as any,
        reviewNotes: String(req.body?.reviewNotes || 'Reviewed by authorized official'),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
