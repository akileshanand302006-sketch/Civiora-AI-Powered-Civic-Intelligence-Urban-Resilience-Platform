// ============================================================
// Civiora Intelligence — Global Agent State & SSE Stream Client
// Shares live conversation, approvals, tool timeline & app context
// across FloatingAIDock, ExpandedAIPanel, and /intelligence page.
// ============================================================

import { create } from 'zustand';
import {
  type AgentAppContextInput,
  type AgentApprovalCardData,
  type AgentConversationMessage,
  type AgentConversationSummary,
  type AgentServerContext,
  type AgentStreamEvent,
  type AgentToolDescriptor,
  type AgentUiState,
  type ToolExecutionStep,
} from '@civicpulse/shared';
import { API_BASE_URL, api, getStoredAccessToken } from '../services/api';

interface IntelligenceState {
  isOpen: boolean;
  isWidePanel: boolean;
  agentState: AgentUiState;
  stateLabel: string;
  audioLevel: number;
  isStreaming: boolean;
  activeConversationId: string | null;
  conversations: AgentConversationSummary[];
  messages: AgentConversationMessage[];
  liveToolSteps: ToolExecutionStep[];
  serverContext: AgentServerContext | null;
  permittedTools: AgentToolDescriptor[];
  appContext: AgentAppContextInput;
  memories: Array<{ _id: string; key: string; summary: string; scope: string; updatedAt: string }>;
  recentActivity: Array<{ _id: string; action: string; resourceId?: string; timestamp: string; status: string }>;
  abortController: AbortController | null;
  errorMessage: string | null;

  setOpen: (open: boolean) => void;
  toggleWidePanel: () => void;
  setAgentState: (state: AgentUiState, label?: string) => void;
  setAudioLevel: (level: number) => void;
  setAppContext: (patch: Partial<AgentAppContextInput>) => void;

  bootstrap: () => Promise<void>;
  refreshConversations: (search?: string) => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  startNewConversation: () => void;
  deleteConversation: (id: string) => Promise<void>;
  sendPrompt: (
    prompt: string,
    attachments?: Array<{ name: string; mimeType: string; sizeBytes?: number }>,
  ) => Promise<void>;
  cancelStream: () => void;
  requestApprovalTicket: (toolName: string, args: Record<string, unknown>) => Promise<AgentApprovalCardData | null>;
  decideApproval: (approvalId: string, decision: 'approve' | 'cancel') => Promise<void>;
  saveMemory: (key: string, summary: string, scope?: 'user' | 'department' | 'tenant') => Promise<void>;
  deleteMemory: (memoryId: string) => Promise<void>;
  resetOnLogout: () => void;
}

export const useIntelligenceStore = create<IntelligenceState>((set, get) => ({
  isOpen: false,
  isWidePanel: false,
  agentState: 'idle',
  stateLabel: 'Ready',
  audioLevel: 0,
  isStreaming: false,
  activeConversationId: null,
  conversations: [],
  messages: [],
  liveToolSteps: [],
  serverContext: null,
  permittedTools: [],
  appContext: {},
  memories: [],
  recentActivity: [],
  abortController: null,
  errorMessage: null,

  setOpen: (open) => set({ isOpen: open }),
  toggleWidePanel: () => set((s) => ({ isWidePanel: !s.isWidePanel })),
  setAgentState: (agentState, label) =>
    set({
      agentState,
      stateLabel:
        label ||
        (agentState === 'idle'
          ? 'Ready'
          : agentState === 'listening'
          ? 'Listening...'
          : agentState === 'thinking'
          ? 'Thinking...'
          : agentState === 'searching'
          ? 'Searching records...'
          : agentState === 'executing'
          ? 'Executing workflow...'
          : agentState === 'waiting_approval'
          ? 'Approval needed'
          : agentState === 'speaking'
          ? 'Speaking...'
          : agentState === 'completed'
          ? 'Completed'
          : 'Attention needed'),
    }),
  setAudioLevel: (audioLevel) => set({ audioLevel: Math.max(0, Math.min(1, audioLevel)) }),
  setAppContext: (patch) => set((s) => ({ appContext: { ...s.appContext, ...patch } })),

  bootstrap: async () => {
    const { appContext } = get();
    try {
      const [ctxRes, toolsRes, convRes, memRes, actRes] = await Promise.all([
        api.get('/intelligence/context', {
          params: {
            route: appContext.currentRoute,
            page: appContext.currentPage,
            incidentId: appContext.selectedIncidentId,
          },
        }),
        api.get('/intelligence/tools'),
        api.get('/intelligence/conversations'),
        api.get('/intelligence/memory'),
        api.get('/intelligence/activity'),
      ]);
      set({
        serverContext: ctxRes.data?.data || null,
        permittedTools: toolsRes.data?.data || [],
        conversations: convRes.data?.data || [],
        memories: memRes.data?.data || [],
        recentActivity: actRes.data?.data || [],
      });
    } catch {
      // Non-blocking if user is not authenticated yet
    }
  },

  refreshConversations: async (search?: string) => {
    try {
      const res = await api.get('/intelligence/conversations', {
        params: search ? { search } : undefined,
      });
      set({ conversations: res.data?.data || [] });
    } catch {
      // ignore
    }
  },

  selectConversation: async (id: string) => {
    try {
      const res = await api.get(`/intelligence/conversations/${encodeURIComponent(id)}`);
      const detail = res.data?.data;
      if (detail) {
        set({
          activeConversationId: detail.id,
          messages: detail.messages || [],
          liveToolSteps: [],
          errorMessage: null,
        });
      }
    } catch (err: any) {
      set({ errorMessage: err?.response?.data?.error?.message || 'Unable to load conversation' });
    }
  },

  startNewConversation: () =>
    set({
      activeConversationId: null,
      messages: [],
      liveToolSteps: [],
      errorMessage: null,
      agentState: 'idle',
      stateLabel: 'Ready',
    }),

  deleteConversation: async (id: string) => {
    try {
      await api.delete(`/intelligence/conversations/${encodeURIComponent(id)}`);
      const { activeConversationId } = get();
      if (activeConversationId === id) {
        set({ activeConversationId: null, messages: [], liveToolSteps: [] });
      }
      await get().refreshConversations();
    } catch {
      // ignore
    }
  },

  cancelStream: () => {
    const ctrl = get().abortController;
    if (ctrl) {
      ctrl.abort();
      set({ abortController: null, isStreaming: false, agentState: 'idle', stateLabel: 'Cancelled' });
    }
  },

  sendPrompt: async (prompt, attachments) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;

    const existingCtrl = get().abortController;
    if (existingCtrl) existingCtrl.abort();

    const ctrl = new AbortController();
    const tempUserId = `u_${Date.now()}`;
    const tempAssistantId = `a_${Date.now()}`;

    const userMsg: AgentConversationMessage = {
      id: tempUserId,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
      attachments,
    };
    const streamingMsg: AgentConversationMessage = {
      id: tempAssistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      toolSteps: [],
      uiCards: [],
      sources: [],
      state: 'thinking',
    };

    set((s) => ({
      isStreaming: true,
      errorMessage: null,
      liveToolSteps: [],
      abortController: ctrl,
      agentState: 'thinking',
      stateLabel: 'Thinking...',
      messages: [...s.messages, userMsg, streamingMsg],
    }));

    try {
      const token = getStoredAccessToken();
      const response = await fetch(`${API_BASE_URL}/intelligence/stream`, {
        method: 'POST',
        credentials: 'include',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId: get().activeConversationId || undefined,
          prompt: trimmed,
          appContext: get().appContext,
          attachments,
        }),
      });

      if (!response.ok || !response.body) {
        const errText = await response.text().catch(() => 'Stream failed');
        throw new Error(errText || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 2);
          if (!frame.startsWith('data:')) continue;
          const jsonStr = frame.replace(/^data:\s*/, '');
          let ev: AgentStreamEvent;
          try {
            ev = JSON.parse(jsonStr) as AgentStreamEvent;
          } catch {
            continue;
          }

          if (ev.type === 'meta') {
            set({ activeConversationId: ev.conversationId });
          } else if (ev.type === 'state') {
            get().setAgentState(ev.state, ev.label);
          } else if (ev.type === 'tool_start') {
            set((s) => ({
              liveToolSteps: [...s.liveToolSteps, ev.step],
              messages: s.messages.map((m) =>
                m.id === tempAssistantId ? { ...m, toolSteps: [...(m.toolSteps || []), ev.step] } : m,
              ),
            }));
          } else if (ev.type === 'tool_result') {
            set((s) => ({
              liveToolSteps: s.liveToolSteps.map((st) => (st.id === ev.step.id ? ev.step : st)),
              messages: s.messages.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      toolSteps: (m.toolSteps || []).map((st) => (st.id === ev.step.id ? ev.step : st)),
                    }
                  : m,
              ),
            }));
          } else if (ev.type === 'ui_card') {
            set((s) => ({
              messages: s.messages.map((m) =>
                m.id === tempAssistantId ? { ...m, uiCards: [...(m.uiCards || []), ev.card] } : m,
              ),
            }));
          } else if (ev.type === 'source') {
            set((s) => ({
              messages: s.messages.map((m) =>
                m.id === tempAssistantId ? { ...m, sources: [...(m.sources || []), ev.source] } : m,
              ),
            }));
          } else if (ev.type === 'token') {
            set((s) => ({
              messages: s.messages.map((m) =>
                m.id === tempAssistantId ? { ...m, content: `${m.content}${ev.delta}` } : m,
              ),
            }));
          } else if (ev.type === 'done') {
            set((s) => ({
              isStreaming: false,
              abortController: null,
              messages: s.messages.map((m) => (m.id === tempAssistantId ? ev.message : m)),
            }));
            void get().refreshConversations();
            void get().bootstrap();
          } else if (ev.type === 'error') {
            set({ errorMessage: ev.message, agentState: 'error', stateLabel: 'Error', isStreaming: false });
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      set((s) => ({
        isStreaming: false,
        abortController: null,
        agentState: 'error',
        stateLabel: 'Connection error',
        errorMessage: err?.message || 'Unable to reach Civiora Intelligence service',
        messages: s.messages.map((m) =>
          m.id === tempAssistantId && !m.content
            ? {
                ...m,
                content: 'Unable to complete the intelligence request right now. Standard dashboards and workflows remain fully available.',
                state: 'error',
              }
            : m,
        ),
      }));
    }
  },

  requestApprovalTicket: async (toolName, args) => {
    try {
      const res = await api.post('/intelligence/approvals/request', {
        conversationId: get().activeConversationId || undefined,
        toolName,
        args,
      });
      const approval = res.data?.data as AgentApprovalCardData;
      if (approval) {
        const cardMsg: AgentConversationMessage = {
          id: `apr_${Date.now()}`,
          role: 'assistant',
          content: `Prepared confirmation gate for **${approval.actionTitle}**. Review and click **Approve** to execute.`,
          createdAt: new Date().toISOString(),
          uiCards: [{ type: 'approval_request', approval }],
          state: 'waiting_approval',
        };
        set((s) => ({
          messages: [...s.messages, cardMsg],
          agentState: 'waiting_approval',
          stateLabel: 'Approval needed',
        }));
      }
      return approval;
    } catch (err: any) {
      set({ errorMessage: err?.response?.data?.error?.message || 'Unable to prepare approval' });
      return null;
    }
  },

  decideApproval: async (approvalId, decision) => {
    set({ agentState: 'executing', stateLabel: decision === 'approve' ? 'Executing approved action...' : 'Cancelling...' });
    try {
      const endpoint =
        decision === 'approve'
          ? `/intelligence/approvals/${encodeURIComponent(approvalId)}/approve`
          : `/intelligence/approvals/${encodeURIComponent(approvalId)}/cancel`;

      const res = await api.post(endpoint);
      const updatedApproval: AgentApprovalCardData =
        decision === 'approve' ? res.data?.data?.approval : res.data?.data;
      const summaryText: string | undefined = res.data?.data?.outcome?.summary;

      set((s) => ({
        agentState: 'completed',
        stateLabel: decision === 'approve' ? 'Action executed' : 'Cancelled',
        messages: s.messages.map((m) => ({
          ...m,
          uiCards: m.uiCards?.map((c) =>
            c.type === 'approval_request' && c.approval.approvalId === approvalId
              ? { ...c, approval: updatedApproval }
              : c,
          ),
        })),
      }));

      if (summaryText) {
        set((s) => ({
          messages: [
            ...s.messages,
            {
              id: `exec_${Date.now()}`,
              role: 'assistant',
              content: summaryText,
              createdAt: new Date().toISOString(),
              uiCards: res.data?.data?.outcome?.uiCards,
              state: 'completed',
            },
          ],
        }));
      }
      void get().bootstrap();
    } catch (err: any) {
      set({
        agentState: 'error',
        stateLabel: 'Action blocked',
        errorMessage: err?.response?.data?.error?.message || 'Failed to process approval',
      });
    }
  },

  saveMemory: async (key, summary, scope = 'user') => {
    await api.post('/intelligence/memory', { key, summary, scope });
    const res = await api.get('/intelligence/memory');
    set({ memories: res.data?.data || [] });
  },

  deleteMemory: async (memoryId) => {
    await api.delete(`/intelligence/memory/${encodeURIComponent(memoryId)}`);
    set((s) => ({ memories: s.memories.filter((m) => m._id !== memoryId) }));
  },

  resetOnLogout: () =>
    set({
      isOpen: false,
      activeConversationId: null,
      conversations: [],
      messages: [],
      liveToolSteps: [],
      serverContext: null,
      permittedTools: [],
      memories: [],
      recentActivity: [],
      agentState: 'idle',
      stateLabel: 'Ready',
      errorMessage: null,
    }),
}));
