import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ALL_INCIDENT_CATEGORIES, PERMISSIONS } from '@civicpulse/shared';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid, CategoryDistributionChart } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { PermissionGuard } from '../components/security/PermissionGuard';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';
import { GlassSurface, GlassButton } from '../design-system/components';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';

export const DepartmentOfficerDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const toast = useToastStore();
  const [section, setSection] = useDashboardSection('officer-overview');
  const [incidents, setIncidents] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any>(null);
  const [editCategory, setEditCategory] = useState('');
  const [editPriority, setEditPriority] = useState('medium');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [reviewDialog, setReviewDialog] = useState<{ mode: 'approve' | 'rework'; job: any } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [incRes, jobRes, statsRes, revRes, dashRes] = await Promise.allSettled([
        api.get('/incidents?limit=60'),
        api.get('/operations/assignments'),
        api.get('/analytics/overview'),
        api.get('/manager/completion-reviews'),
        api.get('/officer/dashboard'),
      ]);
      if (incRes.status === 'fulfilled') setIncidents(incRes.value.data?.data || []);
      if (jobRes.status === 'fulfilled') setJobs(jobRes.value.data?.data || []);
      if (statsRes.status === 'fulfilled') setAnalytics(statsRes.value.data?.data);
      if (revRes.status === 'fulfilled') setReviews(revRes.value.data?.data || []);
      if (dashRes.status === 'fulfilled') {
        const dd = dashRes.value.data?.data || {};
        setDashMetrics(dd.metrics || null);
        if (Array.isArray(dd.notifications)) setNotifications(dd.notifications);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await api.patch(`/incidents/${selected.id || selected._id}/verify-official`, {
        category: editCategory || selected.category,
        priority: editPriority,
        status: 'verified',
        notes: verifyNotes || 'Verified by Department Officer',
      });
      toast.success('Verified', 'Classification and priority updated with an audit log record.');
      setSelected(null);
      void loadData();
    } catch (err: any) {
      toast.error('Verification Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const handleEscalate = async (incId: string) => {
    try {
      await api.patch(`/incidents/${incId}/status`, { status: 'triaged', notes: 'Escalated by Department Officer for priority attention' });
      toast.warning('Escalated', 'Operational escalation recorded.');
      void loadData();
    } catch (err: any) {
      toast.error('Escalation Notice', err?.response?.data?.error?.message || 'Unable to escalate');
    }
  };

  const handleReviewDecision = async (notes: string) => {
    if (!reviewDialog) return;
    setBusy(true);
    const jobId = reviewDialog.job.id || reviewDialog.job._id;
    try {
      if (reviewDialog.mode === 'approve') {
        await api.post(`/manager/jobs/${jobId}/approve-completion`, { reviewRemarks: notes });
        toast.success('Completion Approved', 'Independent review recorded cleanly.');
      } else {
        await api.post(`/manager/jobs/${jobId}/request-rework`, { instructions: notes });
        toast.warning('Rework Requested', 'Returned to worker with corrective feedback.');
      }
      setReviewDialog(null);
      await loadData();
    } catch (err: any) {
      toast.error('Review Blocked', err?.response?.data?.error?.message || 'Permission or separation-of-duties restriction');
    } finally {
      setBusy(false);
    }
  };

  const s = analytics?.summary || {};
  const cols: DataColumn<any>[] = [
    { key: 'num', header: 'Ref', render: (r) => <span className="small font-monospace text-info">{r.incidentNumber}</span> },
    {
      key: 'title',
      header: 'Issue & Category',
      render: (r) => (
        <div>
          <div className="small fw-semibold">{r.title}</div>
          <div className="text-secondary text-capitalize" style={{ fontSize: '0.72rem' }}>{(r.category || '').replace(/_/g, ' ')}</div>
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.reportStatus || r.status} /> },
    { key: 'priority', header: 'Priority', render: (r) => <StatusBadge status={r.priority} type="priority" /> },
    {
      key: 'actions',
      header: 'Coordination',
      align: 'right',
      render: (r) => (
        <div className="d-flex justify-content-end gap-1">
          <GlassButton
            type="button"
            variant="ice"
            size="xs"
            onClick={() => {
              setSelected(r);
              setEditCategory(r.category);
              setEditPriority(r.priority || 'medium');
              setVerifyNotes('');
            }}
          >
            Verify / Triage
          </GlassButton>
          <GlassButton
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => void handleEscalate(r.id || r._id)}
          >
            Escalate
          </GlassButton>
        </div>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Incident Verification Workspace"
      subtitle="AI Analysis Inspection, Category Calibration & Department Triage Queue"
      activeSection={section}
      onSelectSection={setSection}
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'off-ver', label: 'Verification Queue', icon: 'bi-check2-square', variant: 'primary', onClick: () => setSection('report-verification') },
          { id: 'off-ai', label: 'AI Analysis Review', icon: 'bi-stars', variant: 'ice', onClick: () => setSection('ai-analysis-review') },
          { id: 'off-esc', label: 'Escalations', icon: 'bi-arrow-up-right-circle', variant: 'danger', onClick: () => setSection('escalations') },
          { id: 'off-map', label: 'Department Map', icon: 'bi-map', variant: 'secondary', onClick: () => navigate('/live-map') },
        ]}
        aiPrompts={[
          'Show incoming reports awaiting verification',
          'Check overdue department jobs & escalations',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'Pending Verification', value: dashMetrics?.pendingVerification ?? s.underReviewReports ?? 0, icon: 'bi-check2-square', accent: '#3B82F6' },
          { label: 'High Confidence AI', value: dashMetrics?.highConfidenceAI ?? 0, icon: 'bi-stars', accent: '#30D158' },
          { label: 'Low Confidence AI', value: dashMetrics?.lowConfidenceAI ?? 0, icon: 'bi-exclamation-circle', accent: '#FF9F0A' },
          { label: 'Verified Today', value: dashMetrics?.verifiedToday ?? s.verifiedReports ?? 0, icon: 'bi-patch-check', accent: '#7DB2FF' },
        ]}
      />

      {section === 'notifications' ? (
        <DataTable
          data={notifications}
          keyExtractor={(n) => n.id || n._id}
          columns={[
            { key: 't', header: 'Notification', render: (n) => <span className="small fw-semibold text-white">{n.title}</span> },
            { key: 'm', header: 'Message', render: (n) => <span className="small text-secondary">{n.message}</span> },
            { key: 'd', header: 'Date', render: (n) => <span className="small text-secondary">{new Date(n.createdAt).toLocaleString()}</span> },
          ]}
          emptyTitle="No Notifications"
          emptyMessage="Department triage alerts and escalations appear here."
        />
      ) : section === 'verification-analytics' ? (
        <CategoryDistributionChart title="Department Incident Breakdown" items={analytics?.byCategory || []} />
      ) : section === 'completion-review' ? (
        <PermissionGuard permissions={[PERMISSIONS.JOBS_REVIEW_COMPLETION]} renderAccessDenied>
          <DataTable
            data={reviews.filter((r) => r.jobStatus === 'COMPLETION_SUBMITTED')}
            keyExtractor={(r) => r.id || r._id}
            loading={loading}
            columns={[
              { key: 'ref', header: 'Incident', render: (r) => <span className="small font-monospace text-info">{r.incidentId?.incidentNumber}</span> },
              { key: 'title', header: 'Title', render: (r) => <span className="small fw-semibold">{r.incidentId?.title}</span> },
              { key: 'sum', header: 'Submitted Summary', render: (r) => <span className="small text-secondary">{r.completionSubmission?.workSummary || 'Pending inspection'}</span> },
              {
                key: 'act',
                header: 'Independent Review',
                align: 'right',
                render: (r) => {
                  const isSelf =
                    String(r.assignedTo?._id || r.assignedTo) === String(user?.id) ||
                    String(r.completionSubmission?.submittedBy) === String(user?.id);
                  return (
                    <div className="d-flex justify-content-end gap-1">
                      <GlassButton
                        type="button"
                        variant="success"
                        size="xs"
                        disabled={isSelf}
                        title={isSelf ? 'Separation of duties blocks self-approval' : 'Approve completion'}
                        onClick={() => setReviewDialog({ mode: 'approve', job: r })}
                      >
                        Approve
                      </GlassButton>
                      <GlassButton
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => setReviewDialog({ mode: 'rework', job: r })}
                      >
                        Rework
                      </GlassButton>
                    </div>
                  );
                },
              },
            ]}
            emptyTitle="No Completions Pending Review"
            emptyMessage="Submitted worker completions ready for independent verification appear here."
          />
        </PermissionGuard>
      ) : section === 'job-monitoring' ? (
        <DataTable
          data={jobs}
          keyExtractor={(j) => j.id || j._id}
          loading={loading}
          columns={[
            { key: 'ref', header: 'Incident', render: (j) => <span className="small text-info">{j.incidentId?.incidentNumber}</span> },
            { key: 'title', header: 'Work Order', render: (j) => <span className="small">{j.incidentId?.title}</span> },
            { key: 'status', header: 'Job Status', render: (j) => <StatusBadge status={j.jobStatus || j.status} /> },
          ]}
          emptyTitle="No Jobs Monitored"
          emptyMessage="Department worker assignments will appear here for progress monitoring."
        />
      ) : section === 'escalations' ? (
        <DataTable
          data={incidents.filter((i) => ['high', 'critical'].includes(i.priority) || i.slaBreached)}
          columns={cols}
          keyExtractor={(i) => i.id || i._id}
          loading={loading}
          emptyTitle="No Active Escalations"
          emptyMessage="High-priority and SLA-critical reports requiring rapid escalation appear here."
        />
      ) : (
        <div className="row g-3">
          <div className={selected ? 'col-12 col-xl-7' : 'col-12'}>
            <DataTable
              data={
                section === 'report-verification'
                  ? incidents.filter((i) => ['reported', 'triaged'].includes(i.status))
                  : section === 'ai-analysis-review'
                    ? incidents.filter((i) => i.ai?.confidence !== undefined || ['reported', 'triaged'].includes(i.status))
                    : section === 'evidence-inspection'
                      ? incidents.filter((i) => (i.evidenceIds?.length || 0) > 0 || i.status === 'reported')
                      : section === 'duplicate-reports'
                        ? incidents.filter((i) => i.cluster?.totalReports > 1 || i.status === 'triaged')
                        : section === 'verified-reports'
                          ? incidents.filter((i) => i.status === 'verified')
                          : section === 'rejected-reports'
                            ? incidents.filter((i) => i.status === 'rejected')
                            : section === 'department-queue'
                              ? incidents.filter((i) => ['verified', 'triaged', 'assigned', 'in_progress'].includes(i.status))
                              : section === 'operational-history'
                                ? incidents.filter((i) => ['resolved', 'closed', 'rejected'].includes(i.status))
                                : incidents
              }
              columns={cols}
              keyExtractor={(i) => i.id || i._id}
              loading={loading}
              searchPlaceholder="Search department reports..."
              searchFilter={(i, t) => `${i.incidentNumber} ${i.title} ${i.category}`.toLowerCase().includes(t)}
            />
          </div>
          {selected && (
            <div className="col-12 col-xl-5">
              <GlassSurface tier="ultra" depth="3d" glow className="p-4" style={{ borderRadius: '22px' }}>
              <form onSubmit={handleVerify}>
                <div className="d-flex justify-content-between mb-3">
                  <h6 className="fw-bold mb-0">Verify & Correct Classification</h6>
                  <button type="button" className="btn-close btn-close-white" onClick={() => setSelected(null)} />
                </div>
                <div className="small text-secondary mb-3">{selected.description}</div>
                <div className="mb-2">
                  <label className="form-label small text-secondary">Category</label>
                  <select className="form-select form-select-sm bg-dark text-light border-secondary" value={editCategory} onChange={(e) => setEditCategory(e.target.value)}>
                    {ALL_INCIDENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                <div className="mb-2">
                  <label className="form-label small text-secondary">Recommended Priority</label>
                  <select className="form-select form-select-sm bg-dark text-light border-secondary" value={editPriority} onChange={(e) => setEditPriority(e.target.value)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div className="mb-3">
                  <label className="form-label small text-secondary">Audit Verification Notes</label>
                  <textarea className="form-control form-control-sm bg-transparent text-light border-secondary" rows={3} value={verifyNotes} onChange={(e) => setVerifyNotes(e.target.value)} placeholder="Verify location, photo authenticity, or explain reclassification..." />
                </div>
                <GlassButton type="submit" variant="primary" size="sm" glow className="w-100">Confirm Verification</GlassButton>
              </form>
              </GlassSurface>
            </div>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(reviewDialog)}
        title={reviewDialog?.mode === 'approve' ? 'Approve Completion (Delegated)' : 'Request Field Rework'}
        message={
          reviewDialog?.mode === 'approve'
            ? 'Approve verified field completion independently.'
            : 'Specify rework instructions for the assigned field worker.'
        }
        confirmLabel={reviewDialog?.mode === 'approve' ? 'Approve Completion' : 'Send Rework Instructions'}
        variant={reviewDialog?.mode === 'approve' ? 'success' : 'warning'}
        requireReason={reviewDialog?.mode === 'rework'}
        loading={busy}
        onConfirm={handleReviewDecision}
        onCancel={() => setReviewDialog(null)}
      />
    </RoleDashboardLayout>
  );
};
