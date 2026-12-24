import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid } from '../components/shared/AnalyticsWidgets';
import { RoleQuickActionsBar } from '../components/shared/RoleQuickActionsBar';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';
import { IntelligenceReportsCentre } from '../components/reports/IntelligenceReportsCentre';
import { useDashboardSection } from '../hooks/useDashboardSection';
import { api } from '../services/api';
import { useToastStore } from '../stores/toastStore';
import { ElectricBorder } from '../components/reactbits';
import { GlassSurface, GlassButton } from '../design-system/components';

export const EmergencyOperatorDashboard: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToastStore();
  const [section, setSection] = useDashboardSection('emergency-overview');
  const [incidents, setIncidents] = useState<any[]>([]);
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [dashMetrics, setDashMetrics] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [coordTarget, setCoordTarget] = useState<any>(null);
  const [coordDeptId, setCoordDeptId] = useState('');
  const [coordPriority, setCoordPriority] = useState('critical');
  const [broadcastAlert, setBroadcastAlert] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [emRes, statsRes, dashRes] = await Promise.allSettled([
        api.get('/emergency/incidents'),
        api.get('/analytics/overview'),
        api.get('/emergency/dashboard'),
      ]);
      if (emRes.status === 'fulfilled') {
        const d = emRes.value.data?.data || {};
        setIncidents(d.incidents || []);
        setBroadcasts(d.broadcasts || []);
        setDepartments(d.departments || []);
      }
      if (statsRes.status === 'fulfilled') setAnalytics(statsRes.value.data?.data);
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

  const handleCoordinate = async (notes: string) => {
    if (!coordTarget) return;
    setBusy(true);
    try {
      await api.post(`/emergency/${coordTarget.id || coordTarget._id}/coordinate`, {
        departmentId: coordDeptId || undefined,
        priority: coordPriority,
        actionNotes: notes,
        broadcastAlert,
      });
      toast.emergency('Emergency Coordinated', 'Departments notified and response action recorded.');
      setCoordTarget(null);
      void loadData();
    } catch (err: any) {
      toast.error('Coordination Failed', err?.response?.data?.error?.message || 'Error');
    } finally {
      setBusy(false);
    }
  };

  const s = analytics?.summary || {};
  const cols: DataColumn<any>[] = [
    { key: 'num', header: 'Incident #', render: (r) => <span className="small font-monospace text-danger fw-bold">{r.incidentNumber}</span> },
    {
      key: 'title',
      header: 'Critical Hazard',
      render: (r) => (
        <div>
          <div className="small fw-semibold">{r.title}</div>
          <div className="text-secondary" style={{ fontSize: '0.72rem' }}>{r.location?.address}</div>
        </div>
      ),
    },
    { key: 'dept', header: 'Assigned Dept', render: (r) => <span className="small">{r.departmentId?.name || 'Pending Coordination'}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'act',
      header: 'Dispatch',
      align: 'right',
      render: (r) => (
        <GlassButton
          type="button"
          variant="danger"
          size="xs"
          onClick={() => {
            setCoordTarget(r);
            setCoordDeptId(r.departmentId?._id || r.departmentId || '');
            setCoordPriority(r.priority || 'critical');
          }}
        >
          Coordinate
        </GlassButton>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Emergency Response Centre"
      subtitle="Critical Hazard Command, Cross-Department Dispatch & Alert Coordination"
      activeSection={section}
      onSelectSection={setSection}
    >
      <RoleQuickActionsBar
        actions={[
          { id: 'em-map', label: 'Live Emergency Map', icon: 'bi-geo-alt-fill', variant: 'danger', onClick: () => navigate('/live-map?filter=emergency') },
          { id: 'em-crit', label: 'Critical Queue', icon: 'bi-exclamation-triangle-fill', variant: 'primary', onClick: () => setSection('critical-incidents') },
          { id: 'em-dept', label: 'Coordinate Dept', icon: 'bi-diagram-3', variant: 'ice', onClick: () => setSection('department-coordination') },
          { id: 'em-rep', label: 'Emergency Report', icon: 'bi-file-earmark-arrow-down', variant: 'secondary', onClick: () => setSection('emergency-reports') },
        ]}
        aiPrompts={[
          'Show all active critical incidents',
          'Inspect high-risk emergency zones on the map',
        ]}
      />

      <MetricGrid
        items={[
          { label: 'Active Critical', value: dashMetrics?.activeCritical ?? incidents.filter((i) => !['resolved', 'closed'].includes(i.status)).length, icon: 'bi-exclamation-triangle-fill', accent: '#FF453A' },
          { label: 'Active Broadcasts', value: dashMetrics?.newAlerts ?? broadcasts.filter((b) => b.isActive).length, icon: 'bi-broadcast', accent: '#FF9F0A' },
          { label: 'Departments Ready', value: departments.length, icon: 'bi-diagram-3', accent: '#7DB2FF' },
          { label: 'Overdue Critical', value: s.overdueJobs ?? 0, icon: 'bi-alarm', accent: '#FF453A' },
        ]}
      />

      {section === 'emergency-reports' ? (
        <IntelligenceReportsCentre defaultType="municipal_intelligence" />
      ) : section === 'emergency-notifications' ? (
        <DataTable
          data={notifications}
          keyExtractor={(n) => n.id || n._id}
          columns={[
            { key: 'title', header: 'Alert', render: (n) => <span className="small fw-semibold text-white">{n.title}</span> },
            { key: 'msg', header: 'Details', render: (n) => <span className="small text-secondary">{n.message}</span> },
            { key: 'time', header: 'Time', render: (n) => <span className="small text-secondary">{new Date(n.createdAt).toLocaleString()}</span> },
          ]}
          emptyTitle="No Emergency Alerts"
          emptyMessage="Critical dispatch alerts and escalations appear here."
        />
      ) : section === 'department-coordination' ? (
        <div className="row g-3">
          {departments.map((d) => (
            <div key={d.id || d._id} className="col-md-6 col-xl-4">
              <GlassSurface tier="medium" depth="subtle" glow className="p-3 h-100" style={{ borderRadius: '18px' }}>
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <strong>{d.name}</strong>
                  <span className="badge bg-primary bg-opacity-50">{d.code}</span>
                </div>
                <div className="small text-secondary mb-2">{d.contactEmail}</div>
                <div className="small text-info">Categories: {(d.categories || []).join(', ')}</div>
              </GlassSurface>
            </div>
          ))}
        </div>
      ) : (
        <ElectricBorder color="#FF453A" glowColor="#FF9F0A" borderRadius={20} intensity={0.65} className="w-100">
          <DataTable
            data={
              section === 'critical-incidents'
                ? incidents.filter((i) => i.priority === 'critical' && !['resolved', 'closed'].includes(i.status))
                : section === 'incident-triage'
                  ? incidents.filter((i) => ['reported', 'verified'].includes(i.status))
                  : section === 'escalation-centre'
                    ? incidents.filter((i) => i.status === 'triaged' || i.isEmergency)
                    : section === 'active-responses'
                      ? incidents.filter((i) => ['triaged', 'assigned', 'in_progress'].includes(i.status))
                      : section === 'incident-history'
                        ? incidents.filter((i) => ['resolved', 'closed'].includes(i.status))
                        : incidents
            }
            columns={cols}
            keyExtractor={(r) => r.id || r._id}
            loading={loading}
            searchPlaceholder="Filter emergency incidents..."
            searchFilter={(r, t) => `${r.incidentNumber} ${r.title} ${r.location?.address}`.toLowerCase().includes(t)}
            emptyTitle="No Active Critical Incidents"
            emptyMessage="Critical and escalated hazards appear here immediately for cross-department coordination."
          />
        </ElectricBorder>
      )}

      <ConfirmationDialog
        open={Boolean(coordTarget)}
        title={`Coordinate Emergency #${coordTarget?.incidentNumber || ''}`}
        message="Assign emergency priority, notify responsible municipal department(s), and optionally issue an emergency broadcast."
        confirmLabel="Execute Coordination"
        variant="danger"
        requireReason
        reasonLabel="Coordination Directive & Response Notes"
        loading={busy}
        onConfirm={handleCoordinate}
        onCancel={() => setCoordTarget(null)}
      />

      {coordTarget && (
        <GlassSurface tier="medium" depth="subtle" glow className="p-3 mt-3" style={{ borderRadius: '18px' }}>
          <div className="row g-2 align-items-center">
            <div className="col-md-5">
              <label className="form-label small text-secondary">Target Department</label>
              <select className="form-select form-select-sm bg-dark text-light border-secondary" value={coordDeptId} onChange={(e) => setCoordDeptId(e.target.value)}>
                <option value="">All Relevant Departments</option>
                {departments.map((d) => (
                  <option key={d.id || d._id} value={d.id || d._id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label small text-secondary">Emergency Priority</label>
              <select className="form-select form-select-sm bg-dark text-light border-secondary" value={coordPriority} onChange={(e) => setCoordPriority(e.target.value)}>
                <option value="critical">Critical</option>
                <option value="high">High</option>
              </select>
            </div>
            <div className="col-md-3 form-check mt-4 ps-4">
              <input id="bcToggle" type="checkbox" className="form-check-input" checked={broadcastAlert} onChange={(e) => setBroadcastAlert(e.target.checked)} />
              <label htmlFor="bcToggle" className="form-check-label small">Broadcast Alert</label>
            </div>
          </div>
        </GlassSurface>
      )}
    </RoleDashboardLayout>
  );
};
