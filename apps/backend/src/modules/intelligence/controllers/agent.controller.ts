// ============================================================
// Civiora Intelligence — HTTP & SSE Controller
// Thin controller delegating to modular intelligence services.
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { orchestrateAgentTurn } from '../services/orchestration.service.js';
import {
  buildVerifiedAgentContext,
  isVoiceConfigured,
  resolveActiveProviderMode,
} from '../services/context.service.js';
import { listPermittedTools } from '../services/tool-registry.service.js';
import {
  approveAndExecute,
  cancelApproval,
  createPendingApproval,
  listPendingApprovals,
} from '../services/approval.service.js';
import {
  createConversation,
  deleteConversation,
  deleteScopedMemory,
  exportConversationMarkdown,
  getConversationById,
  listScopedMemories,
  listUserConversations,
  saveScopedMemory,
} from '../services/memory.service.js';
import { IntelligenceStreamWriter } from '../services/streaming.service.js';
import { createVoiceSessionToken, getVoiceStatus } from '../services/voice.service.js';
import { getCanonicalActorRole } from '../services/permission.service.js';
import { AuditLog } from '../../security/auditLog.model.js';
import { BadRequestError } from '../../../utils/errors.js';

const chatBodySchema = z.object({
  conversationId: z.string().optional(),
  prompt: z.string().min(1).max(4000),
  appContext: z
    .object({
      currentRoute: z.string().max(200).optional(),
      currentPage: z.string().max(120).optional(),
      selectedIncidentId: z.string().max(64).optional(),
      selectedAssignmentId: z.string().max(64).optional(),
      activeFilters: z.record(z.unknown()).optional(),
      location: z
        .object({
          latitude: z.number().optional(),
          longitude: z.number().optional(),
          city: z.string().max(100).optional(),
          district: z.string().max(100).optional(),
          formattedAddress: z.string().max(250).optional(),
        })
        .optional(),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        name: z.string().max(160),
        mimeType: z.string().max(80),
        sizeBytes: z.number().int().nonnegative().optional(),
      }),
    )
    .max(5)
    .optional(),
});

export async function postChat(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues.map((i) => i.message).join('; '));
    }
    const result = await orchestrateAgentTurn({
      actor: req.user!,
      conversationId: parsed.data.conversationId,
      prompt: parsed.data.prompt,
      appContext: parsed.data.appContext,
      attachments: parsed.data.attachments,
    });
    res.json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postStream(req: Request, res: Response, next: NextFunction): Promise<void> {
  const parsed = chatBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new BadRequestError(parsed.error.issues.map((i) => i.message).join('; ')));
  }

  const stream = new IntelligenceStreamWriter(res);
  try {
    await orchestrateAgentTurn({
      actor: req.user!,
      conversationId: parsed.data.conversationId,
      prompt: parsed.data.prompt,
      appContext: parsed.data.appContext,
      attachments: parsed.data.attachments,
      stream,
    });
  } catch (err: any) {
    stream.send({ type: 'state', state: 'error', label: 'Request failed' });
    stream.send({ type: 'error', message: err?.message || 'Intelligence stream failed' });
  } finally {
    stream.end();
  }
}

export async function getConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await listUserConversations(req.user!, req.query.search as string | undefined);
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await createConversation(req.user!, req.body?.title);
    res.status(201).json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await getConversationById(req.user!, String(req.params.id));
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function removeConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await deleteConversation(req.user!, String(req.params.id));
    res.json({ success: true, data: { deleted: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function exportConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { filename, content } = await exportConversationMarkdown(req.user!, String(req.params.id));
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  } catch (err) {
    next(err);
  }
}

export async function getTools(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = listPermittedTools(req.user!);
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getContext(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await buildVerifiedAgentContext(req.user!, {
      currentRoute: req.query.route as string | undefined,
      currentPage: req.query.page as string | undefined,
      selectedIncidentId: req.query.incidentId as string | undefined,
    });
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const role = getCanonicalActorRole(req.user!);
    const match: Record<string, unknown> = {
      action: { $regex: /^AI_/ },
    };
    if (role !== 'system_admin' && Types.ObjectId.isValid(req.user!.org)) {
      match.organizationId = new Types.ObjectId(req.user!.org);
    }
    if (!['system_admin', 'tenant_admin', 'security_auditor'].includes(role)) {
      match.userId = new Types.ObjectId(req.user!.sub);
    }
    const items = await AuditLog.find(match).sort({ timestamp: -1 }).limit(30).lean();
    res.json({ success: true, data: items, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getPendingApprovalsList(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await listPendingApprovals(req.user!);
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postApprovalRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const schema = z.object({
      conversationId: z.string().optional(),
      toolName: z.string().min(2),
      args: z.record(z.unknown()).default({}),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError('toolName and args are required');

    const approval = await createPendingApproval({
      actor: req.user!,
      conversationId: parsed.data.conversationId || new Types.ObjectId().toString(),
      toolName: parsed.data.toolName,
      rawArgs: parsed.data.args,
    });
    res.status(201).json({ success: true, data: approval, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postApproveAction(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await approveAndExecute(req.user!, String(req.params.id));
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postCancelAction(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await cancelApproval(req.user!, String(req.params.id));
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getMemories(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await listScopedMemories(req.user!);
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function postMemory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await saveScopedMemory(req.user!, req.body || {});
    res.status(201).json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function removeMemory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await deleteScopedMemory(req.user!, String(req.params.id));
    res.json({ success: true, data: { deleted: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getVoiceCapability(_req: Request, res: Response): Promise<void> {
  res.json({ success: true, data: getVoiceStatus() });
}

export async function postVoiceToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await createVoiceSessionToken(req.user!, req.body?.conversationId);
    res.json({ success: true, data, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getIntelligenceHealth(_req: Request, res: Response): Promise<void> {
  res.json({
    success: true,
    data: {
      status: 'operational',
      orchestrator: 'langgraph',
      providerMode: resolveActiveProviderMode(),
      voiceLiveKitConfigured: isVoiceConfigured(),
      webSpeechFallback: true,
      timestamp: new Date().toISOString(),
    },
  });
}
