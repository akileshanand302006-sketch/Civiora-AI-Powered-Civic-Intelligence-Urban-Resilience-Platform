// ============================================================
// Civiora Urban Resilience Index (CURI) Routes
// Mounted at /api/analytics/resilience-index & /api/v1/analytics/resilience-index
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import {
  captureCURISnapshot,
  computeCURIForScope,
  computeZoneResilienceBreakdown,
} from './resilience.service.js';
import { ResilienceSnapshot } from './resilienceSnapshot.model.js';
import { Zone } from '../locations/zone.model.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const report = await computeCURIForScope({
      organizationId: orgId,
      scopeType: 'CITYWIDE',
      scopeName: 'Citywide Operations Jurisdiction',
      windowDays: req.query.windowDays ? Number(req.query.windowDays) : 30,
    });
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
});

router.get('/zones', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const zones = await computeZoneResilienceBreakdown(orgId);
    res.json({ success: true, data: zones });
  } catch (err) {
    next(err);
  }
});

router.get('/zones/:zoneId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const zoneId = String(req.params.zoneId || '');
    if (!Types.ObjectId.isValid(zoneId)) {
      res.status(400).json({ success: false, error: { message: 'Invalid zoneId' } });
      return;
    }
    const zone = await Zone.findById(zoneId).lean();
    if (!zone) {
      res.status(404).json({ success: false, error: { message: 'Zone not found' } });
      return;
    }
    if (req.user!.role !== 'system_admin' && String(zone.organizationId) !== String(req.user!.org)) {
      res.status(403).json({ success: false, error: { message: 'Cross-tenant zone access denied' } });
      return;
    }
    const report = await computeCURIForScope({
      organizationId: String(zone.organizationId),
      scopeType: 'ZONE',
      scopeId: String(zone._id),
      scopeName: zone.name,
      zoneCentroid: zone.centroid?.coordinates,
    });
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
});

router.get('/trends', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const snapshots = await ResilienceSnapshot.find({
      organizationId: new Types.ObjectId(orgId),
    })
      .sort({ capturedAt: -1 })
      .limit(Math.min(90, Number(req.query.limit || 30)))
      .lean();
    res.json({ success: true, data: snapshots.reverse() });
  } catch (err) {
    next(err);
  }
});

router.get('/compare', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user!.role === 'system_admin' && req.query.orgId ? String(req.query.orgId) : req.user!.org;
    const areasRaw = String(req.query.areas || '').trim();
    const areas = areasRaw ? areasRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5) : [];
    if (areas.length === 0) {
      const zones = await computeZoneResilienceBreakdown(orgId);
      res.json({ success: true, data: zones });
      return;
    }
    const comparisons = await Promise.all(
      areas.map((area) =>
        computeCURIForScope({
          organizationId: orgId,
          scopeType: 'DISTRICT',
          scopeId: area,
          scopeName: area,
        })
      )
    );
    res.json({ success: true, data: comparisons });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/snapshot',
  requireRole('manager', 'tenant_admin', 'system_admin', 'auditor'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.org;
      const snapshot = await captureCURISnapshot({
        organizationId: orgId,
        actorId: req.user!.sub,
        scopeType: req.body?.scopeType || 'CITYWIDE',
        scopeId: req.body?.scopeId,
        scopeName: req.body?.scopeName,
      });
      res.status(201).json({ success: true, data: snapshot });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
