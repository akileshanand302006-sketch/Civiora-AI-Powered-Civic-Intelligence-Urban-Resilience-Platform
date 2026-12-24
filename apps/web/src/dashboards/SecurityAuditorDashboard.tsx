import React, { useCallback, useEffect, useState } from 'react';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { GlassSurface, GlassButton } from '../design-system/components';
import { PillNav } from '../components/reactbits';
import { IntelligenceReportsCentre } from '../components/reports/IntelligenceReportsCentre';
import { UrbanIntelligencePanel } from '../components/analytics/UrbanIntelligencePanel';

export const SecurityAuditorDashboard: React.FC = () => {
  const [section, setSection] = useDashboardSection('security-overview');
  const [logs, setLogs] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');

  const loadAuditData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : '';
      const [logRes, evRes, sumRes, dashRes] = await Promise.allSettled([
        api.get(`/security/audit-logs?limit=100${qs}`),
        api.get('/security/events'),
        api.get('/security/summary'),
        api.get('/auditor/dashboard'),
      ]);
      if (logRes.status === 'fulfilled') setLogs(logRes.value.data?.data || []);
      if (evRes.status === 'fulfilled') setEvents(evRes.value.data?.data || []);
      if (sumRes.status === 'fulfilled') setSummary(sumRes.value.data?.data);
      if (dashRes.status === 'fulfilled') setDashMetrics(dashRes.value.data?.data?.metrics || null);
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    void loadAuditData();
  }, [loadAuditData]);

  const handleExport = async (format: 'csv' | 'json') => {
    const res = await api.get(`/security/audit-logs/export?format=${format}`, {
      responseType: format === 'csv' ? 'blob' : 'json',
    });
    const blob =
      format === 'csv'
        ? res.data
        : new Blob([JSON.stringify(res.data?.data || res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `civiora-audit-logs.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sectionLogs = logs.filter((l) => {
    if (section === 'role-permission-history') return /ROLE|PERMISSION/.test(l.action || '');
    if (section === 'assignment-completion-audit') return /JOB|ASSIGN|COMPLETION|REWORK|WORK/.test(l.action || '');
    if (section === 'evidence-access-audit') return /EVIDENCE/.test(l.action || '');
    return true;
  });

  const logCols: DataColumn<any>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp (IST)',
      render: (l) => (
        <span className="small font-monospace text-secondary">
          {new Date(l.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor & Role',
      render: (l) => (
        <div className="small">
          <div className="fw-semibold">
            {l.userId?.profile ? `${l.userId.profile.firstName} ${l.userId.profile.lastName}` : l.userId?.email || 'Actor'}
          </div>
          <div className="text-secondary text-uppercase" style={{ fontSize: '0.68rem' }}>{l.actorRole || l.userId?.role || 'system'}</div>
        </div>
      ),
    },
    { key: 'action', header: 'Action', render: (l) => <span className="small font-monospace text-info">{l.action}</span> },
    { key: 'resource', header: 'Resource', hideOnMobile: true, render: (l) => <span className="small">{l.resource}</span> },
    { key: 'status', header: 'Outcome', render: (l) => <StatusBadge status={l.status === 'forbidden' ? 'blocked' : l.status === 'failure' ? 'rejected' : 'approved'} /> },
    { key: 'ip', header: 'Source IP', hideOnMobile: true, render: (l) => <span className="small font-monospace text-secondary">{l.ip}</span> },
  ];

  return (
    <RoleDashboardLayout
      title="Security & Compliance Centre"
      subtitle="Read-Only Append-Only Audit Ledger, Privilege Tracking & Threat Telemetry"
      activeSection={section}
      onSelectSection={setSection}
      headerRight={
        <div className="d-flex gap-1">
          <GlassButton type="button" variant="ice" size="xs" onClick={() => void handleExport('csv')}>
            Export CSV
          </GlassButton>
          <GlassButton type="button" variant="secondary" size="xs" onClick={() => void handleExport('json')}>
            Export JSON
          </GlassButton>
        </div>
      }
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'aud-logs', label: 'Audit Explorer', icon: 'bi-search', variant: 'primary', onClick: () => setSection('audit-explorer') },
          { id: 'aud-perm', label: 'Role Changes', icon: 'bi-key', variant: 'ice', onClick: () => setSection('role-permission-history') },
          { id: 'aud-sec', label: 'Threat Events', icon: 'bi-shield-exclamation', variant: 'secondary', onClick: () => setSection('suspicious-activity') },
          { id: 'aud-exp', label: 'Compliance Reports', icon: 'bi-file-earmark-spreadsheet', variant: 'secondary', onClick: () => setSection('export-audit') },
        ]}
        aiPrompts={[
          'Show recent permission changes',
          'Summarize authentication & forbidden access attempts',
        ]}
      />

      <GlassSurface tier="soft" depth="flat" className="p-2 px-3 mb-3 small text-info d-inline-flex align-items-center gap-2" style={{ borderRadius: '999px', width: 'auto' }}>
        <i className="bi bi-lock-fill" />
        Read-Only Compliance Scope: Operational mutations, user edits, and log deletions are strictly disabled.
      </GlassSurface>

      <MetricGrid
        items={[
          { label: 'Total Audit Events', value: dashMetrics?.totalAuditEvents ?? summary?.totalEvents24h ?? events.length, icon: 'bi-shield-exclamation', accent: '#7DB2FF' },
          { label: 'Failed Logins', value: dashMetrics?.failedLogins ?? summary?.failedLogins24h ?? 0, icon: 'bi-key-fill', accent: '#FF9F0A' },
          { label: 'Forbidden Hits', value: dashMetrics?.forbiddenAttempts ?? summary?.forbiddenAccess24h ?? 0, icon: 'bi-slash-circle', accent: '#FF453A' },
          { label: 'Role/Perm Changes', value: dashMetrics?.permissionChanges ?? summary?.roleChanges7d ?? 0, icon: 'bi-person-badge', accent: '#3B82F6' },
        ]}
      />

      {section === 'export-audit' || section === 'export-records' ? (
        <div className="d-flex flex-column gap-3">
          <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
            <h5 className="fw-bold mb-2">Quick Compliance Log Snapshot</h5>
            <p className="small text-secondary mb-3">
              Download raw append-only security audit events ({logs.length} loaded events) or configure full multi-format compliance reports below.
            </p>
            <div className="d-flex gap-2">
              <GlassButton type="button" variant="ice" size="sm" onClick={() => void handleExport('csv')}>
                Quick Audit CSV
              </GlassButton>
              <GlassButton type="button" variant="secondary" size="sm" onClick={() => void handleExport('json')}>
                Quick Audit JSON
              </GlassButton>
            </div>
          </GlassSurface>
          <IntelligenceReportsCentre defaultType="audit_security" />
        </div>
      ) : section === 'auth-security-events' || section === 'suspicious-activity' ? (
        <DataTable
          data={events}
          keyExtractor={(e) => e.id || e._id}
          loading={loading}
          columns={[
            { key: 'time', header: 'Time (IST)', render: (e) => <span className="small text-secondary">{new Date(e.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span> },
            { key: 'type', header: 'Threat Type', render: (e) => <span className="small font-monospace text-warning">{e.type}</span> },
            { key: 'sev', header: 'Severity', render: (e) => <StatusBadge status={e.severity} type="priority" /> },
            { key: 'ip', header: 'Source IP', render: (e) => <span className="small font-monospace">{e.ip}</span> },
          ]}
          emptyTitle="No Security Anomalies"
          emptyMessage="Zero suspicious auth or access anomalies detected in scope."
        />
      ) : (
        <>
          <div className="mb-3 position-relative" style={{ zIndex: 15, maxWidth: '100%' }}>
            <GlassSurface
              tier="strong"
              depth="subtle"
              refraction
              distortionScale={-40}
              displace={0.4}
              borderRadius={999}
              className="px-2 py-1"
              style={{ overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none' }}
            >
              <div style={{ width: 'max-content', minWidth: '100%' }}>
                <PillNav
                  ariaLabel="Audit action filter"
                  theme="dark"
                  layout="joined"
                  size="sm"
                  surface="none"
                  itemStyle="plain"
                  hoverEffect="glide"
                  indicator="pill"
                  collapse="never"
                  intro={false}
                  highlightColor="#3B82F6"
                  highlightTextColor="#E6F0FF"
                  textColor="#A9C5F5"
                  activeHref={`#${actionFilter || 'ALL'}`}
                  items={[
                    { id: '', label: 'All Actions', icon: 'bi-funnel' },
                    { id: 'AUTH_LOGIN_FAILED', label: 'Login Failed', icon: 'bi-shield-exclamation' },
                    { id: 'FORBIDDEN_ACCESS_ATTEMPT', label: 'Forbidden Access', icon: 'bi-lock' },
                    { id: 'ROLE_CHANGED', label: 'Role Changed', icon: 'bi-person-gear' },
                    { id: 'JOB_ASSIGNED', label: 'Job Assigned', icon: 'bi-briefcase' },
                    { id: 'COMPLETION_APPROVED', label: 'Completion Approved', icon: 'bi-check2-circle' },
                    { id: 'EVIDENCE_ACCESSED', label: 'Evidence Accessed', icon: 'bi-file-earmark-lock' },
                  ].map((item) => ({
                    label: item.label,
                    href: `#${item.id || 'ALL'}`,
                    icon: <i className={`bi ${item.icon}`} style={{ fontSize: '0.76rem' }} />,
                  }))}
                  onItemClick={(_pill, idx, event) => {
                    event.preventDefault();
                    const actions = [
                      '',
                      'AUTH_LOGIN_FAILED',
                      'FORBIDDEN_ACCESS_ATTEMPT',
                      'ROLE_CHANGED',
                      'JOB_ASSIGNED',
                      'COMPLETION_APPROVED',
                      'EVIDENCE_ACCESSED',
                    ];
                    if (actions[idx] !== undefined) setActionFilter(actions[idx]);
                  }}
                />
              </div>
            </GlassSurface>
          </div>
          <DataTable
            data={sectionLogs}
            columns={logCols}
            keyExtractor={(l) => l.id || l._id}
            loading={loading}
            searchPlaceholder="Filter actor, IP, resource, reason..."
            searchFilter={(l, t) => `${l.action} ${l.resource} ${l.actorRole} ${l.ip} ${l.reason} ${l.userId?.email}`.toLowerCase().includes(t)}
            emptyTitle="No Audit Entries Found"
            emptyMessage="No immutable audit entries match the selected filter."
          />
        </>
      )}

      <UrbanIntelligencePanel role="auditor" onRefreshDashboard={() => void loadAuditData()} />
    </RoleDashboardLayout>
  );
};
