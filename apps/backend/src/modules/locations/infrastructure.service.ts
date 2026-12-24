// ============================================================
// Infrastructure Health Passport Service & Explainable Health Computation
// ============================================================

import { Types } from 'mongoose';
import { InfrastructureAsset, type IInfrastructureAsset } from './infrastructure.model.js';
import { AssetInspection } from './assetPassport.model.js';
import { AssetMaintenanceHistory } from './assetPassport.model.js';
import { Incident } from '../incidents/incident.model.js';
import { recordAuditLog } from '../security/audit.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export function computeAssetPassportHealth(params: {
  baseCondition: number;
  unresolvedIncidentCount: number;
  totalIncidentCount: number;
  daysSinceInspection: number;
  daysSinceMaintenance?: number;
  repairsCount: number;
}): {
  healthScore: number;
  riskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  status: 'operational' | 'degraded' | 'critical_maintenance';
  factors: Array<{ factor: string; delta: number; detail: string }>;
} {
  let score = Math.max(0, Math.min(100, params.baseCondition));
  const factors: Array<{ factor: string; delta: number; detail: string }> = [
    { factor: 'Base Structural Condition', delta: score, detail: `Latest rating ${score}/100` },
  ];

  if (params.unresolvedIncidentCount > 0) {
    const penalty = Math.min(30, params.unresolvedIncidentCount * 8);
    score -= penalty;
    factors.push({
      factor: 'Open Civic Incidents',
      delta: -penalty,
      detail: `${params.unresolvedIncidentCount} unresolved incident(s)`,
    });
  }

  if (params.totalIncidentCount >= 3) {
    const recPenalty = Math.min(15, (params.totalIncidentCount - 2) * 3);
    score -= recPenalty;
    factors.push({
      factor: 'Recurring Incident Frequency',
      delta: -recPenalty,
      detail: `${params.totalIncidentCount} historical incident(s)`,
    });
  }

  if (params.daysSinceInspection > 180) {
    const inspPenalty = Math.min(12, Math.round((params.daysSinceInspection - 180) / 30) * 2);
    score -= inspPenalty;
    factors.push({
      factor: 'Overdue Inspection',
      delta: -inspPenalty,
      detail: `Last inspected ${Math.round(params.daysSinceInspection)} days ago`,
    });
  }

  if (params.repairsCount >= 5) {
    const wearPenalty = Math.min(10, (params.repairsCount - 4) * 2);
    score -= wearPenalty;
    factors.push({
      factor: 'Cumulative Repair Wear',
      delta: -wearPenalty,
      detail: `${params.repairsCount} repairs recorded`,
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const riskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' =
    finalScore >= 75 ? 'LOW' : finalScore >= 50 ? 'MODERATE' : finalScore >= 30 ? 'HIGH' : 'CRITICAL';
  const status: 'operational' | 'degraded' | 'critical_maintenance' =
    finalScore >= 70 ? 'operational' : finalScore >= 40 ? 'degraded' : 'critical_maintenance';

  return { healthScore: finalScore, riskLevel, status, factors };
}

export async function recalculateAndSaveAssetHealth(assetId: Types.ObjectId): Promise<IInfrastructureAsset | null> {
  const asset = await InfrastructureAsset.findById(assetId);
  if (!asset) return null;

  const [unresolvedCount, totalCount] = await Promise.all([
    Incident.countDocuments({
      infrastructureAssetId: asset._id,
      status: { $nin: ['resolved', 'closed', 'rejected'] },
    }),
    Incident.countDocuments({ infrastructureAssetId: asset._id }),
  ]);

  const lastInspMs = asset.lastInspectedAt ? new Date(asset.lastInspectedAt).getTime() : Date.now();
  const daysSinceInspection = Math.max(0, (Date.now() - lastInspMs) / (1000 * 60 * 60 * 24));

  const health = computeAssetPassportHealth({
    baseCondition: asset.conditionRating,
    unresolvedIncidentCount: unresolvedCount,
    totalIncidentCount: totalCount,
    daysSinceInspection,
    repairsCount: asset.historicalRepairsCount || 0,
  });

  asset.healthScore = health.healthScore;
  asset.riskLevel = health.riskLevel;
  asset.status = health.status;
  asset.predictedFailureRisk =
    health.riskLevel === 'CRITICAL'
      ? 'Critical Maintenance Required'
      : health.riskLevel === 'HIGH'
      ? 'Elevated Failure Risk'
      : health.riskLevel === 'MODERATE'
      ? 'Monitor Wear Trend'
      : 'Nominal';

  await asset.save();
  return asset;
}

export async function resolveAuthorizedAsset(assetIdOrCode: string, actor: JwtPayload): Promise<IInfrastructureAsset> {
  const asset = Types.ObjectId.isValid(assetIdOrCode)
    ? await InfrastructureAsset.findById(assetIdOrCode)
    : await InfrastructureAsset.findOne({
        assetId: assetIdOrCode.toUpperCase(),
        ...(actor.role !== 'system_admin' ? { organizationId: actor.org } : {}),
      });

  if (!asset) throw new NotFoundError('Infrastructure asset');
  if (actor.role !== 'system_admin' && String(asset.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant infrastructure asset access is prohibited');
  }
  return asset;
}

export async function getAssetPassportDetails(assetIdOrCode: string, actor: JwtPayload) {
  const asset = await resolveAuthorizedAsset(assetIdOrCode, actor);

  const [inspections, maintenanceHistory, linkedReports] = await Promise.all([
    AssetInspection.find({ assetId: asset._id })
      .populate('inspectorId', 'profile email role')
      .sort({ inspectedAt: -1 })
      .limit(25)
      .lean(),
    AssetMaintenanceHistory.find({ assetId: asset._id })
      .populate('performedBy', 'profile email role')
      .sort({ maintainedAt: -1 })
      .limit(25)
      .lean(),
    Incident.find({ infrastructureAssetId: asset._id })
      .select('incidentNumber title category priority status isEmergency location createdAt resolution')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const unresolvedCount = linkedReports.filter((r: any) => !['resolved', 'closed', 'rejected'].includes(r.status)).length;
  const lastInspMs = asset.lastInspectedAt ? new Date(asset.lastInspectedAt).getTime() : Date.now();
  const healthAssessment = computeAssetPassportHealth({
    baseCondition: asset.conditionRating,
    unresolvedIncidentCount: unresolvedCount,
    totalIncidentCount: linkedReports.length,
    daysSinceInspection: Math.max(0, (Date.now() - lastInspMs) / (1000 * 60 * 60 * 24)),
    repairsCount: asset.historicalRepairsCount || 0,
  });

  // Category recurrence breakdown
  const categoryBreakdown: Record<string, number> = {};
  for (const r of linkedReports as any[]) {
    categoryBreakdown[r.category] = (categoryBreakdown[r.category] || 0) + 1;
  }

  return {
    asset,
    healthAssessment,
    stats: {
      totalLinkedReports: linkedReports.length,
      unresolvedReports: unresolvedCount,
      resolvedReports: linkedReports.filter((r: any) => r.status === 'resolved' || r.status === 'closed').length,
      inspectionCount: inspections.length,
      maintenanceCount: maintenanceHistory.length,
      categoryBreakdown,
    },
    inspections,
    maintenanceHistory,
    linkedReports,
  };
}

export async function linkReportToInfrastructureAsset(params: {
  assetIdOrCode: string;
  reportId: string;
  actor: JwtPayload;
}) {
  if (!Types.ObjectId.isValid(params.reportId)) {
    throw new BadRequestError('Invalid reportId');
  }
  const asset = await resolveAuthorizedAsset(params.assetIdOrCode, params.actor);
  const report = await Incident.findById(params.reportId);
  if (!report) throw new NotFoundError('Incident report');
  if (params.actor.role !== 'system_admin' && String(report.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cannot link report across tenants');
  }

  report.infrastructureAssetId = asset._id;
  await report.save();

  await InfrastructureAsset.updateOne(
    { _id: asset._id },
    { $addToSet: { linkedReportIds: report._id } }
  );

  const updated = await recalculateAndSaveAssetHealth(asset._id);

  void recordAuditLog({
    organizationId: String(asset.organizationId),
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'ASSET_REPORT_LINKED',
    resource: 'infrastructure_asset',
    resourceId: asset.id,
    after: { reportId: report.id, healthScore: updated?.healthScore },
  });

  return { asset: updated, reportId: report.id };
}
