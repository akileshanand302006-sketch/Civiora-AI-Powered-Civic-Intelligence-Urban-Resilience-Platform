// ============================================================
// Civiora Urban Resilience Index (CURI) Engine
// Transparent, Weighted, Multi-Dimensional Resilience Scoring (No Fabricated Data)
// Weights:
//   Infrastructure Condition 25% | Civic Resolution 25% | Recurring Risk 20%
//   Environmental Resilience 15% | Maintenance Readiness 15%
// ============================================================

import { Types } from 'mongoose';
import {
  CURI_DIMENSION_WEIGHTS,
  classifyCURIBand,
  type CURIScoreBand,
} from '@civicpulse/shared';
import { Incident } from '../incidents/incident.model.js';
import { IncidentCluster } from '../incidents/cluster.model.js';
import { InfrastructureAsset } from '../locations/infrastructure.model.js';
import { Zone } from '../locations/zone.model.js';
import { WorkerAvailability } from '../operations/workerAvailability.model.js';
import {
  ResilienceSnapshot,
  type ICURIDimension,
  type IResilienceSnapshot,
} from './resilienceSnapshot.model.js';

export interface CURIReport {
  scopeType: 'CITYWIDE' | 'ZONE' | 'DISTRICT';
  scopeId?: string;
  scopeName: string;
  overallScore: number | null;
  band: CURIScoreBand;
  partialData: boolean;
  dimensions: ICURIDimension[];
  missingSignals: string[];
  metricsSummary: Record<string, unknown>;
  computedAt: string;
}

const ENVIRONMENTAL_CATEGORIES = new Set([
  'flooding',
  'drainage_blockage',
  'drainage_overflow',
  'water_leakage',
  'water_pipe_burst',
  'garbage_accumulation',
  'illegal_dumping',
  'environmental_hazard',
  'exposed_electrical_hazard',
  'transformer_hazard',
]);

export function calculateWeightedCURIScore(dimensions: ICURIDimension[]): {
  overallScore: number | null;
  band: CURIScoreBand;
  partialData: boolean;
  missingSignals: string[];
} {
  const availableDims = dimensions.filter((d) => d.available && d.score !== null);
  const missingSignals = dimensions.filter((d) => !d.available || d.score === null).map((d) => d.label);

  // Insufficient data guard: require at least 2 independent real signal dimensions
  if (availableDims.length < 2) {
    return {
      overallScore: null,
      band: 'INSUFFICIENT_DATA',
      partialData: availableDims.length > 0,
      missingSignals,
    };
  }

  const totalWeight = availableDims.reduce((acc, d) => acc + d.weight, 0);
  const weightedSum = availableDims.reduce((acc, d) => acc + (d.score ?? 0) * d.weight, 0);
  const overallScore = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 10) / 10 : null;
  const band = classifyCURIBand(overallScore);

  return {
    overallScore,
    band,
    partialData: missingSignals.length > 0,
    missingSignals,
  };
}

export async function computeCURIForScope(params: {
  organizationId: string;
  scopeType?: 'CITYWIDE' | 'ZONE' | 'DISTRICT';
  scopeId?: string;
  scopeName?: string;
  zoneCentroid?: [number, number];
  windowDays?: number;
}): Promise<CURIReport> {
  const orgObjId = new Types.ObjectId(params.organizationId);
  const windowDays = Math.min(180, Math.max(7, params.windowDays ?? 30));
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const incidentFilter: Record<string, any> = {
    organizationId: orgObjId,
    createdAt: { $gte: since },
    status: { $ne: 'rejected' },
  };
  const assetFilter: Record<string, any> = { organizationId: orgObjId };

  if (params.scopeType === 'ZONE' && params.scopeId && Types.ObjectId.isValid(params.scopeId)) {
    assetFilter.zoneId = new Types.ObjectId(params.scopeId);
    if (params.zoneCentroid) {
      incidentFilter['location.coordinates'] = {
        $nearSphere: {
          $geometry: { type: 'Point', coordinates: params.zoneCentroid },
          $maxDistance: 3000,
        },
      };
    }
  } else if (params.scopeType === 'DISTRICT' && params.scopeName) {
    incidentFilter['location.address'] = { $regex: params.scopeName, $options: 'i' };
    assetFilter['location.address'] = { $regex: params.scopeName, $options: 'i' };
  }

  let incidents: any[] = [];
  try {
    incidents = await Incident.find(incidentFilter)
      .select('category priority isEmergency status sla createdAt resolution cluster infrastructureAssetId')
      .limit(500)
      .lean();
  } catch {
    delete incidentFilter['location.coordinates'];
    incidents = await Incident.find(incidentFilter)
      .select('category priority isEmergency status sla createdAt resolution cluster infrastructureAssetId')
      .limit(500)
      .lean();
  }

  const [assets, clusters, workerAvails] = await Promise.all([
    InfrastructureAsset.find(assetFilter)
      .select('conditionRating healthScore lastInspectedAt status')
      .lean(),
    IncidentCluster.find({ organizationId: orgObjId, status: { $ne: 'resolved' } })
      .select('totalReportsCount')
      .lean(),
    WorkerAvailability.find({ organizationId: orgObjId }).select('status activeWorkOrderCount maxConcurrentOrders').lean(),
  ]);

  // 1. Infrastructure Condition (25%)
  const assetScores = assets
    .map((a: any) => (typeof a.healthScore === 'number' ? a.healthScore : a.conditionRating))
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const infraScore =
    assetScores.length > 0
      ? Math.round((assetScores.reduce((s, v) => s + v, 0) / assetScores.length) * 10) / 10
      : null;

  // 2. Civic Issue Resolution Performance (25%)
  let resolutionScore: number | null = null;
  let resolvedCount = 0;
  let slaBreachedCount = 0;
  if (incidents.length > 0) {
    resolvedCount = incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length;
    slaBreachedCount = incidents.filter((i) => i.sla?.breached).length;
    const resolutionRate = resolvedCount / incidents.length;
    const slaCompliance = 1 - slaBreachedCount / incidents.length;
    resolutionScore = Math.round((resolutionRate * 65 + slaCompliance * 35) * 10) / 10;
  }

  // 3. Recurring Incident & Hotspot Risk (20%)
  let recurringScore: number | null = null;
  const repeatIncidentCount = incidents.filter((i) => (i.cluster?.totalReports || 1) >= 2).length;
  if (incidents.length > 0) {
    const repeatRatio = repeatIncidentCount / incidents.length;
    const clusterPenalty = Math.min(35, clusters.length * 5);
    recurringScore = Math.max(0, Math.round((100 - repeatRatio * 65 - clusterPenalty) * 10) / 10);
  }

  // 4. Environmental & Urban Risk Resilience (15%)
  let environmentalScore: number | null = null;
  if (incidents.length > 0) {
    const envOpen = incidents.filter(
      (i) =>
        ENVIRONMENTAL_CATEGORIES.has(i.category) &&
        i.status !== 'resolved' &&
        i.status !== 'closed'
    );
    const highSevPenalty = envOpen.reduce(
      (acc, i) => acc + (i.isEmergency || i.priority === 'critical' ? 12 : i.priority === 'high' ? 7 : 3),
      0
    );
    environmentalScore = Math.max(0, Math.round((100 - Math.min(95, highSevPenalty)) * 10) / 10);
  }

  // 5. Operational & Maintenance Readiness (15%)
  let readinessScore: number | null = null;
  const readinessSignals = workerAvails.length + assets.length;
  if (readinessSignals > 0) {
    let workerComponent = 70;
    if (workerAvails.length > 0) {
      const availCount = workerAvails.filter((w: any) => w.status === 'available' || w.status === 'busy').length;
      const totalCap = workerAvails.reduce((s: number, w: any) => s + Math.max(1, Number(w.maxConcurrentOrders || 3)), 0);
      const totalLoad = workerAvails.reduce((s: number, w: any) => s + Number(w.activeWorkOrderCount || 0), 0);
      const utilizationHeadroom = Math.max(0, 1 - totalLoad / Math.max(1, totalCap));
      workerComponent = (availCount / workerAvails.length) * 60 + utilizationHeadroom * 40;
    }
    let inspectionComponent = 75;
    if (assets.length > 0) {
      const overdueCut = Date.now() - 180 * 24 * 60 * 60 * 1000;
      const overdueAssets = assets.filter(
        (a: any) => !a.lastInspectedAt || new Date(a.lastInspectedAt).getTime() < overdueCut
      ).length;
      inspectionComponent = (1 - overdueAssets / assets.length) * 100;
    }
    readinessScore =
      workerAvails.length > 0 && assets.length > 0
        ? Math.round((workerComponent * 0.55 + inspectionComponent * 0.45) * 10) / 10
        : Math.round((workerAvails.length > 0 ? workerComponent : inspectionComponent) * 10) / 10;
  }

  const dimensions: ICURIDimension[] = [
    {
      key: 'infrastructureCondition',
      label: 'Infrastructure Condition',
      weight: CURI_DIMENSION_WEIGHTS.infrastructureCondition,
      score: infraScore,
      dataPoints: assetScores.length,
      available: infraScore !== null,
      explanation:
        infraScore !== null
          ? `Computed from ${assetScores.length} registered infrastructure asset health passport(s).`
          : 'No infrastructure asset health records available in this scope.',
    },
    {
      key: 'civicIssueResolution',
      label: 'Civic Issue Resolution Performance',
      weight: CURI_DIMENSION_WEIGHTS.civicIssueResolution,
      score: resolutionScore,
      dataPoints: incidents.length,
      available: resolutionScore !== null,
      explanation:
        resolutionScore !== null
          ? `${resolvedCount}/${incidents.length} reports resolved; ${slaBreachedCount} SLA breach(es) in last ${windowDays}d.`
          : `No civic reports recorded in the last ${windowDays} days.`,
    },
    {
      key: 'recurringIncidentRisk',
      label: 'Recurring Incident & Hotspot Risk',
      weight: CURI_DIMENSION_WEIGHTS.recurringIncidentRisk,
      score: recurringScore,
      dataPoints: incidents.length,
      available: recurringScore !== null,
      explanation:
        recurringScore !== null
          ? `${repeatIncidentCount} repeat-clustered incident(s) across ${clusters.length} active cluster(s).`
          : 'No incident recurrence baseline available.',
    },
    {
      key: 'environmentalResilience',
      label: 'Environmental & Urban Risk Resilience',
      weight: CURI_DIMENSION_WEIGHTS.environmentalResilience,
      score: environmentalScore,
      dataPoints: incidents.length,
      available: environmentalScore !== null,
      explanation:
        environmentalScore !== null
          ? 'Reflects open flood, drainage, waste, and electrical hazard severity exposure.'
          : 'No environmental hazard exposure records available.',
    },
    {
      key: 'maintenanceReadiness',
      label: 'Operational & Maintenance Readiness',
      weight: CURI_DIMENSION_WEIGHTS.maintenanceReadiness,
      score: readinessScore,
      dataPoints: readinessSignals,
      available: readinessScore !== null,
      explanation:
        readinessScore !== null
          ? `Derived from ${workerAvails.length} active worker availability profile(s) and ${assets.length} asset inspection cycle(s).`
          : 'No worker readiness or asset inspection records available.',
    },
  ];

  const agg = calculateWeightedCURIScore(dimensions);

  return {
    scopeType: params.scopeType || 'CITYWIDE',
    scopeId: params.scopeId,
    scopeName: params.scopeName || 'Citywide Operations Jurisdiction',
    overallScore: agg.overallScore,
    band: agg.band,
    partialData: agg.partialData,
    dimensions,
    missingSignals: agg.missingSignals,
    metricsSummary: {
      windowDays,
      incidentCount: incidents.length,
      resolvedCount,
      slaBreachedCount,
      assetCount: assets.length,
      activeClusterCount: clusters.length,
      trackedWorkerProfiles: workerAvails.length,
    },
    computedAt: new Date().toISOString(),
  };
}

export async function captureCURISnapshot(params: {
  organizationId: string;
  actorId?: string;
  scopeType?: 'CITYWIDE' | 'ZONE' | 'DISTRICT';
  scopeId?: string;
  scopeName?: string;
}): Promise<IResilienceSnapshot> {
  const report = await computeCURIForScope(params);
  return ResilienceSnapshot.create({
    organizationId: new Types.ObjectId(params.organizationId),
    scopeType: report.scopeType,
    scopeId: report.scopeId,
    scopeName: report.scopeName,
    overallScore: report.overallScore,
    band: report.band,
    partialData: report.partialData,
    dimensions: report.dimensions,
    missingSignals: report.missingSignals,
    metricsSummary: report.metricsSummary,
    recordedBy: params.actorId && Types.ObjectId.isValid(params.actorId) ? new Types.ObjectId(params.actorId) : undefined,
    capturedAt: new Date(),
  });
}

export async function computeZoneResilienceBreakdown(organizationId: string): Promise<CURIReport[]> {
  const zones = await Zone.find({ organizationId: new Types.ObjectId(organizationId) }).limit(25).lean();
  if (zones.length === 0) return [];
  return Promise.all(
    zones.map((z: any) =>
      computeCURIForScope({
        organizationId,
        scopeType: 'ZONE',
        scopeId: String(z._id),
        scopeName: z.name,
        zoneCentroid: z.centroid?.coordinates,
      })
    )
  );
}
