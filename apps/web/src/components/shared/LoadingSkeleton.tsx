import React from 'react';
import { GlassSurface } from '../../design-system/components';

export const LoadingSkeleton: React.FC<{ rows?: number; label?: string }> = ({
  rows = 4,
  label = 'Loading civic telemetry...',
}) => (
  <GlassSurface tier="medium" depth="subtle" className="p-4" style={{ borderRadius: '18px' }}>
    <div className="d-flex align-items-center gap-2 small text-info mb-3">
      <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
      <span>{label}</span>
    </div>
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="placeholder-glow mb-2">
        <span
          className="placeholder col-12 rounded-3"
          style={{ height: idx === 0 ? 34 : 26, opacity: 0.14 }}
        />
      </div>
    ))}
  </GlassSurface>
);
