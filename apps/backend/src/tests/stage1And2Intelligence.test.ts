// ============================================================
// Civiora Stage 1 & Stage 2 Intelligence Verification Suite
// Tests canonical taxonomy, deduplication scoring, hotspot classification,
// infrastructure health passport math, CURI index + INSUFFICIENT_DATA guard,
// and RBAC enforcement across new endpoints.
// ============================================================

import { describe, it, expect, afterEach, vi } from 'vitest';
import http from 'http';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import {
  CANONICAL_CIVIC_ISSUE_CLASSES,
  classifyCURIBand,
  mapCanonicalClassToIncidentCategory,
  normalizeToCanonicalIssueClass,
} from '@civicpulse/shared';
import {
  classifyDuplicateScore,
  haversineMeters,
} from '../modules/incidents/deduplication.service.js';
import { classifyHotspot } from '../modules/locations/geospatial.service.js';
import { computeAssetPassportHealth } from '../modules/locations/infrastructure.service.js';
import { calculateWeightedCURIScore } from '../modules/analytics/resilience.service.js';
import type { ICURIDimension } from '../modules/analytics/resilienceSnapshot.model.js';
import app from '../app.js';
import { env } from '../config/env.js';
import { User } from '../modules/users/user.model.js';
import { Session } from '../modules/auth/session.model.js';

function signToken(role: string, orgId: string, subId: string) {
  return jwt.sign(
    {
      sub: subId,
      org: orgId,
      role,
      email: `${role}@civiora.gov.in`,
      sessionId: new Types.ObjectId().toString(),
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'civicpulse',
      audience: 'civicpulse-api',
      jwtid: new Types.ObjectId().toString(),
      expiresIn: '10m',
    },
  );
}

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Stage 1 & Stage 2 Shared Taxonomy & Scoring', () => {
  it('canonicalizes all 21 Stage 1 civic classes and maps legacy synonyms cleanly', () => {
    expect(CANONICAL_CIVIC_ISSUE_CLASSES).toHaveLength(21);
    expect(normalizeToCanonicalIssueClass('pothole')).toBe('POTHOLE');
    expect(normalizeToCanonicalIssueClass('road_crack')).toBe('ROAD_SURFACE_DAMAGE');
    expect(normalizeToCanonicalIssueClass('drainage_obstruction')).toBe('BLOCKED_DRAIN');
    expect(normalizeToCanonicalIssueClass('exposed_electrical_wire')).toBe('EXPOSED_ELECTRICAL_WIRE');
    expect(mapCanonicalClassToIncidentCategory('DAMAGED_TRANSFORMER')).toBe('transformer_hazard');
    expect(mapCanonicalClassToIncidentCategory('BLOCKED_DRAIN')).toBe('drainage_blockage');
  });

  it('classifies duplicate candidate scores deterministically', () => {
    expect(haversineMeters([77.0, 11.0], [77.0, 11.0])).toBe(0);
    expect(classifyDuplicateScore(0.86, true, 40)).toBe('LIKELY_DUPLICATE');
    expect(classifyDuplicateScore(0.66, false, 90)).toBe('POSSIBLE_DUPLICATE');
    expect(classifyDuplicateScore(0.45, true, 160)).toBe('RELATED_INCIDENT');
    expect(classifyDuplicateScore(0.20, false, 500)).toBe('NO_MATCH');
  });

  it('classifies civic hotspots accurately across lifecycle states', () => {
    expect(
      classifyHotspot({
        totalIncidents: 4,
        unresolvedIncidents: 0,
        resolvedIncidents: 4,
        recent7dCount: 0,
        criticalCount: 0,
        slaBreachedCount: 0,
      })
    ).toBe('RESOLVED');

    expect(
      classifyHotspot({
        totalIncidents: 5,
        unresolvedIncidents: 4,
        resolvedIncidents: 1,
        recent7dCount: 2,
        criticalCount: 2,
        slaBreachedCount: 1,
      })
    ).toBe('CRITICAL');

    expect(
      classifyHotspot({
        totalIncidents: 3,
        unresolvedIncidents: 3,
        resolvedIncidents: 0,
        recent7dCount: 3,
        criticalCount: 0,
        slaBreachedCount: 0,
      })
    ).toBe('EMERGING');

    expect(
      classifyHotspot({
        totalIncidents: 5,
        unresolvedIncidents: 1,
        resolvedIncidents: 4,
        recent7dCount: 0,
        criticalCount: 0,
        slaBreachedCount: 0,
      })
    ).toBe('STABILIZING');
  });

  it('computes infrastructure passport health score and risk tier accurately', () => {
    const healthy = computeAssetPassportHealth({
      baseCondition: 92,
      unresolvedIncidentCount: 0,
      totalIncidentCount: 0,
      daysSinceInspection: 15,
      repairsCount: 0,
    });
    expect(healthy.healthScore).toBe(92);
    expect(healthy.riskLevel).toBe('LOW');
    expect(healthy.status).toBe('operational');

    const degraded = computeAssetPassportHealth({
      baseCondition: 68,
      unresolvedIncidentCount: 3,
      totalIncidentCount: 5,
      daysSinceInspection: 250,
      repairsCount: 7,
    });
    expect(degraded.healthScore).toBeLessThan(40);
    expect(['HIGH', 'CRITICAL']).toContain(degraded.riskLevel);
    expect(degraded.status).toBe('critical_maintenance');
  });

  it('enforces CURI INSUFFICIENT_DATA guard when real signals are absent and aggregates weighted scores otherwise', () => {
    const emptyDims: ICURIDimension[] = [
      { key: 'infrastructureCondition', label: 'Infrastructure', weight: 0.25, score: null, dataPoints: 0, available: false, explanation: '' },
      { key: 'civicIssueResolution', label: 'Resolution', weight: 0.25, score: null, dataPoints: 0, available: false, explanation: '' },
      { key: 'recurringIncidentRisk', label: 'Recurring', weight: 0.2, score: null, dataPoints: 0, available: false, explanation: '' },
      { key: 'environmentalResilience', label: 'Environment', weight: 0.15, score: null, dataPoints: 0, available: false, explanation: '' },
      { key: 'maintenanceReadiness', label: 'Readiness', weight: 0.15, score: null, dataPoints: 0, available: false, explanation: '' },
    ];
    const insufficient = calculateWeightedCURIScore(emptyDims);
    expect(insufficient.overallScore).toBeNull();
    expect(insufficient.band).toBe('INSUFFICIENT_DATA');
    expect(insufficient.missingSignals).toHaveLength(5);

    const partialDims: ICURIDimension[] = [
      { key: 'infrastructureCondition', label: 'Infrastructure', weight: 0.25, score: null, dataPoints: 0, available: false, explanation: '' },
      { key: 'civicIssueResolution', label: 'Resolution', weight: 0.25, score: 80, dataPoints: 10, available: true, explanation: '' },
      { key: 'recurringIncidentRisk', label: 'Recurring', weight: 0.2, score: 70, dataPoints: 10, available: true, explanation: '' },
      { key: 'environmentalResilience', label: 'Environment', weight: 0.15, score: 60, dataPoints: 10, available: true, explanation: '' },
      { key: 'maintenanceReadiness', label: 'Readiness', weight: 0.15, score: null, dataPoints: 0, available: false, explanation: '' },
    ];
    const computed = calculateWeightedCURIScore(partialDims);
    // Weighted average over (0.25*80 + 0.20*70 + 0.15*60) / 0.60 = 43 / 0.6 = 71.7
    expect(computed.overallScore).toBe(71.7);
    expect(computed.band).toBe('RESILIENT');
    expect(computed.partialData).toBe(true);
    expect(classifyCURIBand(null)).toBe('INSUFFICIENT_DATA');
  });
});

describe('Stage 1 & Stage 2 Express Endpoint Security & RBAC', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires authentication for protected Stage 1 & Stage 2 operations routes', async () => {
    await withServer(async (baseUrl) => {
      const [r1, r2, r3, r4] = await Promise.all([
        fetch(`${baseUrl}/api/infrastructure/assets`),
        fetch(`${baseUrl}/api/v1/locations/workers/live`),
        fetch(`${baseUrl}/api/analytics/resilience-index`),
        fetch(`${baseUrl}/api/dispatch/workload-summary`),
      ]);
      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(401);
      expect(r4.status).toBe(401);
    });
  });

  it('blocks citizens from accessing live field worker tracking and dispatch workload routes', async () => {
    const orgId = new Types.ObjectId().toString();
    const subId = new Types.ObjectId().toString();
    vi.spyOn(Session, 'findById').mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ isRevoked: false }),
      }),
    } as any);
    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: subId,
          role: 'citizen',
          organizationId: orgId,
          isActive: true,
          accountStatus: 'active',
        }),
      }),
    } as any);

    const token = signToken('citizen', orgId, subId);
    await withServer(async (baseUrl) => {
      const [liveRes, dispatchRes] = await Promise.all([
        fetch(`${baseUrl}/api/v1/locations/workers/live`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${baseUrl}/api/dispatch/workload-summary`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      expect(liveRes.status).toBe(403);
      expect(dispatchRes.status).toBe(403);
    });
  });
});
