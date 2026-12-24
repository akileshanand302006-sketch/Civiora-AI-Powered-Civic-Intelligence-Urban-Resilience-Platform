// ============================================================
// Civiora Intelligence — Conversation Persistence & Scoped Memory
// Enforces userId + organizationId + departmentId boundaries
// and prevents sensitive fields from entering agent memory.
// ============================================================

import { Types } from 'mongoose';
import crypto from 'crypto';
import type {
  AgentConversationDetail,
  AgentConversationMessage,
  AgentConversationSummary,
} from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { AgentConversation } from '../models/agentConversation.model.js';
import { AgentMemory } from '../models/agentMemory.model.js';
import { NotFoundError, UnprocessableError } from '../../../utils/errors.js';
import { getCanonicalActorRole, sanitizeToolOutput } from './permission.service.js';

const SENSITIVE_MEMORY_PATTERN =
  /(password|secret|token|jwt|bearer|api[_\s-]?key|private[_\s-]?key|mongodb\+srv)/i;

export async function listUserConversations(
  actor: JwtPayload,
  search?: string,
): Promise<AgentConversationSummary[]> {
  const query: Record<string, unknown> = {
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    deletedAt: { $exists: false },
  };
  if (search && search.trim()) {
    const rx = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [{ title: rx }, { 'messages.content': rx }];
  }

  const docs = await AgentConversation.find(query)
    .sort({ lastActivityAt: -1 })
    .limit(40)
    .lean();

  return docs.map((d: any) => {
    const lastMsg = Array.isArray(d.messages) && d.messages.length > 0 ? d.messages[d.messages.length - 1] : null;
    return {
      id: String(d._id),
      title: d.title || 'Civiora Command Session',
      lastActivityAt: new Date(d.lastActivityAt || d.updatedAt).toISOString(),
      messageCount: Array.isArray(d.messages) ? d.messages.length : 0,
      lastPreview: lastMsg?.content ? String(lastMsg.content).slice(0, 120) : '',
      isArchived: Boolean(d.isArchived),
    };
  });
}

export async function createConversation(
  actor: JwtPayload,
  title?: string,
): Promise<AgentConversationDetail> {
  const doc = await AgentConversation.create({
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    departmentId: actor.departmentId && Types.ObjectId.isValid(actor.departmentId)
      ? new Types.ObjectId(actor.departmentId)
      : undefined,
    role: getCanonicalActorRole(actor),
    title: (title || 'New Operations Thread').trim().slice(0, 160),
    messages: [],
    lastActivityAt: new Date(),
  });

  return toDetail(doc);
}

export async function getConversationById(
  actor: JwtPayload,
  conversationId: string,
): Promise<AgentConversationDetail> {
  if (!Types.ObjectId.isValid(conversationId)) {
    throw new NotFoundError('Conversation', conversationId);
  }
  const doc = await AgentConversation.findOne({
    _id: new Types.ObjectId(conversationId),
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    deletedAt: { $exists: false },
  }).lean();

  if (!doc) throw new NotFoundError('Conversation', conversationId);
  return toDetail(doc);
}

export async function appendMessagesToConversation(
  actor: JwtPayload,
  conversationId: string,
  messages: AgentConversationMessage[],
  contextSnapshot?: Record<string, unknown>,
  suggestedTitle?: string,
): Promise<AgentConversationDetail> {
  const sanitized = messages.map((m) => ({
    ...m,
    createdAt: new Date(m.createdAt || Date.now()),
    toolSteps: m.toolSteps ? sanitizeToolOutput(m.toolSteps) : undefined,
    uiCards: m.uiCards ? sanitizeToolOutput(m.uiCards) : undefined,
    sources: m.sources ? sanitizeToolOutput(m.sources) : undefined,
  }));

  const existing = await AgentConversation.findOne({
    _id: new Types.ObjectId(conversationId),
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    deletedAt: { $exists: false },
  });

  if (!existing) throw new NotFoundError('Conversation', conversationId);

  existing.messages.push(...(sanitized as any));
  existing.lastActivityAt = new Date();
  if (contextSnapshot) existing.lastContext = contextSnapshot;
  if (
    suggestedTitle &&
    (existing.title === 'New Operations Thread' || existing.title === 'Civiora Command Session')
  ) {
    existing.title = suggestedTitle.trim().slice(0, 120);
  }

  await existing.save();
  return toDetail(existing);
}

export async function deleteConversation(actor: JwtPayload, conversationId: string): Promise<void> {
  if (!Types.ObjectId.isValid(conversationId)) {
    throw new NotFoundError('Conversation', conversationId);
  }
  const updated = await AgentConversation.findOneAndUpdate(
    {
      _id: new Types.ObjectId(conversationId),
      userId: new Types.ObjectId(actor.sub),
      organizationId: new Types.ObjectId(actor.org),
      deletedAt: { $exists: false },
    },
    { $set: { deletedAt: new Date() } },
    { new: true },
  );
  if (!updated) throw new NotFoundError('Conversation', conversationId);
}

export async function exportConversationMarkdown(actor: JwtPayload, conversationId: string) {
  const convo = await getConversationById(actor, conversationId);
  const lines = [
    `# ${convo.title}`,
    `- **Conversation ID**: ${convo.id}`,
    `- **Role**: ${convo.role}`,
    `- **Exported**: ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ];
  for (const m of convo.messages) {
    lines.push(`### ${m.role.toUpperCase()} (${m.createdAt})`);
    lines.push(m.content || '_No text content_');
    if (m.toolSteps?.length) {
      lines.push('');
      lines.push('**Tools Executed:**');
      for (const t of m.toolSteps) {
        lines.push(`- \`${t.toolName}\` (${t.status}): ${t.summary}`);
      }
    }
    lines.push('');
  }
  return {
    filename: `civiora-conversation-${convo.id.slice(-8)}.md`,
    content: lines.join('\n'),
  };
}

export async function listScopedMemories(actor: JwtPayload) {
  const orScopes: Array<Record<string, unknown>> = [
    { scope: 'user', userId: new Types.ObjectId(actor.sub) },
    { scope: 'tenant' },
  ];
  if (actor.departmentId && Types.ObjectId.isValid(actor.departmentId)) {
    orScopes.push({ scope: 'department', departmentId: new Types.ObjectId(actor.departmentId) });
  }

  return AgentMemory.find({
    organizationId: new Types.ObjectId(actor.org),
    $or: orScopes,
  })
    .sort({ updatedAt: -1 })
    .limit(30)
    .lean();
}

export async function saveScopedMemory(
  actor: JwtPayload,
  input: { key: string; summary: string; scope?: 'user' | 'department' | 'tenant'; tags?: string[] },
) {
  if (!input.key?.trim() || !input.summary?.trim()) {
    throw new UnprocessableError('Memory key and summary are required');
  }
  if (SENSITIVE_MEMORY_PATTERN.test(input.key) || SENSITIVE_MEMORY_PATTERN.test(input.summary)) {
    throw new UnprocessableError('Sensitive credentials or tokens cannot be stored in agent memory');
  }

  const role = getCanonicalActorRole(actor);
  let targetScope = input.scope || 'user';
  if (targetScope === 'tenant' && !['system_admin', 'tenant_admin'].includes(role)) {
    targetScope = 'user';
  }
  if (targetScope === 'department' && !['system_admin', 'tenant_admin', 'manager', 'officer'].includes(role)) {
    targetScope = 'user';
  }

  return AgentMemory.findOneAndUpdate(
    {
      userId: new Types.ObjectId(actor.sub),
      organizationId: new Types.ObjectId(actor.org),
      scope: targetScope,
      key: input.key.trim().slice(0, 100),
    },
    {
      $set: {
        summary: input.summary.trim().slice(0, 600),
        tags: Array.isArray(input.tags) ? input.tags.slice(0, 8) : [],
        departmentId:
          actor.departmentId && Types.ObjectId.isValid(actor.departmentId)
            ? new Types.ObjectId(actor.departmentId)
            : undefined,
      },
    },
    { upsert: true, new: true },
  );
}

export async function deleteScopedMemory(actor: JwtPayload, memoryId: string): Promise<void> {
  if (!Types.ObjectId.isValid(memoryId)) throw new NotFoundError('AgentMemory', memoryId);
  const removed = await AgentMemory.findOneAndDelete({
    _id: new Types.ObjectId(memoryId),
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
  });
  if (!removed) throw new NotFoundError('AgentMemory', memoryId);
}

export function newMessageId(): string {
  return `msg_${crypto.randomUUID().slice(0, 12)}`;
}

function toDetail(doc: any): AgentConversationDetail {
  return {
    id: String(doc._id),
    title: doc.title || 'Civiora Command Session',
    role: doc.role,
    organizationId: String(doc.organizationId),
    messages: (doc.messages || []).map((m: any) => ({
      id: String(m.id),
      role: m.role,
      content: m.content || '',
      createdAt: new Date(m.createdAt || Date.now()).toISOString(),
      toolSteps: m.toolSteps,
      uiCards: m.uiCards,
      sources: m.sources,
      attachments: m.attachments,
      state: m.state,
    })),
    createdAt: new Date(doc.createdAt || Date.now()).toISOString(),
    updatedAt: new Date(doc.updatedAt || Date.now()).toISOString(),
  };
}
