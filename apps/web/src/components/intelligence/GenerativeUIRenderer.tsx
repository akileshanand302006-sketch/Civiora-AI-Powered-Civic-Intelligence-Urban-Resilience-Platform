// ============================================================
// Civiora Intelligence — Strict Typed Generative UI Renderer
// Renders validated structured cards (Incidents, Workers, KPIs,
// Map Markers, Approvals, Completion Reviews, 8-Format Reports,
// Notifications & Navigation) with zero arbitrary code/HTML eval.
// ============================================================

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { GenerativeUICard, ReportFormat } from '@civicpulse/shared';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { downloadReportFile } from '../../utils/downloadReport';
import { api } from '../../services/api';
import { useToastStore } from '../../stores/toastStore';

interface GenerativeUIRendererProps {
  cards?: GenerativeUICard[];
}

export const GenerativeUIRenderer: React.FC<GenerativeUIRendererProps> = ({ cards }) => {
  const navigate = useNavigate();
  const { requestApprovalTicket, decideApproval, setOpen, setAppContext, sendPrompt } =
    useIntelligenceStore();
  const addToast = useToastStore((s) => s.addToast);
  const [selectedFormats, setSelectedFormats] = useState<Record<string, ReportFormat>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  if (!cards || cards.length === 0) return null;

  const glassCardStyle: React.CSSProperties = {
    background: 'rgba(16, 27, 49, 0.72)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    border: '1px solid rgba(130, 160, 220, 0.22)',
    borderRadius: '16px',
    padding: '0.85rem 1rem',
    marginTop: '0.6rem',
  };

  return (
    <div className="d-flex flex-column gap-2 mt-2">
      {cards.map((card, idx) => {
        if (card.type === 'incident_list') {
          return (
            <div key={`inc_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div className="d-flex align-items-center gap-2">
                  <AlertTriangle size={15} className="text-info" />
                  <span className="fw-semibold text-white small">{card.title}</span>
                </div>
                {card.subtitle && (
                  <span style={{ fontSize: '0.7rem', color: '#94A3B8' }}>{card.subtitle}</span>
                )}
              </div>

              {card.incidents.length === 0 ? (
                <div className="small" style={{ color: '#94A3B8' }}>
                  No matching civic incidents found in this scope.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {card.incidents.slice(0, 6).map((inc) => (
                    <div
                      key={inc.id}
                      className="d-flex align-items-start justify-content-between gap-2 p-2 rounded-3"
                      style={{
                        background: 'rgba(11, 18, 36, 0.68)',
                        border: '1px solid rgba(130, 160, 220, 0.14)',
                      }}
                    >
                      <div className="min-w-0 flex-grow-1">
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <span className="badge bg-primary bg-opacity-25 text-info" style={{ fontSize: '0.68rem' }}>
                            {inc.incidentNumber || inc.category}
                          </span>
                          <span
                            className={`badge ${
                              inc.priority === 'critical'
                                ? 'bg-danger bg-opacity-25 text-danger'
                                : inc.priority === 'high'
                                ? 'bg-warning bg-opacity-25 text-warning'
                                : 'bg-info bg-opacity-25 text-info'
                            }`}
                            style={{ fontSize: '0.66rem' }}
                          >
                            {inc.priority.toUpperCase()}
                          </span>
                          <span className="text-uppercase" style={{ fontSize: '0.66rem', color: '#A78BFA' }}>
                            {inc.status}
                          </span>
                        </div>
                        <div className="fw-medium text-white small text-truncate mt-1">{inc.title}</div>
                        <div className="text-truncate" style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                          <MapPin size={11} className="me-1" />
                          {inc.address}
                        </div>
                      </div>
                      <div className="d-flex flex-column gap-1 flex-shrink-0">
                        <button
                          type="button"
                          className="btn btn-xs btn-outline-info py-1 px-2 rounded-pill"
                          style={{ fontSize: '0.68rem' }}
                          onClick={() => {
                            setAppContext({ selectedIncidentId: inc.id });
                            setOpen(false);
                            navigate(`/live-map?incident=${encodeURIComponent(inc.id)}`);
                          }}
                        >
                          Map <ArrowUpRight size={11} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline-light py-1 px-2 rounded-pill"
                          style={{ fontSize: '0.66rem' }}
                          onClick={() => void sendPrompt(`Find eligible workers for ${inc.incidentNumber || inc.id}`)}
                        >
                          Workers
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'worker_comparison') {
          return (
            <div key={`wrk_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center gap-2 mb-2">
                <UserCheck size={15} className="text-info" />
                <span className="fw-semibold text-white small">{card.title}</span>
              </div>
              <div className="d-flex flex-column gap-2">
                {card.workers.slice(0, 5).map((w) => (
                  <div
                    key={w.id}
                    className="p-2 rounded-3 d-flex align-items-center justify-content-between gap-2"
                    style={{
                      background: 'rgba(11, 18, 36, 0.72)',
                      border: `1px solid ${w.eligible ? 'rgba(34, 211, 238, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
                    }}
                  >
                    <div className="min-w-0 flex-grow-1">
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold text-white small">{w.name}</span>
                        <span
                          className={`badge ${w.eligible ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'}`}
                          style={{ fontSize: '0.66rem' }}
                        >
                          {w.eligible ? `Score ${w.recommendationScore}` : 'Ineligible'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                        {w.departmentName} • Active jobs: {w.activeJobs}/{w.maxConcurrentJobs} • {w.availabilityStatus}
                        {w.distanceKm !== undefined ? ` • ${w.distanceKm} km` : ''}
                      </div>
                      {w.ineligibilityReason && (
                        <div className="text-danger" style={{ fontSize: '0.68rem' }}>
                          {w.ineligibilityReason}
                        </div>
                      )}
                    </div>
                    {w.eligible && card.incidentId && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary rounded-pill px-3 flex-shrink-0"
                        style={{ fontSize: '0.72rem' }}
                        onClick={() =>
                          void requestApprovalTicket('assignIssueToWorker', {
                            incidentId: card.incidentId,
                            workerId: w.id,
                            reason: `Recommended dispatch (score ${w.recommendationScore})`,
                          })
                        }
                      >
                        Prepare Assign
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === 'analytics_kpis') {
          const maxVal = Math.max(1, ...(card.series || []).map((s) => s.value));
          return (
            <div key={`kpi_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div className="d-flex align-items-center gap-2">
                  <BarChart3 size={15} className="text-info" />
                  <span className="fw-semibold text-white small">{card.title}</span>
                </div>
                <span style={{ fontSize: '0.68rem', color: '#94A3B8' }}>{card.timeRange}</span>
              </div>
              <div className="row g-2 mb-2">
                {card.kpis.map((kpi) => (
                  <div className="col-6 col-sm-3" key={kpi.label}>
                    <div
                      className="p-2 rounded-3 h-100"
                      style={{
                        background: 'rgba(11, 18, 36, 0.72)',
                        border: '1px solid rgba(130, 160, 220, 0.14)',
                      }}
                    >
                      <div style={{ fontSize: '0.66rem', color: '#94A3B8' }}>{kpi.label}</div>
                      <div className="fw-bold text-white fs-6">{kpi.value}</div>
                    </div>
                  </div>
                ))}
              </div>
              {card.series && card.series.length > 0 && (
                <div className="d-flex flex-column gap-1 mt-2">
                  {card.series.map((row) => (
                    <div key={row.label} className="d-flex align-items-center gap-2" style={{ fontSize: '0.72rem' }}>
                      <span className="text-truncate" style={{ width: '110px', color: '#DCE8F8' }}>
                        {row.label}
                      </span>
                      <div
                        className="flex-grow-1 rounded-pill overflow-hidden"
                        style={{ height: '7px', background: 'rgba(255,255,255,0.08)' }}
                      >
                        <div
                          style={{
                            width: `${Math.max(8, Math.round((row.value / maxVal) * 100))}%`,
                            height: '100%',
                            background: 'linear-gradient(90deg, #3B82F6, #22D3EE)',
                          }}
                        />
                      </div>
                      <span style={{ width: '28px', textAlign: 'right', color: '#94A3B8' }}>{row.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'approval_request') {
          const apr = card.approval;
          const isPending = apr.status === 'pending';
          const busy = busyApprovalId === apr.approvalId;
          return (
            <div
              key={`apr_${apr.approvalId}`}
              style={{
                ...glassCardStyle,
                border: `1px solid ${
                  isPending
                    ? 'rgba(245, 158, 11, 0.45)'
                    : apr.status === 'executed'
                    ? 'rgba(34, 197, 94, 0.45)'
                    : 'rgba(130, 160, 220, 0.25)'
                }`,
              }}
            >
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div className="d-flex align-items-center gap-2">
                  <ShieldCheck size={16} className={isPending ? 'text-warning' : 'text-success'} />
                  <span className="fw-semibold text-white small">{apr.actionTitle}</span>
                </div>
                <span
                  className={`badge ${
                    isPending
                      ? 'bg-warning bg-opacity-25 text-warning'
                      : apr.status === 'executed'
                      ? 'bg-success bg-opacity-25 text-success'
                      : 'bg-secondary bg-opacity-25 text-light'
                  }`}
                  style={{ fontSize: '0.68rem' }}
                >
                  {apr.status.toUpperCase()}
                </span>
              </div>
              <p className="mb-2" style={{ fontSize: '0.78rem', color: '#DCE8F8' }}>
                {apr.explanation}
              </p>
              <div
                className="p-2 rounded-3 mb-2 d-flex flex-column gap-1"
                style={{ background: 'rgba(5, 8, 23, 0.6)', fontSize: '0.72rem', color: '#A9C5F5' }}
              >
                <div>
                  <strong>Transition:</strong> {apr.currentState} → {apr.proposedState}
                </div>
                <div>
                  <strong>Impact:</strong> {apr.impactSummary}
                </div>
                {apr.recipients && apr.recipients.length > 0 && (
                  <div>
                    <strong>Recipients:</strong> {apr.recipients.join(', ')}
                  </div>
                )}
              </div>
              {isPending && (
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-sm btn-success rounded-pill px-3 d-inline-flex align-items-center gap-1"
                    onClick={async () => {
                      setBusyApprovalId(apr.approvalId);
                      await decideApproval(apr.approvalId, 'approve');
                      setBusyApprovalId(null);
                    }}
                  >
                    <CheckCircle2 size={14} />
                    {busy ? 'Executing...' : 'Approve & Execute'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-sm btn-outline-danger rounded-pill px-3 d-inline-flex align-items-center gap-1"
                    onClick={async () => {
                      setBusyApprovalId(apr.approvalId);
                      await decideApproval(apr.approvalId, 'cancel');
                      setBusyApprovalId(null);
                    }}
                  >
                    <XCircle size={14} />
                    Cancel
                  </button>
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'completion_review') {
          return (
            <div key={`comp_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center gap-2 mb-2">
                <CheckCircle2 size={15} className="text-success" />
                <span className="fw-semibold text-white small">{card.title}</span>
              </div>
              {card.reviews.length === 0 ? (
                <div className="small" style={{ color: '#94A3B8' }}>
                  No completion submissions awaiting review.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {card.reviews.slice(0, 4).map((rev) => (
                    <div
                      key={rev.jobId}
                      className="p-2 rounded-3"
                      style={{
                        background: 'rgba(11, 18, 36, 0.72)',
                        border: '1px solid rgba(130, 160, 220, 0.16)',
                      }}
                    >
                      <div className="d-flex justify-content-between align-items-center">
                        <span className="fw-semibold text-white small">
                          {rev.incidentNumber} — {rev.incidentTitle}
                        </span>
                        <span className="badge bg-info bg-opacity-25 text-info" style={{ fontSize: '0.66rem' }}>
                          {rev.reviewStatus}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
                        Worker: {rev.workerName} • Evidence files: {rev.afterEvidenceIds?.length || 0}
                      </div>
                      <div className="mt-1 small" style={{ color: '#DCE8F8', fontSize: '0.76rem' }}>
                        {rev.workSummary}
                      </div>
                      {rev.reviewStatus === 'COMPLETION_SUBMITTED' && (
                        <div className="d-flex gap-2 mt-2">
                          <button
                            type="button"
                            className="btn btn-xs btn-success rounded-pill px-3 py-1"
                            style={{ fontSize: '0.7rem' }}
                            onClick={() =>
                              void requestApprovalTicket('approveCompletion', {
                                jobId: rev.jobId,
                                remarks: 'Verified completion evidence via Civiora Intelligence',
                              })
                            }
                          >
                            Approve Resolution
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline-warning rounded-pill px-3 py-1"
                            style={{ fontSize: '0.7rem' }}
                            onClick={() =>
                              void requestApprovalTicket('requestRework', {
                                jobId: rev.jobId,
                                instructions: 'Please upload clearer post-repair photo evidence and update notes.',
                              })
                            }
                          >
                            Request Rework
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.type === 'report_preview') {
          const activeFmt = selectedFormats[card.reportId] || card.format;
          const isBusy = downloadingId === card.reportId;
          return (
            <div key={`rpt_${card.reportId}`} style={glassCardStyle}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div className="d-flex align-items-center gap-2">
                  <FileText size={16} className="text-info" />
                  <span className="fw-semibold text-white small">{card.title}</span>
                </div>
                <span className="badge bg-primary bg-opacity-25 text-info" style={{ fontSize: '0.68rem' }}>
                  {card.reportId}
                </span>
              </div>
              <div style={{ fontSize: '0.72rem', color: '#94A3B8' }} className="mb-2">
                Period: {card.periodLabel} • Total: {card.summary.totalReports} • Resolved: {card.summary.resolvedReports} • SLA: {card.summary.slaComplianceRate}%
              </div>
              <div className="d-flex align-items-center flex-wrap gap-2">
                <select
                  aria-label="Select report format"
                  className="form-select form-select-sm text-light border-secondary border-opacity-25"
                  style={{ width: '110px', background: 'rgba(5, 8, 23, 0.85)', fontSize: '0.74rem' }}
                  value={activeFmt}
                  onChange={(e) =>
                    setSelectedFormats((prev) => ({
                      ...prev,
                      [card.reportId]: e.target.value as ReportFormat,
                    }))
                  }
                >
                  {card.availableFormats.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isBusy}
                  className="btn btn-sm btn-primary rounded-pill px-3 d-inline-flex align-items-center gap-1"
                  style={{ fontSize: '0.75rem' }}
                  onClick={async () => {
                    try {
                      setDownloadingId(card.reportId);
                      let targetId = card.reportId;
                      if (activeFmt !== card.format) {
                        const genRes = await api.post('/reports/generate', {
                          reportType: card.reportType,
                          format: activeFmt,
                        });
                        if (genRes.data?.data?.reportId) {
                          targetId = genRes.data.data.reportId;
                        }
                      }
                      const res = await downloadReportFile({
                        kind: 'intelligence',
                        incidentIdOrNumber: targetId,
                        format: activeFmt,
                      });
                      addToast(
                        'success',
                        'Report Downloaded',
                        `${res.filename} (${Math.round(res.sizeBytes / 1024)} KB)`,
                      );
                    } catch (err: any) {
                      addToast(
                        'warning',
                        'Download Notice',
                        err?.message || 'Unable to generate or download that report format.',
                      );
                    } finally {
                      setDownloadingId(null);
                    }
                  }}
                >
                  <Download size={13} />
                  {isBusy ? 'Preparing...' : `Download ${activeFmt.toUpperCase()}`}
                </button>
              </div>
            </div>
          );
        }

        if (card.type === 'map_incidents') {
          return (
            <div key={`map_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <div className="d-flex align-items-center gap-2">
                  <MapPin size={15} className="text-info" />
                  <span className="fw-semibold text-white small">{card.title}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-outline-info rounded-pill px-2 py-1"
                  style={{ fontSize: '0.7rem' }}
                  onClick={() => {
                    setOpen(false);
                    navigate(card.filterRoute);
                  }}
                >
                  Open Live Map <ArrowUpRight size={11} />
                </button>
              </div>
              <div className="d-flex flex-column gap-1">
                {card.markers.slice(0, 5).map((m) => (
                  <div key={m.id} className="d-flex justify-content-between align-items-center" style={{ fontSize: '0.74rem', color: '#DCE8F8' }}>
                    <span className="text-truncate me-2">
                      <strong>{m.incidentNumber}</strong> — {m.title}
                    </span>
                    <span className="text-info flex-shrink-0">
                      {m.coordinates[1].toFixed(4)}, {m.coordinates[0].toFixed(4)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === 'notification_list') {
          return (
            <div key={`notif_${idx}`} style={glassCardStyle}>
              <div className="d-flex align-items-center gap-2 mb-2">
                <Bell size={15} className="text-info" />
                <span className="fw-semibold text-white small">{card.title}</span>
              </div>
              <div className="d-flex flex-column gap-2">
                {card.notifications.slice(0, 6).map((n) => (
                  <div
                    key={n.id}
                    className="p-2 rounded-3 d-flex justify-content-between align-items-center gap-2"
                    style={{ background: 'rgba(11, 18, 36, 0.65)', fontSize: '0.74rem' }}
                  >
                    <div className="min-w-0">
                      <div className="text-white fw-medium text-truncate">{n.title}</div>
                      {n.recipient && (
                        <div style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                          {n.recipient} • {n.status}
                        </div>
                      )}
                    </div>
                    {n.canRetry && (
                      <button
                        type="button"
                        className="btn btn-xs btn-outline-warning rounded-pill px-2 py-1 flex-shrink-0"
                        style={{ fontSize: '0.68rem' }}
                        onClick={() => void requestApprovalTicket('retryFailedNotification', { deliveryId: n.id })}
                      >
                        Retry
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === 'navigation_action') {
          return (
            <div key={`nav_${idx}`} style={glassCardStyle} className="d-flex align-items-center justify-content-between gap-2">
              <div>
                <div className="fw-semibold text-white small">{card.title}</div>
                <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>{card.description}</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary rounded-pill px-3 flex-shrink-0"
                onClick={() => {
                  setOpen(false);
                  navigate(card.route);
                }}
              >
                Open <ArrowUpRight size={13} />
              </button>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};
