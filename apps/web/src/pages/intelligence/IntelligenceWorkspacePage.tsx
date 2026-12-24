// ============================================================
// Civiora Intelligence — Full-Screen Operations Workspace (/intelligence)
// Shares unified Zustand store, RBAC tools, memory & streaming engine
// ============================================================

import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  ChevronRight,
  Download,
  History,
  Layers,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { GlassSurface } from '../../design-system/components';
import { FadeContent } from '../../components/reactbits';
import { AIOrb } from '../../components/intelligence/AIOrb';
import { IntelligenceChatView } from '../../components/intelligence/IntelligenceChatView';
import { API_BASE_URL, getStoredAccessToken } from '../../services/api';

export const IntelligenceWorkspacePage: React.FC = () => {
  const {
    agentState,
    stateLabel,
    audioLevel,
    activeConversationId,
    conversations,
    serverContext,
    permittedTools,
    appContext,
    memories,
    recentActivity,
    bootstrap,
    refreshConversations,
    selectConversation,
    startNewConversation,
    deleteConversation,
    saveMemory,
    deleteMemory,
  } = useIntelligenceStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [rightTab, setRightTab] = useState<'context' | 'tools' | 'memory' | 'activity'>('context');
  const [memKey, setMemKey] = useState('');
  const [memSummary, setMemSummary] = useState('');

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleExport = async () => {
    if (!activeConversationId) return;
    const token = getStoredAccessToken();
    const res = await fetch(
      `${API_BASE_URL}/intelligence/conversations/${encodeURIComponent(activeConversationId)}/export`,
      {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `civiora-intelligence-${activeConversationId.slice(-8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="container-fluid px-3 px-lg-4 py-3">
      <FadeContent effect="focus" duration={0.4} trigger="mount">
        <div className="row g-3" style={{ minHeight: 'calc(100vh - 140px)' }}>
          {/* ── LEFT: Conversations & Thread History ─────────────── */}
          <div className="col-12 col-lg-3">
            <GlassSurface
              tier="strong"
              depth="subtle"
              borderRadius={22}
              className="p-3 h-100 d-flex flex-column"
              style={{
                background: 'rgba(11, 18, 36, 0.78)',
                border: '1px solid rgba(130, 160, 220, 0.18)',
                minHeight: '520px',
              }}
            >
              <div className="d-flex align-items-center justify-content-between mb-3">
                <div className="d-flex align-items-center gap-2">
                  <History size={16} className="text-info" />
                  <h6 className="fw-bold text-white mb-0">Threads</h6>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary rounded-pill px-3 d-inline-flex align-items-center gap-1"
                  onClick={startNewConversation}
                >
                  <Plus size={14} /> New
                </button>
              </div>

              <div className="input-group input-group-sm mb-3">
                <span className="input-group-text bg-transparent border-secondary border-opacity-25 text-secondary">
                  <Search size={13} />
                </span>
                <input
                  type="text"
                  className="form-control bg-transparent border-secondary border-opacity-25 text-white"
                  placeholder="Filter history..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    void refreshConversations(e.target.value);
                  }}
                />
              </div>

              <div className="flex-grow-1 overflow-y-auto d-flex flex-column gap-1" style={{ scrollbarWidth: 'thin' }}>
                {conversations.length === 0 ? (
                  <div className="small text-secondary text-center py-4">No conversations saved yet.</div>
                ) : (
                  conversations.map((c) => {
                    const active = c.id === activeConversationId;
                    return (
                      <div
                        key={c.id}
                        className="p-2 rounded-3 d-flex align-items-center justify-content-between gap-2"
                        style={{
                          cursor: 'pointer',
                          background: active ? 'rgba(59, 130, 246, 0.25)' : 'rgba(16, 27, 49, 0.5)',
                          border: `1px solid ${active ? 'rgba(59, 130, 246, 0.5)' : 'rgba(130, 160, 220, 0.12)'}`,
                        }}
                        onClick={() => void selectConversation(c.id)}
                      >
                        <div className="min-w-0">
                          <div className="small fw-semibold text-white text-truncate">{c.title}</div>
                          <div style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                            {c.messageCount} messages
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-danger opacity-75"
                          title="Delete conversation"
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteConversation(c.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </GlassSurface>
          </div>

          {/* ── CENTER: Main Civiora Intelligence Chat Stage ─────── */}
          <div className="col-12 col-lg-6">
            <GlassSurface
              tier="ultra"
              depth="3d"
              borderRadius={24}
              className="h-100 d-flex flex-column overflow-hidden"
              style={{
                background: 'rgba(11, 18, 36, 0.84)',
                border: '1px solid rgba(130, 160, 220, 0.22)',
                height: 'calc(100vh - 150px)',
                minHeight: '560px',
              }}
            >
              <div
                className="px-3 py-2 border-bottom d-flex align-items-center justify-content-between"
                style={{ borderColor: 'rgba(130, 160, 220, 0.16)' }}
              >
                <div className="d-flex align-items-center gap-2">
                  <AIOrb state={agentState} size={34} audioLevel={audioLevel} />
                  <div>
                    <div className="fw-bold text-white d-flex align-items-center gap-2">
                      <span>Civiora Intelligence Workspace</span>
                      <Sparkles size={14} className="text-info" />
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                      {serverContext?.roleLabel || 'Operations'} • State: {stateLabel} • Engine:{' '}
                      {serverContext?.providerMode || 'civiora-deterministic'}
                    </div>
                  </div>
                </div>
                {activeConversationId && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-info rounded-pill px-3 d-inline-flex align-items-center gap-1"
                    onClick={() => void handleExport()}
                  >
                    <Download size={13} /> Export
                  </button>
                )}
              </div>

              <IntelligenceChatView />
            </GlassSurface>
          </div>

          {/* ── RIGHT: Verified Context, Permitted Tools & Memory ─── */}
          <div className="col-12 col-lg-3">
            <GlassSurface
              tier="strong"
              depth="subtle"
              borderRadius={22}
              className="p-3 h-100 d-flex flex-column"
              style={{
                background: 'rgba(11, 18, 36, 0.78)',
                border: '1px solid rgba(130, 160, 220, 0.18)',
                minHeight: '520px',
              }}
            >
              <div className="btn-group btn-group-sm w-100 mb-3" role="group" aria-label="Inspector tabs">
                {[
                  { id: 'context', label: 'Context', icon: Layers },
                  { id: 'tools', label: 'Tools', icon: Wrench },
                  { id: 'memory', label: 'Memory', icon: Brain },
                  { id: 'activity', label: 'Audit', icon: Activity },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = rightTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className={`btn btn-sm d-inline-flex align-items-center justify-content-center gap-1 ${
                        active ? 'btn-primary' : 'btn-outline-secondary text-light'
                      }`}
                      style={{ fontSize: '0.7rem' }}
                      onClick={() => setRightTab(tab.id as any)}
                    >
                      <Icon size={12} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-grow-1 overflow-y-auto" style={{ scrollbarWidth: 'thin' }}>
                {rightTab === 'context' && (
                  <div className="d-flex flex-column gap-2">
                    <div
                      className="p-2 rounded-3"
                      style={{ background: 'rgba(5, 8, 23, 0.65)', border: '1px solid rgba(59,130,246,0.22)' }}
                    >
                      <div className="d-flex align-items-center gap-2 text-info small fw-semibold mb-1">
                        <Shield size={14} /> Server-Verified Identity
                      </div>
                      <div className="small text-white">{serverContext?.displayName || 'Loading...'}</div>
                      <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                        Role: <strong className="text-info">{serverContext?.roleLabel}</strong>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                        Org: {serverContext?.organizationName || serverContext?.organizationId}
                      </div>
                      {serverContext?.departmentName && (
                        <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                          Dept: {serverContext.departmentName}
                        </div>
                      )}
                    </div>

                    <div
                      className="p-2 rounded-3"
                      style={{ background: 'rgba(5, 8, 23, 0.65)', border: '1px solid rgba(130,160,220,0.16)' }}
                    >
                      <div className="small fw-semibold text-white mb-1">Live Dashboard Snapshot</div>
                      <div className="row g-2" style={{ fontSize: '0.74rem' }}>
                        <div className="col-6 text-secondary">
                          Reports: <strong className="text-white">{serverContext?.dashboardStats.totalReports ?? 0}</strong>
                        </div>
                        <div className="col-6 text-secondary">
                          Active Jobs: <strong className="text-info">{serverContext?.dashboardStats.activeJobs ?? 0}</strong>
                        </div>
                        <div className="col-6 text-secondary">
                          Pending Reviews:{' '}
                          <strong className="text-warning">{serverContext?.dashboardStats.pendingApprovals ?? 0}</strong>
                        </div>
                        <div className="col-6 text-secondary">
                          Overdue: <strong className="text-danger">{serverContext?.dashboardStats.overdueJobs ?? 0}</strong>
                        </div>
                      </div>
                    </div>

                    {appContext.location?.city && (
                      <div
                        className="p-2 rounded-3"
                        style={{ background: 'rgba(5, 8, 23, 0.65)', fontSize: '0.74rem', color: '#DCE8F8' }}
                      >
                        Active Jurisdiction: <strong>{appContext.location.city}</strong>
                      </div>
                    )}
                  </div>
                )}

                {rightTab === 'tools' && (
                  <div className="d-flex flex-column gap-2">
                    <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                      {permittedTools.length} tools dynamically allowlisted for{' '}
                      <strong className="text-info">{serverContext?.roleLabel}</strong>:
                    </div>
                    {permittedTools.map((tool) => (
                      <div
                        key={tool.name}
                        className="p-2 rounded-3"
                        style={{ background: 'rgba(5, 8, 23, 0.65)', border: '1px solid rgba(130,160,220,0.14)' }}
                      >
                        <div className="d-flex justify-content-between align-items-center">
                          <span className="fw-semibold text-info" style={{ fontSize: '0.75rem' }}>
                            {tool.name}
                          </span>
                          <span
                            className={`badge ${
                              tool.requiresApproval
                                ? 'bg-warning bg-opacity-25 text-warning'
                                : 'bg-success bg-opacity-25 text-success'
                            }`}
                            style={{ fontSize: '0.6rem' }}
                          >
                            {tool.requiresApproval ? 'APPROVAL' : tool.riskLevel.toUpperCase()}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.69rem', color: '#94A3B8' }}>{tool.description}</div>
                      </div>
                    ))}
                  </div>
                )}

                {rightTab === 'memory' && (
                  <div className="d-flex flex-column gap-2">
                    <div className="d-flex flex-column gap-1 mb-2">
                      <input
                        type="text"
                        className="form-control form-control-sm bg-transparent text-white border-secondary border-opacity-25"
                        placeholder="Preference key (e.g. default_report_format)"
                        value={memKey}
                        onChange={(e) => setMemKey(e.target.value)}
                      />
                      <input
                        type="text"
                        className="form-control form-control-sm bg-transparent text-white border-secondary border-opacity-25"
                        placeholder="Operational preference note..."
                        value={memSummary}
                        onChange={(e) => setMemSummary(e.target.value)}
                      />
                      <button
                        type="button"
                        disabled={!memKey.trim() || !memSummary.trim()}
                        className="btn btn-sm btn-primary rounded-pill"
                        onClick={async () => {
                          await saveMemory(memKey, memSummary);
                          setMemKey('');
                          setMemSummary('');
                        }}
                      >
                        Save Scoped Preference
                      </button>
                    </div>
                    {memories.map((m) => (
                      <div
                        key={m._id}
                        className="p-2 rounded-3 d-flex justify-content-between align-items-start gap-2"
                        style={{ background: 'rgba(5, 8, 23, 0.65)', fontSize: '0.73rem' }}
                      >
                        <div>
                          <div className="fw-semibold text-info">{m.key}</div>
                          <div className="text-light">{m.summary}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-danger"
                          onClick={() => void deleteMemory(m._id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {rightTab === 'activity' && (
                  <div className="d-flex flex-column gap-2">
                    {recentActivity.length === 0 ? (
                      <div className="small text-secondary">No recent AI agent tool audit entries.</div>
                    ) : (
                      recentActivity.map((act) => (
                        <div
                          key={act._id}
                          className="p-2 rounded-3 d-flex align-items-center justify-content-between"
                          style={{ background: 'rgba(5, 8, 23, 0.65)', fontSize: '0.72rem' }}
                        >
                          <div className="min-w-0">
                            <div className="text-white fw-medium text-truncate">
                              <ChevronRight size={11} className="text-info me-1" />
                              {act.action}
                            </div>
                            <div style={{ fontSize: '0.65rem', color: '#94A3B8' }}>
                              {new Date(act.timestamp).toLocaleString()}
                            </div>
                          </div>
                          <span className="badge bg-info bg-opacity-25 text-info" style={{ fontSize: '0.62rem' }}>
                            {act.status}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </GlassSurface>
          </div>
        </div>
      </FadeContent>
    </div>
  );
};
