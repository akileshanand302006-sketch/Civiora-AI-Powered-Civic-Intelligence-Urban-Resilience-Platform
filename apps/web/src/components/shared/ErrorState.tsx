import React from 'react';
import { GlassSurface, GlassButton } from '../../design-system/components';

export const ErrorState: React.FC<{
  title?: string;
  message?: string;
  onRetry?: () => void;
}> = ({
  title = 'Unable to Load Records',
  message = 'An unexpected network or service error occurred while retrieving data.',
  onRetry,
}) => (
  <GlassSurface
    tier="medium"
    depth="subtle"
    className="p-4 text-center"
    style={{ borderRadius: '18px', borderColor: 'rgba(255, 83, 107, 0.35)' }}
  >
    <i className="bi bi-exclamation-triangle-fill fs-3 text-danger d-block mb-2" />
    <h6 className="fw-bold text-white mb-1">{title}</h6>
    <p className="small text-secondary mb-3 mx-auto" style={{ maxWidth: 420 }}>
      {message}
    </p>
    {onRetry && (
      <GlassButton type="button" variant="ice" size="xs" icon="arrow-clockwise" onClick={onRetry}>
        Retry Request
      </GlassButton>
    )}
  </GlassSurface>
);
