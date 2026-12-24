import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { UrbanIntelligencePanel } from '../components/analytics/UrbanIntelligencePanel';

const TENANT_ASSIGNABLE_ROLES = [
  'citizen',
  'field_worker',
  'officer',
  'manager',
  'emergency_operator',
  'moderator',
  'security_auditor',
  'tenant_admin',
];

export const TenantAdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToastStore();
  const [section, setSection] = useDashboardSection('tenant-overview');
  const [analytics, setAnalytics] = useState<any>(null);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [tenantAudit, setTenantAudit] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [slas, setSlas] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Department form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptEmail, setDeptEmail] = useState('');
  const [deptManagerId, setDeptManagerId] = useState('');

  // SLA Policy form
  const [slaName, setSlaName] = useState('');
  const [slaPriority, setSlaPriority] = useState('high');
  const [slaResMins, setSlaResMins] = useState(480);

  const loadTenant = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, deptRes, usrRes, repRes, jobRes, slaRes, notifRes, dashRes] = await Promise.allSettled([
        api.get('/analytics/overview'),
        api.get('/organizations/departments?all=true'),
        api.get('/users?includeInactive=true'),
        api.get('/incidents?limit=60'),
        api.get('/operations/assignments'),
        api.get('/operations/sla-policies'),
        api.get('/notifications/operations'),
        api.get('/tenant/dashboard'),
      ]);
      if (statsRes.status === 'fulfilled') setAnalytics(statsRes.value.data?.data);
      if (deptRes.status === 'fulfilled') setDepartments(deptRes.value.data?.data || []);
      if (usrRes.status === 'fulfilled') setUsers(usrRes.value.data?.data || []);
      if (repRes.status === 'fulfilled') setReports(repRes.value.data?.data || []);
      if (jobRes.status === 'fulfilled') setJobs(jobRes.value.data?.data || []);
      if (slaRes.status === 'fulfilled') setSlas(slaRes.value.data?.data || []);
      if (notifRes.status === 'fulfilled') setDeliveries(notifRes.value.data?.data?.deliveries || []);
      if (dashRes.status === 'fulfilled') {
        const dd = dashRes.value.data?.data || {};
        setDashMetrics(dd.metrics || null);
        if (Array.isArray(dd.recentActivity)) setTenantAudit(dd.recentActivity);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTenant();
  }, [loadTenant]);

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/organizations/departments', {
        name: deptName,
        code: deptCode,
        contactEmail: deptEmail,
        managerId: deptManagerId || undefined,
      });
      toast.success('Department Created', `${deptName} added to tenant.`);
      setDeptName('');
      setDeptCode('');
      setDeptEmail('');
      void loadTenant();
    } catch (err: any) {
      toast.error('Department Error', err?.response?.data?.error?.message || 'Failed');
    }
  };

  const handleRoleUpdate = async (userId: string, role: string) => {
    try {
      await api.patch(`/users/${userId}/role`, { role, reason: 'Updated via Tenant Admin Console' });
      toast.success('Role Updated', `User role updated to ${role}.`);
      void loadTenant();
    } catch (err: any) {
      toast.error('Role Change Blocked', err?.response?.data?.error?.message || 'Forbidden');
    }
  };

  const handleDeptAssign = async (userId: string, departmentId: string) => {
    try {
      await api.patch(`/users/${userId}/department`, { departmentId: departmentId || null });
      toast.success('Department Assigned', 'User department membership updated.');
      void loadTenant();
    } catch (err: any) {
      toast.error('Update Failed', err?.response?.data?.error?.message || 'Failed');
    }
  };

  const handleCreateSLA = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/operations/sla-policies', {
        name: slaName || `Tenant Policy (${slaPriority})`,
        priority: slaPriority,
        resolutionTimeMinutes: slaResMins,
      });
      toast.success('SLA Saved', 'Tenant SLA configuration updated.');
      setSlaName('');
      void loadTenant();
    } catch (err: any) {
      toast.error('SLA Failed', err?.response?.data?.error?.message || 'Error');
    }
  };

  const s = analytics?.summary || {};
  const userCols: DataColumn<any>[] = [
    {
      key: 'name',
      header: 'Tenant Member',
      render: (u) => (
        <div>
          <div className="small fw-semibold">{u.profile?.firstName} {u.profile?.lastName}</div>
          <div className="text-secondary" style={{ fontSize: '0.72rem' }}>{u.email}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role (No SYSTEM_ADMIN)',
      render: (u) => (
        <select
          className="form-select form-select-sm bg-dark text-light border-secondary"
          value={u.role}
          disabled={u.role === 'system_admin'}
          onChange={(e) => void handleRoleUpdate(u.id || u._id, e.target.value)}
        >
          {TENANT_ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      ),
    },
    {
      key: 'dept',
      header: 'Department',
      render: (u) => (
        <select
          className="form-select form-select-sm bg-dark text-light border-secondary"
          value={u.departmentId?._id || u.departmentId || ''}
          onChange={(e) => void handleDeptAssign(u.id || u._id, e.target.value)}
        >
          <option value="">Unassigned</option>
          {departments.map((d) => (
            <option key={d.id || d._id} value={d.id || d._id}>{d.name}</option>
          ))}
        </select>
      ),
    },
    { key: 'status', header: 'Account', render: (u) => <StatusBadge status={u.isActive ? 'active' : 'suspended'} /> },
  ];

  return (
    <RoleDashboardLayout
      title="Tenant Operations Workspace"
      subtitle="Municipal Tenant Departments, Personnel Scope & SLA Policies"
      activeSection={section}
      onSelectSection={setSection}
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'ten-dept', label: 'Create Department', icon: 'bi-diagram-3', variant: 'primary', onClick: () => setSection('departments') },
          { id: 'ten-usr', label: 'Tenant Personnel', icon: 'bi-people', variant: 'ice', onClick: () => setSection('tenant-users') },
          { id: 'ten-rep', label: 'Tenant Reports', icon: 'bi-file-earmark-arrow-down', variant: 'secondary', onClick: () => setSection('tenant-exports') },
          { id: 'ten-map', label: 'Tenant Live Map', icon: 'bi-map', variant: 'secondary', onClick: () => navigate('/live-map') },
        ]}
        aiPrompts={[
          'Show tenant performance analytics for this month',
          'List overdue jobs across departments',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'Departments', value: dashMetrics?.departmentCount ?? departments.length, icon: 'bi-diagram-3', accent: '#3B82F6' },
          { label: 'Open Incidents', value: dashMetrics?.openIncidents ?? reports.length, icon: 'bi-journal-text', accent: '#FF9F0A' },
          { label: 'Active Workers', value: dashMetrics?.activeWorkers ?? users.filter((u) => u.role === 'field_worker').length, icon: 'bi-people', accent: '#7DB2FF' },
          { label: 'Resolution Rate', value: `${dashMetrics?.resolutionRate ?? s.slaComplianceRate ?? 100}%`, icon: 'bi-stopwatch', accent: '#30D158' },
        ]}
      />

      {['departments', 'department-managers'].includes(section) ? (
        <div className="row g-3">
          <div className="col-lg-5">
            <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
              <form onSubmit={handleCreateDept}>
                <h6 className="fw-bold mb-3">Create Municipal Department</h6>
                <input className="form-control form-control-sm bg-dark text-light border-secondary mb-2" placeholder="Department Name" value={deptName} onChange={(e) => setDeptName(e.target.value)} required />
                <input className="form-control form-control-sm bg-dark text-light border-secondary mb-2" placeholder="Code (e.g. ROAD)" value={deptCode} onChange={(e) => setDeptCode(e.target.value)} required />
                <input type="email" className="form-control form-control-sm bg-dark text-light border-secondary mb-2" placeholder="Department Email" value={deptEmail} onChange={(e) => setDeptEmail(e.target.value)} required />
                <select className="form-select form-select-sm bg-dark text-light border-secondary mb-3" value={deptManagerId} onChange={(e) => setDeptManagerId(e.target.value)}>
                  <option value="">Assign Department Manager (optional)</option>
                  {users.filter((u) => ['manager', 'officer', 'tenant_admin'].includes(u.role)).map((m) => (
                    <option key={m.id || m._id} value={m.id || m._id}>{m.profile?.firstName} {m.profile?.lastName}</option>
                  ))}
                </select>
                <GlassButton type="submit" variant="primary" size="sm" glow className="w-100">Create Department</GlassButton>
              </form>
            </GlassSurface>
          </div>
          <div className="col-lg-7">
            <DataTable
              data={departments}
              keyExtractor={(d) => d.id || d._id}
              loading={loading}
              columns={[
                { key: 'name', header: 'Department', render: (d) => <strong>{d.name}</strong> },
                { key: 'code', header: 'Code', render: (d) => <span className="badge bg-info text-dark">{d.code}</span> },
                { key: 'mgr', header: 'Manager', render: (d) => <span className="small">{d.managerId?.profile ? `${d.managerId.profile.firstName} ${d.managerId.profile.lastName}` : 'Unassigned'}</span> },
              ]}
            />
          </div>
        </div>
      ) : section === 'sla-configuration' ? (
        <div className="row g-3">
          <div className="col-lg-4">
            <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
              <form onSubmit={handleCreateSLA}>
                <h6 className="fw-bold mb-3">Configure Tenant SLA Policy</h6>
                <input className="form-control form-control-sm bg-dark text-light border-secondary mb-2" placeholder="Policy Name" value={slaName} onChange={(e) => setSlaName(e.target.value)} required />
                <select className="form-select form-select-sm bg-dark text-light border-secondary mb-2" value={slaPriority} onChange={(e) => setSlaPriority(e.target.value)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
                <input type="number" min={15} className="form-control form-control-sm bg-dark text-light border-secondary mb-3" value={slaResMins} onChange={(e) => setSlaResMins(Number(e.target.value))} />
                <GlassButton type="submit" variant="primary" size="sm" glow className="w-100">Save SLA Policy</GlassButton>
              </form>
            </GlassSurface>
          </div>
          <div className="col-lg-8">
            <DataTable
              data={slas}
              keyExtractor={(p) => p.id || p._id}
              loading={loading}
              columns={[
                { key: 'name', header: 'Policy', render: (p) => <strong>{p.name}</strong> },
                { key: 'pri', header: 'Priority', render: (p) => <StatusBadge status={p.priority} type="priority" /> },
                { key: 'mins', header: 'Target Resolution', render: (p) => <span>{p.resolutionTimeMinutes} mins</span> },
              ]}
            />
          </div>
        </div>
      ) : section === 'performance-analytics' ? (
        <div className="row g-3">
          <div className="col-12 col-lg-6">
            <CategoryDistributionChart title="Tenant Issues by Category" items={analytics?.byCategory || []} />
          </div>
          <div className="col-12 col-lg-6">
            <StatusDoughnutChart
              title="Tenant Report Status Split"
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
      ) : section === 'tenant-exports' ? (
        <IntelligenceReportsCentre defaultType="municipal_intelligence" />
      ) : section === 'tenant-notifications' ? (
        <DataTable
          data={deliveries}
          keyExtractor={(d) => d._id || d.id}
          loading={loading}
          columns={[
            { key: 'evt', header: 'Event', render: (d) => <span className="small font-monospace text-info">{d.eventType || 'DISPATCH'}</span> },
            { key: 'ref', header: 'Ref', render: (d) => <span className="small text-secondary">{d.incidentNumber || 'SYSTEM'}</span> },
            { key: 'email', header: 'Recipient', render: (d) => <span className="small">{d.recipientEmail}</span> },
            {
              key: 'st',
              header: 'Status',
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
              header: 'Retry',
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
                          toast.success('Retried', `Resend delivery re-queued for ${d.recipientEmail}.`);
                          void loadTenant();
                        })
                        .catch((err) => toast.error('Retry Failed', err?.response?.data?.error?.message || 'Unable to retry'));
                    }}
                  >
                    Retry
                  </GlassButton>
                ) : null,
            },
          ]}
        />
      ) : section === 'tenant-audit' ? (
        <DataTable
          data={tenantAudit}
          keyExtractor={(l) => l.id || l._id}
          loading={loading}
          columns={[
            { key: 't', header: 'Timestamp', render: (l) => <span className="small text-secondary">{new Date(l.timestamp).toLocaleString()}</span> },
            { key: 'a', header: 'Action', render: (l) => <span className="small font-monospace text-info">{l.action}</span> },
            { key: 'r', header: 'Actor Role', render: (l) => <span className="small">{l.actorRole}</span> },
            { key: 'res', header: 'Resource', render: (l) => <span className="small">{l.resource}</span> },
          ]}
          emptyTitle="No Tenant Audit History"
          emptyMessage="Audit activity strictly scoped to this municipal tenant appears here."
        />
      ) : section === 'tenant-reports' || section === 'operational-jobs' ? (
        <DataTable
          data={section === 'operational-jobs' ? jobs : reports}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          columns={[
            { key: 'num', header: 'Reference', render: (r) => <span className="small font-monospace text-info">{r.incidentNumber || r.incidentId?.incidentNumber}</span> },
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
              searchPlaceholder="Search tenant users..."
              searchFilter={(u, t) => `${u.email} ${u.profile?.firstName} ${u.profile?.lastName} ${u.role}`.toLowerCase().includes(t)}
            />
          </div>
          <div className="col-12 col-xl-4 d-flex flex-column gap-3">
            <CategoryDistributionChart title="Tenant Issues by Category" items={analytics?.byCategory || []} />
            <StatusDoughnutChart
              title="Tenant Report Status Split"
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

      <UrbanIntelligencePanel role="tenant_admin" onRefreshDashboard={() => void loadTenant()} />
    </RoleDashboardLayout>
  );
};
