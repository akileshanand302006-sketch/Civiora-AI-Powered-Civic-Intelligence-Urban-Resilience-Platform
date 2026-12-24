// ============================================================
// Civiora Intelligence — Human Approval & Safe Execution Gate
// Server-authoritative short-lived approval tickets bound to
// userId + organizationId + tool + resource. Prevents replay
// and browser-spoofed approval flags.
// ============================================================

import { z } from 'zod';
import crypto from 'crypto';
import { Types } from 'mongoose';
import type { AgentApprovalCardData } from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { AgentApproval } from '../models/agentApproval.model.js';
import {
  assertActorCanRunTool,
  getCanonicalActorRole,
  sanitizeToolOutput,
} from './permission.service.js';
import { executeToolSafely, getToolByName } from './tool-registry.service.js';
import { recordAuditLog } from '../../security/audit.service.js';
import { ForbiddenError, NotFoundError, StateConflictError, UnprocessableError } from '../../../utils/errors.js';

const APPROVAL_TTL_MS = 15 * 60 * 1000; // 15 minutes

export async function createPendingApproval(params: {
  actor: JwtPayload;
  conversationId: string;
  toolName: string;
  rawArgs: Record<string, unknown>;
}): Promise<AgentApprovalCardData> {
  const { actor, conversationId, toolName, rawArgs } = params;
  const tool = getToolByName(toolName);
  if (!tool) throw new NotFoundError('AgentTool', toolName);
  assertActorCanRunTool(actor, tool);

  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new UnprocessableError(
      `Invalid arguments for approval '${toolName}': ${parsed.error.issues.map((i: z.ZodIssue) => i.message).join('; ')}`,
    );
  }

  const descriptor = tool.describeApproval
    ? await tool.describeApproval({ actor, conversationId }, parsed.data)
    : {
        resourceType: tool.category,
        resourceId: String(parsed.data?.incidentId || parsed.data?.jobId || 'operation'),
        actionTitle: `Confirm ${tool.name}`,
        explanation: tool.description,
        currentState: 'Pending confirmation',
        proposedState: 'Executed',
        impactSummary: 'Modifies municipal records after confirmation.',
        recipients: [],
      };

  const approvalId = `APR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);

  const doc = await AgentApproval.create({
    approvalId,
    conversationId: Types.ObjectId.isValid(conversationId)
      ? new Types.ObjectId(conversationId)
      : new Types.ObjectId(),
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    departmentId: actor.departmentId && Types.ObjectId.isValid(actor.departmentId)
      ? new Types.ObjectId(actor.departmentId)
      : undefined,
    role: getCanonicalActorRole(actor),
    toolName,
    resourceType: descriptor.resourceType,
    resourceId: descriptor.resourceId,
    actionTitle: descriptor.actionTitle,
    explanation: descriptor.explanation,
    currentState: descriptor.currentState,
    proposedState: descriptor.proposedState,
    impactSummary: descriptor.impactSummary,
    recipients: descriptor.recipients || [],
    args: parsed.data,
    status: 'pending',
    expiresAt,
  });

  await recordAuditLog({
    organizationId: actor.org,
    userId: actor.sub,
    actorRole: getCanonicalActorRole(actor),
    action: 'AI_APPROVAL_REQUESTED',
    resource: 'agent_approval',
    resourceId: approvalId,
    after: { toolName, resourceType: descriptor.resourceType, resourceId: descriptor.resourceId },
  }).catch(() => undefined);

  return toApprovalCard(doc);
}

export async function listPendingApprovals(actor: JwtPayload): Promise<AgentApprovalCardData[]> {
  const now = new Date();
  const docs = await AgentApproval.find({
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    status: 'pending',
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  return docs.map(toApprovalCard);
}

export async function approveAndExecute(actor: JwtPayload, approvalId: string) {
  const existing = await AgentApproval.findOne({ approvalId });
  if (!existing) throw new NotFoundError('AgentApproval', approvalId);
  if (String(existing.userId) !== String(actor.sub) || String(existing.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cannot approve an action owned by another user or tenant');
  }
  if (existing.status !== 'pending') {
    throw new StateConflictError(`Approval '${approvalId}' is already '${existing.status}' and cannot be replayed`);
  }
  if (existing.expiresAt && existing.expiresAt < new Date()) {
    existing.status = 'expired';
    await existing.save();
    throw new StateConflictError(`Approval '${approvalId}' expired; please request a fresh confirmation`);
  }

  // Atomic optimistic lock to block duplicate/replay execution
  const claimed = await AgentApproval.findOneAndUpdate(
    { _id: existing._id, status: 'pending' },
    { $set: { status: 'approved', decidedAt: new Date() } },
    { new: true },
  );
  if (!claimed) {
    throw new StateConflictError('Approval was already processed concurrently');
  }

  const execRes = await executeToolSafely(claimed.toolName, claimed.args, {
    actor,
    conversationId: String(claimed.conversationId),
    approvedBypass: true,
  });

  if (!execRes.ok) {
    claimed.status = 'failed';
    claimed.error = execRes.error;
    await claimed.save();
    await recordAuditLog({
      organizationId: actor.org,
      userId: actor.sub,
      actorRole: getCanonicalActorRole(actor),
      action: 'AI_APPROVAL_EXECUTION_FAILED',
      resource: 'agent_approval',
      resourceId: approvalId,
      status: 'failure',
      reason: execRes.error,
    }).catch(() => undefined);
    throw new UnprocessableError(execRes.error);
  }

  claimed.status = 'executed';
  claimed.executedAt = new Date();
  claimed.result = sanitizeToolOutput(execRes.outcome.data);
  await claimed.save();

  await recordAuditLog({
    organizationId: actor.org,
    userId: actor.sub,
    actorRole: getCanonicalActorRole(actor),
    action: 'AI_APPROVAL_EXECUTED',
    resource: 'agent_approval',
    resourceId: approvalId,
    after: { toolName: claimed.toolName, resourceId: claimed.resourceId },
  }).catch(() => undefined);

  return {
    approval: toApprovalCard(claimed),
    outcome: execRes.outcome,
  };
}

export async function cancelApproval(actor: JwtPayload, approvalId: string) {
  const existing = await AgentApproval.findOne({ approvalId });
  if (!existing) throw new NotFoundError('AgentApproval', approvalId);
  if (String(existing.userId) !== String(actor.sub) || String(existing.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cannot cancel another user or tenant approval');
  }
  if (existing.status !== 'pending') {
    throw new StateConflictError(`Approval '${approvalId}' is already '${existing.status}'`);
  }
  existing.status = 'cancelled';
  existing.decidedAt = new Date();
  await existing.save();

  await recordAuditLog({
    organizationId: actor.org,
    userId: actor.sub,
    actorRole: getCanonicalActorRole(actor),
    action: 'AI_APPROVAL_CANCELLED',
    resource: 'agent_approval',
    resourceId: approvalId,
  }).catch(() => undefined);

  return toApprovalCard(existing);
}

function toApprovalCard(doc: any): AgentApprovalCardData {
  return {
    approvalId: doc.approvalId,
    toolName: doc.toolName,
    actionTitle: doc.actionTitle,
    explanation: doc.explanation,
    resourceType: doc.resourceType,
    resourceId: doc.resourceId,
    currentState: doc.currentState,
    proposedState: doc.proposedState,
    impactSummary: doc.impactSummary,
    recipients: doc.recipients || [],
    status: doc.status,
    expiresAt: new Date(doc.expiresAt).toISOString(),
    args: doc.args,
  };
}
