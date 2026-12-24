// ============================================================
// Civiora Urban Intelligence & Predictive Operations Panel
// Real Backend-Backed Forecasting, Flood Risk, Preventive Maintenance,
// Anomaly Review, and Evidence-Grounded AI Summaries
// ============================================================

import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { GlassSurface, GlassButton } from '../../design-system/components';
import { toast } from '../../stores/toastStore';

interface UrbanIntelligencePanelProps {
  role: 'manager' | 'tenant_admin' | 'officer' | 'system_admin' | 'auditor';
  onRefreshDashboard?: () => void;
}

export const UrbanIntelligencePanel: React.FC<UrbanIntelligencePanelProps> = ({
  role,
  onRefreshDashboard,
}) => {
  const [activeTab, setActiveTab] = useState<'forecasts' | 'flood' | 'maintenance' | 'anomalies' | 'summary'>(
    role === 'auditor' ? 'anomalies' : 'forecasts'
  );
  const [forecasts, setForecasts] = useState<any | null>(null);
  const [floodRisk, setFloodRisk] = useState<any | null>(null);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const reqs: Promise<any>[] = [];
      if (role !== 'auditor') {
        reqs.push(api.get('/predictions/civic-risk'));
        reqs.push(api.get('/predictions/flood-risk'));
        reqs.push(api.get('/predictions/maintenance'));
      }
      reqs.push(api.get(`/analytics/anomalies${role === 'auditor' ? '?domain=SECURITY' : ''}`));

      const results = await Promise.allSettled(reqs);
      if (role === 'auditor') {
        if (results[0]?.status === 'fulfilled') setAnomalies(results[0].value.data?.data || []);
      } else {
        if (results[0]?.status === 'fulfilled') setForecasts(results[0].value.data?.data || null);
        if (results[1]?.status === 'fulfilled') setFloodRisk(results[1].value.data?.data || null);
        if (results[2]?.status === 'fulfilled') setMaintenance(results[2].value.data?.data || []);
        if (results[3]?.status === 'fulfilled') setAnomalies(results[3].value.data?.data || []);
      }
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleMaintenanceDecision = async (
    id: string,
    decision: 'APPROVE' | 'DEFER' | 'DISMISS' | 'CONVERT_TO_REPORT'
  ) => {
    const reason =
      decision === 'DEFER' || decision === 'DISMISS'
        ? `Manager ${decision.toLowerCase()} decision recorded`
        : undefined;
    try {
      await api.post(`/predictions/maintenance/${id}/decision`, { decision, reason });
      toast.success('Decision Recorded', `Preventive item updated: ${decision.replace(/_/g, ' ')}`);
      await loadData();
      onRefreshDashboard?.();
    } catch (err: any) {
      toast.error('Action Failed', err?.response?.data?.error?.message || 'Unable to save decision.');
    }
  };

  const handleAnomalyReview = async (id: string, reviewStatus: 'UNDER_REVIEW' | 'RESOLVED_BENIGN' | 'ESCALATED') => {
    try {
      await api.post(`/analytics/anomalies/${id}/review`, {
        reviewStatus,
        reviewNotes: `Reviewed via Urban Intelligence Console (${role})`,
      });
      toast.success('Anomaly Reviewed', `Status set to ${reviewStatus}`);
      await loadData();
    } catch (err: any) {
      toast.error('Review Denied', err?.response?.data?.error?.message || 'Unable to update anomaly.');
    }
  };

  const generateWorkloadSummary = async () => {
    setLoading(true);
    try {
      const res = await api.post('/analytics/summarize', { targetType: 'WORKLOAD' });
      setSummary(res.data?.data || null);
    } catch (err: any) {
      toast.error('Summary Unavailable', err?.response?.data?.error?.message || 'Unable to generate summary.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassSurface tier="medium" depth="subtle" className="p-3 p-md-4 mt-4" style={{ borderRadius: '20px' }}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <span className="font-monospace small text-info">CIVIORA URBAN INTELLIGENCE ENGINE</span>
          <h5 className="fw-bold mb-0 text-white">Predictive Risk, Flood &amp; Anomaly Operations</h5>
        </div>
        <div className="d-flex flex-wrap gap-1">
          {role !== 'auditor' && (
            <>
              <GlassButton type="button" size="xs" variant={activeTab === 'forecasts' ? 'primary' : 'ghost'} onClick={() => setActiveTab('forecasts')}>
                Forecasts
              </GlassButton>
              <GlassButton type="button" size="xs" variant={activeTab === 'flood' ? 'primary' : 'ghost'} onClick={() => setActiveTab('flood')}>
                Flood Risk
              </GlassButton>
              <GlassButton type="button" size="xs" variant={activeTab === 'maintenance' ? 'primary' : 'ghost'} onClick={() => setActiveTab('maintenance')}>
                Maintenance ({maintenance.filter((m) => m.status === 'SUGGESTED').length})
              </GlassButton>
            </>
          )}
          <GlassButton type="button" size="xs" variant={activeTab === 'anomalies' ? 'primary' : 'ghost'} onClick={() => setActiveTab('anomalies')}>
            Anomalies ({anomalies.filter((a) => a.reviewStatus === 'OPEN').length})
          </GlassButton>
          {role !== 'auditor' && (
            <GlassButton
              type="button"
              size="xs"
              variant={activeTab === 'summary' ? 'primary' : 'ghost'}
              onClick={() => {
                setActiveTab('summary');
                if (!summary) void generateWorkloadSummary();
              }}
            >
              AI Summary
            </GlassButton>
          )}
        </div>
      </div>

      {loading && <div className="small text-info mb-2">Refreshing intelligence telemetry...</div>}

      {activeTab === 'forecasts' && forecasts && (
        <div>
          <div className="small text-secondary mb-2">
            Model: <span className="text-info">{forecasts.modelVersion}</span> · {forecasts.disclaimer}
          </div>
          {forecasts.forecasts?.length ? (
            <div className="row g-2">
              {forecasts.forecasts.slice(0, 6).map((f: any) => (
                <div className="col-12 col-md-6" key={f.category}>
                  <div className="glass-soft p-3 rounded-3">
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <strong className="text-white text-capitalize">{f.category.replace(/_/g, ' ')}</strong>
                      <span className={`badge ${f.riskBand === 'CRITICAL' ? 'bg-danger' : f.riskBand === 'HIGH' ? 'bg-warning text-dark' : 'bg-info text-dark'}`}>
                        {f.riskBand} (PREDICTION)
                      </span>
                    </div>
                    <div className="small text-secondary">
                      14d Forecast: <strong className="text-info">{f.predictedNext14dCount ?? 'INSUFFICIENT_DATA'}</strong> · Confidence: {Math.round((f.confidence || 0) * 100)}%
                    </div>
                    <div className="text-secondary mt-1" style={{ fontSize: '0.72rem' }}>
                      {(f.contributingIndicators || []).join(' · ')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="small text-warning">INSUFFICIENT_DATA: {forecasts.disclaimer}</div>
          )}
        </div>
      )}

      {activeTab === 'flood' && floodRisk && (
        <div>
          <div className="row g-2 mb-2 small">
            <div className="col-6 col-md-3">Flood/Drain 90d: <strong className="text-info">{floodRisk.summary?.totalFloodAndDrainIncidents90d ?? 0}</strong></div>
            <div className="col-6 col-md-3">Open Incidents: <strong className="text-warning">{floodRisk.summary?.openWaterloggingOrDrainReports ?? 0}</strong></div>
            <div className="col-6 col-md-3">Degraded Drains: <strong className="text-danger">{floodRisk.summary?.degradedDrainageAssets ?? 0}</strong></div>
            <div className="col-6 col-md-3">
              24h Rain:{' '}
              <strong className="text-info">
                {floodRisk.weatherContext?.available ? `${floodRisk.weatherContext.precipitationNext24hMm} mm` : 'Unavailable'}
              </strong>
            </div>
          </div>
          <div className="small text-secondary">{floodRisk.limitationsDisclaimer}</div>
        </div>
      )}

      {activeTab === 'maintenance' && (
        <div className="d-flex flex-column gap-2">
          {maintenance.length === 0 ? (
            <div className="small text-secondary">No preventive maintenance recommendations triggered from current asset/hotspot telemetry.</div>
          ) : (
            maintenance.slice(0, 6).map((item) => (
              <div key={item.id || item._id} className="glass-soft p-3 rounded-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div>
                  <div className="fw-semibold text-white small">{item.title}</div>
                  <div className="text-secondary" style={{ fontSize: '0.74rem' }}>{item.rationale}</div>
                  <span className="badge bg-secondary mt-1">{item.status}</span>
                </div>
                {item.status === 'SUGGESTED' && (role === 'manager' || role === 'tenant_admin' || role === 'system_admin') && (
                  <div className="d-flex gap-1">
                    <GlassButton type="button" size="xs" variant="success" onClick={() => void handleMaintenanceDecision(item.id || item._id, 'CONVERT_TO_REPORT')}>
                      Convert to Incident
                    </GlassButton>
                    <GlassButton type="button" size="xs" variant="secondary" onClick={() => void handleMaintenanceDecision(item.id || item._id, 'DEFER')}>
                      Defer
                    </GlassButton>
                    <GlassButton type="button" size="xs" variant="ghost" onClick={() => void handleMaintenanceDecision(item.id || item._id, 'DISMISS')}>
                      Dismiss
                    </GlassButton>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'anomalies' && (
        <div className="d-flex flex-column gap-2">
          {anomalies.length === 0 ? (
            <div className="small text-secondary">No statistical anomalies detected in current observation window.</div>
          ) : (
            anomalies.slice(0, 6).map((a) => (
              <div key={a.id || a._id} className="glass-soft p-3 rounded-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div>
                  <div className="small fw-bold text-warning">{a.domain} · {a.anomalyType} ({a.severity})</div>
                  <div className="small text-light">{a.explanation}</div>
                  <div className="text-secondary" style={{ fontSize: '0.72rem' }}>Review: {a.recommendedReview} · Status: {a.reviewStatus}</div>
                </div>
                {a.reviewStatus === 'OPEN' && role !== 'officer' && (
                  <div className="d-flex gap-1">
                    <GlassButton type="button" size="xs" variant="ice" onClick={() => void handleAnomalyReview(a.id || a._id, 'UNDER_REVIEW')}>
                      Investigate
                    </GlassButton>
                    <GlassButton type="button" size="xs" variant="ghost" onClick={() => void handleAnomalyReview(a.id || a._id, 'RESOLVED_BENIGN')}>
                      Mark Benign
                    </GlassButton>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'summary' && (
        <div className="small">
          <div className="d-flex justify-content-end mb-2">
            <GlassButton type="button" size="xs" variant="ice" onClick={() => void generateWorkloadSummary()}>
              Regenerate Grounded Summary
            </GlassButton>
          </div>
          {summary && (
            <div className="glass-soft p-3 rounded-3 d-flex flex-column gap-2">
              <div>
                <strong className="text-success">Verified Facts:</strong>
                <ul className="mb-1">
                  {(summary.verifiedFacts || []).map((f: string, i: number) => <li key={i}>{f}</li>)}
                </ul>
              </div>
              <div>
                <strong className="text-info">AI Interpretation ({summary.providerUsed}):</strong>
                <ul className="mb-1">
                  {(summary.aiInterpretation || []).map((f: string, i: number) => <li key={i}>{f}</li>)}
                </ul>
              </div>
              {summary.missingInformation?.length > 0 && (
                <div>
                  <strong className="text-warning">Missing Signals:</strong>
                  <ul className="mb-0">
                    {summary.missingInformation.map((m: string, i: number) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </GlassSurface>
  );
};
