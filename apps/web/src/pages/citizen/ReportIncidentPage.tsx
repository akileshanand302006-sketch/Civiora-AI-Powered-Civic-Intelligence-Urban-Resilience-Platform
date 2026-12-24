// ============================================================
// CivicPulse Incident Reporting Wizard — Cinematic AI Vision Experience
// Spatial Reticle + Multi-Stage AI Neural Scan + Liquid Glass Results
// ============================================================

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { useLocationStore } from '../../stores/locationStore';
import { getCurrentBrowserPosition, reverseGeocode } from '../../services/googleMapsService';
import {
  GlassSurface,
  GlassButton,
  GlassInput,
  StatusPill,
  GlassHazardDropdown,
} from '../../design-system/components';
import { AnimatedContent, FadeContent } from '../../components/reactbits';
import { GoogleMapView } from '../../components/map/GoogleMapView';
import { LocationAccuracyBadge } from '../../components/location/LocationAccuracyBadge';
import { fetchApproximateIpFallback } from '../../services/location/locationService';
import { optimizeImageForUpload } from '../../services/imageCompressionService';
import {
  INCIDENT_CATEGORY_LABELS,
  mapAiCategoryToCanonical,
  type IncidentCategory,
  type AIAnalysis,
  type ReportFormat,
} from '@civicpulse/shared';
import {
  AIDetectionCard,
  type DetectionOverlayBox,
  type SegmentationOverlayMask,
} from '../../components/ai/AIDetectionCard';
import { VoiceCivicAssistantCard } from '../../components/voice/VoiceCivicAssistantCard';
import { downloadReportFile } from '../../utils/downloadReport';
import { toast } from '../../stores/toastStore';

type WizardStep = 'capture' | 'details' | 'success';

export const ReportIncidentPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuthStore();
  const { selectedLocation } = useLocationStore();

  const [step, setStep] = useState<WizardStep>('capture');

  // Separated Prediction & User Confirmation State (Eliminates Pothole Default Bug)
  const [predictedCategory, setPredictedCategory] = useState<IncidentCategory | null>(null);
  const [userConfirmedCategory, setUserConfirmedCategory] = useState<IncidentCategory | null>(null);
  const [aiConfidence, setAiConfidence] = useState<number | null>(null);
  const [isAiUncertain, setIsAiUncertain] = useState<boolean>(false);
  const uploadSeqRef = useRef<number>(0);

  // Active Category Contract: confirmed selection takes precedence; fallback to AI prediction or unclassified 'other'
  const effectiveCategory: IncidentCategory = userConfirmedCategory || predictedCategory || 'other';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isEmergency, setIsEmergency] = useState(false);
  const [address, setAddress] = useState(
    selectedLocation?.formattedAddress || ''
  );
  const [coordinates, setCoordinates] = useState<[number, number]>([
    selectedLocation?.longitude ?? 77.0279,
    selectedLocation?.latitude ?? 11.0289,
  ]);
  const [hasExplicitLocationSelection, setHasExplicitLocationSelection] = useState<boolean>(
    Boolean(selectedLocation && selectedLocation.source !== 'SAVED_LOCATION')
  );
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(false);
  const [manuallyAdjusted, setManuallyAdjusted] = useState<boolean>(false);
  const [locationSource, setLocationSource] = useState<'device' | 'cached' | 'ip' | 'manual'>(
    selectedLocation?.source === 'CURRENT_GPS' ? 'cached' : 'manual'
  );
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // Multi-stage AI Pipeline State
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysis | null>(null);
  const [aiScanning, setAiScanning] = useState<boolean>(false);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiModelVersion, setAiModelVersion] = useState<string | null>(null);
  const [suggestedRawLabel, setSuggestedRawLabel] = useState<string | null>(null);
  const [confidenceTier, setConfidenceTier] = useState<'high' | 'medium' | 'low' | 'unavailable'>('unavailable');
  const [inferenceTimeMs, setInferenceTimeMs] = useState<number | null>(null);
  const [segmentationMasks, setSegmentationMasks] = useState<SegmentationOverlayMask[]>([]);
  const [severityScore, setSeverityScore] = useState<number | null>(null);
  const [reviewRequired, setReviewRequired] = useState<boolean>(false);
  const [aiInferenceId, setAiInferenceId] = useState<string | null>(null);
  const [detectedBoxes, setDetectedBoxes] = useState<DetectionOverlayBox[]>([]);
  const categorySectionRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(false);
  const [createdIncident, setCreatedIncident] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicateSummary, setDuplicateSummary] = useState<any | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !hasExplicitLocationSelection || step !== 'details') {
      return;
    }
    const timer = setTimeout(() => {
      void api
        .post('/incidents/check-duplicates', {
          coordinates,
          category: effectiveCategory,
          title,
          description,
          radiusMeters: 250,
        })
        .then((res) => {
          if (res.data?.data) setDuplicateSummary(res.data.data);
        })
        .catch(() => {});
    }, 550);
    return () => clearTimeout(timer);
  }, [isAuthenticated, hasExplicitLocationSelection, step, coordinates, effectiveCategory, title, description]);

  const handleImageFile = async (file: File) => {
    // 1. Mandatory Clear of Stale AI State on new image selection
    setAiAnalysis(null);
    setAiScanning(true);
    setAiAvailable(null);
    setAiError(null);
    setAiModelVersion(null);
    setSuggestedRawLabel(null);
    setConfidenceTier('unavailable');
    setInferenceTimeMs(null);
    setSegmentationMasks([]);
    setDetectedBoxes([]);
    setPredictedCategory(null);
    setUserConfirmedCategory(null);
    setAiConfidence(null);
    setIsAiUncertain(false);
    setSeverityScore(null);
    setAiInferenceId(null);

    let targetFile = file;
    try {
      const opt = await optimizeImageForUpload(file);
      targetFile = opt.file;
    } catch {
      targetFile = file;
    }
    const url = URL.createObjectURL(targetFile);
    setImagePreview(url);

    // Non-blocking workflow: move straight into the details form while AI runs in background
    setStep('details');
    void startAiScanSequence(targetFile);
  };

  const startAiScanSequence = async (file?: File) => {
    const currentSeq = ++uploadSeqRef.current;
    if (!file) {
      setAiScanning(false);
      setStep('details');
      return;
    }

    setAiScanning(true);
    let realResult: any = null;
    let serviceAvailable = false;
    let failureMsg: string | null = null;

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('include_segmentation', 'true');

      const response = await api.post('/ai/predict', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (response.data?.success && response.data?.data) {
        realResult = response.data.data;
        serviceAvailable = Boolean(response.data.aiAvailable ?? !response.data.fallback);
        if (!serviceAvailable && realResult?.review_reasons?.length) {
          failureMsg = realResult.review_reasons[0];
        }
      }
    } catch (err: any) {
      failureMsg =
        err?.response?.data?.error?.message ||
        'AI detection service is currently unreachable';
      console.warn('[Civiora AI] Inference service offline or deferred; manual review mode enabled', err);
    }

    if (currentSeq !== uploadSeqRef.current) {
      return;
    }

    setAiScanning(false);
    setAiAvailable(serviceAvailable);
    setAiError(failureMsg);

    const rawLabel = realResult?.suggested_category || null;
    setSuggestedRawLabel(rawLabel);

    const rawCat =
      realResult?.primary_category ||
      realResult?.suggested_category ||
      realResult?.primary_synthesis?.suggested_category;
    const canonicalCat: IncidentCategory = mapAiCategoryToCanonical(rawCat);

    const rawConf: number | null =
      typeof realResult?.overall_confidence === 'number'
        ? realResult.overall_confidence
        : null;

    const resolvedTier: 'high' | 'medium' | 'low' | 'unavailable' =
      realResult?.confidence_tier ||
      (!serviceAvailable
        ? 'unavailable'
        : rawConf === null || rawConf < 0.25 || canonicalCat === 'other'
        ? 'low'
        : rawConf >= 0.65
        ? 'high'
        : 'medium');
    setConfidenceTier(resolvedTier);

    const isUncertainFlag = Boolean(
      !serviceAvailable ||
        realResult?.uncertain ||
        canonicalCat === 'other' ||
        rawConf === null ||
        rawConf < 0.25
    );

    const rawPreds: any[] = realResult?.predictions || [];
    const yoloDetections: any[] = realResult?.stages?.detector_yolo11?.detections || [];
    const realBoxes: DetectionOverlayBox[] =
      rawPreds.length > 0
        ? rawPreds.map((p: any) => ({
            x_min: Math.max(0, Math.min(1, p.bbox_normalized?.[0] ?? 0)),
            y_min: Math.max(0, Math.min(1, p.bbox_normalized?.[1] ?? 0)),
            x_max: Math.max(0, Math.min(1, p.bbox_normalized?.[2] ?? 1)),
            y_max: Math.max(0, Math.min(1, p.bbox_normalized?.[3] ?? 1)),
            label: p.class_name || p.backend_category || canonicalCat,
            confidence: typeof p.confidence === 'number' ? p.confidence : 0,
          }))
        : yoloDetections.map((d: any) => ({
            x_min: Math.max(0, Math.min(1, d.box?.x_min ?? 0)),
            y_min: Math.max(0, Math.min(1, d.box?.y_min ?? 0)),
            x_max: Math.max(0, Math.min(1, d.box?.x_max ?? 1)),
            y_max: Math.max(0, Math.min(1, d.box?.y_max ?? 1)),
            label: d.raw_label || d.canonical_category || canonicalCat,
            confidence: typeof d.confidence === 'number' ? d.confidence : 0,
          }));

    const masks: SegmentationOverlayMask[] = Array.isArray(realResult?.segmentation_masks)
      ? realResult.segmentation_masks
      : [];

    setPredictedCategory(serviceAvailable ? canonicalCat : null);
    if (serviceAvailable && canonicalCat !== 'other' && resolvedTier !== 'low') {
      setUserConfirmedCategory((prev) => prev || canonicalCat);
    }
    setAiConfidence(rawConf);
    setIsAiUncertain(isUncertainFlag);
    setDetectedBoxes(realBoxes);
    setSegmentationMasks(masks);
    setInferenceTimeMs(
      typeof realResult?.inference_time_ms === 'number' ? realResult.inference_time_ms : null
    );
    setAiModelVersion(realResult?.model_version || null);
    setSeverityScore(realResult?.severity_score ?? null);
    setReviewRequired(Boolean(realResult?.human_review_required ?? isUncertainFlag));
    setAiInferenceId(realResult?.saved_prediction_id ?? realResult?.saved_inference_id ?? null);

    setAiAnalysis({
      category: canonicalCat,
      confidence: rawConf ?? 0.0,
      severity: (realResult?.recommended_severity as any) || (isEmergency ? 'critical' : 'medium'),
      detectedObjects: realBoxes.map((b) => b.label),
      nlpExtraction: {
        category: canonicalCat,
        issue:
          serviceAvailable && canonicalCat !== 'other'
            ? `Detected ${INCIDENT_CATEGORY_LABELS[canonicalCat] || canonicalCat}`
            : 'Pending human category confirmation',
        severity: (realResult?.recommended_severity as any) || 'medium',
        impact: 'Awaiting citizen verification & municipal triage',
        potentialRisk: 'Requires municipal field inspection',
      },
      processedAt: new Date().toISOString(),
      modelVersion: realResult?.model_version || 'ai-review-pending',
    });

    if (serviceAvailable && canonicalCat !== 'other' && resolvedTier !== 'low') {
      setTitle((prev) => prev || `Reported ${INCIDENT_CATEGORY_LABELS[canonicalCat] || canonicalCat}`);
    }
  };

  type GpsStatus =
    | 'idle'
    | 'requesting'
    | 'acquiring'
    | 'geocoding'
    | 'locked'
    | 'permission_denied'
    | 'timeout'
    | 'unavailable'
    | 'geocoding_failed';
  type AddressSource = 'gps' | 'manual' | 'map_click' | 'initial';
  type SubmissionState =
    | 'idle'
    | 'validating'
    | 'submitting_report'
    | 'report_saved'
    | 'generating_pdf'
    | 'completed'
    | 'failed';

  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('idle');
  const [gpsMeta, setGpsMeta] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    timestamp: string;
  } | null>(null);
  const [addressSource, setAddressSource] = useState<AddressSource>('initial');
  const [submissionState, setSubmissionState] = useState<SubmissionState>('idle');
  const [downloadingFormat, setDownloadingFormat] = useState<ReportFormat | null>(null);

  const handleGetLocation = async () => {
    if (gpsStatus === 'requesting' || gpsStatus === 'acquiring' || gpsStatus === 'geocoding') {
      return;
    }

    if (typeof window === 'undefined' || !navigator?.geolocation) {
      setGpsStatus('unavailable');
      setError('Geolocation API is not supported by your current browser.');
      return;
    }

    setError(null);
    setGpsStatus('requesting');

    try {
      setGpsStatus('acquiring');
      const pos = await getCurrentBrowserPosition();
      const meta = {
        lat: pos.latitude,
        lng: pos.longitude,
        accuracy: pos.accuracy,
        timestamp: pos.timestamp || new Date().toISOString(),
      };
      setGpsMeta(meta);
      setCoordinates([pos.longitude, pos.latitude]);
      setLocationSource('device');
      setHasExplicitLocationSelection(true);
      setManuallyAdjusted(false);
      setLocationConfirmed(pos.accuracy <= 25);

      setGpsStatus('geocoding');
      try {
        const rev = await reverseGeocode(pos.latitude, pos.longitude, {
          preserveAccuracy: pos.accuracy,
          preserveSource: 'CURRENT_GPS',
          preserveAccuracyConfidence: pos.accuracyConfidence,
        });
        setAddress(rev.formattedAddress);
        setAddressSource('gps');
        setGpsStatus('locked');
      } catch (geoErr: any) {
        console.warn('[Civiora Report] Reverse geocoding fallback engaged:', geoErr);
        setAddressSource('manual');
        setGpsStatus('geocoding_failed');
      }
    } catch (err: any) {
      console.warn('[Civiora Report] GPS acquisition error:', err);
      if (err.type === 'PERMISSION_DENIED' || err.code === 1) {
        setGpsStatus('permission_denied');
      } else if (err.type === 'TIMEOUT' || err.code === 3) {
        setGpsStatus('timeout');
      } else {
        setGpsStatus('unavailable');
      }
    }
  };

  const userDisplayName = (user as any)?.profile?.firstName
    ? `${(user as any).profile.firstName} ${(user as any).profile.lastName || ''}`.trim()
    : (user as any)?.name || '';

  const [reporterName, setReporterName] = useState(userDisplayName);
  const [reporterEmail, setReporterEmail] = useState(user?.email || '');
  const [reporterPhone, setReporterPhone] = useState('');
  const [additionalMessage, setAdditionalMessage] = useState('');
  const [consentToShareContact, setConsentToShareContact] = useState(true);

  // Dispatch status state
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<{
    success: boolean;
    status: 'sent' | 'simulated' | 'failed';
    recipient?: string;
    messageId?: string;
    pdfSizeBytes?: number;
    message?: string;
    timestamp?: string;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (user) {
      if (!reporterName) {
        setReporterName(
          (user as any)?.profile?.firstName
            ? `${(user as any).profile.firstName} ${(user as any).profile.lastName || ''}`.trim()
            : (user as any)?.name || ''
        );
      }
      if (!reporterEmail && user.email) {
        setReporterEmail(user.email);
      }
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate('/login?redirect=/report');
      return;
    }

    setError(null);

    // Rigorous Client-side validation prior to network dispatch
    setSubmissionState('validating');
    if (title.trim().length < 5) {
      setError('Incident Title must be at least 5 characters in length.');
      setSubmissionState('failed');
      return;
    }
    if (description.trim().length < 10) {
      setError('Incident Description must be at least 10 characters so municipal authorities can triage effectively.');
      setSubmissionState('failed');
      return;
    }
    if (!address.trim()) {
      setError('Municipal address or sector location is required.');
      setSubmissionState('failed');
      return;
    }
    if (!coordinates || coordinates.length !== 2 || !Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) {
      setError('Valid incident coordinates are required. Please sync GPS or pick a location on the map.');
      setSubmissionState('failed');
      return;
    }
    if (!hasExplicitLocationSelection || !locationConfirmed) {
      setError('Please sync your live GPS or click the exact hazard point on Google Maps and confirm the incident location before submitting.');
      setSubmissionState('failed');
      return;
    }

    setSubmissionState('submitting_report');
    setLoading(true);

    try {
      // 1. Create and persist incident in MongoDB Atlas with verified location provenance
      const res = await api.post('/incidents', {
        category: effectiveCategory,
        title: title.trim(),
        description: description.trim(),
        isEmergency,
        location: {
          coordinates,
          address: address.trim(),
        },
        locationMetadata: {
          source: locationSource,
          accuracyMeters: gpsMeta?.accuracy,
          capturedAt: gpsMeta?.timestamp,
          manuallyAdjusted,
          confirmedByCitizen: locationConfirmed,
          deviceCoordinates: gpsMeta ? [gpsMeta.lng, gpsMeta.lat] : undefined,
        },
        reportingMode: isEmergency ? 'emergency' : 'standard',
        ai: aiAnalysis ? {
          category: aiAnalysis.category,
          confidence: aiAnalysis.confidence,
          severity: aiAnalysis.severity,
          detectedObjects: aiAnalysis.detectedObjects,
          boundingBoxes: detectedBoxes.map((b) => ({
            x: b.x_min,
            y: b.y_min,
            w: Math.max(0.01, b.x_max - b.x_min),
            h: Math.max(0.01, b.y_max - b.y_min),
            label: b.label,
          })),
          nlpExtraction: aiAnalysis.nlpExtraction,
          processedAt: aiAnalysis.processedAt,
          modelVersion: aiAnalysis.modelVersion,
        } : undefined,
        aiInferenceId: aiInferenceId || undefined,
        aiPredictionId: aiInferenceId || undefined,
        severityScore: severityScore !== null ? severityScore : undefined,
      });

      const incidentData = res.data.data;
      setCreatedIncident(incidentData);
      setSubmissionState('report_saved');

      const targetId = incidentData.incidentNumber || incidentData._id || incidentData.id;

      // 2. Immediate Municipal Dispatch confirmation:
      // Staff roles may invoke explicit /dispatch endpoint; citizen/worker submissions are auto-dispatched via Resend outbox on creation.
      const isStaffDispatcher = ['officer', 'manager', 'emergency_operator', 'tenant_admin', 'system_admin'].includes(
        (user?.role || '').toLowerCase(),
      );
      if (isStaffDispatcher) {
        setSubmissionState('generating_pdf');
        setDispatchLoading(true);
        try {
          const dispatchRes = await api.post(`/incidents/${targetId}/dispatch`, {
            name: reporterName.trim() || userDisplayName,
            email: reporterEmail.trim() || user?.email,
            phone: reporterPhone.trim() || undefined,
            additionalMessage: additionalMessage.trim() || undefined,
            consent: consentToShareContact,
            idempotencyKey: `disp-${targetId}-${Date.now()}`,
          });

          if (dispatchRes.data.success) {
            setDispatchResult({
              success: true,
              status: dispatchRes.data.status,
              recipient: dispatchRes.data.recipient,
              messageId: dispatchRes.data.messageId,
              pdfSizeBytes: dispatchRes.data.pdfSizeBytes,
              message: dispatchRes.data.message,
              timestamp: dispatchRes.data.timestamp,
            });
          } else {
            setDispatchResult({
              success: false,
              status: 'failed',
              recipient: dispatchRes.data.recipient,
              message: dispatchRes.data.message,
              error: dispatchRes.data.error || dispatchRes.data.message || 'Municipal dispatch delivery pending.',
            });
          }
        } catch (dispErr: any) {
          console.warn('[Dispatch] Server dispatch error:', dispErr);
          setDispatchResult({
            success: false,
            status: 'failed',
            error: dispErr.response?.data?.error?.message || dispErr.message || 'Dispatch delivery issue',
          });
        } finally {
          setDispatchLoading(false);
        }
      } else {
        setDispatchResult({
          success: true,
          status: 'sent',
          message: 'Incident logged and municipal alert queued automatically via Civiora Resend Outbox.',
          timestamp: new Date().toISOString(),
        });
      }

      setSubmissionState('completed');
      setStep('success');
    } catch (err: any) {
      setSubmissionState('failed');
      const msg = err.response?.data?.error?.message || err.message || 'Failed to submit report. Please retry.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRetryDispatch = async () => {
    const targetId = createdIncident?.incidentNumber || createdIncident?._id || createdIncident?.id;
    if (!targetId || dispatchLoading) return;
    setDispatchLoading(true);
    try {
      const dispatchRes = await api.post(`/incidents/${targetId}/dispatch`, {
        name: reporterName.trim() || userDisplayName,
        email: reporterEmail.trim() || user?.email,
        phone: reporterPhone.trim() || undefined,
        additionalMessage: additionalMessage.trim() || undefined,
        consent: consentToShareContact,
        idempotencyKey: `disp-retry-${targetId}-${Date.now()}`,
      });

      if (dispatchRes.data.success) {
        setDispatchResult({
          success: true,
          status: dispatchRes.data.status,
          recipient: dispatchRes.data.recipient,
          messageId: dispatchRes.data.messageId,
          pdfSizeBytes: dispatchRes.data.pdfSizeBytes,
          message: dispatchRes.data.message,
          timestamp: dispatchRes.data.timestamp,
        });
      } else {
        setDispatchResult({
          success: false,
          status: 'failed',
          recipient: dispatchRes.data.recipient,
          message: dispatchRes.data.message,
          error: dispatchRes.data.error || dispatchRes.data.message || 'Dispatch retry pending.',
        });
      }
    } catch (dispErr: any) {
      setDispatchResult({
        success: false,
        status: 'failed',
        error: dispErr.response?.data?.error?.message || dispErr.message || 'Dispatch retry failed',
      });
    } finally {
      setDispatchLoading(false);
    }
  };

  const handleDownloadFormat = async (format: ReportFormat) => {
    const targetId = createdIncident?.incidentNumber || createdIncident?._id || createdIncident?.id;
    if (!targetId || downloadingFormat) return;
    setDownloadingFormat(format);
    try {
      await downloadReportFile({
        kind: 'incident',
        incidentIdOrNumber: targetId,
        format,
        reporterOverrides: {
          name: reporterName,
          email: reporterEmail,
          phone: reporterPhone,
          additionalMessage: additionalMessage,
          consent: consentToShareContact,
        },
      });
    } catch (err: any) {
      console.error('Download error:', err);
      toast.error('Download Failed', err.message || 'File download failed. Check connection.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleDownloadPdf = () => handleDownloadFormat('pdf');

  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="container-xl pb-5 px-3 px-md-4" style={{ paddingTop: '6.5rem' }}>
      <div className="row justify-content-center">
        <div className="col-12 col-xxl-11">
          {/* ── EXECUTIVE HEADER & 4-STAGE PROGRESS PIPELINE ─────── */}
          <FadeContent effect="focus" duration={0.45} trigger="mount">
            <div className="d-flex flex-column flex-lg-row align-items-start align-items-lg-end justify-content-between gap-3 mb-4">
              <div>
                <div
                  className="d-inline-flex align-items-center gap-2 px-3 py-1 rounded-pill mb-2 small fw-semibold"
                  style={{
                    background: 'rgba(24, 213, 245, 0.12)',
                    border: '1px solid rgba(125, 178, 255, 0.3)',
                    color: '#7DB2FF',
                    fontSize: '0.72rem',
                    letterSpacing: '0.08em',
                  }}
                >
                  <i className="bi bi-radar text-info" />
                  CIVIORA INTELLIGENCE INTAKE
                </div>
                <h2 className="fw-bold mb-1" style={{ color: '#F4F7FF', letterSpacing: '-0.02em' }}>
                  Report an Urban Hazard
                </h2>
                <p className="text-secondary small mb-0">
                  Capture live evidence, verify GPS coordinates, and route an automated work order dossier to municipal dispatch.
                </p>
              </div>

              <GlassSurface
                tier="strong"
                depth="subtle"
                borderRadius={999}
                className="p-1.5 d-inline-flex flex-wrap align-items-center gap-1"
                style={{ width: 'auto' }}
              >
                {[
                  { id: 'capture', label: '1. Visual Capture', active: step === 'capture' },
                  { id: 'scan', label: '2. AI Vision', active: aiScanning },
                  { id: 'details', label: '3. Triage & Pin', active: step === 'details' },
                  { id: 'success', label: '4. Command Dispatch', active: step === 'success', success: true },
                ].map((stage) => (
                  <span
                    key={stage.id}
                    className={`rounded-pill px-3 py-1 fw-semibold ${stage.active ? 'text-white' : 'text-secondary'}`}
                    style={{
                      fontSize: '0.76rem',
                      background: stage.active
                        ? stage.success
                          ? 'linear-gradient(135deg, #21D98B, #0F6B43)'
                          : 'linear-gradient(135deg, #3B82F6, #1746A2)'
                        : 'transparent',
                      transition: 'all 0.25s ease',
                    }}
                  >
                    {stage.label}
                  </span>
                ))}
              </GlassSurface>
            </div>
          </FadeContent>

          {/* ── STEP 1: SPLIT VISUAL CAPTURE STUDIO ─────────────── */}
          {step === 'capture' && (
            <AnimatedContent distance={22} duration={0.45} trigger="mount">
              <div className="row g-4 align-items-stretch">
                <div className="col-12 col-lg-7">
                  <GlassSurface
                    tier="ultra"
                    depth="3d"
                    glow
                    borderRadius={24}
                    className="p-4 p-md-5 h-100 d-flex flex-column justify-content-center text-center"
                  >
                    <div
                      className="position-relative mx-auto mb-3 d-flex flex-column align-items-center justify-content-center overflow-hidden p-4"
                      style={{
                        maxWidth: '560px',
                        width: '100%',
                        minHeight: 'clamp(260px, 40vh, 360px)',
                        borderRadius: '22px',
                        background:
                          'radial-gradient(circle at 50% 30%, rgba(59, 130, 246, 0.16), rgba(9, 23, 71, 0.85) 75%)',
                        border: '1.5px dashed rgba(125, 178, 255, 0.45)',
                      }}
                    >
                      <div style={{ position: 'absolute', top: 16, left: 16, width: 28, height: 28, borderTop: '3px solid #18D5F5', borderLeft: '3px solid #18D5F5' }} />
                      <div style={{ position: 'absolute', top: 16, right: 16, width: 28, height: 28, borderTop: '3px solid #18D5F5', borderRight: '3px solid #18D5F5' }} />
                      <div style={{ position: 'absolute', bottom: 16, left: 16, width: 28, height: 28, borderBottom: '3px solid #18D5F5', borderLeft: '3px solid #18D5F5' }} />
                      <div style={{ position: 'absolute', bottom: 16, right: 16, width: 28, height: 28, borderBottom: '3px solid #18D5F5', borderRight: '3px solid #18D5F5' }} />

                      <div
                        className="mb-3 d-flex align-items-center justify-content-center rounded-circle"
                        style={{
                          width: '68px',
                          height: '68px',
                          background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.25), rgba(24, 213, 245, 0.14))',
                          border: '1px solid rgba(125, 178, 255, 0.5)',
                          color: '#7DB2FF',
                          boxShadow: '0 0 28px rgba(59, 130, 246, 0.28)',
                        }}
                      >
                        <i className="bi bi-camera-fill fs-3" />
                      </div>

                      <h4 className="fw-bold text-white mb-2">Capture or Upload Hazard Photo</h4>
                      <p className="text-secondary small mb-4" style={{ maxWidth: '390px', lineHeight: 1.55 }}>
                        Upload an on-site frame for automatic YOLO visual detection, risk scoring, and instant department matching.
                      </p>

                      <label
                        className="btn btn-primary px-4 py-2 rounded-pill fw-semibold shadow"
                        style={{
                          cursor: 'pointer',
                          background: 'linear-gradient(135deg, #2878FF, #1746A2)',
                          border: '1px solid rgba(125, 178, 255, 0.45)',
                        }}
                      >
                        <i className="bi bi-cloud-arrow-up-fill me-2" />
                        Select Photo / Camera Frame
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="d-none"
                          onChange={(e) => e.target.files?.[0] && handleImageFile(e.target.files[0])}
                        />
                      </label>

                      <div className="small text-secondary mt-3" style={{ fontSize: '0.72rem' }}>
                        Supports JPG, PNG, WEBP · Automatic EXIF &amp; payload compression enabled
                      </div>
                    </div>
                  </GlassSurface>
                </div>

                <div className="col-12 col-lg-5 d-flex flex-column gap-4">
                  <GlassSurface tier="strong" depth="subtle" borderRadius={22} className="p-4">
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <span
                        className="d-inline-flex align-items-center justify-content-center rounded-circle"
                        style={{ width: 32, height: 32, background: 'rgba(24, 213, 245, 0.16)', color: '#18D5F5' }}
                      >
                        <i className="bi bi-cpu-fill" />
                      </span>
                      <h6 className="fw-bold mb-0 text-white">Non-Blocking Vision Pipeline</h6>
                    </div>
                    <p className="small text-secondary mb-3" style={{ lineHeight: 1.55 }}>
                      Computer vision classifies infrastructure defects asynchronously while you fill details—and never blocks manual intake if a sensor is offline.
                    </p>
                    <div className="d-flex flex-column gap-2 small">
                      <div className="d-flex align-items-center gap-2 text-light">
                        <i className="bi bi-check2-circle text-info" />
                        <span>Sub-second image upload &amp; YOLO inference</span>
                      </div>
                      <div className="d-flex align-items-center gap-2 text-light">
                        <i className="bi bi-check2-circle text-info" />
                        <span>Multi-reading device GPS accuracy verification</span>
                      </div>
                      <div className="d-flex align-items-center gap-2 text-light">
                        <i className="bi bi-check2-circle text-info" />
                        <span>Automated PDF dossier &amp; Resend role alerts</span>
                      </div>
                    </div>
                  </GlassSurface>

                  <GlassSurface tier="strong" depth="subtle" borderRadius={22} className="p-4 flex-grow-1">
                    <div className="small text-info fw-semibold mb-1">NO PHOTO HANDY?</div>
                    <h6 className="fw-bold text-white mb-2">Rapid Manual Hazard Selection</h6>
                    <p className="small text-secondary mb-3">
                      Launch straight into triage and map pinning for an immediate manual submission:
                    </p>
                    <div className="row g-2">
                      {[
                        { cat: 'pothole' as IncidentCategory, label: 'Pothole / Road Damage', icon: 'cone-striped' },
                        { cat: 'garbage_accumulation' as IncidentCategory, label: 'Garbage / Waste', icon: 'trash3' },
                        { cat: 'exposed_electrical_hazard' as IncidentCategory, label: 'Electrical Hazard', icon: 'lightning-charge-fill' },
                        { cat: 'flooding' as IncidentCategory, label: 'Waterlogging / Drain', icon: 'droplet-half' },
                      ].map((item) => (
                        <div className="col-6" key={item.cat}>
                          <GlassButton
                            type="button"
                            variant="secondary"
                            size="sm"
                            pill={false}
                            icon={item.icon}
                            className="w-100 py-2 text-start justify-content-start"
                            style={{ borderRadius: '12px', fontSize: '0.78rem' }}
                            onClick={() => {
                              setPredictedCategory(null);
                              setUserConfirmedCategory(item.cat);
                              setAiAvailable(null);
                              setStep('details');
                            }}
                          >
                            {item.label}
                          </GlassButton>
                        </div>
                      ))}
                    </div>
                  </GlassSurface>
                </div>
              </div>
            </AnimatedContent>
          )}

          {/* ── STEP 3: ASYMMETRIC TWO-COLUMN TRIAGE STUDIO ─────── */}
          {step === 'details' && (
            <div className="d-flex flex-column gap-4">
              {(imagePreview || aiScanning || aiAvailable !== null || aiAnalysis) && (
                <GlassSurface tier="ultra" depth="3d" glow borderRadius={22} className="p-3 p-md-4">
                  <AIDetectionCard
                    imagePreview={imagePreview}
                    isScanning={aiScanning}
                    aiAvailable={aiAvailable}
                    aiError={aiError}
                    modelVersion={aiModelVersion}
                    suggestedRawLabel={suggestedRawLabel}
                    predictedCategory={predictedCategory}
                    confirmedCategory={effectiveCategory}
                    confidence={aiConfidence}
                    confidenceTier={confidenceTier}
                    reviewRequired={reviewRequired}
                    inferenceTimeMs={inferenceTimeMs}
                    boxes={detectedBoxes}
                    segmentationMasks={segmentationMasks}
                    onConfirmSuggestion={() => {
                      if (predictedCategory && predictedCategory !== 'other') {
                        setUserConfirmedCategory(predictedCategory);
                        if (isAuthenticated && aiInferenceId) {
                          void api.post('/ai/feedback', {
                            predictionId: aiInferenceId,
                            confirmedCategory: predictedCategory,
                            source: 'citizen',
                          }).catch(() => undefined);
                        }
                      }
                    }}
                    onSelectManual={() => {
                      categorySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  />
                </GlassSurface>
              )}

              {isAuthenticated && (
                <VoiceCivicAssistantCard
                  hasGps={hasExplicitLocationSelection}
                  hasImage={Boolean(imagePreview)}
                  gpsAddress={address}
                  onApplyDraft={(draft) => {
                    if (draft.category && draft.category !== 'other') {
                      setUserConfirmedCategory(draft.category);
                    }
                    if (draft.title) setTitle(draft.title);
                    if (draft.description) setDescription(draft.description);
                    if (draft.isEmergencySuggested) setIsEmergency(true);
                    toast.success('Voice Draft Applied', 'Review the populated fields and pinned location before submitting.');
                  }}
                />
              )}

              <form onSubmit={handleSubmit}>
                <div className="row g-4 align-items-start">
                  {/* LEFT COLUMN: CLASSIFICATION, DETAILS & REPORTER COORDINATION */}
                  <div className="col-12 col-xl-7 d-flex flex-column gap-4">
                    <GlassSurface tier="strong" depth="subtle" glow borderRadius={22} className="p-4">
                      <div className="d-flex align-items-center gap-2 mb-3 pb-2 border-bottom border-secondary border-opacity-25">
                        <span
                          className="d-inline-flex align-items-center justify-content-center rounded-circle"
                          style={{ width: 30, height: 30, background: 'rgba(59, 130, 246, 0.22)', color: '#7DB2FF' }}
                        >
                          <i className="bi bi-clipboard2-pulse" />
                        </span>
                        <div>
                          <h5 className="fw-bold mb-0 text-white fs-6">1. Incident Classification &amp; Description</h5>
                        </div>
                      </div>

                      {error && (
                        <div className="alert alert-danger py-2 px-3 small mb-3 d-flex align-items-center gap-2">
                          <i className="bi bi-exclamation-octagon-fill flex-shrink-0" />
                          <span>{error}</span>
                        </div>
                      )}

                      <div className="row g-3 mb-3" ref={categorySectionRef}>
                        <div className="col-12 col-md-7">
                          <GlassHazardDropdown
                            value={effectiveCategory}
                            onChange={(newCat) => {
                              setUserConfirmedCategory(newCat);
                              if (isAuthenticated && aiInferenceId) {
                                void api.post('/ai/feedback', {
                                  predictionId: aiInferenceId,
                                  confirmedCategory: newCat,
                                  source: 'citizen',
                                }).catch(() => undefined);
                              }
                            }}
                            predictedCategory={predictedCategory}
                            aiConfidence={aiConfidence}
                            isUncertain={isAiUncertain}
                            label="Hazard Classification:"
                            helperText="Confirm or calibrate the exact municipal hazard classification."
                          />
                        </div>

                        <div className="col-12 col-md-5">
                          <label className="form-label small fw-semibold text-secondary">
                            Emergency Escalation
                          </label>
                          <label
                            htmlFor="emergencySwitch"
                            className="p-2.5 px-3 rounded-3 d-flex align-items-center justify-content-between gap-2"
                            style={{
                              cursor: 'pointer',
                              background: isEmergency ? 'rgba(255, 83, 107, 0.14)' : 'rgba(9, 23, 71, 0.65)',
                              border: `1px solid ${isEmergency ? 'rgba(255, 83, 107, 0.5)' : 'rgba(125, 178, 255, 0.22)'}`,
                            }}
                          >
                            <span className={`small fw-semibold ${isEmergency ? 'text-danger' : 'text-light'}`} style={{ fontSize: '0.78rem' }}>
                              Critical Emergency
                            </span>
                            <div className="form-check form-switch m-0">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                role="switch"
                                id="emergencySwitch"
                                checked={isEmergency}
                                onChange={(e) => setIsEmergency(e.target.checked)}
                              />
                            </div>
                          </label>
                        </div>
                      </div>

                      <div className="mb-3">
                        <GlassInput
                          label="Incident Title *"
                          required
                          placeholder="e.g. Dangerous 2-meter deep pothole on 4th Cross"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="form-label small fw-semibold text-secondary">
                          Detailed Description &amp; Hazard Impact *
                        </label>
                        <textarea
                          className="form-control"
                          rows={4}
                          required
                          placeholder="Describe traffic obstruction, depth, flooding radius, live wire danger, or public impact..."
                          style={{
                            background: 'rgba(9, 23, 71, 0.65)',
                            color: '#F4F7FF',
                            borderColor: 'rgba(125, 178, 255, 0.26)',
                            borderRadius: '12px',
                          }}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                      </div>
                    </GlassSurface>

                    {/* Reporter Contact & Municipal Command Dispatch */}
                    <GlassSurface tier="strong" depth="subtle" glow borderRadius={22} className="p-4">
                      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-2 border-bottom border-secondary border-opacity-25">
                        <div className="d-flex align-items-center gap-2">
                          <span
                            className="d-inline-flex align-items-center justify-content-center rounded-circle"
                            style={{ width: 30, height: 30, background: 'rgba(24, 213, 245, 0.18)', color: '#18D5F5' }}
                          >
                            <i className="bi bi-shield-check" />
                          </span>
                          <h5 className="fw-bold mb-0 text-white fs-6">2. Reporter Details &amp; Command Routing</h5>
                        </div>
                        <span className="badge rounded-pill bg-primary bg-opacity-25 text-info border border-info border-opacity-25 small">
                          <i className="bi bi-envelope-check me-1" />
                          Resend Email &amp; PDF Auto-Receipt
                        </span>
                      </div>

                      <div className="row g-3">
                        <div className="col-12 col-md-6">
                          <GlassInput
                            label="Reporter Full Name *"
                            required
                            icon="person"
                            value={reporterName}
                            onChange={(e) => setReporterName(e.target.value)}
                            placeholder="e.g. Anandha Kumar"
                          />
                        </div>
                        <div className="col-12 col-md-6">
                          <GlassInput
                            type="email"
                            label="Reporter Email Address *"
                            required
                            icon="envelope"
                            value={reporterEmail}
                            onChange={(e) => setReporterEmail(e.target.value)}
                            placeholder="e.g. anand@civicpulse.org"
                          />
                        </div>
                        <div className="col-12 col-md-6">
                          <GlassInput
                            type="tel"
                            label="Contact Phone (Optional)"
                            icon="telephone"
                            value={reporterPhone}
                            onChange={(e) => setReporterPhone(e.target.value)}
                            placeholder="e.g. +91 98765 43210"
                          />
                        </div>
                        <div className="col-12 col-md-6">
                          <div className="d-flex flex-column gap-1">
                            <label className="form-label mb-0" style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--cp-text-secondary)' }}>
                              Target Municipal Command Desk
                            </label>
                            <div
                              className="glass-input d-flex align-items-center px-3 text-secondary small"
                              style={{ height: '42px', background: 'rgba(9, 23, 71, 0.72)', borderRadius: '10px' }}
                            >
                              <i className="bi bi-building me-2 text-primary" />
                              <span className="text-light text-truncate">
                                Civic Operations ({address.split(',')[0] || 'Tamil Nadu Command'})
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="col-12">
                          <label
                            htmlFor="reporter-additional-msg"
                            className="form-label small fw-semibold text-secondary"
                          >
                            Additional Note for Municipal Officer (Optional)
                          </label>
                          <textarea
                            id="reporter-additional-msg"
                            rows={2}
                            className="form-control"
                            placeholder="e.g. Heavy peak-hour school traffic nearby. Please escalate for immediate repair."
                            value={additionalMessage}
                            onChange={(e) => setAdditionalMessage(e.target.value)}
                            style={{
                              background: 'rgba(9, 23, 71, 0.65)',
                              color: '#F4F7FF',
                              borderRadius: '12px',
                              border: '1px solid rgba(125, 178, 255, 0.25)',
                            }}
                          />
                        </div>
                        <div className="col-12">
                          <div className="form-check d-flex align-items-center gap-2">
                            <input
                              id="consent-check"
                              type="checkbox"
                              className="form-check-input"
                              checked={consentToShareContact}
                              onChange={(e) => setConsentToShareContact(e.target.checked)}
                              style={{ cursor: 'pointer' }}
                            />
                            <label
                              htmlFor="consent-check"
                              className="form-check-label small text-secondary"
                              style={{ cursor: 'pointer', fontSize: '0.82rem' }}
                            >
                              Authorize inclusion of my contact details in the official municipal resolution &amp; PDF dossier.
                            </label>
                          </div>
                        </div>
                      </div>
                    </GlassSurface>
                  </div>

                  {/* RIGHT COLUMN: STICKY GEOSPATIAL LOCK & SUBMIT BAR */}
                  <div className="col-12 col-xl-5">
                    <GlassSurface
                      tier="ultra"
                      depth="3d"
                      glow
                      borderRadius={22}
                      className="p-4"
                      style={{ position: 'sticky', top: '96px' }}
                    >
                      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 pb-2 border-bottom border-secondary border-opacity-25">
                        <div className="d-flex align-items-center gap-2">
                          <span
                            className="d-inline-flex align-items-center justify-content-center rounded-circle"
                            style={{ width: 30, height: 30, background: 'rgba(33, 217, 139, 0.16)', color: '#21D98B' }}
                          >
                            <i className="bi bi-geo-alt-fill" />
                          </span>
                          <h5 className="fw-bold mb-0 text-white fs-6">3. Pin &amp; Lock Location</h5>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                          <LocationAccuracyBadge
                            reading={
                              gpsMeta && addressSource === 'gps'
                                ? {
                                    accuracy: gpsMeta.accuracy,
                                    source: locationSource,
                                    isFresh: locationSource === 'device',
                                    timestamp: Date.parse(gpsMeta.timestamp) || Date.now(),
                                  }
                                : hasExplicitLocationSelection
                                  ? {
                                      accuracy: gpsMeta?.accuracy ?? 10,
                                      source: locationSource,
                                      isFresh: true,
                                      timestamp: Date.now(),
                                    }
                                  : null
                            }
                            status={gpsStatus === 'acquiring' || gpsStatus === 'requesting' ? 'acquiring' : undefined}
                          />
                        </div>
                      </div>

                      <div
                        className="mb-3 position-relative"
                        style={{
                          height: '290px',
                          borderRadius: '16px',
                          overflow: 'hidden',
                          border: '1px solid rgba(125, 178, 255, 0.28)',
                        }}
                      >
                        <GoogleMapView
                          initialLat={coordinates[1]}
                          initialLng={coordinates[0]}
                          initialZoom={16}
                          accuracyMeters={gpsMeta?.accuracy}
                          markerSource={
                            locationSource === 'device'
                              ? 'CURRENT_GPS'
                              : locationSource === 'ip'
                                ? 'IP_FALLBACK'
                                : 'MAP_SELECTION'
                          }
                          onLocationSelect={(loc) => {
                            setCoordinates([loc.longitude, loc.latitude]);
                            setAddress(loc.formattedAddress);
                            setAddressSource('map_click');
                            setLocationSource('manual');
                            setHasExplicitLocationSelection(true);
                            setManuallyAdjusted(Boolean(gpsMeta));
                            setLocationConfirmed(true);
                            setGpsStatus('idle');
                          }}
                          showSearchBar={true}
                        />
                        <div
                          className="position-absolute bottom-0 start-0 m-2 px-2 py-1 rounded font-monospace text-info"
                          style={{ background: 'rgba(5, 7, 17, 0.8)', fontSize: '0.7rem', pointerEvents: 'none' }}
                        >
                          {coordinates[1].toFixed(5)}°, {coordinates[0].toFixed(5)}°
                        </div>
                      </div>

                      <div className="row g-2 align-items-end mb-3">
                        <div className="col-12 col-sm-7">
                          <GlassInput
                            label="Municipal Address *"
                            required
                            icon="geo-alt"
                            value={address}
                            onChange={(e) => {
                              setAddress(e.target.value);
                              setAddressSource('manual');
                            }}
                          />
                        </div>
                        <div className="col-12 col-sm-5">
                          <GlassButton
                            type="button"
                            variant={gpsStatus === 'locked' ? 'success' : 'secondary'}
                            size="sm"
                            pill={false}
                            className="w-100 py-2"
                            style={{ borderRadius: '10px', height: '42px' }}
                            disabled={gpsStatus === 'requesting' || gpsStatus === 'acquiring' || gpsStatus === 'geocoding'}
                            onClick={handleGetLocation}
                          >
                            {gpsStatus === 'requesting' || gpsStatus === 'acquiring' ? (
                              <>
                                <span className="spinner-border spinner-border-sm text-info" role="status" />
                                <span className="small">Acquiring GPS...</span>
                              </>
                            ) : gpsStatus === 'geocoding' ? (
                              <>
                                <span className="spinner-border spinner-border-sm text-primary" role="status" />
                                <span className="small">Resolving...</span>
                              </>
                            ) : gpsStatus === 'locked' ? (
                              <>
                                <i className="bi bi-check-circle-fill text-success" />
                                <span className="small">{gpsMeta ? `GPS ±${gpsMeta.accuracy}m` : 'GPS Locked'}</span>
                              </>
                            ) : gpsStatus === 'permission_denied' ? (
                              <>
                                <i className="bi bi-shield-x text-danger" />
                                <span className="small">Permission Denied</span>
                              </>
                            ) : gpsStatus === 'geocoding_failed' ? (
                              <>
                                <i className="bi bi-geo-fill text-warning" />
                                <span className="small">Coords Locked</span>
                              </>
                            ) : (
                              <>
                                <i className="bi bi-crosshair text-info" />
                                <span className="small">Sync GPS Lock</span>
                              </>
                            )}
                          </GlassButton>
                        </div>
                      </div>

                      {gpsStatus === 'locked' && addressSource === 'gps' && gpsMeta && (
                        <div
                          className="mb-3 px-3 py-2 rounded-3 small d-flex align-items-center justify-content-between"
                          style={{
                            background: 'rgba(33, 217, 139, 0.1)',
                            border: '1px solid rgba(33, 217, 139, 0.35)',
                            color: '#21D98B',
                            fontSize: '0.76rem',
                          }}
                        >
                          <span>
                            <i className="bi bi-shield-check me-1" />
                            GPS Fix: <strong>±{gpsMeta.accuracy}m</strong>
                          </span>
                          <span className="font-monospace text-secondary">{new Date(gpsMeta.timestamp).toLocaleTimeString()}</span>
                        </div>
                      )}

                      {gpsStatus === 'permission_denied' && (
                        <div className="mb-3 p-2.5 px-3 rounded-3 small" style={{ background: 'rgba(255, 83, 107, 0.12)', border: '1px solid rgba(255, 83, 107, 0.35)', color: '#E2E8F0', fontSize: '0.76rem' }}>
                          <strong className="text-danger d-block mb-1">Location Permission Denied</strong>
                          Allow Location in your browser site settings and retry Sync GPS Lock, or click directly on the map above.
                        </div>
                      )}

                      {gpsStatus === 'timeout' && (
                        <div className="mb-3 p-2.5 px-3 rounded-3 small d-flex flex-wrap align-items-center justify-content-between gap-2" style={{ background: 'rgba(255, 181, 71, 0.12)', border: '1px solid rgba(255, 181, 71, 0.35)', color: '#FFB547', fontSize: '0.75rem' }}>
                          <span>Device location timed out. Pin on map or use coarse fallback:</span>
                          <GlassButton
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              void fetchApproximateIpFallback().then(async (res) => {
                                if (res.available && res.reading) {
                                  setCoordinates([res.reading.longitude, res.reading.latitude]);
                                  setLocationSource('ip');
                                  setGpsMeta({
                                    lat: res.reading.latitude,
                                    lng: res.reading.longitude,
                                    accuracy: res.reading.accuracy,
                                    timestamp: new Date(res.reading.timestamp).toISOString(),
                                  });
                                  setHasExplicitLocationSelection(true);
                                  setLocationConfirmed(false);
                                  try {
                                    const rev = await reverseGeocode(res.reading.latitude, res.reading.longitude, {
                                      preserveAccuracy: res.reading.accuracy,
                                      preserveSource: 'MAP_SELECTION',
                                    });
                                    setAddress(rev.formattedAddress);
                                  } catch {
                                    setAddress(`${res.city || 'Approximate Area'} (IP Coarse Estimate)`);
                                  }
                                } else {
                                  toast.info('Approximate IP Unavailable', res.note || 'Please click your exact location on the map.');
                                }
                              });
                            }}
                          >
                            Use Approx. Area
                          </GlassButton>
                        </div>
                      )}

                      <label
                        className="mb-3 p-3 rounded-3 d-flex align-items-start gap-2 small"
                        style={{
                          cursor: 'pointer',
                          background: locationConfirmed ? 'rgba(33, 217, 139, 0.1)' : 'rgba(255, 181, 71, 0.08)',
                          border: `1px solid ${locationConfirmed ? 'rgba(33, 217, 139, 0.35)' : 'rgba(255, 181, 71, 0.35)'}`,
                        }}
                      >
                        <input
                          type="checkbox"
                          className="form-check-input mt-0.5 flex-shrink-0"
                          checked={locationConfirmed}
                          onChange={(e) => {
                            setHasExplicitLocationSelection(true);
                            setLocationConfirmed(e.target.checked);
                          }}
                        />
                        <span style={{ color: '#E2E8F0', fontSize: '0.78rem', lineHeight: 1.45 }}>
                          <strong>Verify pin site:</strong> Marker matches physical hazard ({coordinates[1].toFixed(5)}, {coordinates[0].toFixed(5)}).
                        </span>
                      </label>

                      {duplicateSummary?.topCandidate && duplicateSummary.overallStatus !== 'NO_MATCH' && (
                        <div
                          className="mb-3 p-3 rounded-3 small"
                          style={{
                            background: 'rgba(255, 181, 71, 0.12)',
                            border: '1px solid rgba(255, 181, 71, 0.4)',
                          }}
                        >
                          <div className="d-flex justify-content-between align-items-center mb-1">
                            <span className="fw-bold text-warning">
                              <i className="bi bi-layers-half me-1" /> Nearby Similar Incident ({duplicateSummary.overallStatus.replace(/_/g, ' ')})
                            </span>
                            <span className="badge bg-warning text-dark">
                              {duplicateSummary.topCandidate.distanceMeters}m away
                            </span>
                          </div>
                          <div className="text-white fw-semibold">
                            {duplicateSummary.topCandidate.incidentNumber}: {duplicateSummary.topCandidate.title}
                          </div>
                          <div className="text-secondary mt-1" style={{ fontSize: '0.74rem' }}>
                            Status: {duplicateSummary.topCandidate.status} · Score:{' '}
                            {Math.round((duplicateSummary.topCandidate.scores?.composite || 0) * 100)}%. You may still submit a new report if this is a distinct hazard.
                          </div>
                        </div>
                      )}

                      <div className="d-flex flex-column gap-2 pt-2 border-top border-secondary border-opacity-25">
                        <GlassButton
                          variant="primary"
                          size="lg"
                          type="submit"
                          glow
                          className="w-100"
                          loading={loading || dispatchLoading}
                          icon="send-fill"
                        >
                          {submissionState === 'validating'
                            ? 'Validating Incident...'
                            : submissionState === 'submitting_report'
                            ? 'Saving Incident to Grid...'
                            : submissionState === 'report_saved' || submissionState === 'generating_pdf' || dispatchLoading
                            ? 'Generating Dossier & Transmitting...'
                            : 'Submit to Municipal Command'}
                        </GlassButton>
                        <button
                          type="button"
                          onClick={() => setStep('capture')}
                          className="btn btn-link btn-sm text-secondary text-decoration-none"
                        >
                          &larr; Change Photo / Restart Intake
                        </button>
                      </div>
                    </GlassSurface>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* ── STEP 4: SUCCESS MASTER DISPATCH & 8-FORMAT EXPORT ── */}
          {step === 'success' && (
            <AnimatedContent distance={20} duration={0.45} trigger="mount">
              <GlassSurface tier="ultra" depth="3d" glow borderRadius={24} className="p-4 p-md-5 text-center mx-auto" style={{ maxWidth: '760px' }}>
                <div
                  style={{
                    width: '68px',
                    height: '68px',
                    borderRadius: '50%',
                    background: 'rgba(33, 217, 139, 0.18)',
                    color: '#21D98B',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '2.2rem',
                    marginBottom: '1rem',
                    boxShadow: '0 0 32px rgba(33, 217, 139, 0.35)',
                  }}
                >
                  <i className="bi bi-check2-circle" />
                </div>

                <h3 className="fw-bold mb-1 text-white">Incident Dispatched to Municipal Grid</h3>
                <p className="text-secondary small mx-auto mb-4" style={{ maxWidth: '520px', lineHeight: 1.6 }}>
                  Your report has been persisted to the municipal ledger, evaluated by AI telemetry, and queued for departmental worker assignment &amp; Resend notifications.
                </p>

                <div
                  className="p-3.5 rounded-4 mx-auto mb-4 text-start"
                  style={{
                    maxWidth: '620px',
                    background: 'rgba(5, 7, 17, 0.55)',
                    border: '1px solid rgba(125, 178, 255, 0.22)',
                  }}
                >
                  <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom border-secondary border-opacity-20">
                    <div className="d-flex align-items-center gap-2">
                      <span className="font-monospace text-info fw-bold fs-6">
                        {createdIncident?.incidentNumber || 'CP-2026-X8K9'}
                      </span>
                      <span className="badge bg-primary bg-opacity-25 text-light small text-uppercase">
                        {(createdIncident?.category || effectiveCategory).replace(/_/g, ' ')}
                      </span>
                    </div>
                    <StatusPill status="reported" size="sm" />
                  </div>

                  <h6 className="fw-bold mb-1 text-white">{createdIncident?.title || title}</h6>
                  <div className="small text-secondary mb-3">{address}</div>

                  <div
                    className="p-2.5 rounded-3 mb-3 small"
                    style={{
                      background:
                        dispatchResult?.status === 'failed'
                          ? 'rgba(255, 83, 107, 0.12)'
                          : 'rgba(59, 130, 246, 0.12)',
                      border:
                        dispatchResult?.status === 'failed'
                          ? '1px solid rgba(255, 83, 107, 0.3)'
                          : '1px solid rgba(125, 178, 255, 0.25)',
                    }}
                  >
                    <div className="d-flex justify-content-between align-items-center mb-1">
                      <span className="text-secondary fw-semibold">Resend Outbox Notification Status:</span>
                      {dispatchResult?.status === 'sent' ? (
                        <span className="badge bg-success bg-opacity-25 text-success fw-bold">
                          <i className="bi bi-check-circle-fill me-1" />
                          Queued &amp; Transmitted
                        </span>
                      ) : dispatchResult?.status === 'simulated' ? (
                        <span className="badge bg-info bg-opacity-25 text-info fw-bold">
                          Simulated Mode (Dev)
                        </span>
                      ) : dispatchResult?.status === 'failed' ? (
                        <span className="badge bg-danger bg-opacity-25 text-danger fw-bold">
                          Delivery Pending / Retrying
                        </span>
                      ) : (
                        <span className="badge bg-warning bg-opacity-25 text-warning fw-bold">
                          Processing Outbox...
                        </span>
                      )}
                    </div>

                    {dispatchResult?.message && (
                      <div className="text-secondary" style={{ fontSize: '0.78rem' }}>{dispatchResult.message}</div>
                    )}

                    {dispatchResult?.status === 'failed' && (
                      <div className="mt-2 pt-2 border-top border-danger border-opacity-25 d-flex justify-content-between align-items-center">
                        <span className="text-danger small">{dispatchResult.error || 'Provider communication delayed.'}</span>
                        <GlassButton type="button" onClick={handleRetryDispatch} disabled={dispatchLoading} variant="danger" size="xs">
                          {dispatchLoading ? 'Retrying...' : 'Retry Dispatch'}
                        </GlassButton>
                      </div>
                    )}
                  </div>

                  <div className="d-flex justify-content-between align-items-center pt-2 border-top border-secondary border-opacity-25 small">
                    <span className="text-secondary">Expected SLA Resolution Target:</span>
                    <span className="fw-bold text-info">Within 4 Hours</span>
                  </div>
                </div>

                {/* Multi-Format Dossier Export Toolbar (All 8 Supported Formats) */}
                <div className="mx-auto mb-4" style={{ maxWidth: '620px' }}>
                  <div className="d-flex align-items-center justify-content-between mb-2 px-1">
                    <span className="text-secondary small fw-semibold text-uppercase" style={{ letterSpacing: '0.04em', fontSize: '0.72rem' }}>
                      Authoritative Incident Dossier Exports
                    </span>
                    <span className="badge bg-secondary bg-opacity-25 text-light" style={{ fontSize: '0.68rem' }}>
                      All 8 Formats Supported
                    </span>
                  </div>

                  <div className="d-flex flex-wrap gap-2 justify-content-center">
                    <GlassButton type="button" variant="primary" size="sm" pill={false} loading={downloadingFormat === 'pdf'} disabled={downloadingFormat !== null} onClick={handleDownloadPdf} icon="file-earmark-pdf-fill">
                      PDF Dossier
                    </GlassButton>
                    {(['docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip'] as const).map((fmt) => (
                      <GlassButton
                        key={fmt}
                        type="button"
                        variant={fmt === 'zip' ? 'ice' : 'secondary'}
                        size="sm"
                        pill={false}
                        loading={downloadingFormat === fmt}
                        disabled={downloadingFormat !== null}
                        onClick={() => handleDownloadFormat(fmt)}
                      >
                        {fmt.toUpperCase()}
                      </GlassButton>
                    ))}
                    <GlassButton type="button" variant="ghost" size="sm" pill={false} onClick={handlePrintReport} icon="printer">
                      Print
                    </GlassButton>
                  </div>
                </div>

                <div className="d-flex flex-wrap justify-content-center gap-3 pt-2">
                  <Link to="/dashboard">
                    <GlassButton variant="primary" size="md" glow icon="grid-1x2">
                      Open in My Dashboard
                    </GlassButton>
                  </Link>
                  <Link to="/live-map">
                    <GlassButton variant="secondary" size="md" icon="geo-alt-fill">
                      Open Live City Map
                    </GlassButton>
                  </Link>
                </div>
              </GlassSurface>
            </AnimatedContent>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReportIncidentPage;
