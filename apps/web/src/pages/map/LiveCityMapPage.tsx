// ============================================================
// Civiora Geographic Command Center & Urban Resilience Map
// Interactive 2D Google Maps • Toggleable Stage 1 & Stage 2 Layers:
//   Incidents, Hotspots, Infrastructure Health Passports,
//   Authorized Live Workers, Severity Heatmap & CURI Resilience Index
// ============================================================

import React, { useState, useEffect, useCallback } from 'react';
import { GoogleMapView, type ViewportBounds } from '../../components/map/GoogleMapView';
import { api } from '../../services/api';
import { subscribeToLiveCityMap } from '../../services/socketService';
import { useAuthStore } from '../../stores/authStore';
import { useLocationStore } from '../../stores/locationStore';
import {
  GlassSurface,
  GlassButton,
  StatusPill,
  RiskBadge,
} from '../../design-system/components';
import {
  INCIDENT_CATEGORY_LABELS,
  ALL_INCIDENT_CATEGORIES,
  TAMIL_NADU_DISTRICTS,
  type IncidentStatus,
} from '@civicpulse/shared';

const OPS_ROLES = new Set(['manager', 'officer', 'emergency_operator', 'tenant_admin', 'system_admin', 'auditor']);

export const LiveCityMapPage: React.FC = () => {
  const { user, isAuthenticated } = useAuthStore();
  const { selectedLocation, selectedDistrictId, setSelectedDistrictId } = useLocationStore();
  const orgId = user?.organizationId || 'demo-org';
  const canViewLiveWorkers = isAuthenticated && OPS_ROLES.has((user?.role || '').toLowerCase());

  const [incidents, setIncidents] = useState<any[]>([]);
  const [hotspots, setHotspots] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [liveWorkers, setLiveWorkers] = useState<any[]>([]);
  const [heatmapPoints, setHeatmapPoints] = useState<any[]>([]);
  const [curiReport, setCuriReport] = useState<any | null>(null);

  const [layerIncidents, setLayerIncidents] = useState(true);
  const [layerHotspots, setLayerHotspots] = useState(true);
  const [layerAssets, setLayerAssets] = useState(isAuthenticated);
  const [layerWorkers, setLayerWorkers] = useState(canViewLiveWorkers);
  const [layerHeatmap, setLayerHeatmap] = useState(false);
  const [enable3DTilt, setEnable3DTilt] = useState(false);
  const [showCuriPanel, setShowCuriPanel] = useState(false);

  const [selectedIncident, setSelectedIncident] = useState<any | null>(null);
  const [selectedHotspot, setSelectedHotspot] = useState<any | null>(null);
  const [selectedAssetPassport, setSelectedAssetPassport] = useState<any | null>(null);

  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterEmergencyOnly, setFilterEmergencyOnly] = useState<boolean>(false);
  const [activeDistrict, setActiveDistrict] = useState<string>(selectedDistrictId || 'all');
  const [currentBounds, setCurrentBounds] = useState<ViewportBounds | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const loadGeoIntelligence = useCallback(
    async (bounds?: ViewportBounds | null, districtId?: string) => {
      try {
        setIsRefreshing(true);
        let queryParams = '?limit=80&publicFeed=true';
        if (bounds) {
          queryParams += `&bounds=${bounds.sw[0]},${bounds.sw[1]},${bounds.ne[0]},${bounds.ne[1]}`;
        } else if (districtId && districtId !== 'all') {
          queryParams += `&districtId=${districtId}`;
        }

        const catQuery = filterCategory !== 'all' ? `&category=${encodeURIComponent(filterCategory)}` : '';

        const requests: Promise<any>[] = [
          api.get(`/incidents${queryParams}`),
          api.get(`/geospatial/hotspots?windowDays=30${catQuery}`),
          api.get(`/geospatial/heatmap?windowDays=30${catQuery}`),
        ];
        if (isAuthenticated) {
          requests.push(api.get('/infrastructure/assets?limit=100'));
          requests.push(api.get('/analytics/resilience-index'));
        }
        if (canViewLiveWorkers) {
          requests.push(api.get('/locations/workers/live'));
        }

        const results = await Promise.allSettled(requests);
        if (results[0]?.status === 'fulfilled' && results[0].value.data?.data) {
          const list = results[0].value.data.data;
          setIncidents(list);
          if (list.length > 0 && !selectedIncident && !selectedHotspot && !selectedAssetPassport) {
            setSelectedIncident(list[0]);
          }
        }
        if (results[1]?.status === 'fulfilled' && results[1].value.data?.data?.hotspots) {
          setHotspots(results[1].value.data.data.hotspots);
        }
        if (results[2]?.status === 'fulfilled' && results[2].value.data?.data?.points) {
          setHeatmapPoints(results[2].value.data.data.points);
        }
        if (isAuthenticated && results[3]?.status === 'fulfilled' && results[3].value.data?.data) {
          setAssets(results[3].value.data.data);
        }
        if (isAuthenticated && results[4]?.status === 'fulfilled' && results[4].value.data?.data) {
          setCuriReport(results[4].value.data.data);
        }
        if (canViewLiveWorkers && results[5]?.status === 'fulfilled' && results[5].value.data?.data?.workers) {
          setLiveWorkers(results[5].value.data.data.workers);
        }
      } catch (err) {
        console.error('Failed to load geospatial intelligence layers', err);
      } finally {
        setIsRefreshing(false);
      }
    },
    [filterCategory, isAuthenticated, canViewLiveWorkers, selectedIncident, selectedHotspot, selectedAssetPassport]
  );

  useEffect(() => {
    loadGeoIntelligence(currentBounds, activeDistrict);
    const interval = setInterval(() => {
      loadGeoIntelligence(currentBounds, activeDistrict);
    }, 15000);

    const unsubscribe = subscribeToLiveCityMap(orgId, (eventData) => {
      if (!eventData) return;
      const eid = eventData._id || eventData.id;
      const normalized = {
        ...eventData,
        _id: eid,
        id: eid,
        location: eventData.location || {
          type: 'Point',
          coordinates: eventData.coordinates || [77.0279, 11.0289],
          address: eventData.address || 'Live Telemetry Pin',
        },
      };
      setIncidents((prev) => [normalized, ...prev.filter((i) => (i._id || i.id) !== eid)]);
    });

    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [orgId, activeDistrict, loadGeoIntelligence]);

  const handleBoundsChange = useCallback(
    (bounds: ViewportBounds) => {
      setCurrentBounds(bounds);
      loadGeoIntelligence(bounds, activeDistrict);
    },
    [activeDistrict, loadGeoIntelligence]
  );

  const handleDistrictChange = (dId: string) => {
    setActiveDistrict(dId);
    setSelectedDistrictId(dId);
    loadGeoIntelligence(null, dId);
  };

  const inspectAssetPassport = async (assetId: string) => {
    try {
      const res = await api.get(`/infrastructure/assets/${assetId}/passport`);
      if (res.data?.data) {
        setSelectedAssetPassport(res.data.data);
        setSelectedIncident(null);
        setSelectedHotspot(null);
      }
    } catch {
      const fallbackAsset = assets.find((a) => (a.id || a._id || a.assetId) === assetId);
      if (fallbackAsset) {
        setSelectedAssetPassport({ asset: fallbackAsset });
        setSelectedIncident(null);
        setSelectedHotspot(null);
      }
    }
  };

  const filteredIncidents = incidents.filter((inc) => {
    if (filterEmergencyOnly && !inc.isEmergency) return false;
    if (filterCategory !== 'all' && inc.category !== filterCategory) return false;
    return true;
  });

  return (
    <div
      style={{
        position: 'relative',
        width: '100vw',
        height: 'calc(100vh - 76px)',
        overflow: 'hidden',
        background: '#091747',
      }}
    >
      {/* ── FULLSCREEN 2D GEOSPATIAL COMMAND MAP ─────────────── */}
      <div style={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }}>
        <GoogleMapView
          initialLat={selectedLocation?.latitude || 11.0289}
          initialLng={selectedLocation?.longitude || 77.0279}
          initialZoom={13}
          accuracyMeters={selectedLocation?.accuracy}
          markerSource={selectedLocation?.source}
          selectedDistrictId={activeDistrict}
          onBoundsChange={handleBoundsChange}
          incidents={
            layerIncidents
              ? filteredIncidents.map((i) => ({
                  id: i._id || i.id,
                  latitude: i.location?.coordinates?.[1] || 11.0289,
                  longitude: i.location?.coordinates?.[0] || 77.0279,
                  title: i.title,
                  category: i.category,
                  isEmergency: i.isEmergency,
                  status: i.status,
                }))
              : []
          }
          onIncidentSelect={(id) => {
            const found = incidents.find((i) => (i._id || i.id) === id);
            if (found) {
              setSelectedIncident(found);
              setSelectedHotspot(null);
              setSelectedAssetPassport(null);
            }
          }}
          hotspots={
            layerHotspots
              ? hotspots.map((hs) => ({
                  hotspotId: hs.hotspotId || hs.hotspotKey,
                  latitude: hs.centroid?.coordinates?.[1] || 11.0289,
                  longitude: hs.centroid?.coordinates?.[0] || 77.0279,
                  radiusMeters: hs.radiusMeters || 350,
                  classification: hs.classification,
                  densityScore: hs.densityScore,
                  totalIncidents: hs.totalIncidents,
                  dominantCategory: hs.dominantCategory,
                }))
              : []
          }
          onHotspotSelect={(hid) => {
            const hs = hotspots.find((h) => (h.hotspotId || h.hotspotKey) === hid);
            if (hs) {
              setSelectedHotspot(hs);
              setSelectedIncident(null);
              setSelectedAssetPassport(null);
            }
          }}
          assets={
            layerAssets
              ? assets.map((a) => ({
                  id: a.id || a._id,
                  assetId: a.assetId,
                  name: a.name,
                  type: a.canonicalType || a.type,
                  latitude: a.location?.coordinates?.[1] || 11.0289,
                  longitude: a.location?.coordinates?.[0] || 77.0279,
                  healthScore: a.healthScore ?? a.conditionRating ?? 80,
                  riskLevel: a.riskLevel || 'LOW',
                }))
              : []
          }
          onAssetSelect={(assetId) => void inspectAssetPassport(assetId)}
          workers={
            layerWorkers && canViewLiveWorkers
              ? liveWorkers
                  .filter((w) => Array.isArray(w.coordinates) && w.coordinates.length === 2)
                  .map((w) => ({
                    workerId: w.workerId,
                    name: w.name,
                    trackingState: w.trackingState,
                    latitude: w.coordinates[1],
                    longitude: w.coordinates[0],
                  }))
              : []
          }
          heatmapPoints={layerHeatmap ? heatmapPoints : []}
          assetCorridors={
            layerAssets
              ? assets
                  .filter((a) => a.geometry?.type === 'LineString' && Array.isArray(a.geometry?.coordinates))
                  .map((a) => ({
                    id: a.id || a._id,
                    name: a.name,
                    riskLevel: a.riskLevel || 'LOW',
                    path: (a.geometry.coordinates as number[][])
                      .filter((pt) => Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number')
                      .map((pt) => ({
                        lat: pt[1] as number,
                        lng: pt[0] as number,
                      })),
                  }))
              : []
          }
          enable3DTilt={enable3DTilt}
        />
      </div>

      {/* ── FLOATING TOP HUD: FILTERS & INTELLIGENCE LAYERS ── */}
      <div
        className="position-absolute top-0 start-0 m-2 m-md-3 d-flex flex-column gap-2"
        style={{ zIndex: 100, maxWidth: 'calc(100vw - 16px)' }}
      >
        <GlassSurface
          tier="floating"
          depth="3d"
          className="py-1 py-sm-2 px-2 px-sm-3 d-flex flex-wrap align-items-center gap-2 gap-sm-3"
          style={{ borderRadius: '18px', maxWidth: '100%' }}
        >
          <div className="d-flex align-items-center gap-2 px-1">
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#18D5F5' }} />
            <span className="small fw-bold text-white">Geographic Command</span>
          </div>

          <select
            className="form-select form-select-sm"
            style={{
              width: 'auto',
              background: 'rgba(255, 255, 255, 0.08)',
              color: 'var(--cp-text-primary, #F8FAFC)',
              borderColor: 'var(--cp-glass-border)',
              fontSize: '0.78rem',
            }}
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="all" style={{ background: '#0F172A' }}>All Incident Classes</option>
            {ALL_INCIDENT_CATEGORIES.map((c) => (
              <option key={c} value={c} style={{ background: '#0F172A' }}>
                {(INCIDENT_CATEGORY_LABELS as Record<string, string>)[c] || c}
              </option>
            ))}
          </select>

          <GlassButton
            type="button"
            onClick={() => setFilterEmergencyOnly(!filterEmergencyOnly)}
            variant={filterEmergencyOnly ? 'danger' : 'secondary'}
            size="xs"
            icon="broadcast"
            style={{ fontSize: '0.76rem' }}
          >
            Emergencies
          </GlassButton>

          {/* Toggleable Map Intelligence Layers */}
          <div className="d-flex flex-wrap align-items-center gap-1">
            <GlassButton
              type="button"
              size="xs"
              variant={layerIncidents ? 'primary' : 'ghost'}
              onClick={() => setLayerIncidents((v) => !v)}
            >
              Incidents ({filteredIncidents.length})
            </GlassButton>
            <GlassButton
              type="button"
              size="xs"
              variant={layerHotspots ? 'ice' : 'ghost'}
              onClick={() => setLayerHotspots((v) => !v)}
            >
              Hotspots ({hotspots.length})
            </GlassButton>
            <GlassButton
              type="button"
              size="xs"
              variant={layerHeatmap ? 'danger' : 'ghost'}
              onClick={() => setLayerHeatmap((v) => !v)}
            >
              Heatmap
            </GlassButton>
            <GlassButton
              type="button"
              size="xs"
              variant={enable3DTilt ? 'primary' : 'ghost'}
              onClick={() => setEnable3DTilt((v) => !v)}
            >
              3D Twin
            </GlassButton>
            {isAuthenticated && (
              <GlassButton
                type="button"
                size="xs"
                variant={layerAssets ? 'ice' : 'ghost'}
                onClick={() => setLayerAssets((v) => !v)}
              >
                Assets ({assets.length})
              </GlassButton>
            )}
            {canViewLiveWorkers && (
              <GlassButton
                type="button"
                size="xs"
                variant={layerWorkers ? 'success' : 'ghost'}
                onClick={() => setLayerWorkers((v) => !v)}
              >
                Workers ({liveWorkers.length})
              </GlassButton>
            )}
            {isAuthenticated && (
              <GlassButton
                type="button"
                size="xs"
                variant={showCuriPanel ? 'primary' : 'secondary'}
                icon="shield-check"
                onClick={() => setShowCuriPanel((v) => !v)}
              >
                CURI {curiReport?.overallScore !== null && curiReport?.overallScore !== undefined ? `${curiReport.overallScore}` : 'Index'}
              </GlassButton>
            )}
          </div>
        </GlassSurface>
      </div>

      {/* ── FLOATING TAMIL NADU 38-DISTRICT QUICK SELECTOR CHIP ─ */}
      <div className="position-absolute top-0 end-0 m-3 me-5 d-none d-lg-block" style={{ zIndex: 90 }}>
        <GlassSurface
          tier="floating"
          depth="subtle"
          className="p-1 px-3 d-flex align-items-center gap-2"
          style={{ borderRadius: '14px', maxWidth: '320px' }}
        >
          <i className="bi bi-geo-alt-fill text-info" />
          <div className="d-flex flex-column" style={{ lineHeight: 1.1 }}>
            <span className="small text-secondary" style={{ fontSize: '0.68rem' }}>
              TAMIL NADU JURISDICTION
            </span>
            <select
              value={activeDistrict}
              onChange={(e) => handleDistrictChange(e.target.value)}
              className="form-select form-select-sm border-0 bg-transparent text-white fw-bold p-0"
              style={{ fontSize: '0.82rem', cursor: 'pointer', outline: 'none', boxShadow: 'none' }}
            >
              <option value="all" style={{ background: '#0F172A', color: '#64D2FF' }}>
                All 38 Districts (Statewide)
              </option>
              {TAMIL_NADU_DISTRICTS.map((d) => (
                <option key={d.id} value={d.id} style={{ background: '#0F172A', color: '#F8FAFC' }}>
                  {d.name} ({d.headquarters})
                </option>
              ))}
            </select>
          </div>
          {isRefreshing && (
            <div className="spinner-border spinner-border-sm text-info ms-2" style={{ width: '12px', height: '12px' }} />
          )}
        </GlassSurface>
      </div>

      {/* ── CURI URBAN RESILIENCE INDEX OVERLAY DRAWER ───────── */}
      {showCuriPanel && curiReport && (
        <div
          className="position-absolute start-0 m-3"
          style={{ zIndex: 105, top: '86px', width: '370px', maxWidth: 'calc(100vw - 24px)' }}
        >
          <GlassSurface tier="ultra" depth="3d" glow className="p-3" style={{ borderRadius: '20px' }}>
            <div className="d-flex justify-content-between align-items-start mb-2">
              <div>
                <div className="font-monospace small text-info">CIVIORA URBAN RESILIENCE INDEX</div>
                <h6 className="fw-bold mb-0">{curiReport.scopeName}</h6>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-close btn-close-white"
                onClick={() => setShowCuriPanel(false)}
              />
            </div>

            <div className="d-flex align-items-center justify-content-between p-2 rounded-3 mb-2" style={{ background: 'rgba(0,0,0,0.3)' }}>
              <div>
                <div className="fs-3 fw-bold text-white">
                  {curiReport.overallScore !== null ? `${curiReport.overallScore}/100` : 'INSUFFICIENT DATA'}
                </div>
                <div className="small text-secondary">{curiReport.band}</div>
              </div>
              {curiReport.partialData && (
                <span className="badge bg-warning bg-opacity-25 text-warning">Partial Signals</span>
              )}
            </div>

            <div className="d-flex flex-column gap-2">
              {(curiReport.dimensions || []).map((dim: any) => (
                <div key={dim.key} className="small">
                  <div className="d-flex justify-content-between">
                    <span className="text-light">{dim.label} ({Math.round(dim.weight * 100)}%)</span>
                    <span className="fw-bold text-info">
                      {dim.available && dim.score !== null ? `${dim.score}` : 'N/A'}
                    </span>
                  </div>
                  <div className="progress mt-1" style={{ height: '5px', background: 'rgba(255,255,255,0.08)' }}>
                    <div
                      className="progress-bar bg-info"
                      style={{ width: `${dim.available && dim.score !== null ? dim.score : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </GlassSurface>
        </div>
      )}

      {/* ── FLOATING RIGHT INSPECTOR DRAWER (Incident / Hotspot / Infrastructure Passport) ── */}
      {(selectedIncident || selectedHotspot || selectedAssetPassport) && (
        <div
          className="position-absolute end-0 m-2 m-md-3 d-flex flex-column gap-2"
          style={{
            zIndex: 100,
            maxWidth: 'calc(100vw - 16px)',
            width: typeof window !== 'undefined' && window.innerWidth < 992 ? 'calc(100vw - 16px)' : '390px',
            bottom: typeof window !== 'undefined' && window.innerWidth < 992 ? '68px' : 'auto',
            top: typeof window !== 'undefined' && window.innerWidth < 992 ? 'auto' : '76px',
            maxHeight: typeof window !== 'undefined' && window.innerWidth < 992 ? '44vh' : 'calc(100% - 96px)',
            overflowY: 'auto',
          }}
        >
          {/* Incident Inspector */}
          {selectedIncident && (
            <GlassSurface tier="ultra" depth="3d" glow className="p-3" style={{ borderRadius: '20px' }}>
              <div className="d-flex justify-content-between align-items-start mb-2">
                <div>
                  <span className="font-monospace small text-primary fw-bold">
                    {selectedIncident.incidentNumber || 'CP-REPORT'}
                  </span>
                  <h6 className="fw-bold mb-0 text-truncate" style={{ maxWidth: '260px' }}>
                    {selectedIncident.title}
                  </h6>
                </div>
                <button
                  onClick={() => setSelectedIncident(null)}
                  className="btn btn-sm btn-close btn-close-white"
                  title="Close Inspector"
                />
              </div>

              <div className="d-flex gap-2 my-2">
                <StatusPill status={(selectedIncident.status as IncidentStatus) || 'reported'} size="sm" />
                <RiskBadge
                  level={selectedIncident.risk?.level || selectedIncident.riskLevel || 'high'}
                  score={selectedIncident.risk?.score || selectedIncident.riskScore || 78}
                />
              </div>

              <p className="small text-secondary mb-2" style={{ fontSize: '0.8rem' }}>
                {selectedIncident.description || 'Verified infrastructure hazard.'}
              </p>

              <div
                className="p-2 rounded mb-2 small"
                style={{ background: 'rgba(0, 0, 0, 0.35)', border: '1px solid var(--cp-glass-border)' }}
              >
                <span className="text-secondary d-block font-monospace" style={{ fontSize: '0.72rem' }}>
                  LOCATION: {selectedIncident.location?.address || 'Tamil Nadu Sector'}
                </span>
                <span className="text-info d-block font-monospace" style={{ fontSize: '0.68rem' }}>
                  COORDS: {selectedIncident.location?.coordinates?.[1]?.toFixed(5)},{' '}
                  {selectedIncident.location?.coordinates?.[0]?.toFixed(5)}
                </span>
              </div>
            </GlassSurface>
          )}

          {/* Hotspot Inspector */}
          {selectedHotspot && (
            <GlassSurface tier="ultra" depth="3d" glow className="p-3" style={{ borderRadius: '20px' }}>
              <div className="d-flex justify-content-between align-items-start mb-2">
                <div>
                  <span className="font-monospace small text-warning fw-bold">CIVIC HOTSPOT ZONE</span>
                  <h6 className="fw-bold mb-0">{selectedHotspot.classification} Hotspot</h6>
                </div>
                <button
                  onClick={() => setSelectedHotspot(null)}
                  className="btn btn-sm btn-close btn-close-white"
                />
              </div>
              <div className="small text-secondary mb-2">
                Area: {selectedHotspot.centroid?.approximateArea}
              </div>
              <div className="row g-2 small mb-2">
                <div className="col-6">Total Incidents: <strong>{selectedHotspot.totalIncidents}</strong></div>
                <div className="col-6">Unresolved: <strong className="text-warning">{selectedHotspot.unresolvedIncidents}</strong></div>
                <div className="col-6">Density Score: <strong className="text-info">{selectedHotspot.densityScore}/100</strong></div>
                <div className="col-6">SLA Breached: <strong className="text-danger">{selectedHotspot.slaBreachedCount}</strong></div>
              </div>
              <div className="small text-info">
                Dominant Hazard: {(INCIDENT_CATEGORY_LABELS as Record<string, string>)[selectedHotspot.dominantCategory] || selectedHotspot.dominantCategory}
              </div>
            </GlassSurface>
          )}

          {/* Infrastructure Health Passport Drawer */}
          {selectedAssetPassport?.asset && (
            <GlassSurface tier="ultra" depth="3d" glow className="p-3" style={{ borderRadius: '20px' }}>
              <div className="d-flex justify-content-between align-items-start mb-2">
                <div>
                  <span className="font-monospace small text-info fw-bold">
                    {selectedAssetPassport.asset.assetId} · INFRASTRUCTURE PASSPORT
                  </span>
                  <h6 className="fw-bold mb-0">{selectedAssetPassport.asset.name}</h6>
                </div>
                <button
                  onClick={() => setSelectedAssetPassport(null)}
                  className="btn btn-sm btn-close btn-close-white"
                />
              </div>

              <div className="d-flex align-items-center justify-content-between p-2 rounded mb-2" style={{ background: 'rgba(0,0,0,0.35)' }}>
                <div>
                  <div className="small text-secondary">Health Score</div>
                  <div className="fs-4 fw-bold text-info">
                    {selectedAssetPassport.healthAssessment?.healthScore ?? selectedAssetPassport.asset.healthScore ?? selectedAssetPassport.asset.conditionRating}/100
                  </div>
                </div>
                <span className="badge bg-info bg-opacity-25 text-info">
                  {selectedAssetPassport.healthAssessment?.riskLevel || selectedAssetPassport.asset.riskLevel || 'LOW'} RISK
                </span>
              </div>

              {selectedAssetPassport.stats && (
                <div className="row g-2 small mb-2">
                  <div className="col-6">Linked Reports: <strong>{selectedAssetPassport.stats.totalLinkedReports}</strong></div>
                  <div className="col-6">Unresolved: <strong className="text-warning">{selectedAssetPassport.stats.unresolvedReports}</strong></div>
                  <div className="col-6">Inspections: <strong>{selectedAssetPassport.stats.inspectionCount}</strong></div>
                  <div className="col-6">Repairs: <strong>{selectedAssetPassport.stats.maintenanceCount}</strong></div>
                </div>
              )}

              {(selectedAssetPassport.linkedReports || []).length > 0 && (
                <div className="pt-2 border-top border-secondary border-opacity-25 small">
                  <div className="text-secondary mb-1 fw-bold">Recent Linked Reports</div>
                  {(selectedAssetPassport.linkedReports as any[]).slice(0, 4).map((r) => (
                    <div key={r.id || r._id} className="text-truncate text-light" style={{ fontSize: '0.75rem' }}>
                      {r.incidentNumber}: {r.title} ({r.status})
                    </div>
                  ))}
                </div>
              )}
            </GlassSurface>
          )}
        </div>
      )}

      {/* ── FLOATING BOTTOM TELEMETRY STATUS ────────────────── */}
      <div className="position-absolute bottom-0 start-0 m-3 d-none d-md-block" style={{ zIndex: 90 }}>
        <GlassSurface
          tier="floating"
          depth="subtle"
          className="py-2 px-3 d-flex align-items-center gap-3"
          style={{ borderRadius: '16px' }}
        >
          <div className="d-flex align-items-center gap-2">
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#30D158' }} className="animate-pulse-glow" />
            <span className="small fw-bold font-monospace">LIVE TAMIL NADU SYNC</span>
          </div>
          <span className="text-secondary small">|</span>
          <span className="small text-secondary">
            Incidents: <strong className="text-info">{filteredIncidents.length}</strong>
          </span>
          <span className="text-secondary small">|</span>
          <span className="small text-secondary">
            Hotspots: <strong className="text-warning">{hotspots.length}</strong>
          </span>
          <span className="text-secondary small">|</span>
          <span className="small text-secondary">
            Coverage: <strong className="text-primary">All 38 Districts</strong>
          </span>
        </GlassSurface>
      </div>
    </div>
  );
};

export default LiveCityMapPage;
