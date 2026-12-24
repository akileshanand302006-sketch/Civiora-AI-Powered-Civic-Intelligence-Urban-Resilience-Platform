import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { StatusBadge } from '../components/shared/StatusBadge';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';
import { AuthenticatedEvidenceImage } from '../components/shared/AuthenticatedEvidenceImage';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';
import { GlassSurface, GlassButton } from '../design-system/components';
import { useLiveLocation } from '../hooks/useLiveLocation';
import { LocationAccuracyBadge } from '../components/location/LocationAccuracyBadge';
import { IntelligenceReportsCentre } from '../components/reports/IntelligenceReportsCentre';
import {
  cacheWorkerJobsOffline,
  enqueueOfflineJobMutation,
  flushOfflineJobQueue,
  listOfflineQueuedMutations,
  readCachedWorkerJobs,
} from '../services/offlineWorkQueue';

type ActionDialogState =
  | { type: 'decline' | 'pause' | 'block'; job: any }
  | null;

export const FieldWorkerDashboard: React.FC = () => {
  const { user, updateUser } = useAuthStore();
  const toast = useToastStore();
  const [section, setSection] = useDashboardSection('worker-overview');
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const selectedJobRef = useRef<any>(null);
  selectedJobRef.current = selectedJob;
  const [jobHistory, setJobHistory] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [dialog, setDialog] = useState<ActionDialogState>(null);
  const [busy, setBusy] = useState(false);

  // Progress & Completion Form States
  const [progressNotes, setProgressNotes] = useState('');
  const [progressPct, setProgressPct] = useState(50);
  const [workSummary, setWorkSummary] = useState('');
  const [workPerformed, setWorkPerformed] = useState('');
  const [materialsUsed, setMaterialsUsed] = useState('');
  const [remarks, setRemarks] = useState('');
  const [beforeEvidenceId, setBeforeEvidenceId] = useState<string>('');
  const [afterEvidenceId, setAfterEvidenceId] = useState<string>('');
  const [beforePreviewUrl, setBeforePreviewUrl] = useState<string>('');
  const [afterPreviewUrl, setAfterPreviewUrl] = useState<string>('');
  const [trackingState, setTrackingState] = useState<'ACTIVE_ON_SHIFT' | 'EN_ROUTE' | 'ON_SITE' | 'PAUSED'>('ACTIVE_ON_SHIFT');
  const {
    state: liveLocationState,
    isWatching: isTrackingShift,
    startTracking,
    stopTracking,
  } = useLiveLocation({ minIntervalMs: 4000, autoResolveAddress: false });

  // Sync authorized worker location updates only while shift tracking is active
  useEffect(() => {
    if (!isTrackingShift || !liveLocationState.location || !liveLocationState.location.isValidated) {
      return;
    }
    const reading = liveLocationState.location;
    void api
      .post('/locations/work-session', {
        coordinates: [reading.longitude, reading.latitude],
        accuracyMeters: reading.accuracy,
        speedKmph: typeof reading.speed === 'number' && reading.speed >= 0 ? Number((reading.speed * 3.6).toFixed(1)) : undefined,
        headingDeg: typeof reading.heading === 'number' && reading.heading >= 0 ? Math.round(reading.heading) : undefined,
        assignmentId: selectedJob ? (selectedJob.id || selectedJob._id) : undefined,
        consentGranted: true,
        trackingState,
      })
      .catch(() => {});
  }, [isTrackingShift, liveLocationState.location, selectedJob, trackingState]);

  const handleTrackingStateChange = async (newState: 'ACTIVE_ON_SHIFT' | 'EN_ROUTE' | 'ON_SITE' | 'PAUSED') => {
    setTrackingState(newState);
    if (isTrackingShift) {
      await api.patch('/locations/work-session/state', { trackingState: newState }).catch(() => {});
      toast.info('Tracking State Updated', `Live shift status set to ${newState.replace('_', ' ')}.`);
    }
  };

  const toggleShiftTracking = async () => {
    if (isTrackingShift) {
      stopTracking();
      await api.delete('/locations/work-session').catch(() => {});
      toast.info('Tracking Stopped', 'Live field location sharing has been turned off.');
    } else {
      startTracking();
      toast.success('Shift Tracking Active', 'Your verified field coordinates are shared only during active duty.');
    }
  };

  const syncOfflineQueue = useCallback(async () => {
    setSyncingQueue(true);
    try {
      const res = await flushOfflineJobQueue();
      const remaining = await listOfflineQueuedMutations();
      setOfflineQueueCount(remaining.length);
      if (res.syncedCount > 0) {
        toast.success('Offline Actions Synced', `${res.syncedCount} queued field update(s) revalidated and saved.`);
      }
      if (res.conflicts.length > 0) {
        toast.warning('Sync Conflict Resolved', `${res.conflicts[0]?.actionLabel}: ${res.conflicts[0]?.error}`);
      }
    } finally {
      setSyncingQueue(false);
    }
  }, [toast]);

  useEffect(() => {
    void listOfflineQueuedMutations().then((items) => setOfflineQueueCount(items.length));
    const goOn = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const goOff = () => setIsOnline(false);
    window.addEventListener('online', goOn);
    window.addEventListener('offline', goOff);
    return () => {
      window.removeEventListener('online', goOn);
      window.removeEventListener('offline', goOff);
    };
  }, [syncOfflineQueue]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    const cacheId = user?.id || 'worker';
    try {
      const [jobsRes, statsRes, notifRes, dashRes] = await Promise.allSettled([
        api.get('/worker/jobs'),
        api.get('/analytics/overview'),
        api.get('/notifications'),
        api.get('/worker/dashboard'),
      ]);
      if (jobsRes.status === 'fulfilled') {
        const list = jobsRes.value.data?.data || [];
        setJobs(list);
        void cacheWorkerJobsOffline(cacheId, list);
        const currentSelected = selectedJobRef.current;
        if (currentSelected) {
          const fresh = list.find((j: any) => (j.id || j._id) === (currentSelected.id || currentSelected._id));
          if (fresh) setSelectedJob(fresh);
        }
      } else {
        const cached = await readCachedWorkerJobs(cacheId);
        if (cached.jobs.length > 0) setJobs(cached.jobs);
      }
      if (statsRes.status === 'fulfilled') setAnalytics(statsRes.value.data?.data);
      if (dashRes.status === 'fulfilled') setDashMetrics(dashRes.value.data?.data?.metrics || null);
      if (notifRes.status === 'fulfilled') {
        const rawNotifs = notifRes.value.data?.data;
        setNotifications(Array.isArray(rawNotifs) ? rawNotifs : rawNotifs?.notifications || []);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const loadHistory = async (jobId: string) => {
    try {
      const res = await api.get(`/worker/jobs/${jobId}/work-history`);
      setJobHistory(res.data?.data || null);
    } catch {
      setJobHistory(null);
    }
  };

  const openJob = (job: any) => {
    setSelectedJob(job);
    setProgressNotes('');
    setWorkSummary(job.completionSubmission?.workSummary || '');
    setWorkPerformed(job.completionSubmission?.workPerformed || '');
    setMaterialsUsed(
      Array.isArray(job.completionSubmission?.materialsUsed)
        ? job.completionSubmission.materialsUsed.join(', ')
        : '',
    );
    setRemarks(job.completionSubmission?.remarks || '');
    setBeforeEvidenceId('');
    setAfterEvidenceId('');
    setBeforePreviewUrl(job.completionSubmission?.beforePhotos?.[0] || '');
    setAfterPreviewUrl(job.completionSubmission?.afterPhotos?.[0] || '');
    void loadHistory(job.id || job._id);
  };

  const markNotificationRead = async (notifId: string) => {
    try {
      await api.patch(`/notifications/${notifId}/read`);
      setNotifications((prev) =>
        prev.map((n) => ((n.id || n._id) === notifId ? { ...n, isRead: true } : n)),
      );
    } catch {
      // ignore transient read failure
    }
  };

  const markAllNotificationsRead = async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore transient error
    }
  };

  const runWorkerAction = async (jobId: string, endpoint: string, body: Record<string, any> = {}, successMsg: string) => {
    setBusy(true);
    if (!isOnline) {
      await enqueueOfflineJobMutation({
        jobId,
        endpoint: `/worker/jobs/${jobId}/${endpoint}`,
        method: 'POST',
        payload: body,
        actionLabel: `${endpoint} (${jobId.slice(-6)})`,
      });
      const queued = await listOfflineQueuedMutations();
      setOfflineQueueCount(queued.length);
      setDialog(null);
      setBusy(false);
      toast.info('Saved to Offline Queue', 'Action queued in IndexedDB and will sync automatically when online.');
      return;
    }
    try {
      await api.post(`/worker/jobs/${jobId}/${endpoint}`, body);
      toast.success('Updated', successMsg);
      setDialog(null);
      await loadJobs();
      await loadHistory(jobId);
    } catch (err: any) {
      if (!err?.response) {
        await enqueueOfflineJobMutation({
          jobId,
          endpoint: `/worker/jobs/${jobId}/${endpoint}`,
          method: 'POST',
          payload: body,
          actionLabel: `${endpoint} (${jobId.slice(-6)})`,
        });
        const queued = await listOfflineQueuedMutations();
        setOfflineQueueCount(queued.length);
        setDialog(null);
        toast.info('Queued Offline', 'Network unavailable; action queued in IndexedDB for revalidation.');
      } else {
        toast.error('Action Rejected', err?.response?.data?.error?.message || 'Unable to update job.');
      }
    } finally {
      setBusy(false);
    }
  };

  const uploadEvidenceFile = async (incidentId: string, phase: 'before' | 'after', file: File) => {
    const fd = new FormData();
    fd.append('image', file);
    fd.append('incidentId', incidentId);
    fd.append('phase', phase);
    const res = await api.post('/evidence/upload', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data?.data?.id || res.data?.data?._id;
  };

  const handleUploadEvidence = async (phase: 'before' | 'after', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedJob) return;
    const incId = selectedJob.incidentId?._id || selectedJob.incidentId;
    try {
      const evId = await uploadEvidenceFile(incId, phase, file);
      const localPreview = URL.createObjectURL(file);
      if (phase === 'before') {
        setBeforeEvidenceId(evId);
        setBeforePreviewUrl(localPreview);
      } else {
        setAfterEvidenceId(evId);
        setAfterPreviewUrl(localPreview);
      }
      toast.success('Photo Uploaded', `${phase.toUpperCase()} evidence stored securely.`);
    } catch (err: any) {
      toast.error('Upload Failed', err?.response?.data?.error?.message || 'Could not upload photo');
    }
  };

  const handleSubmitCompletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;
    const evidenceIds = [beforeEvidenceId, afterEvidenceId].filter(Boolean);
    await runWorkerAction(
      selectedJob.id || selectedJob._id,
      'submit-completion',
      {
        workSummary,
        workPerformed: workPerformed || workSummary,
        materialsUsed: materialsUsed.split(',').map((s) => s.trim()).filter(Boolean),
        evidenceIds,
        remarks,
      },
      'Completion submitted cleanly for Manager approval.',
    );
  };

  const handleAvailabilityChange = async (availabilityStatus: string) => {
    try {
      await api.patch('/users/me/availability', { availabilityStatus });
      updateUser({ availabilityStatus: availabilityStatus as any });
      toast.success('Availability Updated', `Status set to ${availabilityStatus}.`);
    } catch {
      toast.error('Update Failed', 'Could not change availability');
    }
  };

  const filterBySection = (list: any[]) => {
    switch (section) {
      case 'new-assignments': return list.filter((j) => j.jobStatus === 'ASSIGNED');
      case 'accepted-jobs': return list.filter((j) => j.jobStatus === 'ACCEPTED');
      case 'in-progress': return list.filter((j) => j.jobStatus === 'IN_PROGRESS');
      case 'paused-jobs': return list.filter((j) => ['PAUSED', 'BLOCKED'].includes(j.jobStatus));
      case 'pending-completion': return list.filter((j) => j.jobStatus === 'COMPLETION_SUBMITTED');
      case 'rework-requests': return list.filter((j) => j.jobStatus === 'REWORK_REQUIRED');
      case 'work-history': return list.filter((j) => ['APPROVED', 'DECLINED', 'CANCELLED'].includes(j.jobStatus));
      default: return list;
    }
  };

  const visibleJobs = filterBySection(jobs);
  const summary = analytics?.summary || {};
  const counts = {
    newAssignments: jobs.filter((j) => j.jobStatus === 'ASSIGNED').length,
    rework: jobs.filter((j) => j.jobStatus === 'REWORK_REQUIRED').length,
  };

  return (
    <RoleDashboardLayout
      title="Field Operations Workspace"
      activeSection={section}
      onSelectSection={setSection}
      badges={counts}
      headerRight={
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span
            className={`badge rounded-pill px-2 py-1 ${isOnline ? 'bg-success bg-opacity-25 text-success' : 'bg-danger bg-opacity-25 text-danger'}`}
            style={{ fontSize: '0.72rem' }}
          >
            <i className={`bi ${isOnline ? 'bi-wifi' : 'bi-wifi-off'} me-1`} />
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>
          {offlineQueueCount > 0 && (
            <GlassButton
              type="button"
              variant="ice"
              size="xs"
              loading={syncingQueue}
              icon="arrow-repeat"
              onClick={() => void syncOfflineQueue()}
            >
              Sync Queue ({offlineQueueCount})
            </GlassButton>
          )}
          <LocationAccuracyBadge reading={liveLocationState.location} status={liveLocationState.status} />
          <GlassButton
            type="button"
            onClick={() => void toggleShiftTracking()}
            variant={isTrackingShift ? 'success' : 'ice'}
            size="xs"
            icon={isTrackingShift ? 'broadcast-pin' : 'geo-alt'}
            style={{ fontSize: '0.76rem' }}
          >
            {isTrackingShift ? 'Live Shift On' : 'Share Shift GPS'}
          </GlassButton>
          {isTrackingShift && (
            <select
              aria-label="Live Tracking State"
              className="form-select form-select-sm glass-soft text-info border-info border-opacity-50"
              style={{ width: 'auto', fontSize: '0.76rem' }}
              value={trackingState}
              onChange={(e) => void handleTrackingStateChange(e.target.value as any)}
            >
              <option value="ACTIVE_ON_SHIFT" className="bg-dark">On Shift</option>
              <option value="EN_ROUTE" className="bg-dark">En Route</option>
              <option value="ON_SITE" className="bg-dark">On Site</option>
              <option value="PAUSED" className="bg-dark">Paused</option>
            </select>
          )}
          <select
            aria-label="Worker Availability"
            className="form-select form-select-sm glass-soft text-light border-secondary"
            style={{ width: 'auto' }}
            value={user?.availabilityStatus || 'available'}
            onChange={(e) => void handleAvailabilityChange(e.target.value)}
          >
            <option value="available" className="bg-dark">Available</option>
            <option value="busy" className="bg-dark">Busy</option>
            <option value="off_duty" className="bg-dark">Off Duty</option>
          </select>
        </div>
      }
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'wrk-new', label: 'New Assignments', icon: 'bi-bell-fill', variant: 'primary', onClick: () => setSection('new-assignments') },
          { id: 'wrk-act', label: 'Active Work Session', icon: 'bi-play-circle', variant: 'success', onClick: () => setSection('in-progress') },
          { id: 'wrk-sub', label: 'Submit Completion', icon: 'bi-check2-circle', variant: 'ice', onClick: () => setSection('pending-completion') },
          { id: 'wrk-rew', label: 'Rework Requests', icon: 'bi-arrow-counterclockwise', variant: 'danger', onClick: () => setSection('rework-requests') },
        ]}
        aiPrompts={[
          'What jobs are assigned to me right now?',
          'Show my recent completed job history',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'New Assignments', value: dashMetrics?.pendingAcceptance ?? counts.newAssignments, icon: 'bi-bell-fill', accent: '#7DB2FF' },
          { label: 'Active Jobs', value: dashMetrics?.active ?? jobs.filter((j) => ['ACCEPTED', 'IN_PROGRESS'].includes(j.jobStatus)).length, icon: 'bi-play-circle', accent: '#3B82F6' },
          { label: 'Pending Approval', value: jobs.filter((j) => j.jobStatus === 'COMPLETION_SUBMITTED').length, icon: 'bi-hourglass-split', accent: '#FF9F0A' },
          { label: 'Rework Requests', value: counts.rework, icon: 'bi-arrow-repeat', accent: '#FF453A' },
          { label: 'Completed Jobs', value: jobs.filter((j) => j.jobStatus === 'APPROVED').length, icon: 'bi-check-circle-fill', accent: '#30D158' },
          { label: 'Active Work Hours', value: `${summary.totalActiveWorkHours ?? 0}h`, icon: 'bi-stopwatch', accent: '#E6F0FF' },
        ]}
      />

      {section === 'my-profile' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h5 className="fw-bold mb-2">Worker Profile & Department Assignment</h5>
          <p className="small text-secondary">Skills: {(user?.skills || []).join(', ') || 'General Civic Maintenance'}</p>
          <p className="small text-secondary mb-0">
            Account Status: <StatusBadge status={user?.accountStatus || 'active'} />
          </p>
        </GlassSurface>
      ) : section === 'intelligence-reports' ? (
        <IntelligenceReportsCentre defaultType="worker_performance" />
      ) : section === 'notifications' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="fw-bold mb-0">Field Worker Notifications</h5>
            <div className="d-flex gap-2">
              {notifications.some((n) => !n.isRead) && (
                <GlassButton type="button" variant="ice" size="sm" onClick={() => void markAllNotificationsRead()}>
                  Mark All Read
                </GlassButton>
              )}
              <GlassButton type="button" variant="secondary" size="sm" onClick={() => void loadJobs()}>
                Refresh
              </GlassButton>
            </div>
          </div>
          {notifications.length === 0 ? (
            <p className="small text-secondary mb-0">No dispatch or rework alerts received yet.</p>
          ) : (
            <div className="d-flex flex-column gap-2">
              {notifications.map((n: any) => {
                const nid = n.id || n._id;
                return (
                  <div
                    key={nid}
                    className={`glass-soft p-3 d-flex justify-content-between align-items-start gap-2 ${
                      !n.isRead ? 'border border-info border-opacity-50' : ''
                    }`}
                    style={{ borderRadius: 12 }}
                  >
                    <div>
                      <div className="small fw-bold">{n.title}</div>
                      <div className="small text-secondary">{n.message || n.body}</div>
                      <div className="text-secondary mt-1" style={{ fontSize: '0.72rem' }}>
                        {n.createdAt ? new Date(n.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''} IST
                      </div>
                    </div>
                    {!n.isRead && (
                      <GlassButton
                        type="button"
                        variant="ice"
                        size="xs"
                        onClick={() => void markNotificationRead(nid)}
                      >
                        Mark Read
                      </GlassButton>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </GlassSurface>
      ) : (
        <div className="row g-3">
          {/* Job Cards Grid (Mobile-First) */}
          <div className={selectedJob ? 'col-12 col-xl-6' : 'col-12'}>
            {loading ? (
              <GlassSurface tier="medium" depth="subtle" className="p-4 text-center text-secondary" style={{ borderRadius: '20px' }}>Loading assigned work orders...</GlassSurface>
            ) : visibleJobs.length === 0 ? (
              <GlassSurface tier="medium" depth="subtle" className="p-5 text-center" style={{ borderRadius: '20px' }}>
                <i className="bi bi-check2-circle fs-1 text-secondary d-block mb-2" />
                <h6 className="fw-bold">No Jobs in This Queue</h6>
                <p className="small text-secondary mb-0">Assigned work orders appear here immediately when dispatched by your manager.</p>
              </GlassSurface>
            ) : (
              <div className="d-flex flex-column gap-3">
                {visibleJobs.map((job) => {
                  const inc = job.incidentId || {};
                  const coords = inc.location?.coordinates;
                  return (
                    <GlassSurface
                      key={job.id || job._id}
                      tier="floating"
                      depth="subtle"
                      interactive
                      className="p-3"
                      onClick={() => openJob(job)}
                      style={{
                        borderRadius: '18px',
                        borderColor: (selectedJob?.id || selectedJob?._id) === (job.id || job._id) ? '#3B82F6' : undefined,
                      }}
                    >
                      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                        <div>
                          <span className="small font-monospace text-info me-2">{inc.incidentNumber || 'WORK-ORDER'}</span>
                          <StatusBadge status={job.jobStatus} />
                        </div>
                        <StatusBadge status={job.priority} type="priority" />
                      </div>
                      <h6 className="fw-bold mb-1">{inc.title || 'Assigned Civic Repair'}</h6>
                      <div className="small text-secondary mb-2">
                        <span className="text-capitalize">{(inc.category || '').replace(/_/g, ' ')}</span> · {inc.location?.address || 'Location attached'}
                      </div>
                      {job.jobStatus === 'REWORK_REQUIRED' && job.reworkInstructions && (
                        <div className="alert alert-warning py-2 px-3 small mb-2">
                          <strong>Rework Instructions:</strong> {job.reworkInstructions}
                        </div>
                      )}
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-secondary pt-2 border-top border-secondary border-opacity-25">
                        <span>Due: {job.dueAtIST || 'Standard SLA'} IST</span>
                        <span>Dept: {job.departmentId?.name || 'Municipal Ops'}</span>
                        {coords?.length === 2 && (
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${coords[1]},${coords[0]}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm rounded-pill py-0 px-3"
                            style={{
                              background: 'rgba(59, 130, 246, 0.25)',
                              color: '#E6F0FF',
                              border: 'none',
                            }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <i className="bi bi-compass me-1" />
                            Navigate
                          </a>
                        )}
                      </div>
                    </GlassSurface>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Job Execution & Completion Panel */}
          {selectedJob && (
            <div className="col-12 col-xl-6">
              <GlassSurface tier="ultra" depth="3d" className="p-4">
                <div className="d-flex justify-content-between align-items-start mb-3">
                  <div>
                    <div className="small font-monospace text-info">{selectedJob.incidentId?.incidentNumber}</div>
                    <h5 className="fw-bold mb-1">{selectedJob.incidentId?.title}</h5>
                    <StatusBadge status={selectedJob.jobStatus} size="md" />
                  </div>
                  <button type="button" className="btn-close btn-close-white" onClick={() => setSelectedJob(null)} />
                </div>

                <p className="small text-secondary mb-3">{selectedJob.incidentId?.description}</p>
                <div className="glass-soft p-3 small mb-3">
                  <div><strong>Department Contact:</strong> {selectedJob.departmentId?.contactEmail || 'Operations Desk'}</div>
                  <div><strong>Assigned:</strong> {selectedJob.assignedAtIST || 'Recently'} IST</div>
                  <div><strong>Due SLA:</strong> {selectedJob.dueAtIST || '4 Hours'} IST</div>
                </div>

                {/* Action Controls Based Strictly on Server Job Status */}
                <div className="d-flex flex-wrap gap-2 mb-4">
                  {selectedJob.jobStatus === 'ASSIGNED' && (
                    <>
                      <GlassButton
                        type="button"
                        variant="success"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void runWorkerAction(
                            selectedJob.id || selectedJob._id,
                            'accept',
                            {},
                            'Assignment accepted.',
                          )
                        }
                      >
                        Accept Assignment
                      </GlassButton>
                      <GlassButton
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={() => setDialog({ type: 'decline', job: selectedJob })}
                      >
                        Decline
                      </GlassButton>
                    </>
                  )}
                  {['ACCEPTED', 'REWORK_REQUIRED'].includes(selectedJob.jobStatus) && (
                    <>
                      <GlassButton
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        icon="play-fill"
                        glow
                        onClick={() =>
                          void runWorkerAction(
                            selectedJob.id || selectedJob._id,
                            'start',
                            {
                              notes:
                                selectedJob.jobStatus === 'REWORK_REQUIRED'
                                  ? 'Started field rework execution'
                                  : 'Started field execution',
                            },
                            'Work session started.',
                          )
                        }
                      >
                        {selectedJob.jobStatus === 'REWORK_REQUIRED' ? 'Start Rework' : 'Start Work'}
                      </GlassButton>
                      {selectedJob.jobStatus === 'ACCEPTED' && (
                        <GlassButton
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={busy}
                          onClick={() => setDialog({ type: 'block', job: selectedJob })}
                        >
                          Mark Blocked
                        </GlassButton>
                      )}
                    </>
                  )}
                  {selectedJob.jobStatus === 'IN_PROGRESS' && (
                    <>
                      <GlassButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => setDialog({ type: 'pause', job: selectedJob })}
                      >
                        Pause Work
                      </GlassButton>
                      <GlassButton
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={() => setDialog({ type: 'block', job: selectedJob })}
                      >
                        Mark Blocked
                      </GlassButton>
                    </>
                  )}
                  {['PAUSED', 'BLOCKED'].includes(selectedJob.jobStatus) && (
                    <GlassButton
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runWorkerAction(
                          selectedJob.id || selectedJob._id,
                          'resume',
                          {},
                          'Work session resumed.',
                        )
                      }
                    >
                      Resume Work
                    </GlassButton>
                  )}
                </div>

                {selectedJob.jobStatus === 'REWORK_REQUIRED' && (
                  <div className="alert alert-warning small mb-3">
                    <strong>Rework Requested:</strong>{' '}
                    {selectedJob.reworkInstructions || 'Please address manager feedback.'}
                    <div className="mt-1">
                      Click <strong>Start Rework</strong> above to resume your work session before uploading revised completion evidence.
                    </div>
                  </div>
                )}

                {selectedJob.jobStatus === 'PAUSED' && (
                  <div className="alert alert-info small mb-3">
                    Work session is currently <strong>PAUSED</strong> (active repair timer stopped). Click{' '}
                    <strong>Resume Work</strong> above before submitting final completion evidence.
                  </div>
                )}

                {selectedJob.jobStatus === 'BLOCKED' && (
                  <div className="alert alert-danger small mb-3">
                    <strong>Active Blocker Reported:</strong> {selectedJob.blockedReason || 'Site blocker active'}. Click{' '}
                    <strong>Resume Work</strong> once obstacle is resolved to continue completion.
                  </div>
                )}

                {/* Progress & Completion Forms */}
                {['IN_PROGRESS', 'PAUSED'].includes(selectedJob.jobStatus) && (
                  <>
                    <div className="glass-soft p-3 mb-3">
                      <h6 className="small fw-bold mb-2">Log Field Progress</h6>
                      <div className="d-flex gap-2 mb-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          className="form-control form-control-sm bg-transparent text-light border-secondary"
                          style={{ width: 85 }}
                          value={progressPct}
                          onChange={(e) => setProgressPct(Number(e.target.value))}
                        />
                        <input
                          type="text"
                          className="form-control form-control-sm bg-transparent text-light border-secondary"
                          placeholder="Progress update note..."
                          value={progressNotes}
                          onChange={(e) => setProgressNotes(e.target.value)}
                        />
                        <GlassButton
                          type="button"
                          variant="ice"
                          size="xs"
                          disabled={busy || !progressNotes.trim()}
                          onClick={() =>
                            void runWorkerAction(
                              selectedJob.id || selectedJob._id,
                              'progress',
                              { notes: progressNotes, percentComplete: progressPct },
                              'Progress saved.',
                            )
                          }
                        >
                          Save
                        </GlassButton>
                      </div>
                    </div>

                    {selectedJob.jobStatus === 'IN_PROGRESS' && (
                    <form onSubmit={handleSubmitCompletion} className="glass-soft p-3">
                      <h6 className="fw-bold text-success mb-2">Submit Completion for Manager Review</h6>
                      <div className="mb-2">
                        <label className="form-label small text-secondary">Work Summary *</label>
                        <textarea
                          className="form-control form-control-sm bg-transparent text-light border-secondary"
                          rows={2}
                          required
                          value={workSummary}
                          onChange={(e) => setWorkSummary(e.target.value)}
                          placeholder="Describe completed field work..."
                        />
                      </div>
                      <div className="row g-2 mb-2">
                        <div className="col-md-6">
                          <label className="form-label small text-secondary">Work Performed</label>
                          <input
                            type="text"
                            className="form-control form-control-sm bg-transparent text-light border-secondary"
                            value={workPerformed}
                            onChange={(e) => setWorkPerformed(e.target.value)}
                            placeholder="Resurfaced pothole, compacted mix"
                          />
                        </div>
                        <div className="col-md-6">
                          <label className="form-label small text-secondary">Materials Used</label>
                          <input
                            type="text"
                            className="form-control form-control-sm bg-transparent text-light border-secondary"
                            value={materialsUsed}
                            onChange={(e) => setMaterialsUsed(e.target.value)}
                            placeholder="Cold-mix asphalt, sealant"
                          />
                        </div>
                      </div>
                      <div className="row g-2 mb-2">
                        <div className="col-md-6">
                          <label className="form-label small text-secondary">Before Photo</label>
                          <input type="file" accept="image/*" className="form-control form-control-sm" onChange={(e) => void handleUploadEvidence('before', e)} />
                          {beforeEvidenceId && <span className="small text-success d-block mt-1">Uploaded</span>}
                          {beforePreviewUrl && (
                            <AuthenticatedEvidenceImage src={beforePreviewUrl} alt="Before repair preview" className="mt-2" />
                          )}
                        </div>
                        <div className="col-md-6">
                          <label className="form-label small text-secondary">After Photo</label>
                          <input type="file" accept="image/*" className="form-control form-control-sm" onChange={(e) => void handleUploadEvidence('after', e)} />
                          {afterEvidenceId && <span className="small text-success d-block mt-1">Uploaded</span>}
                          {afterPreviewUrl && (
                            <AuthenticatedEvidenceImage src={afterPreviewUrl} alt="After repair preview" className="mt-2" />
                          )}
                        </div>
                      </div>
                      <div className="mb-3">
                        <label className="form-label small text-secondary">Remarks</label>
                        <input
                          type="text"
                          className="form-control form-control-sm bg-transparent text-light border-secondary"
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                        />
                      </div>
                      <GlassButton type="submit" variant="success" size="sm" disabled={busy || !workSummary.trim()} className="w-100">
                        Submit Completion for Approval
                      </GlassButton>
                    </form>
                    )}
                  </>
                )}

                {selectedJob.progressUpdates?.length > 0 && (
                  <div className="mt-3 pt-3 border-top border-secondary border-opacity-25">
                    <h6 className="small fw-bold text-uppercase text-secondary">Recorded Field Progress Updates</h6>
                    {selectedJob.progressUpdates.map((p: any, idx: number) => (
                      <div key={idx} className="glass-soft p-2 small mb-1 d-flex justify-content-between gap-2">
                        <span>{p.notes}</span>
                        <span className="text-info font-monospace">{p.percentComplete ?? 0}%</span>
                      </div>
                    ))}
                  </div>
                )}

                {jobHistory?.sessions?.length > 0 && (
                  <div className="mt-3 pt-3 border-top border-secondary border-opacity-25">
                    <h6 className="small fw-bold text-uppercase text-secondary">Authoritative Work Session History</h6>
                    {jobHistory.sessions.map((s: any) => (
                      <div key={s._id} className="glass-soft p-2 small mb-1">
                        <div><strong>{s.workSessionId}</strong> · {s.sessionStatus}</div>
                        <div className="text-secondary">
                          Started: {s.startedAtIST} IST · Active: {Math.round((s.activeWorkSeconds || 0) / 60)} min
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </GlassSurface>
            </div>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(dialog)}
        title={
          dialog?.type === 'decline'
            ? 'Decline Job Assignment'
            : dialog?.type === 'pause'
              ? 'Pause Active Work Session'
              : 'Mark Job Blocked'
        }
        message={
          dialog?.type === 'decline'
            ? 'Declining returns this work order directly to your department manager queue with your recorded reason.'
            : dialog?.type === 'pause'
              ? 'Paused intervals stop the server active-work timer until you resume.'
              : 'Marking blocked alerts your manager immediately and pauses work timing.'
        }
        variant={dialog?.type === 'pause' ? 'warning' : 'danger'}
        requireReason
        confirmLabel="Confirm"
        loading={busy}
        onConfirm={(reason) => {
          if (!dialog) return;
          void runWorkerAction(dialog.job.id || dialog.job._id, dialog.type, { reason }, `Job ${dialog.type} recorded.`);
        }}
        onCancel={() => setDialog(null)}
      />
    </RoleDashboardLayout>
  );
};
