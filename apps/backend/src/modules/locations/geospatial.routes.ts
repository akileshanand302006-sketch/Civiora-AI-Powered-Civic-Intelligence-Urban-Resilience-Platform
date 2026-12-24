// ============================================================
// Civic Geospatial Intelligence Routes (/api/geospatial)
// Hotspots, Trends, Heatmap & Unified Spatial Clusters
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import {
  authenticate,
  checkSessionRevocation,
  optionalAuthenticate,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireTenantAccess } from '../../middleware/authorize.js';
import {
  computeHotspots,
  getGeospatialTrends,
  getSpatialHeatmap,
} from './geospatial.service.js';
import { HotspotSnapshot } from './hotspotSnapshot.model.js';
import { IncidentCluster } from '../incidents/cluster.model.js';

const router = Router();

router.get('/hotspots', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user?.role === 'system_admin' ? (req.query.orgId as string | undefined) : req.user?.org;
    const hotspots = await computeHotspots({
      organizationId: orgId,
      category: req.query.category as string | undefined,
      windowDays: req.query.windowDays ? Number(req.query.windowDays) : 30,
      radiusMeters: req.query.radiusMeters ? Number(req.query.radiusMeters) : 350,
      minReports: req.query.minReports ? Number(req.query.minReports) : 2,
      persist: req.query.persist === 'true',
    });

    res.json({
      success: true,
      data: {
        count: hotspots.length,
        hotspots,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/hotspots/:hotspotId', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const hid = String(req.params.hotspotId || '');
    if (Types.ObjectId.isValid(hid)) {
      const doc = await HotspotSnapshot.findById(hid)
        .populate('incidentIds', 'incidentNumber title category priority status createdAt')
        .lean();
      if (doc) {
        res.json({ success: true, data: doc });
        return;
      }
    }
    const orgId = req.user?.role === 'system_admin' ? (req.query.orgId as string | undefined) : req.user?.org;
    const hotspots = await computeHotspots({ organizationId: orgId });
    const match = hotspots.find((h) => h.hotspotKey === hid || h.hotspotId === hid);
    if (!match) {
      res.status(404).json({ success: false, error: { message: 'Hotspot not found' } });
      return;
    }
    res.json({ success: true, data: match });
  } catch (err) {
    next(err);
  }
});

router.get('/trends', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user?.role === 'system_admin' ? (req.query.orgId as string | undefined) : req.user?.org;
    const trends = await getGeospatialTrends({
      organizationId: orgId,
      windowDays: req.query.windowDays ? Number(req.query.windowDays) : 30,
    });
    res.json({ success: true, data: trends });
  } catch (err) {
    next(err);
  }
});

router.get('/heatmap', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.user?.role === 'system_admin' ? (req.query.orgId as string | undefined) : req.user?.org;
    const points = await getSpatialHeatmap({
      organizationId: orgId,
      category: req.query.category as string | undefined,
      windowDays: req.query.windowDays ? Number(req.query.windowDays) : 30,
    });
    res.json({
      success: true,
      data: {
        privacyMode: 'public_rounded_coordinates',
        count: points.length,
        points,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/clusters',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireTenantAccess,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const query: Record<string, any> = { status: { $ne: 'resolved' } };
      if (actor.role !== 'system_admin') {
        query.organizationId = new Types.ObjectId(actor.org);
      }
      const clusters = await IncidentCluster.find(query)
        .populate('masterIncidentId', 'incidentNumber title category priority status location')
        .sort({ totalReportsCount: -1 })
        .limit(50)
        .lean();

      const hotspots = await computeHotspots({
        organizationId: actor.role === 'system_admin' ? undefined : actor.org,
      });

      res.json({
        success: true,
        data: {
          clusters,
          hotspots,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
