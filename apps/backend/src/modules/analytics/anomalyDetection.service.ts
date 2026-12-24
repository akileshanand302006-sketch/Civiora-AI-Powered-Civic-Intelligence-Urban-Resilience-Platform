// ============================================================
// Statistical Operational & Security Anomaly Detection Engine
// Separates OPERATIONAL anomalies (Manager/Tenant Admin) from SECURITY anomalies (Auditor/SysAdmin).
// Never auto-accuses citizens or employees; flags advisory signals for human review.
// ============================================================

import { Types } from 'mongoose';
import { Incident } from '../incidents/incident.model.js';
import { Assignment } from '../operations/assignment.model.js';
import { AuditLog } from '../security/auditLog.model.js';
import { AnomalyRecord, type AnomalyDomain, type IAnomalyRecord } from './anomaly.model.js';
import { recordAuditLog } from '../security/audit.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export function detectDailyVolumeZScoreAnomaly(dailyCounts: number[]): {
  isSpike: boolean;
  latestCount: number;
  baselineMean: number;
  zScore: number;
} {
  if (dailyCounts.length < 4) {
    return {
      isSpike: false,
      latestCount: dailyCounts[dailyCounts.length - 1] ?? 0,
      baselineMean: 0,
      zScore: 0,
    };
  }
  const latest = dailyCounts[dailyCounts.length - 1] ?? 0;
  const baseline = dailyCounts.slice(0, -1);
  const mean = baseline.reduce((s, v) => s + v, 0) / baseline.length;
  const variance = baseline.reduce((s, v) => s + (v - mean) ** 2, 0) / baseline.length;
  const std = Math.sqrt(variance);
  const zScore = std > 0.25 ? (latest - mean) / std : latest > mean * 2 + 2 ? 3.0 : 0;
  return {
    isSpike: zScore >= 2.0 && latest >= 5,
    latestCount: latest,
    baselineMean: Number(mean.toFixed(2)),
    zScore: Number(zScore.toFixed(2)),
  };
}

export async function runAnomalyScanAndFetch(params: {
  actor: JwtPayload;
  domain?: AnomalyDomain;
}) {
  const orgId = params.actor.org;
  const orgObjId = new Types.ObjectId(orgId);

  // Strict domain separation by role
  const canSeeOperational = ['manager', 'officer', 'tenant_admin', 'system_admin'].includes(params.actor.role);
  const canSeeSecurity = ['auditor', 'system_admin'].includes(params.actor.role);

  const allowedDomains: AnomalyDomain[] = [];
  if (canSeeOperational && (!params.domain || params.domain === 'OPERATIONAL')) allowedDomains.push('OPERATIONAL');
  if (canSeeSecurity && (!params.domain || params.domain === 'SECURITY')) allowedDomains.push('SECURITY');

  if (allowedDomains.length === 0) {
    throw new ForbiddenError('Insufficient permission to inspect requested anomaly domain.');
  }

  const since14d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  if (allowedDomains.includes('OPERATIONAL')) {
    const [dailyBuckets, repeatedAssignments] = await Promise.all([
      Incident.aggregate([
        { $match: { organizationId: orgObjId, createdAt: { $gte: since14d } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Assignment.find({ organizationId: orgObjId, reworkCount: { $gte: 2 } })
        .select('_id incidentId reworkCount')
        .limit(10)
        .lean(),
    ]);

    const spike = detectDailyVolumeZScoreAnomaly(dailyBuckets.map((b: any) => b.count));
    if (spike.isSpike) {
      await AnomalyRecord.findOneAndUpdate(
        {
          organizationId: orgObjId,
          domain: 'OPERATIONAL',
          anomalyType: 'SUDDEN_REPORT_VOLUME_SPIKE',
          reviewStatus: 'OPEN',
        },
        {
          $setOnInsert: {
            severity: spike.zScore >= 3 ? 'HIGH' : 'MEDIUM',
            confidence: 0.78,
            explanation: `Observed ${spike.latestCount} reports vs rolling baseline mean ${spike.baselineMean}/day (z=${spike.zScore}).`,
            recommendedReview: 'Inspect recent reports for coordinated event, weather burst, or duplicate submissions.',
            relatedRecordIds: [],
            requiresHumanReview: true,
            detectedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    if (repeatedAssignments.length > 0) {
      await AnomalyRecord.findOneAndUpdate(
        {
          organizationId: orgObjId,
          domain: 'OPERATIONAL',
          anomalyType: 'REPEATED_JOB_REWORK_PATTERN',
          reviewStatus: 'OPEN',
        },
        {
          $setOnInsert: {
            severity: 'MEDIUM',
            confidence: 0.74,
            explanation: `${repeatedAssignments.length} job assignment(s) experienced 2+ rework cycles.`,
            recommendedReview: 'Review completion criteria, site blockers, or equipment shortages with field supervisor.',
            relatedRecordIds: repeatedAssignments.map((a: any) => String(a._id)),
            requiresHumanReview: true,
            detectedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }
  }

  if (allowedDomains.includes('SECURITY')) {
    const failedAuthCount = await AuditLog.countDocuments({
      organizationId: orgObjId,
      action: { $in: ['LOGIN_FAILED', 'ACCOUNT_LOCKED', 'SESSION_REVOKED', 'UNAUTHORIZED_ACCESS_ATTEMPT'] },
      createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });

    if (failedAuthCount >= 10) {
      await AnomalyRecord.findOneAndUpdate(
        {
          organizationId: orgObjId,
          domain: 'SECURITY',
          anomalyType: 'ELEVATED_AUTH_FAILURE_RATE',
          reviewStatus: 'OPEN',
        },
        {
          $setOnInsert: {
            severity: failedAuthCount >= 30 ? 'CRITICAL' : 'HIGH',
            confidence: 0.85,
            explanation: `Recorded ${failedAuthCount} authentication/authorization security events in the past 24 hours.`,
            recommendedReview: 'Audit source IPs and verify affected accounts without assuming malicious intent prior to review.',
            relatedRecordIds: [],
            requiresHumanReview: true,
            detectedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }
  }

  return AnomalyRecord.find({
    organizationId: orgObjId,
    domain: { $in: allowedDomains },
  })
    .sort({ detectedAt: -1 })
    .limit(50);
}

export async function reviewAnomalyRecord(params: {
  anomalyId: string;
  actor: JwtPayload;
  reviewStatus: 'UNDER_REVIEW' | 'RESOLVED_BENIGN' | 'ESCALATED';
  reviewNotes: string;
}): Promise<IAnomalyRecord> {
  if (!Types.ObjectId.isValid(params.anomalyId)) throw new BadRequestError('Invalid anomaly ID');
  const record = await AnomalyRecord.findById(params.anomalyId);
  if (!record) throw new NotFoundError('Anomaly record');
  if (params.actor.role !== 'system_admin' && String(record.organizationId) !== String(params.actor.org)) {
    throw new ForbiddenError('Cross-tenant anomaly access denied');
  }
  if (record.domain === 'SECURITY' && !['auditor', 'system_admin'].includes(params.actor.role)) {
    throw new ForbiddenError('Security anomalies require Security Auditor or System Admin clearance.');
  }

  record.reviewStatus = params.reviewStatus;
  record.reviewNotes = params.reviewNotes;
  record.reviewedBy = new Types.ObjectId(params.actor.sub);
  record.reviewedAt = new Date();
  await record.save();

  void recordAuditLog({
    organizationId: String(record.organizationId),
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'ANOMALY_REVIEWED',
    resource: 'anomaly',
    resourceId: record.id,
    after: { reviewStatus: record.reviewStatus, domain: record.domain },
    reason: params.reviewNotes,
  });

  return record;
}
