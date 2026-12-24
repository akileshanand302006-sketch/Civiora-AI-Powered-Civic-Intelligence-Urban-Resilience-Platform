// ============================================================
// Predictive Risk, Flood Intelligence & Preventive Maintenance Routes
// Mounted at /api/predictions & /api/v1/predictions
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import {
  computeFloodAndWaterloggingRisk,
  decidePreventiveMaintenanceItem,
  generateCivicRiskForecasts,
  generatePreventiveMaintenanceRecommendations,
} from './predictions.service.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

router.get('/civic-risk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const data = await generateCivicRiskForecasts(orgId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/flood-risk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const lat = req.query.lat ? Number(req.query.lat) : undefined;
    const lng = req.query.lng ? Number(req.query.lng) : undefined;
    const data = await computeFloodAndWaterloggingRisk({
      organizationId: orgId,
      centerLat: Number.isFinite(lat) ? lat : undefined,
      centerLng: Number.isFinite(lng) ? lng : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/maintenance',
  requireRole('officer', 'manager', 'tenant_admin', 'system_admin', 'emergency_operator'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await generatePreventiveMaintenanceRecommendations(req.user!.org);
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/maintenance/:id/decision',
  requireRole('manager', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const decision = String(req.body?.decision || '').toUpperCase();
      if (!['APPROVE', 'DEFER', 'DISMISS', 'CONVERT_TO_REPORT'].includes(decision)) {
        res.status(400).json({
          success: false,
          error: { message: 'decision must be APPROVE, DEFER, DISMISS, or CONVERT_TO_REPORT' },
        });
        return;
      }
      const updated = await decidePreventiveMaintenanceItem({
        itemId: String(req.params.id || ''),
        actor: req.user!,
        decision: decision as any,
        reason: req.body?.reason,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
