import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid, CategoryDistributionChart } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { StatusDoughnutChart } from '../components/charts/CosmicCharts';
import { ActivityTimeline } from '../components/shared/ActivityTimeline';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';
import { AuthenticatedEvidenceImage } from '../components/shared/AuthenticatedEvidenceImage';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { useToastStore } from '../stores/toastStore';
import { GlassSurface, GlassButton } from '../design-system/components';
import { downloadReportFile } from '../utils/downloadReport';
import { IntelligenceReportsCentre } from '../components/reports/IntelligenceReportsCentre';
import { UrbanIntelligencePanel } from '../components/analytics/UrbanIntelligencePanel';

export const DepartmentManagerDashboard: React.FC = () => {
  const toast = useToastStore();
  const navigate = useNavigate();
  const [section, setSection] = useDashboardSection('department-overview');
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unassigned, setUnassigned] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [overdueJobs, setOverdueJobs] = useState<any[]>([]);
  const [workers, setWorkers] = useState<any[]>([]);

  // Worker Assignment Workbench State
  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [eligibleWorkers, setEligibleWorkers] = useState<any[]>([]);
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [assignPriority, setAssignPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [assignDueAt, setAssignDueAt] = useState('');
  const [confirmAssignOpen, setConfirmAssignOpen] = useState(false);

  // Rework / Approve / Cancel / Reopen Review State
  const [reviewDetail, setReviewDetail] = useState<any>(null);
  const [aiVerification, setAiVerification] = useState<any>(null);
  const [verifyingAi, setVerifyingAi] = useState(false);
  const [reviewDialog, setReviewDialog] = useState<{ mode: 'approve' | 'rework'; job: any } | null>(null);
  const [jobActionDialog, setJobActionDialog] = useState<{ mode: 'cancel' | 'reopen'; job: any } | null>(null);
  const [historyDrawer, setHistoryDrawer] = useState<{ job: any; history: any[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, unRes, jobsRes, revRes, workRes, overdueRes, mgrAnRes, dashRes] = await Promise.allSettled([
        api.get('/analytics/overview'),
        api.get('/manager/jobs/unassigned'),
        api.get('/manager/jobs'),
        api.get('/manager/completion-reviews'),
        api.get('/manager/workers/eligible'),
        api.get('/manager/jobs/overdue'),
        api.get('/manager/analytics'),
        api.get('/manager/dashboard'),
      ]);
      const baseAnalytics = statsRes.status === 'fulfilled' ? statsRes.value.data?.data || {} : {};
      const mgrStats = mgrAnRes.status === 'fulfilled' ? mgrAnRes.value.data?.data || {} : {};
      setAnalytics({ ...baseAnalytics, ...mgrStats });
      if (dashRes.status === 'fulfilled') {
        const dd = dashRes.value.data?.data || {};
        setDashMetrics(dd.metrics || null);
        if (Array.isArray(dd.notifications)) setNotifications(dd.notifications);
      }
      if (unRes.status === 'fulfilled') setUnassigned(unRes.value.data?.data || []);
      if (jobsRes.status === 'fulfilled') setJobs(jobsRes.value.data?.data || []);
      if (revRes.status === 'fulfilled') setReviews(revRes.value.data?.data || []);
      if (workRes.status === 'fulfilled') setWorkers(workRes.value.data?.data || []);
      if (overdueRes.status === 'fulfilled') setOverdueJobs(overdueRes.value.data?.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openAssignmentWorkbench = async (incidentOrJob: any) => {
    setAssignTarget(incidentOrJob);
    setAssignPriority(incidentOrJob.priority || 'medium');
    setSelectedWorkerId('');
    const incId = incidentOrJob.incidentId?._id || incidentOrJob.incidentId || incidentOrJob.id || incidentOrJob._id;
    try {
      const res = await api.get(`/manager/workers/eligible?incidentId=${incId}`);
      const list = res.data?.data || [];
      setEligibleWorkers(list);
      const topEligible = list.find((w: any) => w.eligible);
      if (topEligible) setSelectedWorkerId(topEligible.id);
    } catch (err: any) {
      setEligibleWorkers([]);
      toast.error('Eligibility Lookup Failed', err?.response?.data?.error?.message || 'Unable to load eligible workers for this incident.');
    }
  };

  const executeAssignment = async (reason: string) => {
    if (!assignTarget || !selectedWorkerId) return;
    setBusy(true);
    const isReassign = Boolean(
      assignTarget.assignedTo &&
        assignTarget.jobStatus &&
        !['UNASSIGNED', 'DECLINED', 'CANCELLED'].includes(assignTarget.jobStatus),
    );
    const targetId = assignTarget.id || assignTarget._id;
    try {
      if (isReassign) {
        await api.post(`/manager/jobs/${targetId}/reassign`, {
          workerId: selectedWorkerId,
          priority: assignPriority,
          dueAt: assignDueAt || undefined,
          reason: reason || 'Reassigned by Department Manager',
        });
      } else {
        await api.post(`/manager/jobs/${targetId}/assign`, {
          workerId: selectedWorkerId,
          priority: assignPriority,
          dueAt: assignDueAt || undefined,
          reason: reason || 'Assigned by Department Manager',
        });
      }
      toast.success('Assignment Confirmed', 'Worker notified and atomic assignment history updated.');
      setConfirmAssignOpen(false);
      setAssignTarget(null);
      await loadAll();
    } catch (err: any) {
      toast.error('Assignment Blocked', err?.response?.data?.error?.message || 'Unable to assign worker.');
    } finally {
      setBusy(false);
    }
  };

  const inspectReview = async (job: any) => {
    const jid = job.id || job._id;
    setAiVerification(null);
    try {
      const [compRes, verRes] = await Promise.allSettled([
        api.get(`/manager/jobs/${jid}/completion`),
        api.get(`/manager/jobs/${jid}/verification`),
      ]);
      setReviewDetail(compRes.status === 'fulfilled' ? compRes.value.data?.data || { job } : { job });
      if (verRes.status === 'fulfilled' && verRes.value.data?.data?.verification) {
        setAiVerification(verRes.value.data.data.verification);
      }
    } catch {
      setReviewDetail({ job });
    }
  };

  const runAiVerificationCheck = async (job: any) => {
    const jid = job.id || job._id;
    setVerifyingAi(true);
    try {
      const res = await api.post(`/manager/jobs/${jid}/verification/run`, {});
      const v = res.data?.data?.verification;
      if (v) {
        setAiVerification(v);
        toast.info('AI Verification Advisory Ready', `Status: ${v.verificationStatus.replace(/_/g, ' ')}`);
      }
    } catch (err: any) {
      toast.warning('AI Verification Fallback', err?.response?.data?.error?.message || 'Manual visual review required.');
    } finally {
      setVerifyingAi(false);
    }
  };

  const handleReviewDecision = async (notes: string) => {
    if (!reviewDialog) return;
    setBusy(true);
    const jobId = reviewDialog.job.id || reviewDialog.job._id;
    try {
      if (reviewDialog.mode === 'approve') {
        await api.post(`/manager/jobs/${jobId}/approve-completion`, { reviewRemarks: notes });
        toast.success('Approved & Resolved', 'Completion verified and official PDF resolution dossier generated.');
      } else {
        await api.post(`/manager/jobs/${jobId}/request-rework`, { instructions: notes });
        toast.warning('Rework Requested', 'Field worker notified with your corrective instructions.');
      }
      setReviewDialog(null);
      setReviewDetail(null);
      await loadAll();
    } catch (err: any) {
      toast.error('Review Failed', err?.response?.data?.error?.message || 'Unable to process completion decision.');
    } finally {
      setBusy(false);
    }
  };

  const inspectHistory = async (job: any) => {
    try {
      const res = await api.get(`/manager/jobs/${job.id || job._id}/assignment-history`);
      const payload = res.data?.data;
      const entries = Array.isArray(payload) ? payload : payload?.assignmentHistory || [];
      setHistoryDrawer({ job, history: entries });
    } catch (err: any) {
      toast.error('History Unavailable', err?.response?.data?.error?.message || 'Unable to load assignment history.');
    }
  };

  const executeJobLifecycleAction = async (reason: string) => {
    if (!jobActionDialog) return;
    setBusy(true);
    const jobId = jobActionDialog.job.id || jobActionDialog.job._id;
    try {
      if (jobActionDialog.mode === 'cancel') {
        await api.post(`/manager/jobs/${jobId}/cancel`, { reason });
        toast.warning('Job Cancelled', 'Assignment cancelled cleanly and issue returned to department control.');
      } else {
        await api.post(`/manager/jobs/${jobId}/reopen`, { reason });
        toast.info('Issue Reopened', 'Report reopened for follow-up assignment.');
      }
      setJobActionDialog(null);
      await loadAll();
    } catch (err: any) {
      toast.error('Action Rejected', err?.response?.data?.error?.message || 'Unable to update job.');
    } finally {
      setBusy(false);
    }
  };

  const verifyReport = async (incidentId: string) => {
    try {
      await api.patch(`/incidents/${incidentId}/verify-official`, { status: 'verified', notes: 'Verified by Department Manager' });
      toast.success('Report Verified', 'Report verified for worker dispatch.');
      void loadAll();
    } catch (err: any) {
      toast.error('Verification Error', err?.response?.data?.error?.message || 'Failed');
    }
  };

  const s = analytics?.summary || {};
  const badges = {
    unassigned: unassigned.length,
    pendingApprovals: reviews.filter((r) => r.jobStatus === 'COMPLETION_SUBMITTED').length,
    rework: reviews.filter((r) => r.jobStatus === 'REWORK_REQUIRED').length,
    overdue: overdueJobs.length || s.overdueJobs || 0,
  };

  const jobColumns: DataColumn<any>[] = [
    {
      key: 'incident',
      header: 'Incident',
      render: (j) => (
        <div>
          <span className="small font-monospace text-info">{j.incidentId?.incidentNumber || 'JOB'}</span>
          <div className="small fw-semibold">{j.incidentId?.title || 'Field Job'}</div>
        </div>
      ),
    },
    {
      key: 'worker',
      header: 'Assigned Worker',
      render: (j) => (
        <span className="small">
          {j.assignedTo?.profile ? `${j.assignedTo.profile.firstName} ${j.assignedTo.profile.lastName}` : j.assignedTo?.email || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Job Status',
      render: (j) => <StatusBadge status={j.jobStatus || j.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      hideOnMobile: true,
      render: (j) => <StatusBadge status={j.priority} type="priority" />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (j) => (
        <div className="d-flex flex-wrap justify-content-end gap-1">
          {j.jobStatus === 'COMPLETION_SUBMITTED' && (
            <GlassButton
              type="button"
              variant="success"
              size="xs"
              onClick={() => void inspectReview(j)}
            >
              Review Completion
            </GlassButton>
          )}
          {!['APPROVED', 'CANCELLED'].includes(j.jobStatus) && (
            <>
              <GlassButton
                type="button"
                variant="ice"
                size="xs"
                onClick={() => void openAssignmentWorkbench(j)}
              >
                Reassign
              </GlassButton>
              <GlassButton
                type="button"
                variant="danger"
                size="xs"
                onClick={() => setJobActionDialog({ mode: 'cancel', job: j })}
              >
                Cancel
              </GlassButton>
            </>
          )}
          {['APPROVED', 'CANCELLED'].includes(j.jobStatus) && (
            <>
              {j.jobStatus === 'APPROVED' && (j.incidentId?._id || j.incidentId?.id || j.incidentId?.incidentNumber) && (
                <GlassButton
                  type="button"
                  variant="success"
                  size="xs"
                  icon="download"
                  onClick={() =>
                    void downloadReportFile({
                      kind: 'resolution',
                      incidentIdOrNumber: j.incidentId?.incidentNumber || j.incidentId?._id || j.incidentId?.id,
                      format: 'pdf',
                    }).catch((err: any) => toast.error('Download Failed', err?.message || 'Unable to download resolution PDF'))
                  }
                >
                  Resolution PDF
                </GlassButton>
              )}
              <GlassButton
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setJobActionDialog({ mode: 'reopen', job: j })}
              >
                Reopen
              </GlassButton>
            </>
          )}
          <GlassButton
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void inspectHistory(j)}
          >
            History
          </GlassButton>
        </div>
      ),
    },
  ];

  const unassignedCols: DataColumn<any>[] = [
    {
      key: 'ref',
      header: 'Reference',
      render: (r) => <span className="small font-monospace text-info">{r.incidentNumber}</span>,
    },
    {
      key: 'title',
      header: 'Issue & Location',
      render: (r) => (
        <div>
          <div className="small fw-semibold">{r.title}</div>
          <div className="text-secondary" style={{ fontSize: '0.72rem' }}>{r.location?.address}</div>
        </div>
      ),
    },
    { key: 'status', header: 'Report Status', render: (r) => <StatusBadge status={r.reportStatus || r.status} /> },
    { key: 'priority', header: 'Priority', render: (r) => <StatusBadge status={r.priority} type="priority" /> },
    {
      key: 'actions',
      header: 'Dispatch',
      align: 'right',
      render: (r) => (
        <div className="d-flex justify-content-end gap-1">
          {r.status === 'reported' && (
            <GlassButton type="button" variant="secondary" size="xs" onClick={() => void verifyReport(r.id || r._id)}>
              Verify
            </GlassButton>
          )}
          <GlassButton type="button" variant="primary" size="xs" onClick={() => void openAssignmentWorkbench(r)}>
            Assign Worker
          </GlassButton>
        </div>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Department Command Centre"
      subtitle="Priority Dispatch, Eligible Worker Allocation, SLA Monitoring & Completion Review Gate"
      activeSection={section}
      onSelectSection={setSection}
      badges={badges}
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'mgr-un', label: 'Assign Workers', icon: 'bi-person-check', variant: 'primary', onClick: () => setSection('worker-assignment') },
          { id: 'mgr-rev', label: 'Completion Reviews', icon: 'bi-patch-check', variant: 'ice', onClick: () => setSection('completion-approvals') },
          { id: 'mgr-wrk', label: 'Worker Workload', icon: 'bi-people-fill', variant: 'secondary', onClick: () => setSection('worker-management') },
          { id: 'mgr-rpt', label: 'Department Report', icon: 'bi-file-earmark-arrow-down', variant: 'secondary', onClick: () => setSection('intelligence-reports') },
          { id: 'mgr-map', label: 'Dept Live Map', icon: 'bi-map', variant: 'secondary', onClick: () => navigate('/live-map') },
        ]}
        aiPrompts={[
          'Show all unassigned issues in my department',
          'Find the best available field worker for the top urgent issue',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'Unassigned Issues', value: dashMetrics?.unassignedIssues ?? unassigned.length, icon: 'bi-exclamation-circle', accent: '#FF9F0A' },
          { label: 'Available Workers', value: dashMetrics?.activeWorkers ?? workers.filter((w) => w.eligible).length, icon: 'bi-person-check', accent: '#30D158' },
          { label: 'Active Jobs', value: dashMetrics?.inProgressJobs ?? s.activeJobs ?? 0, icon: 'bi-lightning', accent: '#3B82F6' },
          { label: 'Pending Reviews', value: dashMetrics?.pendingReviews ?? badges.pendingApprovals, icon: 'bi-patch-check', accent: '#7DB2FF' },
          { label: 'Rework Queue', value: dashMetrics?.reworkRequests ?? badges.rework, icon: 'bi-arrow-repeat', accent: '#FF6961' },
          { label: 'Overdue SLA', value: dashMetrics?.overdueJobs ?? s.overdueJobs ?? 0, icon: 'bi-alarm', accent: '#FF453A' },
          { label: 'Resolution Rate', value: `${s.resolutionRate ?? 0}%`, icon: 'bi-graph-up', accent: '#30D158' },
          { label: 'Avg Active Time', value: `${s.avgCompletionMinutes ?? 0}m`, icon: 'bi-stopwatch', accent: '#E6F0FF' },
        ]}
      />

      {section === 'intelligence-reports' ? (
        <IntelligenceReportsCentre defaultType="department_operational" />
      ) : section === 'notifications' ? (
        <DataTable
          data={notifications}
          keyExtractor={(n) => n.id || n._id}
          columns={[
            { key: 'title', header: 'Alert', render: (n) => <span className="small fw-semibold text-white">{n.title}</span> },
            { key: 'msg', header: 'Message', render: (n) => <span className="small text-secondary">{n.message}</span> },
            { key: 'time', header: 'Time', render: (n) => <span className="small text-secondary">{new Date(n.createdAt).toLocaleString()}</span> },
          ]}
          emptyTitle="No Department Notifications"
          emptyMessage="Incoming assignments, completion submissions, and escalations appear here."
        />
      ) : ['incoming-reports', 'unassigned-issues', 'worker-assignment'].includes(section) ? (
        <DataTable
          data={unassigned}
          columns={unassignedCols}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          searchPlaceholder="Search unassigned reports..."
          searchFilter={(r, t) => `${r.incidentNumber} ${r.title} ${r.category}`.toLowerCase().includes(t)}
          emptyTitle="Queue Clear"
          emptyMessage="All department reports currently have assigned workers."
        />
      ) : section === 'worker-management' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h5 className="fw-bold mb-3">Department Worker Availability & Workload</h5>
          <div className="row g-3">
            {workers.map((w) => (
              <div key={w.id} className="col-md-6 col-xl-4">
                <GlassSurface tier="soft" depth="flat" className="p-3 h-100" style={{ borderRadius: '16px' }}>
                  <div className="d-flex justify-content-between align-items-start mb-1">
                    <div className="fw-semibold">{w.name}</div>
                    <StatusBadge status={w.availabilityStatus} />
                  </div>
                  <div className="small text-secondary mb-2">{w.email}</div>
                  <div className="small">Active Workload: <strong>{w.activeJobs} / {w.maxConcurrentJobs}</strong></div>
                  <div className="small text-secondary">Skills: {(w.skills || []).join(', ') || 'General'}</div>
                </GlassSurface>
              </div>
            ))}
          </div>
        </GlassSurface>
      ) : section === 'department-analytics' ? (
        <div className="row g-3">
          <div className="col-12 col-xl-6">
            <CategoryDistributionChart title="Department Incident Breakdown" items={analytics?.byCategory || []} />
          </div>
          <div className="col-12 col-xl-6">
            <StatusDoughnutChart
              title="Department Job Status Split"
              items={Object.entries(
                jobs.reduce<Record<string, number>>((acc, j) => {
                  const st = j.jobStatus || 'ASSIGNED';
                  acc[st] = (acc[st] || 0) + 1;
                  return acc;
                }, {}),
              ).map(([status, count]) => ({ status, count }))}
            />
          </div>
          <div className="col-12">
            <ActivityTimeline
              title="Recent Department Dispatch & Review Activity"
              items={jobs.slice(0, 6).map((j) => ({
                id: j.id || j._id,
                title: `${j.incidentId?.incidentNumber || 'WORK-ORDER'} • ${(j.jobStatus || '').replace(/_/g, ' ')}`,
                subtitle: j.incidentId?.title || 'Department work assignment',
                timestamp: j.updatedAt
                  ? `${new Date(j.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`
                  : 'Recorded in Audit Log',
                icon: j.jobStatus === 'APPROVED' ? 'bi-check-circle' : 'bi-lightning',
                accent: j.jobStatus === 'APPROVED' ? '#21D98B' : '#7DB2FF',
              }))}
            />
          </div>
        </div>
      ) : (
        <DataTable
          data={
            section === 'completion-approvals'
              ? reviews.filter((r) => r.jobStatus === 'COMPLETION_SUBMITTED')
              : section === 'rework-queue'
                ? reviews.filter((r) => r.jobStatus === 'REWORK_REQUIRED')
                : section === 'overdue-jobs'
                  ? overdueJobs
                  : section === 'active-jobs'
                    ? jobs.filter((j) => ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'].includes(j.jobStatus))
                    : jobs
          }
          columns={jobColumns}
          keyExtractor={(j) => j.id || j._id}
          loading={loading}
          searchPlaceholder="Filter department jobs..."
          searchFilter={(j, t) => `${j.incidentId?.incidentNumber} ${j.incidentId?.title} ${j.jobStatus}`.toLowerCase().includes(t)}
          emptyTitle="No Work Orders Found"
          emptyMessage="No jobs currently match this operational filter."
        />
      )}

      <UrbanIntelligencePanel role="manager" onRefreshDashboard={() => void loadAll()} />

      {/* Completion Evidence Review Drawer */}
      {reviewDetail && (() => {
        const job = reviewDetail.job || {};
        const sub = job.completionSubmission || {};
        const evidenceObjects: any[] = [
          ...(Array.isArray(sub.evidenceIds) ? sub.evidenceIds : []),
          ...(Array.isArray(job.resolutionEvidence) ? job.resolutionEvidence : []),
        ].filter((e) => e && typeof e === 'object');
        const beforePhotoUrls: string[] = Array.from(
          new Set([
            ...(Array.isArray(sub.beforePhotos) ? sub.beforePhotos : []),
            ...evidenceObjects
              .filter((e) => e.phase === 'before')
              .map((e) => e.storageUrl || `/evidence/${e._id || e.id}`),
          ]),
        );
        const afterPhotoUrls: string[] = Array.from(
          new Set([
            ...(Array.isArray(sub.afterPhotos) ? sub.afterPhotos : []),
            ...evidenceObjects
              .filter((e) => e.phase !== 'before')
              .map((e) => e.storageUrl || `/evidence/${e._id || e.id}`),
          ]),
        );

        return (
          <div
            className="position-fixed top-0 end-0 h-100"
            style={{ width: 'min(520px, 100vw)', zIndex: 1085 }}
          >
            <GlassSurface
              tier="ultra"
              depth="3d"
              borderRadius={0}
              width="100%"
              height="100%"
              className="p-4 h-100"
              style={{ overflowY: 'auto' }}
            >
            <div className="d-flex justify-content-between align-items-center mb-3">
              <div>
                <div className="small font-monospace text-info">{job.incidentId?.incidentNumber || 'COMPLETION REVIEW'}</div>
                <h5 className="fw-bold mb-0">{job.incidentId?.title || 'Completion Review'}</h5>
              </div>
              <button type="button" className="btn-close btn-close-white" onClick={() => setReviewDetail(null)} />
            </div>

            <div className="glass-soft p-3 small mb-3 d-flex flex-column gap-1">
              <div><strong>Summary:</strong> {sub.workSummary || reviewDetail.session?.completionSummary || 'Not specified'}</div>
              <div><strong>Work Performed:</strong> {sub.workPerformed || 'Standard remediation completed'}</div>
              <div><strong>Materials Used:</strong> {(sub.materialsUsed || []).join(', ') || reviewDetail.session?.materialsUsed || 'None reported'}</div>
              <div><strong>Worker Remarks:</strong> {sub.remarks || reviewDetail.session?.inspectionNotes || 'None'}</div>
              <div><strong>Rework Cycles:</strong> {job.reworkCount ?? 0}</div>
              {job.reworkInstructions && (
                <div className="text-warning"><strong>Previous Rework Note:</strong> {job.reworkInstructions}</div>
              )}
              <div>
                <strong>Submitted:</strong>{' '}
                {sub.submittedAt
                  ? `${new Date(sub.submittedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`
                  : 'Just now'}
              </div>
              <div><strong>Active Work Duration:</strong> {Math.round((reviewDetail.session?.activeWorkSeconds || 0) / 60)} minutes</div>
            </div>

            {(beforePhotoUrls.length > 0 || afterPhotoUrls.length > 0) && (
              <div className="mb-3">
                <h6 className="small fw-bold text-uppercase text-secondary mb-2">Submitted Field Evidence</h6>
                <div className="row g-2">
                  {beforePhotoUrls.map((url, idx) => (
                    <div className="col-6" key={`before-${idx}`}>
                      <div className="small text-secondary mb-1">Before #{idx + 1}</div>
                      <AuthenticatedEvidenceImage src={url} alt={`Before evidence ${idx + 1}`} />
                    </div>
                  ))}
                  {afterPhotoUrls.map((url, idx) => (
                    <div className="col-6" key={`after-${idx}`}>
                      <div className="small text-secondary mb-1">After #{idx + 1}</div>
                      <AuthenticatedEvidenceImage src={url} alt={`After evidence ${idx + 1}`} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Advisory AI-Assisted Resolution Verification */}
            <div className="glass-soft p-3 mb-3 rounded-3" style={{ border: '1px solid rgba(100,210,255,0.28)' }}>
              <div className="d-flex justify-content-between align-items-center mb-2">
                <span className="small fw-bold text-info">
                  <i className="bi bi-cpu-fill me-1" /> AI Verification Advisory
                </span>
                <GlassButton
                  type="button"
                  variant="ice"
                  size="xs"
                  loading={verifyingAi}
                  onClick={() => void runAiVerificationCheck(job)}
                >
                  {aiVerification ? 'Re-run AI Check' : 'Run AI Before/After Check'}
                </GlassButton>
              </div>
              {aiVerification ? (
                <div className="small">
                  <div className="d-flex align-items-center gap-2 mb-1">
                    <span
                      className={`badge ${
                        aiVerification.verificationStatus === 'LIKELY_RESOLVED'
                          ? 'bg-success bg-opacity-25 text-success'
                          : aiVerification.verificationStatus === 'LIKELY_UNRESOLVED'
                          ? 'bg-danger bg-opacity-25 text-danger'
                          : 'bg-warning bg-opacity-25 text-warning'
                      }`}
                    >
                      {aiVerification.verificationStatus}
                    </span>
                    <span className="text-secondary" style={{ fontSize: '0.72rem' }}>
                      Confidence: {Math.round((aiVerification.confidence || 0) * 100)}% (Advisory Only)
                    </span>
                  </div>
                  <div className="text-light opacity-75" style={{ fontSize: '0.76rem' }}>
                    {aiVerification.explanation}
                  </div>
                </div>
              ) : (
                <div className="small text-secondary" style={{ fontSize: '0.74rem' }}>
                  Optional AI comparison checks after-repair photo against original baseline. Final approval remains human-controlled.
                </div>
              )}
            </div>

            <div className="d-flex gap-2 mb-3">
              <GlassButton
                type="button"
                variant="success"
                size="sm"
                className="flex-grow-1"
                onClick={() => setReviewDialog({ mode: 'approve', job })}
              >
                Approve & Resolve Report
              </GlassButton>
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                className="flex-grow-1"
                onClick={() => setReviewDialog({ mode: 'rework', job })}
              >
                Request Rework
              </GlassButton>
            </div>
            {(job.incidentId?.incidentNumber || job.incidentId?._id || job.incidentId?.id) && (
              <div className="d-flex flex-wrap gap-1 pt-2 border-top border-secondary border-opacity-25">
                {(['pdf', 'docx', 'xlsx', 'zip'] as const).map((fmt) => (
                  <GlassButton
                    key={`inc-exp-${fmt}`}
                    type="button"
                    variant="ghost"
                    size="xs"
                    icon="download"
                    onClick={() =>
                      void downloadReportFile({
                        kind: 'incident',
                        incidentIdOrNumber: job.incidentId?.incidentNumber || job.incidentId?._id || job.incidentId?.id,
                        format: fmt,
                      }).catch((err: any) => toast.error('Download Failed', err?.message || 'Unable to download'))
                    }
                  >
                    Case {fmt.toUpperCase()}
                  </GlassButton>
                ))}
              </div>
            )}
            </GlassSurface>
          </div>
        );
      })()}

      {/* Dedicated Worker Assignment / Reassignment Workbench Drawer (accessible from every section) */}
      {assignTarget && (
        <div
          className="position-fixed top-0 end-0 h-100"
          style={{ width: 'min(540px, 100vw)', zIndex: 1084 }}
        >
          <GlassSurface
            tier="ultra"
            depth="3d"
            borderRadius={0}
            width="100%"
            height="100%"
            className="p-4 h-100"
            style={{ overflowY: 'auto' }}
          >
            <div className="d-flex justify-content-between align-items-start mb-3">
              <div>
                <div className="small text-info fw-semibold">
                  {assignTarget.assignedTo ? 'REASSIGN FIELD WORKER' : 'ELIGIBLE WORKER RANKING'}
                </div>
                <h5 className="fw-bold mb-0">{assignTarget.title || assignTarget.incidentId?.title}</h5>
                <div className="small text-secondary font-monospace">
                  {assignTarget.incidentNumber || assignTarget.incidentId?.incidentNumber}
                </div>
              </div>
              <button type="button" className="btn-close btn-close-white" onClick={() => setAssignTarget(null)} />
            </div>

            <div className="row g-2 mb-3">
              <div className="col-md-6">
                <label className="form-label small text-secondary">Priority Override</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={assignPriority}
                  onChange={(e) => setAssignPriority(e.target.value as any)}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label small text-secondary">Due Deadline</label>
                <input
                  type="datetime-local"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  value={assignDueAt}
                  onChange={(e) => setAssignDueAt(e.target.value)}
                />
              </div>
            </div>

            {eligibleWorkers.length === 0 ? (
              <div className="glass-soft p-3 small text-warning mb-3">
                No field workers found in your department/tenant scope. Verify active worker accounts or availability settings.
              </div>
            ) : (
              <div className="d-flex flex-column gap-2 mb-3" style={{ maxHeight: 420, overflowY: 'auto' }}>
                {eligibleWorkers.map((w, idx) => (
                  <label
                    key={w.id}
                    className={`glass-soft p-3 d-flex justify-content-between align-items-start gap-2 ${!w.eligible ? 'opacity-50' : ''}`}
                    style={{
                      cursor: w.eligible ? 'pointer' : 'not-allowed',
                      borderColor: selectedWorkerId === w.id ? '#3B82F6' : undefined,
                    }}
                  >
                    <div className="d-flex gap-2 align-items-start">
                      <input
                        type="radio"
                        name="workerPickDrawer"
                        disabled={!w.eligible}
                        checked={selectedWorkerId === w.id}
                        onChange={() => setSelectedWorkerId(w.id)}
                        className="mt-1"
                      />
                      <div>
                        <div className="fw-semibold small">
                          {w.name}
                          {idx === 0 && w.eligible && (
                            <span className="badge bg-info text-dark ms-2">Top Match ({w.recommendationScore}/100)</span>
                          )}
                        </div>
                        <div className="text-secondary" style={{ fontSize: '0.75rem' }}>
                          {w.departmentName} · Active Jobs: {w.activeJobs}/{w.maxConcurrentJobs}
                          {w.distanceKm !== undefined ? ` · ${w.distanceKm} km away` : ''}
                        </div>
                        <div className="text-secondary" style={{ fontSize: '0.72rem' }}>
                          Skills: {(w.skills || []).join(', ') || 'General'} · Areas: {(w.serviceAreas || []).join(', ') || 'Districtwide'}
                        </div>
                        {w.scoreBreakdown && (
                          <div className="text-info mt-1" style={{ fontSize: '0.68rem' }}>
                            Score: Skill {w.scoreBreakdown.skill} + Avail {w.scoreBreakdown.availability} + Load {w.scoreBreakdown.workload} + Area {w.scoreBreakdown.serviceArea} + Dist {w.scoreBreakdown.distance}
                          </div>
                        )}
                        {w.ineligibilityReason && (
                          <div className="text-danger small mt-1">{w.ineligibilityReason}</div>
                        )}
                      </div>
                    </div>
                    <StatusBadge status={w.eligible ? w.availabilityStatus : 'unavailable'} />
                  </label>
                ))}
              </div>
            )}

            <GlassButton
              type="button"
              variant="primary"
              size="sm"
              disabled={!selectedWorkerId}
              glow
              className="w-100"
              onClick={() => setConfirmAssignOpen(true)}
            >
              {assignTarget.assignedTo ? 'Confirm Worker Reassignment' : 'Confirm Worker Assignment'}
            </GlassButton>
          </GlassSurface>
        </div>
      )}

      {/* Assignment History Drawer */}
      {historyDrawer && (
        <div
          className="position-fixed top-0 end-0 h-100"
          style={{ width: 'min(480px, 100vw)', zIndex: 1086 }}
        >
          <GlassSurface
            tier="ultra"
            depth="3d"
            borderRadius={0}
            width="100%"
            height="100%"
            className="p-4 h-100"
            style={{ overflowY: 'auto' }}
          >
          <div className="d-flex justify-content-between align-items-center mb-3">
            <div>
              <div className="small font-monospace text-info">{historyDrawer.job?.incidentId?.incidentNumber}</div>
              <h5 className="fw-bold mb-0">Assignment & Audit History</h5>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={() => setHistoryDrawer(null)} />
          </div>
          {historyDrawer.history.length === 0 ? (
            <p className="small text-secondary">No recorded assignment history entries yet.</p>
          ) : (
            <div className="d-flex flex-column gap-2">
              {historyDrawer.history.map((h: any, idx: number) => (
                <div key={idx} className="glass-soft p-3 small" style={{ borderRadius: 12 }}>
                  <div className="d-flex justify-content-between">
                    <strong className="text-uppercase text-info">{h.action}</strong>
                    <span className="text-secondary">
                      {h.timestamp ? `${new Date(h.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : ''}
                    </span>
                  </div>
                  {h.reason && <div className="mt-1">{h.reason}</div>}
                </div>
              ))}
            </div>
          )}
          </GlassSurface>
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(jobActionDialog)}
        title={jobActionDialog?.mode === 'cancel' ? 'Cancel Job Assignment' : 'Reopen Civic Issue'}
        message={
          jobActionDialog?.mode === 'cancel'
            ? 'Cancelling returns the incident to department supervision and ends active field execution.'
            : 'Reopening restores the issue for new department triage and field dispatch.'
        }
        confirmLabel={jobActionDialog?.mode === 'cancel' ? 'Cancel Job' : 'Reopen Issue'}
        variant={jobActionDialog?.mode === 'cancel' ? 'danger' : 'warning'}
        requireReason
        loading={busy}
        onConfirm={executeJobLifecycleAction}
        onCancel={() => setJobActionDialog(null)}
      />

      <ConfirmationDialog
        open={confirmAssignOpen}
        title="Confirm Worker Assignment"
        message="This assigns the selected field worker atomically and records an immutable audit trail entry."
        confirmLabel="Dispatch Worker"
        auditSummary="Requires manager confirmation; auto-notifies assignee."
        loading={busy}
        onConfirm={executeAssignment}
        onCancel={() => setConfirmAssignOpen(false)}
      />

      <ConfirmationDialog
        open={Boolean(reviewDialog)}
        title={reviewDialog?.mode === 'approve' ? 'Approve Completed Work' : 'Request Field Rework'}
        message={
          reviewDialog?.mode === 'approve'
            ? 'Approving generates an official Resolution PDF, notifies the citizen, and marks the civic report RESOLVED.'
            : 'Specify rework instructions; the field worker will be notified and active timing will pause until resumed.'
        }
        confirmLabel={reviewDialog?.mode === 'approve' ? 'Approve & Mark Resolved' : 'Send Rework Instructions'}
        variant={reviewDialog?.mode === 'approve' ? 'success' : 'warning'}
        requireReason={reviewDialog?.mode === 'rework'}
        loading={busy}
        onConfirm={handleReviewDecision}
        onCancel={() => setReviewDialog(null)}
      />
    </RoleDashboardLayout>
  );
};
