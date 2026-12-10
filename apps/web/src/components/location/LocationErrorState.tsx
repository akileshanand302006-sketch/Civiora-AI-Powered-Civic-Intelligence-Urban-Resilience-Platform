import React from 'react';
import { GlassButton } from '../../design-system/components';

interface LocationErrorStateProps {
  status: string;
  error: string | null;
  onRetry?: () => void;
  onManualPick?: () => void;
  onIpFallback?: () => void;
}

export const LocationErrorState: React.FC<LocationErrorStateProps> = ({
  status,
  error,
  onRetry,
  onManualPick,
  onIpFallback,
}) => {
  if (!error && status !== 'denied' && status !== 'unavailable') return null;

  const isDenied = status === 'denied' || status === 'permission_denied';

  return (
    <div
      className="p-3 rounded-3 small"
      role="alert"
      style={{
        background: 'rgba(255, 83, 107, 0.12)',
        border: '1px solid rgba(255, 83, 107, 0.36)',
        color: '#F4F7FF',
      }}
    >
      <div className="d-flex align-items-center gap-2 fw-semibold mb-1" style={{ color: '#FF8A9A' }}>
        <i className={`bi bi-${isDenied ? 'shield-x' : 'exclamation-triangle-fill'}`} aria-hidden="true" />
        <span>
          {isDenied ? 'Location Permission Denied' : 'Live Location Unavailable'}
        </span>
      </div>
      <p className="mb-2" style={{ color: '#CBD5E1', fontSize: '0.78rem', lineHeight: 1.5 }}>
        {error ||
          'Civiora uses device location to pin civic hazards accurately. Desktop browsers rely on Wi-Fi or network location unless GPS hardware is present.'}
      </p>
      {isDenied && (
        <p className="mb-2" style={{ color: '#A0ADC3', fontSize: '0.75rem' }}>
          Click the site permissions icon in your browser address bar, set Location to Allow, and retry—or pick the exact point directly on Google Maps.
        </p>
      )}
      <div className="d-flex flex-wrap gap-2">
        {onRetry && (
          <GlassButton type="button" onClick={onRetry} variant="danger" size="xs">
            Retry Location
          </GlassButton>
        )}
        {onManualPick && (
          <GlassButton type="button" onClick={onManualPick} variant="ice" size="xs">
            Select on Map
          </GlassButton>
        )}
        {onIpFallback && (
          <GlassButton type="button" onClick={onIpFallback} variant="secondary" size="xs">
            Use Approximate City (IP)
          </GlassButton>
        )}
      </div>
    </div>
  );
};
