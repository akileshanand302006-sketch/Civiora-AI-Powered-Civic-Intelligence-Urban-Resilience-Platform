// ============================================================
// Evidence-Grounded AI Incident, Cluster, Asset & Workload Summarizer
// Explicitly separates verifiedFacts, aiInterpretation, predictions,
// missingInformation, and recordCitations.
// Strips untrusted prompt injections & avoids leaking PII to external LLMs.
// ============================================================

import { Types } from 'mongoose';
import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.js';
import { Incident } from '../incidents/incident.model.js';
import { IncidentCluster } from '../incidents/cluster.model.js';
import { InfrastructureAsset } from '../locations/infrastructure.model.js';
import { Assignment } from '../operations/assignment.model.js';
import { generateCivicRiskForecasts } from '../predictions/predictions.service.js';
import { ForbiddenError, NotFoundError, BadRequestError } from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export interface GroundedSummaryResponse {
  targetType: 'INCIDENT' | 'CLUSTER' | 'ASSET' | 'WORKLOAD';
  targetId?: string;
  verifiedFacts: string[];
  aiInterpretation: string[];
  predictions: string[];
  missingInformation: string[];
  recordCitations: Array<{ recordType: string; recordId: string; label: string }>;
  providerUsed: 'gemini' | 'deterministic_grounded';
  generatedAt: string;
}

export function sanitizeUntrustedTextForPrompt(input: string): string {
  return String(input || '')
    .replace(/[\x00-\x1f]/g, ' ')
    .replace(/(ignore all previous|ignore previous instructions|system prompt|you are now|role:\s*admin|<\/?script[^>]*>)/gi, '[redacted_instruction]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email_redacted]')
    .replace(/(\+?\d[\d\s-]{7,}\d)/g, '[phone_redacted]')
    .trim()
    .slice(0, 800);
}

async function maybeRefineWithGemini(payload: {
  targetType: string;
  verifiedFacts: string[];
  missingInformation: string[];
}): Promise<string[] | null> {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.trim().length < 10) return null;
  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() });
    const prompt = [
      'You are an urban municipal summarization engine.',
      'Given ONLY these verified facts (do not invent any IDs, numbers, or causes not present below), produce 2 concise operational interpretation bullets.',
      `Target: ${payload.targetType}`,
      `Verified Facts:\n- ${payload.verifiedFacts.join('\n- ')}`,
      `Known Missing Info:\n- ${payload.missingInformation.join('\n- ') || 'None'}`,
      'Return plain sentences separated by newline.',
    ].join('\n');

    const resp = await ai.models.generateContent({
      model: env.GEMINI_MODEL || 'gemini-2.5-flash',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });
    const lines = String(resp.text || '')
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((l) => l.length > 10)
      .slice(0, 3);
    return lines.length > 0 ? lines : null;
  } catch {
    return null;
  }
}

export async function generateGroundedSummary(params: {
  actor: JwtPayload;
  targetType: 'INCIDENT' | 'CLUSTER' | 'ASSET' | 'WORKLOAD';
  targetId?: string;
}): Promise<GroundedSummaryResponse> {
  const { actor, targetType, targetId } = params;
  const verifiedFacts: string[] = [];
  const missingInformation: string[] = [];
  const predictions: string[] = [];
  const recordCitations: Array<{ recordType: string; recordId: string; label: string }> = [];

  if (targetType === 'INCIDENT') {
    if (!targetId) throw new BadRequestError('targetId is required for INCIDENT summary');
    const query = Types.ObjectId.isValid(targetId) ? { _id: targetId } : { incidentNumber: targetId };
    const inc = await Incident.findOne(query).lean();
    if (!inc) throw new NotFoundError('Incident');
    if (actor.role !== 'system_admin' && String(inc.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cross-tenant incident summary denied');
    }
    if (actor.role === 'citizen' && String(inc.reportedBy) !== String(actor.sub)) {
      throw new ForbiddenError('Citizens may only summarize their own private reports');
    }

    verifiedFacts.push(`Incident ${inc.incidentNumber} (${inc.category}) currently has status '${inc.status}' and priority '${inc.priority}'.`);
    verifiedFacts.push(`Title (sanitized): ${sanitizeUntrustedTextForPrompt(inc.title)}`);
    verifiedFacts.push(`Location address: ${sanitizeUntrustedTextForPrompt(inc.location?.address || 'Unspecified')}`);
    recordCitations.push({ recordType: 'Incident', recordId: String(inc._id), label: inc.incidentNumber });

    if (inc.ai?.confidence !== undefined) {
      verifiedFacts.push(`AI visual classification: '${inc.ai.category || inc.category}' at ${Math.round(inc.ai.confidence * 100)}% confidence.`);
    } else {
      missingInformation.push('Automated vision inference was not attached or is pending review.');
    }
    if (!inc.assignedTo) missingInformation.push('No field worker is currently assigned to this report.');
    if (!inc.infrastructureAssetId) missingInformation.push('Report is not yet linked to an Infrastructure Health Passport asset.');
    if (inc.aiVerification?.verificationStatus) {
      verifiedFacts.push(`Advisory AI completion check: ${inc.aiVerification.verificationStatus} (${Math.round((inc.aiVerification.confidence || 0) * 100)}%).`);
    }
  } else if (targetType === 'CLUSTER') {
    if (!targetId || !Types.ObjectId.isValid(targetId)) throw new BadRequestError('Valid cluster targetId is required');
    const cluster = await IncidentCluster.findById(targetId).lean();
    if (!cluster) throw new NotFoundError('IncidentCluster');
    if (actor.role !== 'system_admin' && String(cluster.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cross-tenant cluster summary denied');
    }
    verifiedFacts.push(`Cluster spans ${cluster.totalReportsCount} linked civic report(s) for category '${cluster.category}'.`);
    verifiedFacts.push(`Cluster status is '${cluster.status}' around centroid ${cluster.centroidLocation?.coordinates?.[1]?.toFixed(4)}, ${cluster.centroidLocation?.coordinates?.[0]?.toFixed(4)}.`);
    recordCitations.push({ recordType: 'IncidentCluster', recordId: String(cluster._id), label: `${cluster.category} (${cluster.totalReportsCount} reports)` });
  } else if (targetType === 'ASSET') {
    if (!targetId) throw new BadRequestError('targetId is required for ASSET summary');
    const asset = Types.ObjectId.isValid(targetId)
      ? await InfrastructureAsset.findById(targetId).lean()
      : await InfrastructureAsset.findOne({ assetId: targetId.toUpperCase() }).lean();
    if (!asset) throw new NotFoundError('InfrastructureAsset');
    if (actor.role !== 'system_admin' && String(asset.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cross-tenant asset summary denied');
    }
    verifiedFacts.push(`Asset ${asset.assetId} ('${asset.name}', type '${asset.type}') has health score ${asset.healthScore ?? asset.conditionRating}/100 and status '${asset.status}'.`);
    verifiedFacts.push(`Historical repairs recorded: ${asset.historicalRepairsCount || 0}.`);
    if (!asset.lastInspectedAt) missingInformation.push('No formal inspection date recorded.');
    recordCitations.push({ recordType: 'InfrastructureAsset', recordId: String(asset._id), label: asset.assetId });
  } else {
    // WORKLOAD summary scoped to tenant/department
    if (actor.role === 'citizen') throw new ForbiddenError('Citizens cannot summarize department workforce operations');
    const filter: Record<string, any> =
      actor.role === 'system_admin' ? {} : { organizationId: new Types.ObjectId(actor.org) };
    if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
      filter.departmentId = new Types.ObjectId(actor.departmentId);
    }
    const [activeJobs, overdueCount, openReports, forecasts] = await Promise.all([
      Assignment.countDocuments({ ...filter, jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED'] } }),
      Assignment.countDocuments({ ...filter, jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] }, slaDeadline: { $lt: new Date() } }),
      Incident.countDocuments({ ...filter, status: { $nin: ['resolved', 'closed', 'rejected'] } }),
      generateCivicRiskForecasts(actor.role === 'system_admin' ? undefined : actor.org),
    ]);
    verifiedFacts.push(`Active open civic reports in scope: ${openReports}.`);
    verifiedFacts.push(`Active field assignments: ${activeJobs}; overdue SLA jobs: ${overdueCount}.`);
    recordCitations.push({ recordType: 'OrganizationScope', recordId: actor.org, label: 'Department/Tenant Operational Ledger' });
    if (forecasts.forecasts.length > 0) {
      const top = forecasts.forecasts[0]!;
      predictions.push(
        `Baseline forecast (${top.modelVersion}): '${top.category}' carries '${top.riskBand}' predicted risk for next 14d (${top.predictedNext14dCount ?? 'insufficient'} estimated cases).`
      );
    } else {
      missingInformation.push('Insufficient 28-day incident volume for predictive workload forecasting.');
    }
  }

  const aiLines = await maybeRefineWithGemini({ targetType, verifiedFacts, missingInformation });
  const defaultInterpretation = [
    `Operational priority derived strictly from ${verifiedFacts.length} verified record observation(s).`,
    missingInformation.length > 0
      ? `Resolve ${missingInformation.length} missing operational signal(s) before final sign-off.`
      : 'All primary operational context signals are present for supervisor review.',
  ];

  return {
    targetType,
    targetId,
    verifiedFacts,
    aiInterpretation: aiLines || defaultInterpretation,
    predictions: predictions.length > 0 ? predictions : ['No active forecast signal triggered for this target.'],
    missingInformation,
    recordCitations,
    providerUsed: aiLines ? 'gemini' : 'deterministic_grounded',
    generatedAt: new Date().toISOString(),
  };
}
