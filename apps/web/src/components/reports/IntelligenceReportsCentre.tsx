import React, { useCallback, useEffect, useState } from 'react';
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  type IntelligenceReportType,
  type ReportFormat,
} from '@civicpulse/shared';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { downloadReportFile } from '../../utils/downloadReport';
import { GlassSurface, GlassButton } from '../../design-system/components';
import { StatusBadge } from '../shared/StatusBadge';
import { MetricGrid, CategoryDistributionChart } from '../shared/AnalyticsWidgets';

const ALL_FORMATS: Array<{ value: ReportFormat; label: string; icon: string }> = [
  { value: 'pdf', label: 'PDF Document (.pdf)', icon: 'filetype-pdf' },
  { value: 'docx', label: 'Word Document (.docx)', icon: 'filetype-docx' },
  { value: 'xlsx', label: 'Excel Workbook (.xlsx)', icon: 'filetype-xlsx' },
  { value: 'csv', label: 'CSV Spreadsheet (.csv)', icon: 'filetype-csv' },
  { value: 'json', label: 'Structured JSON (.json)', icon: 'filetype-json' },
  { value: 'txt', label: 'Plain Text (.txt)', icon: 'filetype-txt' },
  { value: 'html', label: 'Web HTML Report (.html)', icon: 'filetype-html' },
  { value: 'zip', label: 'All-in-One Bundle (.zip)', icon: 'file-earmark-zip' },
];

const REPORT_TYPES_META: Array<{ value: IntelligenceReportType; label: string; roles: string[] }> = [
  {
    value: 'municipal_intelligence',
    label: 'Municipal Urban Resilience Intelligence Report',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer', 'emergency_operator', 'moderator'],
  },
  {
    value: 'department_operational',
    label: 'Department Operational Performance Report',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer'],
  },
  {
    value: 'worker_performance',
    label: 'Field Worker Contextual Performance Report',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer', 'field_worker'],
  },
  {
    value: 'incident_resolution',
    label: 'Incident Resolution Dossier Report',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer', 'field_worker', 'citizen'],
  },
  {
    value: 'ai_analysis',
    label: 'AI Vision & Triage Accuracy Report',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer', 'moderator'],
  },
  {
    value: 'citizen_report',
    label: 'Citizen Incident Submission Summary',
    roles: ['system_admin', 'tenant_admin', 'manager', 'officer', 'field_worker', 'citizen'],
  },
  {
    value: 'audit_security',
    label: 'Security & Immutable Audit Compliance Report',
    roles: ['system_admin', 'tenant_admin', 'security_auditor'],
  },
];

export const IntelligenceReportsCentre: React.FC<{ defaultType?: IntelligenceReportType }> = ({
  defaultType,
}) => {
  const { user } = useAuthStore();
  const toast = useToastStore();
  const role = (user?.role || 'citizen').toLowerCase();

  const allowedTypes = REPORT_TYPES_META.filter((t) => t.roles.includes(role));
  const initialType =
    defaultType && allowedTypes.some((t) => t.value === defaultType)
      ? defaultType
      : allowedTypes[0]?.value || 'citizen_report';

  const [reportType, setReportType] = useState<IntelligenceReportType>(initialType);
  const [format, setFormat] = useState<ReportFormat>('pdf');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'quarterly' | 'custom'>('monthly');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [category, setCategory] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [reportStatus, setReportStatus] = useState('all');
  const [ward, setWard] = useState('');
  const [includeCharts, setIncludeCharts] = useState(true);

  const [analytics, setAnalytics] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadCentreData = useCallback(async () => {
    setLoading(true);
    try {
      const [anRes, histRes] = await Promise.allSettled([
        api.get('/reports/analytics', {
          params: {
            period,
            ...(startDate ? { startDate } : {}),
            ...(endDate ? { endDate } : {}),
            ...(category !== 'all' ? { category } : {}),
            ...(severity !== 'all' ? { severity } : {}),
            ...(reportStatus !== 'all' ? { reportStatus } : {}),
          },
        }),
        api.get('/reports'),
      ]);
      if (anRes.status === 'fulfilled') setAnalytics(anRes.value.data?.data || null);
      if (histRes.status === 'fulfilled') setHistory(histRes.value.data?.data || []);
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate, category, severity, reportStatus]);

  useEffect(() => {
    void loadCentreData();
  }, [loadCentreData]);

  const buildFilterPayload = () => ({
    period,
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(category !== 'all' ? { category } : {}),
    ...(severity !== 'all' ? { severity } : {}),
    ...(reportStatus !== 'all' ? { reportStatus } : {}),
    ...(ward.trim() ? { ward: ward.trim() } : {}),
  });

  const handlePreview = async () => {
    setGenerating(true);
    try {
      const res = await api.post('/reports/generate?preview=true', {
        reportType,
        format,
        includeCharts,
        filters: buildFilterPayload(),
      });
      setPreview(res.data?.data || null);
    } catch (err: any) {
      toast.error('Preview Unavailable', err?.response?.data?.error?.message || 'Unable to compute report preview.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateAndDownload = async () => {
    setGenerating(true);
    try {
      const res = await api.post('/reports/generate', {
        reportType,
        format,
        includeCharts,
        filters: buildFilterPayload(),
      });
      const created = res.data?.data;
      if (!created?.reportId) throw new Error('Report ID not returned by server');
      toast.success('Report Generated', `${created.filename} compiled cleanly from live database records.`);
      setPreview(null);
      await loadCentreData();
      await downloadReportFile({
        kind: 'intelligence',
        incidentIdOrNumber: created.reportId,
        format,
      });
    } catch (err: any) {
      toast.error('Generation Failed', err?.response?.data?.error?.message || err?.message || 'Unable to generate report.');
    } finally {
      setGenerating(false);
    }
  };

  const s = analytics?.summary || {};
  const catChartItems = (analytics?.distributions?.byCategory || []).map((c: any) => ({
    _id: c.label,
    count: c.count,
  }));

  return (
    <div className="d-flex flex-column gap-4">
      <MetricGrid
        items={[
          { label: 'Total Incidents', value: s.totalReports ?? 0, icon: 'bi-journal-richtext', accent: '#3B82F6' },
          { label: 'Resolved Reports', value: s.resolvedReports ?? 0, icon: 'bi-check2-circle', accent: '#21D98B' },
          { label: 'Pending Open', value: s.pendingReports ?? 0, icon: 'bi-hourglass-split', accent: '#FFB547' },
          { label: 'SLA Compliance', value: `${s.slaComplianceRate ?? 100}%`, icon: 'bi-shield-check', accent: '#18D5F5' },
          { label: 'Approval Rate', value: `${s.completionApprovalRate ?? 100}%`, icon: 'bi-patch-check', accent: '#7DB2FF' },
          { label: 'Avg Resolution', value: `${s.avgResolutionHours ?? 0}h`, icon: 'bi-stopwatch', accent: '#E6F0FF' },
        ]}
      />

      <div className="row g-3">
        <div className="col-12 col-xl-7">
          <GlassSurface tier="strong" depth="3d" glow className="p-4" style={{ borderRadius: '20px' }}>
            <div className="d-flex justify-content-between align-items-center mb-3">
              <div>
                <div className="small text-info fw-semibold">CIVIORA INTELLIGENCE & REPORTS CENTRE</div>
                <h5 className="fw-bold mb-0">Configure & Generate Authentic Database Report</h5>
              </div>
              <StatusBadge status={loading ? 'processing' : 'live'} />
            </div>

            <div className="row g-3">
              <div className="col-md-7">
                <label className="form-label small text-secondary">Report Type</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as IntelligenceReportType)}
                >
                  {allowedTypes.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-5">
                <label className="form-label small text-secondary">Output Format</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ReportFormat)}
                >
                  {ALL_FORMATS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-4">
                <label className="form-label small text-secondary">Reporting Period</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as any)}
                >
                  <option value="daily">Last 24 Hours (Daily)</option>
                  <option value="weekly">Last 7 Days (Weekly)</option>
                  <option value="monthly">Last 30 Days (Monthly)</option>
                  <option value="quarterly">Last 90 Days (Quarterly)</option>
                  <option value="custom">Custom Range</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label small text-secondary">Start Date</label>
                <input
                  type="date"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  value={startDate}
                  onChange={(e) => {
                    setPeriod('custom');
                    setStartDate(e.target.value);
                  }}
                />
              </div>
              <div className="col-md-4">
                <label className="form-label small text-secondary">End Date</label>
                <input
                  type="date"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  value={endDate}
                  onChange={(e) => {
                    setPeriod('custom');
                    setEndDate(e.target.value);
                  }}
                />
              </div>

              <div className="col-md-3">
                <label className="form-label small text-secondary">Issue Category</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="all">All Categories</option>
                  {Object.values(INCIDENT_CATEGORIES).map((c) => (
                    <option key={c} value={c}>
                      {INCIDENT_CATEGORY_LABELS[c] || c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small text-secondary">Severity Level</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                >
                  <option value="all">All Severities</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small text-secondary">Report Status</label>
                <select
                  className="form-select form-select-sm bg-dark text-light border-secondary"
                  value={reportStatus}
                  onChange={(e) => setReportStatus(e.target.value)}
                >
                  <option value="all">All Statuses</option>
                  <option value="reported">Reported</option>
                  <option value="triaged">Triaged</option>
                  <option value="assigned">Assigned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="awaiting_verification">Awaiting Verification</option>
                  <option value="resolved">Resolved</option>
                  <option value="reopened">Reopened</option>
                </select>
              </div>
              <div className="col-md-3">
                <label className="form-label small text-secondary">Ward / Zone Filter</label>
                <input
                  type="text"
                  className="form-control form-control-sm bg-dark text-light border-secondary"
                  placeholder="Optional ward..."
                  value={ward}
                  onChange={(e) => setWard(e.target.value)}
                />
              </div>
            </div>

            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mt-3 pt-3 border-top border-secondary border-opacity-25">
              <label className="form-check-label small text-secondary d-flex align-items-center gap-2">
                <input
                  type="checkbox"
                  className="form-check-input"
                  checked={includeCharts}
                  onChange={(e) => setIncludeCharts(e.target.checked)}
                />
                Include vector charts & distribution visualizations
              </label>

              <div className="d-flex gap-2">
                <GlassButton type="button" variant="secondary" size="sm" disabled={generating} onClick={handlePreview}>
                  Preview Scope
                </GlassButton>
                <GlassButton
                  type="button"
                  variant="primary"
                  size="sm"
                  glow
                  disabled={generating}
                  icon="file-earmark-arrow-down"
                  onClick={handleGenerateAndDownload}
                >
                  {generating ? 'Generating...' : `Generate & Download ${format.toUpperCase()}`}
                </GlassButton>
              </div>
            </div>

            {preview && (
              <div className="glass-soft p-3 mt-3 small">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <strong className="text-info">{preview.title}</strong>
                  <span className="badge bg-primary bg-opacity-50">{preview.confidentialityLevel}</span>
                </div>
                <div className="text-secondary">
                  Period: <strong>{preview.periodLabel}</strong> · Matched Records:{' '}
                  <strong>{preview.recordCount}</strong> · Assignments: <strong>{preview.assignmentCount}</strong> · Est.
                  Size: ~{Math.round((preview.estimatedSizeBytes || 4096) / 1024)} KB
                </div>
                <div className="text-secondary mt-1">
                  Sections: {(preview.includedSections || []).join(' • ')}
                </div>
              </div>
            )}
          </GlassSurface>
        </div>

        <div className="col-12 col-xl-5">
          <CategoryDistributionChart title="Live Incident Distribution in Scope" items={catChartItems} />
        </div>
      </div>

      {/* Report Generation History Table */}
      <GlassSurface tier="medium" depth="subtle" glow className="p-4" style={{ borderRadius: '20px' }}>
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h6 className="fw-bold mb-0">Persisted Report Generation History</h6>
          <GlassButton type="button" variant="secondary" size="xs" onClick={() => void loadCentreData()}>
            Refresh
          </GlassButton>
        </div>

        {history.length === 0 ? (
          <p className="small text-secondary mb-0">
            No generated enterprise reports yet. Choose a configuration above and click Generate &amp; Download.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="table table-dark table-borderless align-middle mb-0 small">
              <thead>
                <tr className="text-secondary border-bottom border-secondary border-opacity-25">
                  <th>Report ID / Title</th>
                  <th>Type</th>
                  <th>Records</th>
                  <th>Status</th>
                  <th>Generated</th>
                  <th>Export Formats</th>
                </tr>
              </thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.reportId || r.id} className="border-bottom border-secondary border-opacity-10">
                    <td>
                      <div className="fw-semibold text-info font-monospace">{r.reportId}</div>
                      <div className="text-secondary" style={{ fontSize: '0.75rem' }}>
                        {r.title}
                      </div>
                    </td>
                    <td className="text-capitalize">{String(r.reportType || '').replace(/_/g, ' ')}</td>
                    <td>{r.recordCount ?? 0}</td>
                    <td>
                      <StatusBadge status={String(r.status || 'completed').toLowerCase()} />
                    </td>
                    <td className="text-secondary">
                      {r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}
                    </td>
                    <td>
                      <div className="d-flex flex-wrap gap-1">
                        {(['pdf', 'docx', 'xlsx', 'csv', 'json', 'html', 'zip'] as const).map((fmt) => (
                          <GlassButton
                            key={fmt}
                            type="button"
                            variant={fmt === r.format ? 'primary' : 'secondary'}
                            size="xs"
                            disabled={r.status !== 'COMPLETED'}
                            onClick={() =>
                              void downloadReportFile({
                                kind: 'intelligence',
                                incidentIdOrNumber: r.reportId,
                                format: fmt,
                              }).catch((err: any) =>
                                toast.error('Download Failed', err?.message || 'Unable to download file'),
                              )
                            }
                          >
                            {fmt.toUpperCase()}
                          </GlassButton>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassSurface>
    </div>
  );
};
