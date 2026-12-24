// ============================================================
// Civiora AI Detection Preview, Bounding Box / Mask Overlay & Confirmation Card
// Dark Navy + Liquid Glass UI — Non-blocking citizen verification UX
// ============================================================

import React, { useState } from 'react';
import {
  INCIDENT_CATEGORY_LABELS,
  normalizeToCanonicalIssueClass,
  type IncidentCategory,
} from '@civicpulse/shared';
import { GlassButton } from '../../design-system/components';

export interface DetectionOverlayBox {
  x_min: number;
  y_min: number;
  x_max: number;
  y_max: number;
  label: string;
  confidence: number;
}

export interface SegmentationOverlayMask {
  class_id: number;
  class_name: string;
  confidence: number;
  polygon: number[][];
  coverage_pct: number;
}

export interface AIDetectionCardProps {
  imagePreview: string | null;
  isScanning: boolean;
  aiAvailable: boolean | null;
  aiError: string | null;
  modelVersion: string | null;
  suggestedRawLabel: string | null;
  predictedCategory: IncidentCategory | null;
  confirmedCategory: IncidentCategory;
  confidence: number | null;
  confidenceTier: 'high' | 'medium' | 'low' | 'unavailable';
  reviewRequired: boolean;
  inferenceTimeMs: number | null;
  boxes: DetectionOverlayBox[];
  segmentationMasks: SegmentationOverlayMask[];
  onConfirmSuggestion: () => void;
  onSelectManual: () => void;
}

export const AIDetectionCard: React.FC<AIDetectionCardProps> = ({
  imagePreview,
  isScanning,
  aiAvailable,
  aiError,
  modelVersion,
  suggestedRawLabel,
  predictedCategory,
  confirmedCategory,
  confidence,
  confidenceTier,
  reviewRequired,
  inferenceTimeMs,
  boxes,
  segmentationMasks,
  onConfirmSuggestion,
  onSelectManual,
}) => {
  const [showMasks, setShowMasks] = useState(true);
  const [showBoxes, setShowBoxes] = useState(true);

  const canonicalStage1 = normalizeToCanonicalIssueClass(suggestedRawLabel || predictedCategory);
  const hasSuggestion = Boolean(predictedCategory && predictedCategory !== 'other');
  const isConfirmedMatch = Boolean(hasSuggestion && confirmedCategory === predictedCategory);

  const tierStyles: Record<
    'high' | 'medium' | 'low' | 'unavailable',
    { bg: string; border: string; color: string; label: string }
  > = {
    high: {
      bg: 'rgba(48, 209, 88, 0.16)',
      border: 'rgba(48, 209, 88, 0.45)',
      color: '#30D158',
      label: 'High Confidence • Ready to Confirm',
    },
    medium: {
      bg: 'rgba(255, 214, 10, 0.16)',
      border: 'rgba(255, 214, 10, 0.45)',
      color: '#FFD60A',
      label: 'Medium Confidence • Confirmation Requested',
    },
    low: {
      bg: 'rgba(255, 159, 10, 0.18)',
      border: 'rgba(255, 159, 10, 0.45)',
      color: '#FF9F0A',
      label: 'Low Confidence • Manual Review Required',
    },
    unavailable: {
      bg: 'rgba(100, 210, 255, 0.12)',
      border: 'rgba(100, 210, 255, 0.35)',
      color: '#64D2FF',
      label: 'AI Review Pending • Manual Selection Enabled',
    },
  };

  const activeTier = tierStyles[confidenceTier];

  return (
    <div
      className="p-3 p-md-4 rounded-4 mb-4"
      style={{
        background: 'linear-gradient(145deg, rgba(10, 22, 46, 0.85), rgba(8, 16, 34, 0.92))',
        border: '1px solid rgba(100, 210, 255, 0.32)',
        backdropFilter: 'blur(18px)',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.38)',
      }}
    >
      {/* Header Row */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="d-flex align-items-center gap-2">
          <span
            className="badge d-inline-flex align-items-center gap-1 px-2 py-1"
            style={{
              background: 'rgba(10, 132, 255, 0.22)',
              color: '#64D2FF',
              border: '1px solid rgba(100, 210, 255, 0.45)',
            }}
          >
            <i className="bi bi-cpu-fill" /> CIVIORA VISION AI
          </span>
          {modelVersion && (
            <span className="small text-secondary font-monospace" style={{ fontSize: '0.72rem' }}>
              {modelVersion}
            </span>
          )}
        </div>

        <span
          className="badge px-2.5 py-1.5"
          style={{
            background: activeTier.bg,
            border: `1px solid ${activeTier.border}`,
            color: activeTier.color,
            fontSize: '0.74rem',
          }}
        >
          {isScanning ? 'Analyzing Photo...' : activeTier.label}
        </span>
      </div>

      {/* Non-blocking Progress Indicator */}
      {isScanning && (
        <div
          className="p-3 rounded-3 mb-3 d-flex align-items-center gap-3"
          style={{
            background: 'rgba(10, 132, 255, 0.14)',
            border: '1px solid rgba(100, 210, 255, 0.38)',
          }}
        >
          <div className="spinner-border spinner-border-sm text-info flex-shrink-0" role="status" />
          <div className="flex-grow-1">
            <div className="small fw-semibold text-white">
              Running AI hazard detection in background...
            </div>
            <div className="text-secondary" style={{ fontSize: '0.75rem' }}>
              You can continue entering the title, description, and location below without waiting.
            </div>
            <div className="progress mt-2" style={{ height: '4px', background: 'rgba(255,255,255,0.1)' }}>
              <div
                className="progress-bar progress-bar-striped progress-bar-animated bg-info"
                style={{ width: '75%' }}
              />
            </div>
          </div>
        </div>
      )}

      {/* AI Failure / Unavailable Fallback Banner */}
      {!isScanning && aiAvailable === false && (
        <div
          className="p-3 rounded-3 mb-3 d-flex align-items-start gap-2"
          style={{
            background: 'rgba(255, 159, 10, 0.12)',
            border: '1px solid rgba(255, 159, 10, 0.35)',
            color: '#FF9F0A',
          }}
        >
          <i className="bi bi-exclamation-triangle-fill mt-1 flex-shrink-0" />
          <div className="small">
            <div className="fw-semibold">AI Analysis Fallback Active</div>
            <div className="text-light opacity-75" style={{ fontSize: '0.78rem' }}>
              {aiError
                ? `${aiError}. `
                : 'Automated visual detection could not complete for this upload. '}
              Your report will still be submitted normally with an <strong>AI Review Pending</strong> state. Please select the issue category manually below.
            </div>
          </div>
        </div>
      )}

      {/* Main Preview & Metrics Grid */}
      <div className="row g-3 align-items-start">
        {imagePreview && (
          <div className="col-12 col-md-5 text-center">
            <div
              className="position-relative d-inline-block overflow-hidden rounded-3"
              style={{
                background: 'rgba(5, 10, 20, 0.9)',
                border: '1px solid rgba(100, 210, 255, 0.25)',
                maxWidth: '100%',
              }}
            >
              <img
                src={imagePreview}
                alt="Uploaded civic hazard preview"
                style={{
                  maxWidth: '100%',
                  maxHeight: '220px',
                  width: 'auto',
                  height: 'auto',
                  display: 'block',
                }}
              />

              {/* Optional Segmentation Mask Polygon Overlay */}
              {showMasks && segmentationMasks.length > 0 && (
                <svg
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                  }}
                >
                  {segmentationMasks.map((mask, idx) => (
                    <polygon
                      key={idx}
                      points={mask.polygon.map((p) => `${p[0]},${p[1]}`).join(' ')}
                      fill="rgba(100, 210, 255, 0.28)"
                      stroke="#64D2FF"
                      strokeWidth="0.006"
                    />
                  ))}
                </svg>
              )}

              {/* Bounding Box Overlay */}
              {showBoxes && boxes.map((b, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: `${Math.max(0, Math.min(98, b.x_min * 100))}%`,
                    top: `${Math.max(0, Math.min(98, b.y_min * 100))}%`,
                    width: `${Math.max(4, Math.min(100, (b.x_max - b.x_min) * 100))}%`,
                    height: `${Math.max(4, Math.min(100, (b.y_max - b.y_min) * 100))}%`,
                    border: '2px solid #30D158',
                    backgroundColor: 'rgba(48, 209, 88, 0.12)',
                    borderRadius: '4px',
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '-18px',
                      left: 0,
                      background: '#30D158',
                      color: '#031308',
                      fontSize: '0.64rem',
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: '3px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {b.label} ({Math.round(b.confidence * 100)}%)
                  </span>
                </div>
              ))}
            </div>

            <div className="d-flex flex-wrap gap-3 justify-content-center mt-2">
              {boxes.length > 0 && (
                <div className="form-check form-switch">
                  <input
                    id="toggle-bbox-overlay"
                    type="checkbox"
                    className="form-check-input"
                    checked={showBoxes}
                    onChange={(e) => setShowBoxes(e.target.checked)}
                  />
                  <label htmlFor="toggle-bbox-overlay" className="form-check-label small text-secondary">
                    Detections ({boxes.length})
                  </label>
                </div>
              )}
              {segmentationMasks.length > 0 && (
                <div className="form-check form-switch">
                  <input
                    id="toggle-seg-mask"
                    type="checkbox"
                    className="form-check-input"
                    checked={showMasks}
                    onChange={(e) => setShowMasks(e.target.checked)}
                  />
                  <label htmlFor="toggle-seg-mask" className="form-check-label small text-secondary">
                    Masks ({segmentationMasks.length})
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        <div className={imagePreview ? 'col-12 col-md-7' : 'col-12'}>
          <div className="row g-2 mb-3">
            <div className="col-6">
              <div
                className="p-2.5 rounded-3"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                <div className="text-secondary" style={{ fontSize: '0.7rem' }}>
                  AI Detected Category
                </div>
                <div className="fw-bold text-white small">
                  {predictedCategory
                    ? INCIDENT_CATEGORY_LABELS[predictedCategory] || predictedCategory
                    : isScanning
                    ? 'Scanning...'
                    : 'Unclassified'}
                </div>
                {suggestedRawLabel && suggestedRawLabel !== 'unknown' && (
                  <div className="font-monospace text-info" style={{ fontSize: '0.68rem' }}>
                    {canonicalStage1 ? `${canonicalStage1} (${suggestedRawLabel})` : `raw: ${suggestedRawLabel}`}
                  </div>
                )}
              </div>
            </div>

            <div className="col-6">
              <div
                className="p-2.5 rounded-3"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                <div className="text-secondary" style={{ fontSize: '0.7rem' }}>
                  Confidence Score
                </div>
                <div className="fw-bold text-info small">
                  {typeof confidence === 'number' ? `${Math.round(confidence * 100)}%` : 'N/A'}
                  {typeof inferenceTimeMs === 'number' && inferenceTimeMs > 0 && (
                    <span className="text-secondary fw-normal ms-2" style={{ fontSize: '0.68rem' }}>
                      ({inferenceTimeMs.toFixed(0)} ms)
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Citizen Confirmation Controls */}
          <div
            className="p-2.5 px-3 rounded-3 d-flex flex-wrap align-items-center justify-content-between gap-2"
            style={{
              background: 'rgba(10, 132, 255, 0.08)',
              border: '1px solid rgba(100, 210, 255, 0.22)',
            }}
          >
            <div className="small">
              <span className="text-secondary">Selected Category: </span>
              <strong className="text-white">
                {INCIDENT_CATEGORY_LABELS[confirmedCategory] || confirmedCategory}
              </strong>
              {reviewRequired && (
                <span className="d-block text-warning" style={{ fontSize: '0.72rem' }}>
                  Human confirmation advised before submission.
                </span>
              )}
            </div>

            <div className="d-flex flex-wrap gap-2">
              {hasSuggestion && (
                <GlassButton
                  type="button"
                  onClick={onConfirmSuggestion}
                  variant={isConfirmedMatch ? 'success' : 'ice'}
                  size="xs"
                  icon={isConfirmedMatch ? 'check-circle-fill' : 'check2'}
                >
                  {isConfirmedMatch ? 'AI Category Confirmed' : 'Confirm AI Suggestion'}
                </GlassButton>
              )}
              <GlassButton
                type="button"
                onClick={onSelectManual}
                variant="secondary"
                size="xs"
                icon="pencil-square"
              >
                Select Manually
              </GlassButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
