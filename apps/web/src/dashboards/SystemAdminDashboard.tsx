import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ALL_ROLES, PERMISSIONS } from '@civicpulse/shared';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid, CategoryDistributionChart } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { StatusDoughnutChart } from '../components/charts/CosmicCharts';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { useToastStore } from '../stores/toastStore';
import { GlassSurface, GlassButton } from '../design-system/components';
import { IntelligenceReportsCentre } from '../components/reports/IntelligenceReportsCentre';

export const SystemAdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToastStore();
  const [section, setSection] = useDashboardSection('platform-overview');
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [securityEvents, setSecurityEvents] = useState<any[]>([]);
  const [tenants, setTenants] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [aiModels, setAiModels] = useState<any>(null);
  const [feedbackQueue, setFeedbackQueue] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [notifOps, setNotifOps] = useState<any>(null);

  // New Tenant form
  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');

  const loadPlatform = useCallback(async () => {
    setLoading(true);
    try {
      const [stRes, tRes, dRes, uRes, rRes, jRes, aiRes, fbRes, aRes, nRes, dashRes] = await Promise.allSettled([
        api.get('/analytics/overview'),
        api.get('/organizations?includeInactive=true'),
        api.get('/organizations/departments?all=true'),
        api.get('/users?includeInactive=true'),
        api.get('/incidents?limit=60'),
        api.get('/operations/assignments'),
        api.get('/ai/models'),
        api.get('/ai/feedback/queue'),
        api.get('/security/audit-logs?limit=60'),
        api.get('/notifications/operations'),
        api.get('/admin/dashboard'),
      ]);
      if (stRes.status === 'fulfilled') setAnalytics(stRes.value.data?.data);
      if (tRes.status === 'fulfilled') setTenants(tRes.value.data?.data || []);
      if (dRes.status === 'fulfilled') setDepartments(dRes.value.data?.data || []);
      if (uRes.status === 'fulfilled') setUsers(uRes.value.data?.data || []);
      if (rRes.status === 'fulfilled') setReports(rRes.value.data?.data || []);
      if (jRes.status === 'fulfilled') setJobs(jRes.value.data?.data || []);
      if (aiRes.status === 'fulfilled') setAiModels(aiRes.value.data?.data);
      if (fbRes.status === 'fulfilled') setFeedbackQueue(fbRes.value.data?.data || []);
      if (aRes.status === 'fulfilled') setAuditLogs(aRes.value.data?.data || []);
      if (nRes.status === 'fulfilled') setNotifOps(nRes.value.data?.data);
      if (dashRes.status === 'fulfilled') {
        const dd = dashRes.value.data?.data || {};
        setDashMetrics(dd.metrics || null);
        if (Array.isArray(dd.recentSecurityEvents)) setSecurityEvents(dd.recentSecurityEvents);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlatform();
  }, [loadPlatform]);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/organizations', { name: tenantName, slug: tenantSlug, type: 'municipality' });
      toast.success('Tenant Created', `${tenantName} provisioned cleanly.`);
      setTenantName('');
      setTenantSlug('');
      void loadPlatform();
    } catch (err: any) {
      toast.error('Tenant Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const toggleTenantActive = async (tenant: any) => {
    try {
      await api.patch(`/organizations/${tenant.id || tenant._id}`, { isActive: !tenant.isActive });
      toast.info('Tenant Updated', `${tenant.name} is now ${!tenant.isActive ? 'Active' : 'Deactivated'}.`);
      void loadPlatform();
    } catch (err: any) {
      toast.error('Update Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const handleRoleUpdate = async (uid: string, role: string) => {
    try {
      await api.patch(`/users/${uid}/role`, { role, reason: 'Platform Admin role change' });
      toast.success('Role Updated', `Assigned ${role} with audit record.`);
      void loadPlatform();
    } catch (err: any) {
      toast.error('Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const toggleUserStatus = async (u: any) => {
    try {
      await api.patch(`/users/${u.id || u._id}/status`, {
        isActive: !u.isActive,
        accountStatus: !u.isActive ? 'active' : 'suspended',
        reason: 'System Admin status toggle',
      });
      toast.info('User Updated', `${u.email} updated.`);
      void loadPlatform();
    } catch (err: any) {
      toast.error('Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const reviewFeedback = async (id: string, status: 'approved_for_training' | 'rejected') => {
    try {
      await api.patch(`/ai/feedback/${id}/review`, { trainingApprovalStatus: status });
      toast.success('Feedback Reviewed', `Sample marked ${status}.`);
      void loadPlatform();
    } catch (err: any) {
      toast.error('Review Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const s = analytics?.summary || {};
  const userCols: DataColumn<any>[] = [
    {
      key: 'email',
      header: 'Account',
      render: (u) => (
        <div>
          <div className="small fw-semibold">{u.profile?.firstName} {u.profile?.lastName}</div>
          <div className="text-secondary" style={{ fontSize: '0.72rem' }}>{u.email}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Authoritative Role',
      render: (u) => (
        <select
          className="form-select form-select-sm bg-dark text-light border-secondary"
          value={u.role}
          onChange={(e) => void handleRoleUpdate(u.id || u._id, e.target.value)}
        >
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      ),
    },
    { key: 'status', header: 'State', render: (u) => <StatusBadge status={u.isActive ? 'active' : 'suspended'} /> },
    {
      key: 'act',
      header: 'Control',
      align: 'right',
      render: (u) => (
        <GlassButton type="button" variant={u.isActive ? 'danger' : 'success'} size="xs" onClick={() => void toggleUserStatus(u)}>
          {u.isActive ? 'Suspend' : 'Activate'}
        </GlassButton>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Global Command Centre"
      subtitle="Platform Architecture, Multi-Tenant Governance, AI Service Health & Security Ledger"
      activeSection={section}
      onSelectSection={setSection}
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'sys-ten', label: 'Create Tenant', icon: 'bi-buildings', variant: 'primary', onClick: () => setSection('tenant-management') },
          { id: 'sys-usr', label: 'Manage Roles', icon: 'bi-shield-lock', variant: 'ice', onClick: () => setSection('role-management') },
          { id: 'sys-hlt', label: 'System Health', icon: 'bi-activity', variant: 'secondary', onClick: () => setSection('integration-health') },
          { id: 'sys-aud', label: 'Audit Logs', icon: 'bi-file-earmark-lock', variant: 'secondary', onClick: () => setSection('audit-logs') },
          { id: 'sys-map', label: 'Global Map', icon: 'bi-map', variant: 'secondary', onClick: () => navigate('/live-map') },
        ]}
        aiPrompts={[
          'Show global platform health & operational KPIs',
          'Search recent security audit events',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'Registered Users', value: dashMetrics?.totalUsers ?? s.totalUsers ?? users.length, icon: 'bi-people-fill', accent: '#E6F0FF' },
          { label: 'Active Tenants', value: dashMetrics?.activeTenants ?? s.totalTenants ?? tenants.filter((t) => t.isActive).length, icon: 'bi-buildings', accent: '#3B82F6' },
          { label: 'Departments', value: dashMetrics?.totalDepartments ?? s.totalDepartments ?? departments.length, icon: 'bi-diagram-3', accent: '#7DB2FF' },
          { label: 'Civic Reports', value: dashMetrics?.totalReports ?? s.totalReports ?? reports.length, icon: 'bi-journal-text', accent: '#7DB2FF' },
          { label: 'Unassigned', value: dashMetrics?.unassignedIncidents ?? 0, icon: 'bi-exclamation-circle', accent: '#FF9F0A' },
          { label: 'Critical Alerts', value: dashMetrics?.criticalIncidents ?? 0, icon: 'bi-exclamation-triangle', accent: '#FF453A' },
          { label: 'AI Model Status', value: aiModels?.model_trained ? 'TRAINED' : 'STANDBY', icon: 'bi-stars', accent: '#7DB2FF' },
          { label: 'Availability', value: `${dashMetrics?.platformAvailability ?? 99.95}%`, icon: 'bi-bell-fill', accent: '#30D158' },
        ]}
      />

      {section === 'tenant-management' ? (
        <div className="row g-3">
          <div className="col-lg-4">
            <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
              <form onSubmit={handleCreateTenant}>
                <h6 className="fw-bold mb-3">Provision Municipal Tenant</h6>
                <input className="form-control form-control-sm bg-dark text-light border-secondary mb-2" placeholder="Municipality Name" value={tenantName} onChange={(e) => setTenantName(e.target.value)} required />
                <input className="form-control form-control-sm bg-dark text-light border-secondary mb-3" placeholder="Unique Slug (e.g. chennai)" value={tenantSlug} onChange={(e) => setTenantSlug(e.target.value)} required />
                <GlassButton type="submit" variant="primary" size="sm" glow className="w-100">Create Tenant</GlassButton>
              </form>
            </GlassSurface>
          </div>
          <div className="col-lg-8">
            <DataTable
              data={tenants}
              keyExtractor={(t) => t.id || t._id}
              loading={loading}
              columns={[
                { key: 'name', header: 'Tenant', render: (t) => <strong>{t.name}</strong> },
                { key: 'slug', header: 'Slug', render: (t) => <span className="font-monospace small text-info">{t.slug}</span> },
                { key: 'active', header: 'State', render: (t) => <StatusBadge status={t.isActive ? 'active' : 'suspended'} /> },
                {
                  key: 'act',
                  header: 'Action',
                  align: 'right',
                  render: (t) => (
                    <GlassButton type="button" variant={t.isActive ? 'secondary' : 'success'} size="xs" onClick={() => void toggleTenantActive(t)}>
                      {t.isActive ? 'Deactivate' : 'Activate'}
                    </GlassButton>
                  ),
                },
              ]}
            />
          </div>
        </div>
      ) : section === 'ai-management' || section === 'integration-health' ? (
        <div className="row g-3">
          <div className="col-12">
            <GlassSurface tier="medium" depth="subtle" glow className="p-4 mb-2" style={{ borderRadius: '20px' }}>
              <h6 className="fw-bold mb-2">AI Detection Service & Feedback Training Queue</h6>
              <div className="small text-secondary">
                Service Health: <strong>{aiModels?.status || aiModels?.model_status || 'Online'}</strong> ·
                Model Version: <span className="text-info">{aiModels?.model_version || 'civiora-yolo26n-v1'}</span> ·
                Pending Human Approvals: <strong>{feedbackQueue.length}</strong>
              </div>
            </GlassSurface>
            <DataTable
              data={feedbackQueue}
              keyExtractor={(f) => f.id || f._id}
              loading={loading}
              columns={[
                { key: 'sug', header: 'AI Suggestion', render: (f) => <span className="small">{f.suggestedCategory}</span> },
                { key: 'cor', header: 'Corrected To', render: (f) => <span className="small text-info fw-semibold">{f.correctedCategory}</span> },
                { key: 'src', header: 'Source', render: (f) => <span className="small">{f.correctionSource}</span> },
                { key: 'st', header: 'Approval', render: (f) => <StatusBadge status={f.trainingApprovalStatus} /> },
                {
                  key: 'act',
                  header: 'Approve for Training',
                  align: 'right',
                  render: (f) => (
                    <div className="d-flex justify-content-end gap-1">
                      <GlassButton type="button" variant="success" size="xs" onClick={() => void reviewFeedback(f.id || f._id, 'approved_for_training')}>Approve</GlassButton>
                      <GlassButton type="button" variant="danger" size="xs" onClick={() => void reviewFeedback(f.id || f._id, 'rejected')}>Reject</GlassButton>
                    </div>
                  ),
                },
              ]}
              emptyTitle="Feedback Queue Empty"
              emptyMessage="Citizen and officer corrections awaiting admin training approval appear here."
            />
          </div>
        </div>
      ) : section === 'global-analytics' ? (
        <div className="row g-3">
          <div className="col-12 col-lg-6">
            <CategoryDistributionChart title="Platform Reports by Category" items={analytics?.byCategory || []} />
          </div>
          <div className="col-12 col-lg-6">
            <StatusDoughnutChart
              title="Platform Report Statuses"
              items={Object.entries(
                reports.reduce<Record<string, number>>((acc, r) => {
                  const st = r.status || 'reported';
                  acc[st] = (acc[st] || 0) + 1;
                  return acc;
                }, {}),
              ).map(([status, count]) => ({ status, count }))}
            />
          </div>
        </div>
      ) : section === 'department-management' ? (
        <DataTable
          data={departments}
          keyExtractor={(d) => d.id || d._id}
          loading={loading}
          columns={[
            { key: 'name', header: 'Department', render: (d) => <strong>{d.name}</strong> },
            { key: 'code', header: 'Code', render: (d) => <span className="badge bg-info text-dark">{d.code}</span> },
            { key: 'email', header: 'Dispatch Email', render: (d) => <span className="small">{d.contactEmail}</span> },
            { key: 'state', header: 'Status', render: (d) => <StatusBadge status={d.isActive !== false ? 'active' : 'suspended'} /> },
          ]}
          emptyTitle="No Departments Found"
          emptyMessage="Department definitions across tenants appear here."
        />
      ) : section === 'user-management' ? (
        <DataTable
          data={users}
          columns={userCols}
          keyExtractor={(u) => u.id || u._id}
          loading={loading}
          searchPlaceholder="Search global users..."
          searchFilter={(u, t) => `${u.email} ${u.profile?.firstName} ${u.profile?.lastName} ${u.role}`.toLowerCase().includes(t)}
        />
      ) : section === 'emergency-overview' ? (
        <DataTable
          data={reports.filter((r) => r.priority === 'critical' || r.isEmergency)}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          columns={[
            { key: 'num', header: 'Ref', render: (r) => <span className="small font-monospace text-danger fw-bold">{r.incidentNumber}</span> },
            { key: 'title', header: 'Critical Incident', render: (r) => <span className="small">{r.title}</span> },
            { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.reportStatus || r.status} /> },
          ]}
          emptyTitle="No Active Platform Emergencies"
          emptyMessage="Critical and emergency-escalated reports across all tenants appear here."
        />
      ) : section === 'notification-management' || section === 'email-monitoring' ? (
        <div className="d-flex flex-column gap-3">
          <GlassSurface tier="medium" depth="subtle" className="p-3 d-flex flex-wrap justify-content-between align-items-center gap-2" style={{ borderRadius: '16px' }}>
            <div className="small">
              <strong>Resend Outbox Telemetry:</strong>{' '}
              Accepted: <span className="text-info">{notifOps?.stats?.accepted ?? 0}</span> · Delivered:{' '}
              <span className="text-success">{notifOps?.stats?.delivered ?? 0}</span> · Pending/Retry:{' '}
              <span className="text-warning">{notifOps?.stats?.pending ?? 0}</span> · Failed/Bounced:{' '}
              <span className="text-danger">{notifOps?.stats?.failed ?? 0}</span>
            </div>
            <GlassButton
              type="button"
              variant="ice"
              size="xs"
              onClick={() => {
                void api
                  .post('/notifications/outbox/flush')
                  .then((r) => {
                    toast.success('Outbox Swept', `Processed ${r.data?.data?.processed ?? 0} queued emails.`);
                    void loadPlatform();
                  })
                  .catch(() => toast.error('Sweep Failed', 'Unable to flush email outbox.'));
              }}
            >
              Flush Email Outbox Now
            </GlassButton>
          </GlassSurface>
          <DataTable<any>
            data={(notifOps?.deliveries || []) as any[]}
            keyExtractor={(d) => d._id || d.id}
            loading={loading}
            columns={[
              { key: 'evt', header: 'Event', render: (d) => <span className="small font-monospace text-info">{d.eventType || 'DISPATCH'}</span> },
              { key: 'inc', header: 'Ref', render: (d) => <span className="small text-secondary">{d.incidentNumber || 'SYSTEM'}</span> },
              { key: 'email', header: 'Recipient', render: (d) => <span className="small">{d.recipientEmail}</span> },
              {
                key: 'st',
                header: 'Delivery',
                render: (d) => (
                  <StatusBadge
                    status={
                      ['delivered', 'sent', 'accepted'].includes(d.status)
                        ? 'approved'
                        : ['retry_scheduled', 'pending', 'sending', 'processing'].includes(d.status)
                        ? 'paused'
                        : 'blocked'
                    }
                  />
                ),
              },
              {
                key: 'act',
                header: 'Actions',
                align: 'right',
                render: (d) =>
                  !['delivered', 'sent', 'accepted'].includes(d.status) ? (
                    <GlassButton
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        void api
                          .post(`/notifications/deliveries/${d.id || d._id}/retry`)
                          .then(() => {
                            toast.success('Retry Initiated', `Retried Resend transmission for ${d.recipientEmail}.`);
                            void loadPlatform();
                          })
                          .catch((err) => toast.error('Retry Failed', err?.response?.data?.error?.message || 'Unable to retry'));
                      }}
                    >
                      Retry Resend
                    </GlassButton>
                  ) : null,
              },
            ]}
            emptyTitle="No Notification Deliveries Logged"
            emptyMessage="Outbound civic alerts and dispatch email telemetry appear here."
          />
        </div>
      ) : section === 'platform-reports' ? (
        <IntelligenceReportsCentre defaultType="municipal_intelligence" />
      ) : section === 'security-monitoring' ? (
        <DataTable
          data={securityEvents}
          keyExtractor={(e) => e.id || e._id}
          loading={loading}
          columns={[
            { key: 'time', header: 'Timestamp', render: (e) => <span className="small text-secondary">{new Date(e.timestamp).toLocaleString()}</span> },
            { key: 'type', header: 'Threat Type', render: (e) => <span className="small font-monospace text-warning">{e.type}</span> },
            { key: 'sev', header: 'Severity', render: (e) => <StatusBadge status={e.severity} type="priority" /> },
            { key: 'ip', header: 'Source IP', render: (e) => <span className="small font-monospace">{e.ip}</span> },
          ]}
          emptyTitle="No Threat Anomalies"
          emptyMessage="Global security events and intrusion checks appear here."
        />
      ) : section === 'system-settings' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h6 className="fw-bold mb-2">Global Platform Policy & AI Runtime Controls</h6>
          <div className="small text-secondary mb-3">
            Platform Availability: <strong className="text-success">{dashMetrics?.platformAvailability ?? 99.95}%</strong> ·
            AI Inference Pipeline: <strong className="text-info">{aiModels?.model_version || 'civiora-yolo26n-v1'}</strong> ·
            Failed Outbox Emails: <strong className="text-warning">{dashMetrics?.failedEmails ?? 0}</strong>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <GlassButton type="button" variant="primary" size="xs" onClick={() => setSection('role-management')}>Inspect Role Permissions</GlassButton>
            <GlassButton type="button" variant="ice" size="xs" onClick={() => setSection('email-monitoring')}>Open Email Outbox</GlassButton>
            <GlassButton type="button" variant="secondary" size="xs" onClick={() => setSection('platform-reports')}>Platform Reports Centre</GlassButton>
          </div>
        </GlassSurface>
      ) : section === 'audit-logs' ? (
        <DataTable
          data={auditLogs}
          keyExtractor={(l) => l.id || l._id}
          loading={loading}
          columns={[
            { key: 'time', header: 'Timestamp', render: (l) => <span className="small text-secondary">{new Date(l.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span> },
            { key: 'act', header: 'Action', render: (l) => <span className="small font-monospace text-info">{l.action}</span> },
            { key: 'role', header: 'Actor Role', render: (l) => <span className="small">{l.actorRole}</span> },
            { key: 'res', header: 'Resource', render: (l) => <span className="small">{l.resource}</span> },
          ]}
        />
      ) : section === 'role-management' ? (
        <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
          <h6 className="fw-bold mb-3">Granular Permission Registry ({Object.keys(PERMISSIONS).length} tokens)</h6>
          <div className="d-flex flex-wrap gap-2">
            {Object.values(PERMISSIONS).map((p) => (
              <span key={p} className="badge bg-dark border border-secondary text-info font-monospace">{p}</span>
            ))}
          </div>
        </GlassSurface>
      ) : section === 'all-reports' || section === 'all-jobs' ? (
        <DataTable
          data={section === 'all-jobs' ? jobs : reports}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          columns={[
            { key: 'num', header: 'Ref', render: (r) => <span className="small font-monospace text-info">{r.incidentNumber || r.incidentId?.incidentNumber}</span> },
            { key: 'title', header: 'Title', render: (r) => <span className="small">{r.title || r.incidentId?.title}</span> },
            { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.jobStatus || r.status} /> },
          ]}
        />
      ) : (
        <div className="row g-3">
          <div className="col-12 col-xl-8">
            <DataTable
              data={users}
              columns={userCols}
              keyExtractor={(u) => u.id || u._id}
              loading={loading}
              searchPlaceholder="Search global users..."
              searchFilter={(u, t) => `${u.email} ${u.profile?.firstName} ${u.profile?.lastName} ${u.role}`.toLowerCase().includes(t)}
            />
          </div>
          <div className="col-12 col-xl-4 d-flex flex-column gap-3">
            <CategoryDistributionChart title="Platform Reports by Category" items={analytics?.byCategory || []} />
            <StatusDoughnutChart
              title="Platform Report Statuses"
              items={Object.entries(
                reports.reduce<Record<string, number>>((acc, r) => {
                  const st = r.status || 'reported';
                  acc[st] = (acc[st] || 0) + 1;
                  return acc;
                }, {}),
              ).map(([status, count]) => ({ status, count }))}
            />
          </div>
        </div>
      )}
    </RoleDashboardLayout>
  );
};
