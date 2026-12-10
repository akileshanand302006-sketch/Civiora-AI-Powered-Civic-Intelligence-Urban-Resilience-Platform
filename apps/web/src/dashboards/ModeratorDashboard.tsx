import React, { useCallback, useEffect, useState } from 'react';
import { RoleDashboardLayout } from '../components/layout/RoleDashboardLayout';
import { MetricGrid } from '../components/shared/AnalyticsWidgets';
import { DataTable, type DataColumn } from '../components/shared/DataTable';
import { StatusBadge } from '../components/shared/StatusBadge';
import { ConfirmationDialog } from '../components/shared/ConfirmationDialog';
import { api } from '../services/api';
import { useToastStore } from '../stores/toastStore';
import { GlassSurface, GlassButton } from '../design-system/components';

export const ModeratorDashboard: React.FC = () => {
  const toast = useToastStore();
  const [section, setSection] = useState('moderation-overview');
  const [incidents, setIncidents] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionDialog, setActionDialog] = useState<{ incident: any; decision: string } | null>(null);
  const [masterId, setMasterId] = useState('');
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/moderation/queue');
      const d = res.data?.data || {};
      setIncidents(d.incidents || []);
      setRecords(d.records || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const submitModeration = async (reason: string) => {
    if (!actionDialog) return;
    setBusy(true);
    const incId = actionDialog.incident.id || actionDialog.incident._id;
    try {
      await api.post(`/moderation/${incId}/decision`, {
        decision: actionDialog.decision,
        reason,
        duplicateOfIncidentId: actionDialog.decision === 'marked_duplicate' ? masterId || undefined : undefined,
        clarificationMessage: actionDialog.decision === 'clarification_requested' ? reason : undefined,
      });
      toast.success('Moderation Logged', `Decision '${actionDialog.decision}' recorded cleanly.`);
      setActionDialog(null);
      setMasterId('');
      void loadQueue();
    } catch (err: any) {
      toast.error('Moderation Failed', err?.response?.data?.error?.message || 'Error');
    } finally {
      setBusy(false);
    }
  };

  const cols: DataColumn<any>[] = [
    { key: 'num', header: 'Ref', render: (r) => <span className="small font-monospace text-info">{r.incidentNumber}</span> },
    {
      key: 'title',
      header: 'Report Content',
      render: (r) => (
        <div>
          <div className="small fw-semibold">{r.title}</div>
          <div className="text-secondary" style={{ fontSize: '0.72rem' }}>
            Reporter Trust: {r.reportedBy?.trust?.score ?? 50} · {r.description?.slice(0, 65)}
          </div>
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Moderation',
      align: 'right',
      render: (r) => (
        <div className="d-flex flex-wrap justify-content-end gap-1">
          <GlassButton type="button" variant="success" size="xs" onClick={() => setActionDialog({ incident: r, decision: 'approved_authentic' })}>Approve</GlassButton>
          <GlassButton type="button" variant="secondary" size="xs" onClick={() => setActionDialog({ incident: r, decision: 'marked_duplicate' })}>Duplicate</GlassButton>
          <GlassButton type="button" variant="ice" size="xs" onClick={() => setActionDialog({ incident: r, decision: 'clarification_requested' })}>Clarify</GlassButton>
          <GlassButton type="button" variant="danger" size="xs" onClick={() => setActionDialog({ incident: r, decision: 'flagged_suspicious' })}>Flag</GlassButton>
        </div>
      ),
    },
  ];

  return (
    <RoleDashboardLayout
      title="Platform Content & Quality Moderation"
      activeSection={section}
      onSelectSection={setSection}
    >
      <MetricGrid
        items={[
          { label: 'Pending Reviews', value: incidents.filter((i) => i.status === 'reported').length, icon: 'bi-inboxes', accent: '#FF9F0A' },
          { label: 'Marked Duplicates', value: records.filter((r) => r.decision === 'marked_duplicate').length, icon: 'bi-files', accent: '#7DB2FF' },
          { label: 'Flagged / Removed', value: records.filter((r) => ['flagged_suspicious', 'removed_inappropriate'].includes(r.decision)).length, icon: 'bi-flag-fill', accent: '#FF453A' },
          { label: 'Decisions Logged', value: records.length, icon: 'bi-journal-check', accent: '#30D158' },
        ]}
      />

      {['moderation-history', 'duplicate-reports', 'suspicious-flagged'].includes(section) ? (
        <DataTable
          data={
            section === 'duplicate-reports'
              ? records.filter((r) => r.decision === 'marked_duplicate')
              : section === 'suspicious-flagged'
                ? records.filter((r) =>
                    ['flagged_suspicious', 'removed_inappropriate', 'clarification_requested'].includes(r.decision),
                  )
                : records
          }
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          columns={[
            { key: 'inc', header: 'Incident', render: (r) => <span className="small text-info">{r.incidentId?.incidentNumber || 'Report'}</span> },
            { key: 'dec', header: 'Decision', render: (r) => <StatusBadge status={r.decision} /> },
            { key: 'reason', header: 'Reason', render: (r) => <span className="small text-secondary">{r.reason}</span> },
          ]}
          emptyTitle="No Moderation Records"
          emptyMessage="Decisions recorded in this moderation view appear here."
        />
      ) : (
        <DataTable
          data={
            section === 'pending-reviews'
              ? incidents.filter((i) => i.status === 'reported')
              : incidents
          }
          columns={cols}
          keyExtractor={(r) => r.id || r._id}
          loading={loading}
          searchPlaceholder="Filter reports for moderation..."
          searchFilter={(r, t) => `${r.incidentNumber} ${r.title} ${r.description}`.toLowerCase().includes(t)}
        />
      )}

      {actionDialog?.decision === 'marked_duplicate' && (
        <GlassSurface tier="medium" depth="subtle" glow className="p-3 mt-3" style={{ borderRadius: '18px' }}>
          <label className="form-label small text-secondary">Master Original Report (for linking duplicate)</label>
          <select className="form-select form-select-sm bg-dark text-light border-secondary" value={masterId} onChange={(e) => setMasterId(e.target.value)}>
            <option value="">Select original report (optional)</option>
            {incidents
              .filter((i) => (i.id || i._id) !== (actionDialog.incident.id || actionDialog.incident._id))
              .map((i) => (
                <option key={i.id || i._id} value={i.id || i._id}>
                  #{i.incidentNumber} — {i.title}
                </option>
              ))}
          </select>
        </GlassSurface>
      )}

      <ConfirmationDialog
        open={Boolean(actionDialog)}
        title={`Confirm Moderation: ${(actionDialog?.decision || '').replace(/_/g, ' ')}`}
        message="Record moderation decision with full audit history."
        confirmLabel="Submit Decision"
        variant={actionDialog?.decision === 'flagged_suspicious' ? 'danger' : 'primary'}
        requireReason
        loading={busy}
        onConfirm={submitModeration}
        onCancel={() => setActionDialog(null)}
      />
    </RoleDashboardLayout>
  );
};
