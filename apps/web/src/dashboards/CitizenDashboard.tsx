import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid, CategoryDistributionChart } from '../components/shared/AnalyticsWidgets';
import { StatusDoughnutChart } from '../components/charts/CosmicCharts';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';
import { api } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';
import { downloadReportFile } from '../utils/downloadReport';
import { GlassSurface, GlassButton } from '../design-system/components';

export const CitizenDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const toast = useToastStore();
  const [section, setSection] = useState('citizen-overview');
  const [loading, setLoading] = useState(true);
  const [myReports, setMyReports] = useState<any[]>([]);
  const [communityReports, setCommunityReports] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [selectedReport, setSelectedReport] = useState<any>(null);
  const [slaInfo, setSlaInfo] = useState<any>(null);
  const [reopenTarget, setReopenTarget] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mineRes, pubRes, statsRes, notifRes] = await Promise.allSettled([
        api.get('/incidents?myReports=true&limit=50'),
        api.get('/incidents?publicFeed=true&limit=30'),
        api.get('/analytics/overview'),
        api.get('/notifications'),
      ]);
      if (mineRes.status === 'fulfilled') setMyReports(mineRes.value.data?.data || []);
      if (pubRes.status === 'fulfilled') setCommunityReports(pubRes.value.data?.data || []);
      if (statsRes.status === 'fulfilled') setAnalytics(statsRes.value.data?.data);
      if (notifRes.status === 'fulfilled') {
        const rawNotifs = notifRes.value.data?.data;
        setNotifications(Array.isArray(rawNotifs) ? rawNotifs : rawNotifs?.notifications || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const markNotificationRead = async (notifId: string) => {
    try {
      await api.patch(`/notifications/${notifId}/read`);
      setNotifications((prev) => prev.map((n) => ((n.id || n._id) === notifId ? { ...n, isRead: true } : n)));
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openReportDetail = async (inc: any) => {
    setSelectedReport(inc);
    setSlaInfo(null);
    try {
      const res = await api.get(`/incidents/${inc.id || inc._id}/sla`);
      setSlaInfo(res.data?.data || null);
    } catch {
      setSlaInfo(null);
    }
  };

  const handleVote = async (incidentId: string, vote: 'yes' | 'no' | 'unsure') => {
    try {
      await api.post(`/incidents/${incidentId}/verify`, { response: vote });
      toast.success('Verified', 'Community verification vote recorded.');
      void loadData();
    } catch (err: any) {
      toast.error('Vote Notice', err?.response?.data?.error?.message || 'Could not record vote.');
    }
  };

  const handleReopen = async (reason: string) => {
    if (!reopenTarget) return;
    setSubmitting(true);
    try {
      await api.post(`/incidents/${reopenTarget.id || reopenTarget._id}/reopen`, { reason });
      toast.success('Report Reopened', 'Your review request has been logged for municipal verification.');
      setReopenTarget(null);
      setSelectedReport(null);
      void loadData();
    } catch (err: any) {
      toast.error('Reopen Failed', err?.response?.data?.error?.message || 'Unable to reopen report.');
    } finally {
      setSubmitting(false);
    }
  };

  const summary = analytics?.summary || {};
  const columns: DataColumn<any>[] = [
    {
      key: 'incidentNumber',
      header: 'Reference',
      render: (r) => <span className="font-monospace small fw-semibold text-info">{r.incidentNumber}</span>,
    },
    {
      key: 'title',
      header: 'Issue & Category',
      render: (r) => (
        <div>
          <div className="fw-semibold small">{r.title}</div>
          <div className="text-secondary text-capitalize" style={{ fontSize: '0.72rem' }}>
            {(r.category || '').replace(/_/g, ' ')}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Report Status',
      render: (r) => <StatusBadge status={r.reportStatus || r.status} />,
    },
    {
      key: 'priority',
      header: 'Priority',
      hideOnMobile: true,
      render: (r) => <StatusBadge status={r.priority} type="priority" />,
    },
    {
      key: 'createdAt',
      header: 'Submitted (IST)',
      hideOnMobile: true,
      render: (r) => (
        <span className="small text-secondary">
          {new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="d-flex justify-content-end gap-1">
          <GlassButton
            type="button"
            variant="ice"
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              void openReportDetail(r);
            }}
          >
            Track
          </GlassButton>
          {['resolved', 'closed'].includes((r.status || '').toLowerCase()) && (
            <GlassButton
              type="button"
              variant="secondary"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                setReopenTarget(r);
              }}
            >
              Reopen
            </GlassButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Citizen Portal"
      activeSection={section}
      onSelectSection={setSection}
      headerRight={
        <Link to="/report" className="text-decoration-none">
          <GlassButton variant="primary" size="sm" icon="plus-lg" glow>
            Report an Issue
          </GlassButton>
        </Link>
      }
    >
      <MetricGrid
        items={[
          { label: 'Total Submitted', value: summary.totalReports ?? myReports.length, icon: 'bi-journal-text', accent: '#3B82F6' },
          { label: 'Under Review', value: summary.underReviewReports ?? 0, icon: 'bi-hourglass-split', accent: '#7DB2FF' },
          { label: 'Verified & Active', value: (summary.verifiedReports ?? 0) + (summary.activeJobs ?? 0), icon: 'bi-patch-check', accent: '#E6F0FF' },
          { label: 'Resolved Reports', value: summary.resolvedReports ?? 0, icon: 'bi-check-circle-fill', accent: '#30D158' },
          { label: 'Reopened Reviews', value: summary.reopenedReports ?? 0, icon: 'bi-arrow-repeat', accent: '#FF9F0A' },
        ]}
      />

      {section === 'my-profile' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h5 className="fw-bold mb-3">Citizen Profile & Account Trust</h5>
          <div className="row g-3 small">
            <div className="col-md-6">
              <GlassSurface tier="soft" depth="flat" className="p-3" style={{ borderRadius: '14px' }}>
                <div className="text-secondary">Name</div>
                <div className="fw-semibold">{user?.profile?.firstName} {user?.profile?.lastName}</div>
                <div className="text-secondary mt-2">Email</div>
                <div className="fw-semibold">{user?.email}</div>
              </GlassSurface>
            </div>
            <div className="col-md-6">
              <GlassSurface tier="soft" depth="flat" className="p-3" style={{ borderRadius: '14px' }}>
                <div className="text-secondary">Civic Trust Score</div>
                <div className="fs-4 fw-bold text-info">{user?.trust?.score ?? 50} / 100</div>
                <div className="text-secondary">Verified Reports: {user?.trust?.verifiedReports ?? 0}</div>
              </GlassSurface>
            </div>
          </div>
        </GlassSurface>
      ) : section === 'notifications' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="fw-bold mb-0">Citizen Status Notifications</h5>
            <GlassButton type="button" variant="secondary" size="sm" onClick={() => void loadData()}>Refresh</GlassButton>
          </div>
          {notifications.length === 0 ? (
            <p className="small text-secondary mb-0">Updates when your reports are verified, assigned, or resolved appear here.</p>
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
      ) : section === 'track-issues' ? (
        <DataTable
          data={myReports.filter((r) => !['resolved', 'closed'].includes((r.status || '').toLowerCase()))}
          columns={columns}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          emptyTitle="All Issues Resolved"
          emptyMessage="You have no active unresolved reports pending dispatch or repair."
        />
      ) : section === 'feedback-reviews' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h5 className="fw-bold mb-3">Resolution Confirmation & Reopening</h5>
          <p className="small text-secondary mb-3">
            Inspect resolved issues, download verified completion dossiers, or request reopening if fieldwork remains incomplete.
          </p>
          <DataTable
            data={myReports.filter((r) => ['resolved', 'closed', 'reopened'].includes((r.status || '').toLowerCase()))}
            columns={columns}
            keyExtractor={(r) => r.id || r._id}
            loading={loading}
            emptyTitle="No Resolved Reports Yet"
            emptyMessage="Once municipal workers resolve your submitted issues, they will appear here for confirmation."
          />
        </GlassSurface>
      ) : (
        <div className="row g-3">
          <div className="col-12 col-xl-8">
            <DataTable
              data={myReports}
              columns={columns}
              keyExtractor={(r) => r.id || r._id}
              loading={loading}
              searchPlaceholder="Search my reports..."
              searchFilter={(r, term) =>
                `${r.incidentNumber} ${r.title} ${r.category} ${r.location?.address}`.toLowerCase().includes(term)
              }
              emptyTitle="No Civic Reports Submitted Yet"
              emptyMessage="Click 'Report an Issue' to submit a geotagged civic issue with AI photo assistance."
            />
          </div>
          <div className="col-12 col-xl-4 d-flex flex-column gap-3">
            <CategoryDistributionChart title="Your Reports by Category" items={analytics?.byCategory || []} />
            <StatusDoughnutChart
              title="Your Report Status Split"
              items={Object.entries(
                myReports.reduce<Record<string, number>>((acc, r) => {
                  const st = r.status || 'reported';
                  acc[st] = (acc[st] || 0) + 1;
                  return acc;
                }, {}),
              ).map(([status, count]) => ({ status, count }))}
            />
          </div>

          <div className="col-12">
            <GlassSurface tier="medium" depth="subtle" glow className="p-3 p-md-4" style={{ borderRadius: '20px' }}>
              <h6 className="fw-bold mb-3">
                <i className="bi bi-people-fill me-2 text-info" />
                Nearby Public Reports — Community Verification
              </h6>
              <div className="row g-2">
                {communityReports
                  .filter((r) => String(r.reportedBy?._id || r.reportedBy) !== String(user?.id))
                  .slice(0, 6)
                  .map((inc) => (
                    <div key={inc.id || inc._id} className="col-md-6 col-lg-4">
                      <GlassSurface tier="soft" depth="flat" className="p-3 h-100 d-flex flex-column justify-content-between" style={{ borderRadius: '16px' }}>
                        <div>
                          <div className="d-flex justify-content-between align-items-center mb-1">
                            <span className="small font-monospace text-info">{inc.incidentNumber}</span>
                            <StatusBadge status={inc.status} />
                          </div>
                          <div className="fw-semibold small mb-1">{inc.title}</div>
                          <div className="text-secondary small mb-2">{inc.location?.address}</div>
                        </div>
                        <div className="d-flex gap-1">
                          <GlassButton
                            type="button"
                            variant="success"
                            size="xs"
                            className="flex-grow-1"
                            onClick={() => void handleVote(inc.id || inc._id, 'yes')}
                          >
                            Confirm ({inc.communityVerification?.yesCount || 0})
                          </GlassButton>
                          <GlassButton
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => void handleVote(inc.id || inc._id, 'unsure')}
                          >
                            Unsure
                          </GlassButton>
                        </div>
                      </GlassSurface>
                    </div>
                  ))}
              </div>
            </GlassSurface>
          </div>
        </div>
      )}

      {/* Report Progress Slide-Over Modal */}
      {selectedReport && (
        <div
          className="position-fixed top-0 end-0 h-100"
          style={{ width: 'min(480px, 100vw)', zIndex: 1085 }}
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
          <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom border-secondary border-opacity-25">
            <div>
              <div className="small font-monospace text-info">{selectedReport.incidentNumber}</div>
              <h5 className="fw-bold mb-0">{selectedReport.title}</h5>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={() => setSelectedReport(null)} />
          </div>

          <div className="d-flex flex-wrap gap-2 mb-3">
            <StatusBadge status={selectedReport.reportStatus || selectedReport.status} size="md" />
            <StatusBadge status={selectedReport.priority} type="priority" size="md" />
          </div>

          <p className="small text-secondary">{selectedReport.description}</p>
          <div className="glass-soft p-3 small mb-3">
            <div><strong>Address:</strong> {selectedReport.location?.address}</div>
            <div><strong>Handling Department:</strong> {selectedReport.departmentId?.name || 'Queued for Departmental Routing'}</div>
            {slaInfo && (
              <div>
                <strong>Expected Service SLA:</strong>{' '}
                {slaInfo.isResolved
                  ? 'Resolved'
                  : `Target ${slaInfo.targetHours}h (${Math.floor((slaInfo.timeRemainingSeconds || 0) / 3600)}h remaining)`}
              </div>
            )}
          </div>

          {selectedReport.resolution && (
            <div className="glass-soft p-3 small mb-3 border border-success border-opacity-50">
              <div className="fw-bold text-success mb-1">Official Resolution Details</div>
              <div>{selectedReport.resolution.resolutionNotes}</div>
              <div className="text-secondary mt-1">
                Resolved: {new Date(selectedReport.resolution.resolvedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
              </div>
            </div>
          )}

          <h6 className="small fw-bold text-uppercase text-secondary mb-2">Public Progress Timeline</h6>
          <div className="d-flex flex-column gap-2 mb-4">
            {(selectedReport.timeline || []).map((t: any, idx: number) => (
              <div key={idx} className="glass-soft p-2 small">
                <div className="d-flex justify-content-between">
                  <strong className="text-info">{(t.action || '').replace(/_/g, ' ')}</strong>
                  <span className="text-secondary" style={{ fontSize: '0.7rem' }}>
                    {new Date(t.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="d-flex flex-wrap gap-2">
            {(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip'] as const).map((fmt) => (
              <GlassButton
                key={fmt}
                type="button"
                variant="secondary"
                size="xs"
                icon="download"
                onClick={() =>
                  void downloadReportFile({
                    kind: 'incident',
                    incidentIdOrNumber: selectedReport.id || selectedReport._id,
                    format: fmt,
                  }).catch((err: any) => toast.error('Download Failed', err?.message || 'Unable to download'))
                }
              >
                {fmt.toUpperCase()}
              </GlassButton>
            ))}
            {['resolved', 'closed'].includes((selectedReport.status || '').toLowerCase()) && (
              <>
                {(['pdf', 'docx', 'zip'] as const).map((rfmt) => (
                  <GlassButton
                    key={`res-${rfmt}`}
                    type="button"
                    variant="success"
                    size="xs"
                    icon="patch-check"
                    onClick={() =>
                      void downloadReportFile({
                        kind: 'resolution',
                        incidentIdOrNumber: selectedReport.id || selectedReport._id,
                        format: rfmt,
                      }).catch((err: any) => toast.error('Resolution Download Failed', err?.message || 'Unable to download resolution dossier'))
                    }
                  >
                    Resolution {rfmt.toUpperCase()}
                  </GlassButton>
                ))}
                <GlassButton
                  type="button"
                  variant="ice"
                  size="xs"
                  onClick={() => setReopenTarget(selectedReport)}
                >
                  Request Reopening
                </GlassButton>
              </>
            )}
          </div>
          </GlassSurface>
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(reopenTarget)}
        title={`Reopen Report #${reopenTarget?.incidentNumber || ''}`}
        message="Please describe why this civic issue requires further inspection or rework."
        confirmLabel="Submit Reopen Request"
        variant="warning"
        requireReason
        reasonLabel="Reason for Reopening"
        loading={submitting}
        onConfirm={handleReopen}
        onCancel={() => setReopenTarget(null)}
      />
    </RoleDashboardLayout>
  );
};
