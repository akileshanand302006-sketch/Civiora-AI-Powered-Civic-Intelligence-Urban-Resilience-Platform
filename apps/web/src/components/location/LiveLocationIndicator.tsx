import React, { useState } from 'react';
import { LocationAccuracyBadge } from './LocationAccuracyBadge';
import { GlassButton } from '../../design-system/components';
import type { LocationReading, LocationStatus } from '../../services/location/locationValidation';
import type { ReverseGeocodeDetails } from '../../services/location/reverseGeocodingService';

interface LiveLocationIndicatorProps {
  status: LocationStatus;
  reading: LocationReading | null;
  address?: ReverseGeocodeDetails | null;
  onRefresh?: () => void;
  onAdjustManually?: () => void;
}

export const LiveLocationIndicator: React.FC<LiveLocationIndicatorProps> = ({
  status,
  reading,
  address,
  onRefresh,
  onAdjustManually,
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className="rounded-3 p-3"
      style={{
        background: 'rgba(16, 24, 43, 0.85)',
        border: '1px solid rgba(111, 125, 150, 0.28)',
      }}
    >
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="d-flex align-items-center gap-2">
          <i className="bi bi-broadcast-pin text-info" aria-hidden="true" />
          <span className="small fw-semibold" style={{ color: '#F4F7FF' }}>
            Live Location
          </span>
          <LocationAccuracyBadge reading={reading} status={status} />
        </div>

        <div className="d-flex align-items-center gap-2">
          {onRefresh && (
            <GlassButton
              type="button"
              onClick={onRefresh}
              variant="ice"
              size="xs"
              icon="crosshair"
              style={{ fontSize: '0.74rem' }}
            >
              Re-acquire
            </GlassButton>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="btn btn-sm btn-link text-secondary text-decoration-none p-0"
            style={{ fontSize: '0.74rem' }}
            aria-expanded={expanded}
          >
            {expanded ? 'Hide details' : 'Telemetry'}
          </button>
        </div>
      </div>

      {address?.formattedAddress && (
        <div className="small mt-2 text-truncate" style={{ color: '#A0ADC3', fontSize: '0.8rem' }}>
          <i className="bi bi-geo-alt me-1 text-info" aria-hidden="true" />
          {address.formattedAddress}
        </div>
      )}

      {expanded && reading && (
        <div
          className="mt-2 pt-2 row g-2 small"
          style={{
            borderTop: '1px solid rgba(111, 125, 150, 0.22)',
            color: '#A0ADC3',
            fontSize: '0.74rem',
          }}
        >
          <div className="col-6">
            <span className="text-secondary d-block">Coordinates</span>
            <span className="font-monospace text-light">
              {reading.latitude.toFixed(6)}, {reading.longitude.toFixed(6)}
            </span>
          </div>
          <div className="col-6">
            <span className="text-secondary d-block">Source / Status</span>
            <span className="text-info text-uppercase">{reading.source}</span> ({status})
          </div>
          <div className="col-6">
            <span className="text-secondary d-block">Reported Accuracy</span>
            <span className="text-light">±{Math.round(reading.accuracy)} m (estimate)</span>
          </div>
          <div className="col-6">
            <span className="text-secondary d-block">Captured</span>
            <span className="text-light">{new Date(reading.timestamp).toLocaleTimeString()}</span>
          </div>
          {onAdjustManually && (
            <div className="col-12 pt-1">
              <GlassButton
                type="button"
                onClick={onAdjustManually}
                variant="secondary"
                size="xs"
                style={{ fontSize: '0.72rem' }}
              >
                Adjust pin manually on map
              </GlassButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
