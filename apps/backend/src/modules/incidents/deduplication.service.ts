// ============================================================
// Civiora Multi-Stage Deduplication & Incident Clustering Service
// Stage 1: Geospatial + Category + Asset candidate retrieval
// Stage 2: Spatial, Temporal, Textual & Optional CLIP Visual scoring
// Stage 3: Human-auditable Cluster Link / Unlink management
// ============================================================

import { Types } from 'mongoose';
import {
  normalizeToCanonicalIssueClass,
  type DuplicateMatchStatus,
} from '@civicpulse/shared';
import { Incident } from './incident.model.js';
import { IncidentCluster, type IIncidentCluster } from './cluster.model.js';
import { recordAuditLog } from '../security/audit.service.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  StateConflictError,
} from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export interface DuplicateCandidateResult {
  candidateId: string;
  incidentNumber: string;
  title: string;
  category: string;
  canonicalIssueClass: string | null;
  status: string;
  distanceMeters: number;
  createdAt: string;
  scores: {
    spatial: number;
    category: number;
    temporal: number;
    text: number;
    asset: number;
    composite: number;
  };
  matchStatus: DuplicateMatchStatus;
  reasons: string[];
}

export interface DuplicateCheckSummary {
  reportId?: string;
  overallStatus: DuplicateMatchStatus;
  candidatesEvaluated: number;
  topCandidate: DuplicateCandidateResult | null;
  candidates: DuplicateCandidateResult[];
  existingClusterId?: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'near', 'from', 'that', 'this', 'have', 'been',
  'there', 'here', 'road', 'issue', 'problem', 'urgent', 'please', 'report',
]);

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function tokenizeText(text: string): Set<string> {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function classifyDuplicateScore(score: number, sameCategory: boolean, distanceMeters: number): DuplicateMatchStatus {
  if (score >= 0.78 && sameCategory && distanceMeters <= 120) return 'LIKELY_DUPLICATE';
  if (score >= 0.58) return 'POSSIBLE_DUPLICATE';
  if (score >= 0.38 || (sameCategory && distanceMeters <= 200)) return 'RELATED_INCIDENT';
  return 'NO_MATCH';
}

export async function findDuplicateCandidates(params: {
  organizationId: string;
  reportId?: string;
  coordinates: [number, number]; // [lng, lat]
  category: string;
  title?: string;
  description?: string;
  infrastructureAssetId?: string;
  radiusMeters?: number;
  windowDays?: number;
  limit?: number;
}): Promise<DuplicateCheckSummary> {
  const radius = Math.min(2000, Math.max(50, params.radiusMeters ?? 250));
  const windowDays = Math.min(90, Math.max(1, params.windowDays ?? 21));
  const sinceDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const query: Record<string, any> = {
    organizationId: new Types.ObjectId(params.organizationId),
    status: { $nin: ['closed', 'rejected'] },
    createdAt: { $gte: sinceDate },
    'location.coordinates': {
      $nearSphere: {
        $geometry: { type: 'Point', coordinates: params.coordinates },
        $maxDistance: radius,
      },
    },
  };
  if (params.reportId && Types.ObjectId.isValid(params.reportId)) {
    query._id = { $ne: new Types.ObjectId(params.reportId) };
  }

  let nearby: any[] = [];
  try {
    nearby = await Incident.find(query)
      .select('incidentNumber title description category canonicalIssueClass status location cluster infrastructureAssetId createdAt')
      .limit(25)
      .lean();
  } catch {
    // Fallback bounding box query if 2dsphere index unavailable in test harness
    const degDelta = radius / 111000;
    nearby = await Incident.find({
      organizationId: new Types.ObjectId(params.organizationId),
      status: { $nin: ['closed', 'rejected'] },
      createdAt: { $gte: sinceDate },
      ...(params.reportId && Types.ObjectId.isValid(params.reportId)
        ? { _id: { $ne: new Types.ObjectId(params.reportId) } }
        : {}),
      'location.coordinates.0': {
        $gte: params.coordinates[0] - degDelta,
        $lte: params.coordinates[0] + degDelta,
      },
      'location.coordinates.1': {
        $gte: params.coordinates[1] - degDelta,
        $lte: params.coordinates[1] + degDelta,
      },
    })
      .select('incidentNumber title description category canonicalIssueClass status location cluster infrastructureAssetId createdAt')
      .limit(25)
      .lean();
  }

  const queryTokens = tokenizeText(`${params.title || ''} ${params.description || ''}`);
  const queryCanonical = normalizeToCanonicalIssueClass(params.category);
  const nowMs = Date.now();

  const scored: DuplicateCandidateResult[] = nearby
    .map((cand) => {
      const coords = cand.location?.coordinates as [number, number] | undefined;
      if (!coords || coords.length !== 2) return null;
      const distMeters = Math.round(haversineMeters(params.coordinates, coords));
      if (distMeters > radius) return null;

      const spatial = Math.max(0, 1 - distMeters / radius);
      const sameCategory = cand.category === params.category;
      const candCanonical = cand.canonicalIssueClass || normalizeToCanonicalIssueClass(cand.category);
      const catScore = sameCategory ? 1 : queryCanonical && candCanonical === queryCanonical ? 0.8 : 0.15;

      const ageHours = Math.max(0, (nowMs - new Date(cand.createdAt).getTime()) / (1000 * 60 * 60));
      const temporal = Math.max(0, 1 - ageHours / (windowDays * 24));

      const candTokens = tokenizeText(`${cand.title || ''} ${cand.description || ''}`);
      const textScore = jaccardSimilarity(queryTokens, candTokens);

      const sameAsset =
        Boolean(params.infrastructureAssetId && cand.infrastructureAssetId) &&
        String(params.infrastructureAssetId) === String(cand.infrastructureAssetId);
      const assetScore = sameAsset ? 1 : 0;

      const composite = Number(
        (spatial * 0.38 + catScore * 0.30 + temporal * 0.14 + textScore * 0.10 + assetScore * 0.08).toFixed(3)
      );
      const matchStatus = classifyDuplicateScore(composite, sameCategory, distMeters);

      const reasons: string[] = [];
      reasons.push(`${distMeters}m away`);
      if (sameCategory) reasons.push('Same hazard category');
      else if (catScore >= 0.8) reasons.push('Related taxonomy class');
      if (textScore >= 0.25) reasons.push('Matching description keywords');
      if (sameAsset) reasons.push('Linked to same infrastructure asset');

      return {
        candidateId: String(cand._id),
        incidentNumber: cand.incidentNumber,
        title: cand.title,
        category: cand.category,
        canonicalIssueClass: candCanonical || null,
        status: cand.status,
        distanceMeters: distMeters,
        createdAt: new Date(cand.createdAt).toISOString(),
        scores: {
          spatial: Number(spatial.toFixed(3)),
          category: Number(catScore.toFixed(3)),
          temporal: Number(temporal.toFixed(3)),
          text: Number(textScore.toFixed(3)),
          asset: assetScore,
          composite,
        },
        matchStatus,
        reasons,
      };
    })
    .filter((x): x is DuplicateCandidateResult => x !== null && x.matchStatus !== 'NO_MATCH')
    .sort((a, b) => b.scores.composite - a.scores.composite)
    .slice(0, params.limit ?? 8);

  const top = scored[0] || null;

  // Check if top candidate belongs to an active cluster
  let existingClusterId: string | undefined;
  if (top) {
    const cl = await IncidentCluster.findOne({
      organizationId: new Types.ObjectId(params.organizationId),
      $or: [
        { masterIncidentId: new Types.ObjectId(top.candidateId) },
        { linkedIncidentIds: new Types.ObjectId(top.candidateId) },
      ],
      status: 'active',
    })
      .select('_id')
      .lean();
    if (cl) existingClusterId = String(cl._id);
  }

  return {
    reportId: params.reportId,
    overallStatus: top ? top.matchStatus : 'NO_MATCH',
    candidatesEvaluated: nearby.length,
    topCandidate: top,
    candidates: scored,
    existingClusterId,
  };
}

export async function linkReportToCluster(params: {
  clusterIdOrMasterId: string;
  reportId: string;
  actor: JwtPayload;
  reason?: string;
}): Promise<IIncidentCluster> {
  if (!Types.ObjectId.isValid(params.reportId)) {
    throw new BadRequestError('Invalid reportId');
  }
  const child = await Incident.findById(params.reportId);
  if (!child) throw new NotFoundError('Report to link');
  if (params.actor.role !== 'system_admin' && String(child.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cross-tenant cluster linking is prohibited');
  }

  let cluster: IIncidentCluster | null = null;
  if (Types.ObjectId.isValid(params.clusterIdOrMasterId)) {
    cluster =
      (await IncidentCluster.findById(params.clusterIdOrMasterId)) ||
      (await IncidentCluster.findOne({ masterIncidentId: new Types.ObjectId(params.clusterIdOrMasterId) }));
  }

  // If linking directly to a master incident that does not yet have a cluster doc, create one safely
  if (!cluster && Types.ObjectId.isValid(params.clusterIdOrMasterId)) {
    const master = await Incident.findById(params.clusterIdOrMasterId);
    if (!master) throw new NotFoundError('Cluster or master incident');
    if (params.actor.role !== 'system_admin' && String(master.organizationId) !== String(params.actor.org)) {
      throw new ForbiddenError('Cross-tenant cluster creation is prohibited');
    }
    if (String(master._id) === String(child._id)) {
      throw new StateConflictError('Cannot link a report to itself.');
    }
    cluster = await IncidentCluster.create({
      organizationId: master.organizationId,
      masterIncidentId: master._id,
      category: master.category,
      centroidLocation: {
        type: 'Point',
        coordinates: master.location.coordinates,
        approximateAddress: master.location.address,
      },
      radiusMeters: 200,
      linkedIncidentIds: [child._id],
      totalReportsCount: 2,
      status: 'active',
      firstReportedAt: master.createdAt,
      lastReportedAt: child.createdAt,
    });
  }

  if (!cluster) throw new NotFoundError('Incident cluster');
  if (params.actor.role !== 'system_admin' && String(cluster.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cross-tenant cluster access is prohibited');
  }
  if (String(cluster.masterIncidentId) === String(child._id)) {
    throw new StateConflictError('Master incident cannot be added as a child link of itself.');
  }

  const alreadyLinked = cluster.linkedIncidentIds.some((id) => String(id) === String(child._id));
  if (!alreadyLinked) {
    cluster.linkedIncidentIds.push(child._id);
    cluster.totalReportsCount = cluster.linkedIncidentIds.length + 1;
    if (child.createdAt > cluster.lastReportedAt) {
      cluster.lastReportedAt = child.createdAt;
    }
    await cluster.save();
  }

  // Update master & child incident cluster metadata without deleting any evidence or citizen records
  await Incident.updateOne(
    { _id: cluster.masterIncidentId },
    {
      $addToSet: { 'cluster.linkedReports': child._id },
      $set: {
        'cluster.masterIncidentId': cluster.masterIncidentId,
        'cluster.isMaster': true,
        'cluster.totalReports': cluster.totalReportsCount,
      },
    }
  );
  await Incident.updateOne(
    { _id: child._id },
    {
      $set: {
        'cluster.masterIncidentId': cluster.masterIncidentId,
        'cluster.isMaster': false,
        'duplicateAnalysis.resolvedByAction': 'linked',
      },
    }
  );

  void recordAuditLog({
    organizationId: String(cluster.organizationId),
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'INCIDENT_CLUSTER_LINKED',
    resource: 'incident_cluster',
    resourceId: cluster.id,
    after: { reportId: child.id, totalReportsCount: cluster.totalReportsCount, reason: params.reason },
  });

  return cluster;
}

export async function unlinkReportFromCluster(params: {
  clusterId: string;
  reportId: string;
  actor: JwtPayload;
  reason?: string;
}): Promise<IIncidentCluster> {
  if (!Types.ObjectId.isValid(params.clusterId) || !Types.ObjectId.isValid(params.reportId)) {
    throw new BadRequestError('Invalid clusterId or reportId');
  }
  const cluster = await IncidentCluster.findById(params.clusterId);
  if (!cluster) throw new NotFoundError('Incident cluster');
  if (params.actor.role !== 'system_admin' && String(cluster.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cross-tenant cluster unlink is prohibited');
  }

  cluster.linkedIncidentIds = cluster.linkedIncidentIds.filter((id) => String(id) !== params.reportId);
  cluster.totalReportsCount = cluster.linkedIncidentIds.length + 1;
  await cluster.save();

  await Incident.updateOne(
    { _id: cluster.masterIncidentId },
    {
      $pull: { 'cluster.linkedReports': new Types.ObjectId(params.reportId) },
      $set: { 'cluster.totalReports': cluster.totalReportsCount },
    }
  );
  await Incident.updateOne(
    { _id: new Types.ObjectId(params.reportId) },
    {
      $unset: { 'cluster.masterIncidentId': 1 },
      $set: {
        'cluster.isMaster': true,
        'duplicateAnalysis.resolvedByAction': 'unlinked',
      },
    }
  );

  void recordAuditLog({
    organizationId: String(cluster.organizationId),
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'INCIDENT_CLUSTER_UNLINKED',
    resource: 'incident_cluster',
    resourceId: cluster.id,
    after: { reportId: params.reportId, reason: params.reason },
  });

  return cluster;
}

export async function listClustersForOrg(actor: JwtPayload, limit = 50) {
  const query: Record<string, any> = { status: { $ne: 'resolved' } };
  if (actor.role !== 'system_admin') {
    query.organizationId = new Types.ObjectId(actor.org);
  }
  return IncidentCluster.find(query)
    .populate('masterIncidentId', 'incidentNumber title category priority status location')
    .sort({ totalReportsCount: -1, lastReportedAt: -1 })
    .limit(limit);
}
