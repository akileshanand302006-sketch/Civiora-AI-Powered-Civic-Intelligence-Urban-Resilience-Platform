import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { GlassPanel, GlassButton } from '../../design-system/components';

export const SessionExpiredPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/dashboard';

  return (
    <AuthLayout maxWidthClass="col-12 col-md-8 col-lg-6 col-xl-5">
      <GlassPanel glow className="p-4 p-md-5 text-center">
        <div
          className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
          style={{
            width: 58,
            height: 58,
            background: 'rgba(255, 181, 71, 0.16)',
            border: '1px solid rgba(255, 181, 71, 0.4)',
          }}
        >
          <i className="bi bi-clock-history fs-3" style={{ color: '#FFB547' }} />
        </div>
        <h3 className="fw-bold mb-2 text-white">Session Expired</h3>
        <p className="small text-secondary mb-4">
          Your authenticated Civiora security session timed out or was revoked. Please sign in again to continue safely.
        </p>
        <div className="d-flex flex-column flex-sm-row justify-content-center gap-2">
          <Link to={`/login?redirect=${encodeURIComponent(redirect)}`} className="text-decoration-none">
            <GlassButton variant="primary" size="md" glow icon="shield-lock-fill">
              Sign In Again
            </GlassButton>
          </Link>
          <Link to="/" className="text-decoration-none">
            <GlassButton variant="secondary" size="md" icon="house">
              Return Overview
            </GlassButton>
          </Link>
        </div>
      </GlassPanel>
    </AuthLayout>
  );
};

export default SessionExpiredPage;
