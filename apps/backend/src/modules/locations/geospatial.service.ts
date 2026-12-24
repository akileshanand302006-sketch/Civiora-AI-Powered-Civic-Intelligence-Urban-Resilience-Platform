// ============================================================
// Civic Hotspot Detection, Spatial-Temporal Trends & Heatmap Service
// ============================================================

import { Types } from 'mongoose';
import type { HotspotClassification } from '@civicpulse/shared';
import { Incident } from '../incidents/incident.model.js';
import { HotspotSnapshot } from './hotspotSnapshot.model.js';
import { haversineMeters } from '../incidents/deduplication.service.js';

export interface HotspotSummary {
  hotspotId: string;
  hotspotKey: string;
  classification: HotspotClassification;
  centroid: {
    type: 'Point';
    coordinates: [number, number];
    approximateArea: string;
  };
  radiusMeters: number;
  totalIncidents: number;
  unresolvedIncidents: number;
  resolvedIncidents: number;
  criticalCount: number;
  slaBreachedCount: number;
  densityScore: number;
  dominantCategory: string;
  categoryCounts: Record<string, number>;
  firstIncidentAt: string;
  lastIncidentAt: string;
}

export function classifyHotspot(params: {
  totalIncidents: number;
  unresolvedIncidents: number;
  resolvedIncidents: number;
  recent7dCount: number;
  criticalCount: number;
  slaBreachedCount: number;
}): HotspotClassification {
  if (params.unresolvedIncidents === 0 && params.resolvedIncidents > 0) {
    return 'RESOLVED';
  }
  if (params.criticalCount >= 2 || params.slaBreachedCount >= 2 || params.unresolvedIncidents >= 6) {
    return 'CRITICAL';
  }
  if (params.resolvedIncidents > params.unresolvedIncidents && params.recent7dCount <= 1) {
    return 'STABILIZING';
  }
  if (params.recent7dCount >= 2 && params.recent7dCount >= Math.ceil(params.totalIncidents * 0.6)) {
    return 'EMERGING';
  }
  if (params.totalIncidents >= 3) {
    return 'RECURRING';
  }
  return 'ACTIVE';
}

function severityWeight(priority?: string, isEmergency?: boolean): number {
  if (isEmergency || priority === 'critical') return 1.0;
  if (priority === 'high') return 0.75;
  if (priority === 'medium') return 0.5;
  return 0.25;
}

export async function computeHotspots(params: {
  organizationId?: string;
  category?: string;
  windowDays?: number;
  radiusMeters?: number;
  minReports?: number;
  persist?: boolean;
}): Promise<HotspotSummary[]> {
  const windowDays = Math.min(180, Math.max(1, params.windowDays ?? 30));
  const radiusMeters = Math.min(2000, Math.max(100, params.radiusMeters ?? 350));
  const minReports = Math.max(2, params.minReports ?? 2);
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const recent7dCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const query: Record<string, any> = {
    createdAt: { $gte: since },
    status: { $ne: 'rejected' },
  };
  if (params.organizationId && Types.ObjectId.isValid(params.organizationId)) {
    query.organizationId = new Types.ObjectId(params.organizationId);
  }
  if (params.category && params.category !== 'all') {
    query.category = params.category;
  }

  const incidents = await Incident.find(query)
    .select('category priority isEmergency status location sla createdAt organizationId')
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();

  const valid = incidents.filter(
    (inc: any) =>
      Array.isArray(inc.location?.coordinates) &&
      inc.location.coordinates.length === 2 &&
      Number.isFinite(inc.location.coordinates[0]) &&
      Number.isFinite(inc.location.coordinates[1]) &&
      !(Math.abs(inc.location.coordinates[0]) < 1e-6 && Math.abs(inc.location.coordinates[1]) < 1e-6)
  );

  // Greedy connected spatial clustering within radiusMeters (DBSCAN-like density grouping)
  const visited = new Set<string>();
  const clusters: any[][] = [];

  for (const seed of valid) {
    const seedId = String(seed._id);
    if (visited.has(seedId)) continue;
    visited.add(seedId);

    const group = [seed];
    for (const candidate of valid) {
      const candId = String(candidate._id);
      if (visited.has(candId)) continue;
      const dist = haversineMeters(seed.location.coordinates, candidate.location.coordinates);
      if (dist <= radiusMeters) {
        visited.add(candId);
        group.push(candidate);
      }
    }
    if (group.length >= minReports) {
      clusters.push(group);
    }
  }

  const summaries: HotspotSummary[] = clusters.map((group) => {
    const lngAvg = group.reduce((s, x) => s + x.location.coordinates[0], 0) / group.length;
    const latAvg = group.reduce((s, x) => s + x.location.coordinates[1], 0) / group.length;

    const categoryCounts: Record<string, number> = {};
    let unresolved = 0;
    let resolved = 0;
    let critical = 0;
    let slaBreached = 0;
    let recent7d = 0;
    let sevSum = 0;
    let minDate = new Date(group[0].createdAt).getTime();
    let maxDate = minDate;

    for (const item of group) {
      categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
      const isClosed = item.status === 'resolved' || item.status === 'closed';
      if (isClosed) resolved++;
      else unresolved++;
      if (item.isEmergency || item.priority === 'critical') critical++;
      if (item.sla?.breached) slaBreached++;
      const t = new Date(item.createdAt).getTime();
      if (t >= recent7dCutoff) recent7d++;
      if (t < minDate) minDate = t;
      if (t > maxDate) maxDate = t;
      sevSum += severityWeight(item.priority, item.isEmergency);
    }

    const dominantCategory =
      Object.entries(categoryCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'other';

    const classification = classifyHotspot({
      totalIncidents: group.length,
      unresolvedIncidents: unresolved,
      resolvedIncidents: resolved,
      recent7dCount: recent7d,
      criticalCount: critical,
      slaBreachedCount: slaBreached,
    });

    const densityScore = Math.min(
      100,
      Math.round(group.length * 10 + (sevSum / Math.max(1, group.length)) * 30 + slaBreached * 8)
    );

    const hotspotKey = `HS_${latAvg.toFixed(3)}_${lngAvg.toFixed(3)}_${dominantCategory}`;
    const areaLabel = group[0]?.location?.address || `${latAvg.toFixed(4)}, ${lngAvg.toFixed(4)}`;

    return {
      hotspotId: hotspotKey,
      hotspotKey,
      classification,
      centroid: {
        type: 'Point',
        coordinates: [Number(lngAvg.toFixed(6)), Number(latAvg.toFixed(6))],
        approximateArea: areaLabel,
      },
      radiusMeters,
      totalIncidents: group.length,
      unresolvedIncidents: unresolved,
      resolvedIncidents: resolved,
      criticalCount: critical,
      slaBreachedCount: slaBreached,
      densityScore,
      dominantCategory,
      categoryCounts,
      firstIncidentAt: new Date(minDate).toISOString(),
      lastIncidentAt: new Date(maxDate).toISOString(),
    };
  });

  summaries.sort((a, b) => b.densityScore - a.densityScore);

  if (params.persist && params.organizationId && Types.ObjectId.isValid(params.organizationId) && summaries.length > 0) {
    const orgObjId = new Types.ObjectId(params.organizationId);
    await Promise.allSettled(
      summaries.map((hs, idx) =>
        HotspotSnapshot.findOneAndUpdate(
          { organizationId: orgObjId, hotspotKey: hs.hotspotKey },
          {
            $set: {
              classification: hs.classification,
              centroid: hs.centroid,
              radiusMeters: hs.radiusMeters,
              windowDays,
              totalIncidents: hs.totalIncidents,
              unresolvedIncidents: hs.unresolvedIncidents,
              resolvedIncidents: hs.resolvedIncidents,
              criticalCount: hs.criticalCount,
              slaBreachedCount: hs.slaBreachedCount,
              densityScore: hs.densityScore,
              dominantCategory: hs.dominantCategory,
              categoryCounts: hs.categoryCounts,
              incidentIds: clusters[idx]?.map((i) => i._id) || [],
              firstIncidentAt: new Date(hs.firstIncidentAt),
              lastIncidentAt: new Date(hs.lastIncidentAt),
              computedAt: new Date(),
            },
          },
          { upsert: true, new: true }
        )
      )
    );
  }

  return summaries;
}

export async function getSpatialHeatmap(params: {
  organizationId?: string;
  category?: string;
  windowDays?: number;
}) {
  const windowDays = Math.min(180, Math.max(1, params.windowDays ?? 30));
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const query: Record<string, any> = {
    createdAt: { $gte: since },
    status: { $ne: 'rejected' },
  };
  if (params.organizationId && Types.ObjectId.isValid(params.organizationId)) {
    query.organizationId = new Types.ObjectId(params.organizationId);
  }
  if (params.category && params.category !== 'all') query.category = params.category;

  const docs = await Incident.find(query)
    .select('location.publicCoordinates location.coordinates priority isEmergency category status')
    .limit(500)
    .lean();

  // Always prefer privacy-safe publicCoordinates when present
  return docs
    .map((d: any) => {
      const coords = d.location?.publicCoordinates?.length === 2
        ? d.location.publicCoordinates
        : d.location?.coordinates;
      if (!coords || coords.length !== 2) return null;
      const weight =
        (d.status === 'resolved' || d.status === 'closed' ? 0.35 : 1.0) *
        (d.isEmergency || d.priority === 'critical' ? 1.0 : d.priority === 'high' ? 0.78 : d.priority === 'medium' ? 0.55 : 0.3);
      return {
        lat: Number(coords[1].toFixed(4)),
        lng: Number(coords[0].toFixed(4)),
        weight: Number(weight.toFixed(2)),
        category: d.category,
      };
    })
    .filter(Boolean);
}

export async function getGeospatialTrends(params: {
  organizationId?: string;
  windowDays?: number;
}) {
  const windowDays = Math.min(90, Math.max(7, params.windowDays ?? 30));
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const match: Record<string, any> = {
    createdAt: { $gte: since },
    status: { $ne: 'rejected' },
  };
  if (params.organizationId && Types.ObjectId.isValid(params.organizationId)) {
    match.organizationId = new Types.ObjectId(params.organizationId);
  }

  const [dailyBuckets, categoryTotals] = await Promise.all([
    Incident.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          total: { $sum: 1 },
          resolved: {
            $sum: { $cond: [{ $in: ['$status', ['resolved', 'closed']] }, 1, 0] },
          },
          critical: {
            $sum: {
              $cond: [{ $or: ['$isEmergency', { $eq: ['$priority', 'critical'] }] }, 1, 0],
            },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Incident.aggregate([
      { $match: match },
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
  ]);

  return {
    windowDays,
    dailySeries: dailyBuckets.map((b: any) => ({
      date: b._id,
      total: b.total,
      resolved: b.resolved,
      critical: b.critical,
    })),
    categoryBreakdown: categoryTotals.map((c: any) => ({
      category: c._id,
      count: c.count,
    })),
  };
}
