// ============================================================
// Predictive Civic Risk, Flood Risk & Preventive Maintenance Service
// Explainable Statistical Baselines • Explicit INSUFFICIENT_DATA Guard
// Human-Confirmed Preventive Maintenance Queue (Never auto-dispatches)
// ============================================================

import { Types } from 'mongoose';
import { Incident } from '../incidents/incident.model.js';
import { InfrastructureAsset } from '../locations/infrastructure.model.js';
import { computeHotspots } from '../locations/geospatial.service.js';
import {
  PreventiveMaintenanceItem,
  type IPreventiveMaintenanceItem,
} from './predictiveModels.model.js';
import * as incidentService from '../incidents/incident.service.js';
import { recordAuditLog } from '../security/audit.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export interface CivicRiskForecastItem {
  category: string;
  forecastWindowDays: number;
  historical30dCount: number;
  prior30dCount: number;
  predictedNext14dCount: number | null;
  riskBand: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
  confidence: number;
  modelVersion: string;
  contributingIndicators: string[];
  recommendedInspection: boolean;
  isPrediction: true;
  disclaimer: string;
}

export function computeMovingAverageForecast(params: {
  category: string;
  recent14dCount: number;
  prior14dCount: number;
  unresolvedCount: number;
  degradedAssetsCount: number;
}): CivicRiskForecastItem {
  const totalHistory = params.recent14dCount + params.prior14dCount;
  if (totalHistory < 3) {
    return {
      category: params.category,
      forecastWindowDays: 14,
      historical30dCount: totalHistory,
      prior30dCount: params.prior14dCount,
      predictedNext14dCount: null,
      riskBand: 'INSUFFICIENT_DATA',
      confidence: 0,
      modelVersion: 'civiora-baseline-forecast-v1',
      contributingIndicators: [`Only ${totalHistory} historical record(s) in past 28d (minimum 3 required for baseline).`],
      recommendedInspection: false,
      isPrediction: true,
      disclaimer: 'Insufficient historical observations for statistical forecasting.',
    };
  }

  // Simple damped exponential smoothing (alpha = 0.65)
  const smoothed = Math.round((params.recent14dCount * 0.65 + params.prior14dCount * 0.35) * 10) / 10;
  const trendRatio = params.prior14dCount > 0 ? params.recent14dCount / params.prior14dCount : params.recent14dCount;
  const compositePressure = smoothed + params.unresolvedCount * 0.5 + params.degradedAssetsCount * 0.8;

  const riskBand: CivicRiskForecastItem['riskBand'] =
    compositePressure >= 10 || trendRatio >= 2.0
      ? 'CRITICAL'
      : compositePressure >= 6 || trendRatio >= 1.4
      ? 'HIGH'
      : compositePressure >= 3
      ? 'MEDIUM'
      : 'LOW';

  const indicators: string[] = [
    `${params.recent14dCount} incident(s) in recent 14d vs ${params.prior14dCount} in prior 14d`,
  ];
  if (params.unresolvedCount > 0) indicators.push(`${params.unresolvedCount} unresolved active case(s)`);
  if (params.degradedAssetsCount > 0) indicators.push(`${params.degradedAssetsCount} degraded/critical asset(s)`);

  return {
    category: params.category,
    forecastWindowDays: 14,
    historical30dCount: totalHistory,
    prior30dCount: params.prior14dCount,
    predictedNext14dCount: Math.max(0, Math.round(smoothed)),
    riskBand,
    confidence: Number(Math.min(0.88, 0.45 + Math.min(0.4, totalHistory / 25)).toFixed(2)),
    modelVersion: 'civiora-baseline-forecast-v1',
    contributingIndicators: indicators,
    recommendedInspection: riskBand === 'HIGH' || riskBand === 'CRITICAL',
    isPrediction: true,
    disclaimer: 'Statistical moving-average forecast from observed records; not a confirmed incident.',
  };
}

export async function generateCivicRiskForecasts(organizationId?: string) {
  const now = Date.now();
  const d14 = new Date(now - 14 * 24 * 60 * 60 * 1000);
  const d28 = new Date(now - 28 * 24 * 60 * 60 * 1000);

  const filter: Record<string, any> = { createdAt: { $gte: d28 }, status: { $ne: 'rejected' } };
  const assetFilter: Record<string, any> = { status: { $in: ['degraded', 'critical_maintenance'] } };
  if (organizationId && Types.ObjectId.isValid(organizationId)) {
    filter.organizationId = new Types.ObjectId(organizationId);
    assetFilter.organizationId = new Types.ObjectId(organizationId);
  }

  const [incidents, degradedAssets] = await Promise.all([
    Incident.find(filter).select('category status createdAt').limit(800).lean(),
    InfrastructureAsset.find(assetFilter).select('type canonicalType status').lean(),
  ]);

  const byCat = new Map<string, { recent14: number; prior14: number; unresolved: number }>();
  for (const inc of incidents as any[]) {
    const entry = byCat.get(inc.category) || { recent14: 0, prior14: 0, unresolved: 0 };
    if (new Date(inc.createdAt) >= d14) entry.recent14++;
    else entry.prior14++;
    if (!['resolved', 'closed'].includes(inc.status)) entry.unresolved++;
    byCat.set(inc.category, entry);
  }

  if (byCat.size === 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      dataFreshness: new Date().toISOString(),
      modelVersion: 'civiora-baseline-forecast-v1',
      forecasts: [] as CivicRiskForecastItem[],
      disclaimer: 'No incident history in the last 28 days for forecasting.',
    };
  }

  const forecasts: CivicRiskForecastItem[] = Array.from(byCat.entries())
    .map(([category, counts]) => {
      const degradedMatch = degradedAssets.filter((a: any) =>
        (category.includes('drain') || category.includes('flood')) && a.type === 'drainage_culvert'
          ? true
          : (category.includes('road') || category.includes('pothole')) && a.type === 'roadway'
      ).length;
      return computeMovingAverageForecast({
        category,
        recent14dCount: counts.recent14,
        prior14dCount: counts.prior14,
        unresolvedCount: counts.unresolved,
        degradedAssetsCount: degradedMatch,
      });
    })
    .sort((a, b) => (b.predictedNext14dCount ?? -1) - (a.predictedNext14dCount ?? -1));

  return {
    status: 'READY',
    dataFreshness: new Date().toISOString(),
    modelVersion: 'civiora-baseline-forecast-v1',
    forecasts,
    disclaimer: 'All forecasts represent statistical baselines labeled as predictions, not confirmed incidents.',
  };
}

export async function computeFloodAndWaterloggingRisk(params: {
  organizationId?: string;
  centerLat?: number;
  centerLng?: number;
}) {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const floodCats = ['flooding', 'drainage_blockage', 'drainage_overflow', 'water_leakage', 'water_pipe_burst'];
  const query: Record<string, any> = {
    category: { $in: floodCats },
    createdAt: { $gte: since },
    status: { $ne: 'rejected' },
  };
  const drainAssetFilter: Record<string, any> = {
    $or: [{ type: 'drainage_culvert' }, { canonicalType: { $in: ['DRAINAGE_LINE', 'CULVERT'] } }],
  };
  if (params.organizationId && Types.ObjectId.isValid(params.organizationId)) {
    const orgId = new Types.ObjectId(params.organizationId);
    query.organizationId = orgId;
    drainAssetFilter.organizationId = orgId;
  }

  const [floodIncidents, drainageAssets, floodHotspots] = await Promise.all([
    Incident.find(query)
      .select('incidentNumber title category priority status location createdAt')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    InfrastructureAsset.find(drainAssetFilter)
      .select('assetId name healthScore conditionRating riskLevel location status')
      .lean(),
    computeHotspots({
      organizationId: params.organizationId,
      category: 'flooding',
      windowDays: 90,
      minReports: 2,
    }),
  ]);

  const refLat =
    params.centerLat ??
    (floodIncidents[0] as any)?.location?.coordinates?.[1] ??
    (drainageAssets[0] as any)?.location?.coordinates?.[1];
  const refLng =
    params.centerLng ??
    (floodIncidents[0] as any)?.location?.coordinates?.[0] ??
    (drainageAssets[0] as any)?.location?.coordinates?.[0];

  // Optional external Open-Meteo rainfall & elevation check when coordinates exist (never fabricated if unreachable)
  let weatherContext: {
    available: boolean;
    source: string;
    elevationMeters?: number;
    precipitationNext24hMm?: number;
    note: string;
  } = {
    available: false,
    source: 'Open-Meteo Public API',
    note: 'External weather/elevation lookup unavailable or skipped; relying strictly on internal incident & drainage records.',
  };

  if (typeof refLat === 'number' && typeof refLng === 'number') {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${refLat.toFixed(4)}&longitude=${refLng.toFixed(4)}&hourly=precipitation&forecast_days=1`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (resp.ok) {
        const json = (await resp.json()) as {
          elevation?: number;
          hourly?: { precipitation?: number[] };
        };
        const precipArr = Array.isArray(json.hourly?.precipitation) ? json.hourly!.precipitation : [];
        const total24h = precipArr.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
        weatherContext = {
          available: true,
          source: 'Open-Meteo Forecast API (real external measurement)',
          elevationMeters: typeof json.elevation === 'number' ? json.elevation : undefined,
          precipitationNext24hMm: Number(total24h.toFixed(2)),
          note: 'Combined with verified internal drainage & waterlogging records; not a hydraulic flood simulation.',
        };
      }
    } catch {
      // Honest unavailable note preserved
    }
  }

  const degradedDrains = drainageAssets.filter(
    (a: any) => a.status === 'degraded' || a.status === 'critical_maintenance' || (a.healthScore ?? a.conditionRating) < 60
  );
  const openFloodReports = floodIncidents.filter((i: any) => !['resolved', 'closed'].includes(i.status)).length;
  const hasAnySignal = floodIncidents.length > 0 || drainageAssets.length > 0;

  return {
    status: hasAnySignal ? 'READY' : 'INSUFFICIENT_DATA',
    lastUpdated: new Date().toISOString(),
    dataSources: [
      'MongoDB waterlogging & drainage incident history (90d)',
      'InfrastructureAsset drainage/culvert passports',
      ...(weatherContext.available ? [weatherContext.source] : []),
    ],
    summary: {
      totalFloodAndDrainIncidents90d: floodIncidents.length,
      openWaterloggingOrDrainReports: openFloodReports,
      trackedDrainageAssets: drainageAssets.length,
      degradedDrainageAssets: degradedDrains.length,
      recurringFloodHotspots: floodHotspots.length,
    },
    weatherContext,
    hotspots: floodHotspots,
    degradedDrainageAssets: degradedDrains,
    limitationsDisclaimer:
      'Advisory spatial correlation based on historical incidents, drainage passports, and optional point precipitation; does not represent a full hydraulic terrain simulation.',
  };
}

export async function generatePreventiveMaintenanceRecommendations(organizationId: string) {
  const orgObjId = new Types.ObjectId(organizationId);
  const [degradedAssets, hotspots] = await Promise.all([
    InfrastructureAsset.find({
      organizationId: orgObjId,
      $or: [
        { status: { $in: ['degraded', 'critical_maintenance'] } },
        { healthScore: { $lt: 65 } },
        { conditionRating: { $lt: 65 } },
      ],
    })
      .limit(20)
      .lean(),
    computeHotspots({ organizationId, windowDays: 45, minReports: 2 }),
  ]);

  const createdItems: IPreventiveMaintenanceItem[] = [];
  for (const asset of degradedAssets as any[]) {
    const existing = await PreventiveMaintenanceItem.findOne({
      organizationId: orgObjId,
      assetId: asset._id,
      status: { $in: ['SUGGESTED', 'APPROVED'] },
    }).lean();
    if (!existing) {
      const score = asset.healthScore ?? asset.conditionRating ?? 50;
      const item = await PreventiveMaintenanceItem.create({
        organizationId: orgObjId,
        assetId: asset._id,
        departmentId: asset.departmentId,
        title: `Preventive Inspection: ${asset.name} (${asset.assetId})`,
        category: asset.type === 'drainage_culvert' ? 'drainage_blockage' : asset.type === 'power_substation' ? 'transformer_hazard' : 'road_damage',
        riskBand: score < 35 ? 'CRITICAL' : score < 55 ? 'HIGH' : 'MEDIUM',
        rationale: `Asset passport health dropped to ${score}/100 with ${asset.historicalRepairsCount || 0} prior repair(s).`,
        recommendedAction: 'Schedule proactive physical structural/safety inspection and preventive repair.',
        status: 'SUGGESTED',
      });
      createdItems.push(item);
    }
  }

  // Also ensure hotspot-based queue suggestions exist
  for (const hs of hotspots.filter((h) => h.classification === 'CRITICAL' || h.classification === 'RECURRING').slice(0, 5)) {
    const markerTitle = `Hotspot Preventive Sweep: ${hs.centroid.approximateArea.slice(0, 60)}`;
    const existing = await PreventiveMaintenanceItem.findOne({
      organizationId: orgObjId,
      title: markerTitle,
      status: { $in: ['SUGGESTED', 'APPROVED'] },
    }).lean();
    if (!existing) {
      const item = await PreventiveMaintenanceItem.create({
        organizationId: orgObjId,
        title: markerTitle,
        category: hs.dominantCategory,
        riskBand: hs.classification === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
        rationale: `${hs.totalIncidents} clustered incidents (${hs.unresolvedIncidents} unresolved) within ${hs.radiusMeters}m.`,
        recommendedAction: 'Inspect sector root cause and bundle proactive crew maintenance.',
        status: 'SUGGESTED',
      });
      createdItems.push(item);
    }
  }

  return PreventiveMaintenanceItem.find({ organizationId: orgObjId })
    .populate('assetId', 'assetId name type healthScore conditionRating location')
    .sort({ createdAt: -1 })
    .limit(50);
}

export async function decidePreventiveMaintenanceItem(params: {
  itemId: string;
  actor: JwtPayload;
  decision: 'APPROVE' | 'DEFER' | 'DISMISS' | 'CONVERT_TO_REPORT';
  reason?: string;
}) {
  if (!Types.ObjectId.isValid(params.itemId)) throw new BadRequestError('Invalid maintenance item ID');
  const item = await PreventiveMaintenanceItem.findById(params.itemId);
  if (!item) throw new NotFoundError('Preventive maintenance recommendation');
  if (params.actor.role !== 'system_admin' && String(item.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cross-tenant maintenance decision prohibited');
  }

  if ((params.decision === 'DEFER' || params.decision === 'DISMISS') && !params.reason?.trim()) {
    throw new BadRequestError('A decision reason is required when deferring or dismissing recommendations.');
  }

  item.decisionBy = new Types.ObjectId(params.actor.sub);
  item.decisionReason = params.reason?.trim() || `${params.decision} confirmed by ${params.actor.role}`;
  item.decidedAt = new Date();

  if (params.decision === 'APPROVE') item.status = 'APPROVED';
  else if (params.decision === 'DEFER') item.status = 'DEFERRED';
  else if (params.decision === 'DISMISS') item.status = 'DISMISSED';
  else if (params.decision === 'CONVERT_TO_REPORT') {
    let coords: [number, number] = [77.0279, 11.0289];
    let address = 'Municipal Preventive Inspection Zone';
    if (item.assetId) {
      const asset = await InfrastructureAsset.findById(item.assetId).lean();
      if (asset?.location?.coordinates?.length === 2) {
        coords = asset.location.coordinates;
        address = asset.location.address || asset.name;
      }
    }
    const created = await incidentService.createIncident(params.actor.sub, String(item.organizationId), {
      category: item.category as any,
      title: item.title,
      description: `${item.rationale}\nRecommended Preventive Action: ${item.recommendedAction}`,
      isEmergency: item.riskBand === 'CRITICAL',
      location: { coordinates: coords, address },
      reportingMode: 'standard',
    });
    item.status = 'CONVERTED_TO_REPORT';
    item.convertedIncidentId = created._id;
  }

  await item.save();

  void recordAuditLog({
    organizationId: String(item.organizationId),
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: `PREVENTIVE_MAINTENANCE_${params.decision}`,
    resource: 'preventive_maintenance',
    resourceId: item.id,
    after: { status: item.status, convertedIncidentId: item.convertedIncidentId?.toString() },
    reason: item.decisionReason,
  });

  return item;
}
