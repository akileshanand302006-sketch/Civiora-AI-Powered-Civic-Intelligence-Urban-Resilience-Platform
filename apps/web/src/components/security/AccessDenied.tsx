import React from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { ROLE_LABELS } from '../../config/roles';
import { GlassPanel, GlassButton, GlassSurface } from '../../design-system/components';

interface AccessDeniedProps {
  title?: string;
  message?: string;
  requiredDetail?: string;
}

export const AccessDenied: React.FC<AccessDeniedProps> = ({
  title = 'Access Restricted',
  message = 'You do not have the required role or server-granted permissions to view this workspace.',
  requiredDetail,
}) => {
  const user = useAuthStore((s) => s.user);
  const roleLabel = user ? ROLE_LABELS[user.role] || user.role : 'Guest';

  return (
    <div className="container py-5">
      <div className="mx-auto" style={{ maxWidth: 600 }}>
        <GlassPanel
          glow
          className="p-4 p-md-5 text-center"
          style={{ borderColor: 'rgba(255, 83, 107, 0.34)', borderRadius: '24px' }}
        >
          <div
            className="rounded-circle d-inline-flex align-items-center justify-content-center mb-3"
            style={{
              width: 64,
              height: 64,
              background: 'rgba(255, 83, 107, 0.14)',
              border: '1px solid rgba(255, 83, 107, 0.38)',
            }}
          >
            <i className="bi bi-shield-lock-fill fs-2 text-danger" />
          </div>
          <h2 className="fw-bold mb-2 text-white">{title}</h2>
          <p className="text-secondary mb-3">{message}</p>
          <GlassSurface tier="soft" depth="flat" className="p-3 mb-4 text-start small" style={{ borderRadius: '14px' }}>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Authenticated Role:</span>
              <span className="fw-semibold text-info">{roleLabel}</span>
            </div>
            {requiredDetail && (
              <div className="d-flex justify-content-between gap-2">
                <span className="text-secondary">Policy Notice:</span>
                <span className="font-monospace text-warning text-end">{requiredDetail}</span>
              </div>
            )}
          </GlassSurface>
          <div className="d-flex flex-wrap gap-2 justify-content-center">
            <Link to="/dashboard" className="text-decoration-none">
              <GlassButton variant="primary" size="md" icon="grid-1x2" glow>
                Return to Permitted Dashboard
              </GlassButton>
            </Link>
            <Link to="/" className="text-decoration-none">
              <GlassButton variant="secondary" size="md" icon="house">
                Overview
              </GlassButton>
            </Link>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
};
