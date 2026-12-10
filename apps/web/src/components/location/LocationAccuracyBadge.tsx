import React from 'react';
import { assessLocationQuality } from '../../services/location/locationQuality';
import type { LocationReading } from '../../services/location/locationValidation';

interface LocationAccuracyBadgeProps {
  reading: Pick<LocationReading, 'accuracy' | 'source' | 'isFresh' | 'timestamp'> | null;
  status?: string;
}

export const LocationAccuracyBadge: React.FC<LocationAccuracyBadgeProps> = ({
  reading,
  status,
}) => {
  if (status === 'requesting' || status === 'acquiring') {
    return (
      <span
        className="badge rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1"
        style={{
          background: 'rgba(40, 120, 255, 0.16)',
          border: '1px solid rgba(24, 213, 245, 0.35)',
          color: '#18D5F5',
          fontSize: '0.72rem',
        }}
      >
        <span className="spinner-border spinner-border-sm" style={{ width: 10, height: 10 }} />
        Acquiring location...
      </span>
    );
  }

  if (status === 'denied') {
    return (
      <span
        className="badge rounded-pill px-2 py-1"
        style={{
          background: 'rgba(255, 83, 107, 0.16)',
          border: '1px solid rgba(255, 83, 107, 0.4)',
          color: '#FF536B',
          fontSize: '0.72rem',
        }}
      >
        Permission Denied
      </span>
    );
  }

  if (!reading) {
    return (
      <span
        className="badge rounded-pill px-2 py-1"
        style={{
          background: 'rgba(111, 125, 150, 0.16)',
          border: '1px solid rgba(111, 125, 150, 0.35)',
          color: '#A0ADC3',
          fontSize: '0.72rem',
        }}
      >
        Location Unconfirmed
      </span>
    );
  }

  if (reading.source === 'manual') {
    return (
      <span
        className="badge rounded-pill px-2 py-1"
        style={{
          background: 'rgba(128, 87, 255, 0.18)',
          border: '1px solid rgba(167, 139, 250, 0.42)',
          color: '#A78BFA',
          fontSize: '0.72rem',
        }}
      >
        Manual Location Selected
      </span>
    );
  }

  if (reading.source === 'ip') {
    return (
      <span
        className="badge rounded-pill px-2 py-1"
        style={{
          background: 'rgba(255, 181, 71, 0.16)',
          border: '1px solid rgba(255, 181, 71, 0.4)',
          color: '#FFB547',
          fontSize: '0.72rem',
        }}
      >
        Approximate Network (IP · ~{Math.round(reading.accuracy)} m)
      </span>
    );
  }

  if (reading.source === 'cached' || !reading.isFresh) {
    return (
      <span
        className="badge rounded-pill px-2 py-1"
        style={{
          background: 'rgba(255, 181, 71, 0.16)',
          border: '1px solid rgba(255, 181, 71, 0.38)',
          color: '#FFB547',
          fontSize: '0.72rem',
        }}
      >
        Cached Fix · ±{Math.round(reading.accuracy)} m
      </span>
    );
  }

  const quality = assessLocationQuality(reading.accuracy, reading.timestamp);
  const fallbackPalette = {
    bg: 'rgba(111, 125, 150, 0.16)',
    border: 'rgba(111, 125, 150, 0.42)',
    color: '#A0ADC3',
  };
  const styleMap: Record<string, { bg: string; border: string; color: string }> = {
    high: {
      bg: 'rgba(33, 217, 139, 0.16)',
      border: 'rgba(33, 217, 139, 0.42)',
      color: '#21D98B',
    },
    good: {
      bg: 'rgba(24, 213, 245, 0.16)',
      border: 'rgba(24, 213, 245, 0.42)',
      color: '#18D5F5',
    },
    approximate: {
      bg: 'rgba(255, 181, 71, 0.16)',
      border: 'rgba(255, 181, 71, 0.42)',
      color: '#FFB547',
    },
    low: {
      bg: 'rgba(255, 83, 107, 0.16)',
      border: 'rgba(255, 83, 107, 0.42)',
      color: '#FF536B',
    },
    invalid: fallbackPalette,
  };
  const palette = styleMap[quality.tier] ?? fallbackPalette;

  return (
    <span
      className="badge rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1"
      style={{
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.color,
        fontSize: '0.72rem',
      }}
    >
      <span
        className="rounded-circle"
        style={{ width: 6, height: 6, backgroundColor: palette.color }}
      />
      {quality.label} · ±{Math.round(reading.accuracy)} m
    </span>
  );
};
