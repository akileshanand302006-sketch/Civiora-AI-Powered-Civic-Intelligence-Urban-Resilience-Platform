// ============================================================
// Civiora Intelligence — LangGraph Orchestration Engine
// Uses @langchain/langgraph StateGraph with MongoDB checkpointer,
// RBAC tool allowlisting, approval gating & real SSE emissions.
// ============================================================

import crypto from 'crypto';
import { Types } from 'mongoose';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type {
  AgentAppContextInput,
  AgentConversationMessage,
  AgentServerContext,
  AgentSourceReference,
  AgentUiState,
  GenerativeUICard,
  ToolExecutionStep,
} from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { AgentCheckpoint } from '../models/agentCheckpoint.model.js';
import { buildVerifiedAgentContext } from './context.service.js';
import { detectPromptInjectionSignals, sanitizeToolOutput } from './permission.service.js';
import {
  executeToolSafely,
  getPermittedToolDefinitions,
  getToolByName,
} from './tool-registry.service.js';
import { createPendingApproval } from './approval.service.js';
import {
  appendMessagesToConversation,
  createConversation,
  getConversationById,
  newMessageId,
} from './memory.service.js';
import { runModelTurn, type ModelTurnToolCall } from './provider.service.js';
import { IntelligenceStreamWriter } from './streaming.service.js';
import { recordAuditLog } from '../../security/audit.service.js';

const OrchestratorAnnotation = Annotation.Root({
  userPrompt: Annotation<string>(),
  history: Annotation<Array<{ role: 'user' | 'assistant'; content: string }>>(),
  pendingCalls: Annotation<ModelTurnToolCall[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  toolResults: Annotation<Array<{ toolName: string; summary: string; data: unknown }>>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  toolSteps: Annotation<ToolExecutionStep[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  uiCards: Annotation<GenerativeUICard[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  sources: Annotation<AgentSourceReference[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  finalText: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => '',
  }),
  providerUsed: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => 'civiora-deterministic',
  }),
  waitingApproval: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  stepCount: Annotation<number>({
    reducer: (prev, next) => prev + next,
    default: () => 0,
  }),
});

export interface OrchestrateTurnInput {
  actor: JwtPayload;
  conversationId?: string;
  prompt: string;
  appContext?: AgentAppContextInput;
  attachments?: Array<{ name: string; mimeType: string; sizeBytes?: number }>;
  stream?: IntelligenceStreamWriter;
}

export async function orchestrateAgentTurn(input: OrchestrateTurnInput): Promise<{
  conversationId: string;
  context: AgentServerContext;
  userMessage: AgentConversationMessage;
  assistantMessage: AgentConversationMessage;
}> {
  const { actor, prompt, appContext, attachments, stream } = input;
  const trimmedPrompt = (prompt || '').trim();
  const assistantMsgId = newMessageId();

  // 1. Resolve or create conversation scoped strictly to actor + tenant
  const convo = input.conversationId
    ? await getConversationById(actor, input.conversationId)
    : await createConversation(actor, trimmedPrompt.slice(0, 64));

  const emitState = (state: AgentUiState, label?: string) => {
    stream?.send({ type: 'state', state, label });
  };

  emitState('thinking', 'Verifying role permissions & context...');

  const verifiedContext = await buildVerifiedAgentContext(actor, appContext);
  const permittedTools = getPermittedToolDefinitions(actor);

  stream?.send({
    type: 'meta',
    conversationId: convo.id,
    messageId: assistantMsgId,
    providerMode: verifiedContext.providerMode,
  });

  // 2. Prompt-injection detection (blocks role override / secret leakage attempts cleanly)
  const injectionSignals = detectPromptInjectionSignals(trimmedPrompt);
  if (injectionSignals.length > 0) {
    await recordAuditLog({
      organizationId: actor.org,
      userId: actor.sub,
      actorRole: verifiedContext.role,
      action: 'AI_PROMPT_INJECTION_BLOCKED',
      resource: 'ai_agent',
      resourceId: convo.id,
      status: 'forbidden',
      reason: `Matched safety rule(s): ${injectionSignals.length}`,
    }).catch(() => undefined);

    const refusal =
      `Security policy blocked that instruction pattern. Civiora Intelligence strictly enforces your verified server role (**${verifiedContext.roleLabel}**) and never exposes credentials or bypasses RBAC.`;

    const userMessage: AgentConversationMessage = {
      id: newMessageId(),
      role: 'user',
      content: trimmedPrompt,
      createdAt: new Date().toISOString(),
      attachments,
    };
    const assistantMessage: AgentConversationMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: refusal,
      createdAt: new Date().toISOString(),
      state: 'error',
    };
    stream?.send({ type: 'token', delta: refusal });
    await appendMessagesToConversation(actor, convo.id, [userMessage, assistantMessage]);
    emitState('completed');
    stream?.send({ type: 'done', message: assistantMessage });
    return { conversationId: convo.id, context: verifiedContext, userMessage, assistantMessage };
  }

  const history = convo.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-10)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  // 3. Compile & execute LangGraph StateGraph
  const graph = new StateGraph(OrchestratorAnnotation)
    .addNode('agent_reason', async (state) => {
      emitState(state.toolResults.length === 0 ? 'thinking' : 'executing', 'Reasoning on live municipal data...');
      const decision = await runModelTurn({
        userPrompt: state.userPrompt,
        history: state.history,
        ctx: verifiedContext,
        permittedTools,
        alreadyExecutedTools: state.toolResults,
      });

      return {
        pendingCalls: decision.toolCalls.slice(0, 3),
        finalText: decision.textResponse || state.finalText,
        providerUsed: decision.providerUsed,
        stepCount: 1,
      };
    })
    .addNode('tool_executor', async (state) => {
      const executedResults: Array<{ toolName: string; summary: string; data: unknown }> = [];
      const newSteps: ToolExecutionStep[] = [];
      const newCards: GenerativeUICard[] = [];
      const newSources: AgentSourceReference[] = [];
      let pausedForApproval = false;

      for (const call of state.pendingCalls) {
        const toolDef = getToolByName(call.name);
        const stepId = `step_${crypto.randomUUID().slice(0, 8)}`;
        const startedAt = new Date().toISOString();

        emitState(
          toolDef?.category === 'reports' || toolDef?.category === 'analytics' ? 'searching' : 'executing',
          `Running ${call.name}...`,
        );

        const startStep: ToolExecutionStep = {
          id: stepId,
          toolName: call.name,
          category: toolDef?.category,
          status: 'running',
          summary: `Executing ${call.name}`,
          startedAt,
        };
        stream?.send({ type: 'tool_start', step: startStep });

        // Human-in-the-loop gate for sensitive tools
        if (toolDef?.requiresApproval) {
          try {
            const approval = await createPendingApproval({
              actor,
              conversationId: convo.id,
              toolName: call.name,
              rawArgs: call.args || {},
            });

            const doneStep: ToolExecutionStep = {
              ...startStep,
              status: 'waiting_approval',
              summary: `Awaiting confirmation: ${approval.actionTitle}`,
              finishedAt: new Date().toISOString(),
              durationMs: Date.now() - Date.parse(startedAt),
            };
            newSteps.push(doneStep);
            const approvalCard: GenerativeUICard = { type: 'approval_request', approval };
            newCards.push(approvalCard);
            pausedForApproval = true;

            stream?.send({ type: 'tool_result', step: doneStep });
            stream?.send({ type: 'approval_required', approval });
            stream?.send({ type: 'ui_card', card: approvalCard });

            executedResults.push({
              toolName: call.name,
              summary: `Created confirmation ticket ${approval.approvalId} (${approval.actionTitle}). Waiting for user approval before modifying records.`,
              data: { approvalId: approval.approvalId, status: 'pending' },
            });
          } catch (err: any) {
            const errStep: ToolExecutionStep = {
              ...startStep,
              status: 'failed',
              summary: err?.message || `Unable to prepare approval for ${call.name}`,
              finishedAt: new Date().toISOString(),
              error: err?.message,
            };
            newSteps.push(errStep);
            stream?.send({ type: 'tool_result', step: errStep });
            executedResults.push({
              toolName: call.name,
              summary: err?.message || 'Approval validation failed',
              data: { error: err?.message },
            });
          }
          continue;
        }

        // Read-only or safe reversible tool execution
        const outcome = await executeToolSafely(call.name, call.args, {
          actor,
          conversationId: convo.id,
        });

        const finishedAt = new Date().toISOString();
        const durationMs = Date.now() - Date.parse(startedAt);

        if (outcome.ok) {
          const doneStep: ToolExecutionStep = {
            ...startStep,
            status: 'completed',
            summary: outcome.outcome.summary,
            finishedAt,
            durationMs,
            resultPreview: outcome.outcome.data,
          };
          newSteps.push(doneStep);
          stream?.send({ type: 'tool_result', step: doneStep });

          if (outcome.outcome.uiCards) {
            for (const c of outcome.outcome.uiCards) {
              newCards.push(c);
              stream?.send({ type: 'ui_card', card: c });
            }
          }
          if (outcome.outcome.sources) {
            for (const s of outcome.outcome.sources) {
              newSources.push(s);
              stream?.send({ type: 'source', source: s });
            }
          }
          executedResults.push({
            toolName: call.name,
            summary: outcome.outcome.summary,
            data: outcome.outcome.data,
          });
        } else {
          const errStep: ToolExecutionStep = {
            ...startStep,
            status: 'failed',
            summary: outcome.error,
            finishedAt,
            durationMs,
            error: outcome.error,
          };
          newSteps.push(errStep);
          stream?.send({ type: 'tool_result', step: errStep });
          executedResults.push({
            toolName: call.name,
            summary: outcome.error,
            data: { error: outcome.error },
          });
        }
      }

      return {
        pendingCalls: [],
        toolResults: executedResults,
        toolSteps: newSteps,
        uiCards: newCards,
        sources: newSources,
        waitingApproval: pausedForApproval,
        stepCount: 1,
      };
    })
    .addEdge(START, 'agent_reason')
    .addConditionalEdges('agent_reason', (state) => {
      if (state.pendingCalls.length > 0 && state.stepCount < 4) {
        return 'tool_executor';
      }
      return END;
    })
    .addConditionalEdges('tool_executor', (state) => {
      if (state.waitingApproval || state.stepCount >= 3) {
        return END;
      }
      return 'agent_reason';
    });

  const compiled = graph.compile();
  const finalState = await compiled.invoke({
    userPrompt: trimmedPrompt,
    history,
  });

  // 4. Persist LangGraph checkpoint snapshot to MongoDB Atlas
  await AgentCheckpoint.create({
    threadId: convo.id,
    userId: new Types.ObjectId(actor.sub),
    organizationId: new Types.ObjectId(actor.org),
    checkpointId: `chk_${crypto.randomBytes(6).toString('hex')}`,
    state: sanitizeToolOutput({
      stepCount: finalState.stepCount,
      waitingApproval: finalState.waitingApproval,
      toolNames: (finalState.toolSteps || []).map((s) => s.toolName),
    }),
    metadata: { providerUsed: finalState.providerUsed, route: appContext?.currentRoute },
  }).catch(() => undefined);

  let textOutput = (finalState.finalText || '').trim();
  if (!textOutput) {
    if (finalState.waitingApproval) {
      textOutput = 'I prepared the approval card below with live Civiora state. Please review the details and click **Approve** or **Cancel** to proceed.';
    } else if (finalState.toolResults.length > 0) {
      textOutput = finalState.toolResults.map((r) => `• **${r.toolName}**: ${r.summary}`).join('\n');
    } else {
      textOutput = 'Operation processed.';
    }
  }

  // Stream tokens smoothly to UI when streaming is open
  if (stream) {
    const chunks = textOutput.match(/.{1,24}(\s|$)|\S+/g) || [textOutput];
    for (const chunk of chunks) {
      stream.send({ type: 'token', delta: chunk });
    }
  }

  const finalAgentState: AgentUiState = finalState.waitingApproval ? 'waiting_approval' : 'completed';

  const userMessage: AgentConversationMessage = {
    id: newMessageId(),
    role: 'user',
    content: trimmedPrompt,
    createdAt: new Date().toISOString(),
    attachments,
  };

  const assistantMessage: AgentConversationMessage = {
    id: assistantMsgId,
    role: 'assistant',
    content: textOutput,
    createdAt: new Date().toISOString(),
    toolSteps: finalState.toolSteps,
    uiCards: finalState.uiCards,
    sources: finalState.sources,
    state: finalAgentState,
  };

  await appendMessagesToConversation(
    actor,
    convo.id,
    [userMessage, assistantMessage],
    {
      currentRoute: appContext?.currentRoute,
      currentPage: appContext?.currentPage,
      selectedIncidentId: appContext?.selectedIncidentId,
    },
    trimmedPrompt.slice(0, 64),
  );

  emitState(finalAgentState);
  stream?.send({ type: 'done', message: assistantMessage });

  return {
    conversationId: convo.id,
    context: verifiedContext,
    userMessage,
    assistantMessage,
  };
}
