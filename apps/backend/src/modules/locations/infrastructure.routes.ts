// ============================================================
// Infrastructure Health Passport Routes (/api/infrastructure)
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { requireRole, requireTenantAccess } from '../../middleware/authorize.js';
import { InfrastructureAsset } from './infrastructure.model.js';
import { AssetInspection, AssetMaintenanceHistory } from './assetPassport.model.js';
import {
  getAssetPassportDetails,
  linkReportToInfrastructureAsset,
  recalculateAndSaveAssetHealth,
  resolveAuthorizedAsset,
} from './infrastructure.service.js';
import { Incident } from '../incidents/incident.model.js';
import { recordAuditLog } from '../security/audit.service.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

function inferLegacyType(canonicalOrRaw: string): 'roadway' | 'bridge' | 'drainage_culvert' | 'power_substation' | 'water_pipeline' | 'telecom_node' {
  const s = (canonicalOrRaw || '').toUpperCase();
  if (s.includes('BRIDGE')) return 'bridge';
  if (s.includes('DRAIN') || s.includes('CULVERT')) return 'drainage_culvert';
  if (s.includes('TRANSFORMER') || s.includes('ELECTRICAL') || s.includes('STREETLIGHT') || s.includes('POWER')) {
    return 'power_substation';
  }
  if (s.includes('WATER') || s.includes('PIPE')) return 'water_pipeline';
  if (s.includes('TELECOM') || s.includes('TRAFFIC_JUNCTION')) return 'telecom_node';
  return 'roadway';
}

// Nearest infrastructure lookup for reporting wizard / dispatch
router.get('/assets/near/location', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusMeters = Math.min(5000, Math.max(50, Number(req.query.radiusMeters || 500)));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ success: false, error: { message: 'Valid lat & lng query params required' } });
      return;
    }
    const filter: Record<string, any> =
      req.user!.role === 'system_admin' ? {} : { organizationId: new Types.ObjectId(req.user!.org) };

    const assets = await InfrastructureAsset.find({
      ...filter,
      'location.coordinates': {
        $nearSphere: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: radiusMeters,
        },
      },
    })
      .limit(10)
      .lean();

    res.json({ success: true, data: assets });
  } catch (err) {
    next(err);
  }
});

// List assets with filters
router.get('/assets', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const query: Record<string, any> =
      actor.role === 'system_admin' ? {} : { organizationId: new Types.ObjectId(actor.org) };
    if (req.query.type) query.type = req.query.type;
    if (req.query.canonicalType) query.canonicalType = req.query.canonicalType;
    if (req.query.status) query.status = req.query.status;
    if (req.query.riskLevel) query.riskLevel = req.query.riskLevel;
    if (req.query.zoneId && Types.ObjectId.isValid(String(req.query.zoneId))) {
      query.zoneId = new Types.ObjectId(String(req.query.zoneId));
    }
    if (req.query.ward) query.ward = String(req.query.ward);

    const assets = await InfrastructureAsset.find(query)
      .populate('zoneId', 'name code type')
      .populate('departmentId', 'name code')
      .sort({ healthScore: 1, updatedAt: -1 })
      .limit(Math.min(200, Number(req.query.limit || 100)))
      .lean();

    res.json({ success: true, data: assets });
  } catch (err) {
    next(err);
  }
});

// Create infrastructure asset
router.post(
  '/assets',
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const body = req.body || {};
      const coords = body.coordinates || body.location?.coordinates;
      if (!body.name || !Array.isArray(coords) || coords.length !== 2) {
        res.status(400).json({
          success: false,
          error: { message: 'name and location coordinates [lng, lat] are required' },
        });
        return;
      }

      const generatedCode =
        body.assetId ||
        `AST-${String(body.canonicalType || body.type || 'RD').slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

      const conditionRating = Number(body.conditionRating ?? 85);
      const created = await InfrastructureAsset.create({
        organizationId: actor.role === 'system_admin' && body.organizationId ? body.organizationId : actor.org,
        assetId: generatedCode,
        name: String(body.name).trim(),
        type: body.type || inferLegacyType(body.canonicalType),
        canonicalType: body.canonicalType,
        conditionRating,
        healthScore: conditionRating,
        riskLevel: conditionRating >= 75 ? 'LOW' : conditionRating >= 50 ? 'MODERATE' : conditionRating >= 30 ? 'HIGH' : 'CRITICAL',
        location: {
          type: 'Point',
          coordinates: coords,
          address: body.address || body.location?.address || '',
        },
        geometry: body.geometry,
        ward: body.ward,
        zoneId: body.zoneId,
        departmentId: body.departmentId || actor.departmentId,
        installedAt: body.installedAt,
        expectedLifespanYears: body.expectedLifespanYears,
        maintenanceIntervalDays: body.maintenanceIntervalDays,
      });

      void recordAuditLog({
        organizationId: String(created.organizationId),
        userId: actor.sub,
        actorRole: actor.role,
        action: 'INFRASTRUCTURE_ASSET_CREATED',
        resource: 'infrastructure_asset',
        resourceId: created.id,
        after: { assetId: created.assetId, name: created.name, canonicalType: created.canonicalType },
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// Get asset passport (full view)
router.get('/assets/:assetId/passport', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const passport = await getAssetPassportDetails(String(req.params.assetId || ''), req.user!);
    res.json({ success: true, data: passport });
  } catch (err) {
    next(err);
  }
});

// Get single asset
router.get('/assets/:assetId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const passport = await getAssetPassportDetails(String(req.params.assetId || ''), req.user!);
    res.json({ success: true, data: passport });
  } catch (err) {
    next(err);
  }
});

// Update asset
router.patch(
  '/assets/:assetId',
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const asset = await resolveAuthorizedAsset(String(req.params.assetId || ''), req.user!);
      const allowed = ['name', 'ward', 'zoneId', 'departmentId', 'conditionRating', 'maintenanceIntervalDays', 'expectedLifespanYears', 'geometry'];
      for (const k of allowed) {
        if (req.body?.[k] !== undefined) {
          (asset as any)[k] = req.body[k];
        }
      }
      if (req.body?.address && asset.location) asset.location.address = String(req.body.address);
      await asset.save();
      const updated = await recalculateAndSaveAssetHealth(asset._id);
      res.json({ success: true, data: updated || asset });
    } catch (err) {
      next(err);
    }
  },
);

// Record inspection
router.post(
  '/assets/:assetId/inspections',
  requireRole('officer', 'manager', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const asset = await resolveAuthorizedAsset(String(req.params.assetId || ''), req.user!);
      const { conditionScore, structuralIntegrity, findings, recommendations, defectsObserved, nextDueAt } = req.body || {};
      if (conditionScore === undefined || !findings) {
        res.status(400).json({ success: false, error: { message: 'conditionScore and findings are required' } });
        return;
      }

      const inspection = await AssetInspection.create({
        organizationId: asset.organizationId,
        assetId: asset._id,
        inspectorId: req.user!.sub,
        conditionScore: Math.max(0, Math.min(100, Number(conditionScore))),
        structuralIntegrity: structuralIntegrity || 'GOOD',
        findings: String(findings),
        recommendations,
        defectsObserved: Array.isArray(defectsObserved) ? defectsObserved : [],
        inspectedAt: new Date(),
        nextDueAt,
      });

      asset.conditionRating = inspection.conditionScore;
      asset.lastInspectedAt = inspection.inspectedAt;
      if (nextDueAt) asset.nextScheduledInspectionAt = new Date(nextDueAt);
      await asset.save();
      const updated = await recalculateAndSaveAssetHealth(asset._id);

      void recordAuditLog({
        organizationId: String(asset.organizationId),
        userId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'ASSET_INSPECTION_RECORDED',
        resource: 'infrastructure_asset',
        resourceId: asset.id,
        after: { conditionScore: inspection.conditionScore, healthScore: updated?.healthScore },
      });

      res.status(201).json({ success: true, data: { inspection, asset: updated } });
    } catch (err) {
      next(err);
    }
  },
);

// Record maintenance
router.post(
  '/assets/:assetId/maintenance',
  requireRole('field_worker', 'officer', 'manager', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const asset = await resolveAuthorizedAsset(String(req.params.assetId || ''), req.user!);
      const { maintenanceType, summary, conditionAfter, costInr, linkedIncidentId, linkedAssignmentId } = req.body || {};
      if (!summary) {
        res.status(400).json({ success: false, error: { message: 'summary is required' } });
        return;
      }

      const entry = await AssetMaintenanceHistory.create({
        organizationId: asset.organizationId,
        assetId: asset._id,
        linkedIncidentId,
        linkedAssignmentId,
        performedBy: req.user!.sub,
        maintenanceType: maintenanceType || 'CORRECTIVE',
        summary: String(summary),
        conditionBefore: asset.conditionRating,
        conditionAfter: conditionAfter !== undefined ? Math.max(0, Math.min(100, Number(conditionAfter))) : undefined,
        costInr: costInr !== undefined ? Number(costInr) : undefined,
        maintainedAt: new Date(),
      });

      asset.historicalRepairsCount = (asset.historicalRepairsCount || 0) + 1;
      asset.lastMaintainedAt = entry.maintainedAt;
      if (entry.conditionAfter !== undefined) {
        asset.conditionRating = entry.conditionAfter;
      }
      await asset.save();
      const updated = await recalculateAndSaveAssetHealth(asset._id);

      void recordAuditLog({
        organizationId: String(asset.organizationId),
        userId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'ASSET_MAINTENANCE_RECORDED',
        resource: 'infrastructure_asset',
        resourceId: asset.id,
        after: { repairs: asset.historicalRepairsCount, healthScore: updated?.healthScore },
      });

      res.status(201).json({ success: true, data: { maintenance: entry, asset: updated } });
    } catch (err) {
      next(err);
    }
  },
);

// List linked reports
router.get('/assets/:assetId/reports', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const asset = await resolveAuthorizedAsset(String(req.params.assetId || ''), req.user!);
    const reports = await Incident.find({ infrastructureAssetId: asset._id })
      .select('incidentNumber title category priority status isEmergency location createdAt')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: reports });
  } catch (err) {
    next(err);
  }
});

// Link a civic report to an asset
router.post(
  '/assets/:assetId/link-report',
  requireRole('officer', 'manager', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await linkReportToInfrastructureAsset({
        assetIdOrCode: String(req.params.assetId || ''),
        reportId: String(req.body?.reportId || ''),
        actor: req.user!,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
