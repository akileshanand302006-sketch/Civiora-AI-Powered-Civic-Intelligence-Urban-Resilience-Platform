import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { GlassPanel, GlassInput, GlassButton } from '../../design-system/components';
import { formatApiError } from '../../components/auth/RoleSelectorGrid';

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get('token') || '';
  const [token, setToken] = useState(initialToken);
  const [status, setStatus] = useState<'idle' | 'verifying' | 'verified' | 'error'>(
    initialToken ? 'verifying' : 'idle',
  );
  const [error, setError] = useState<string | null>(null);

  const verify = async (t: string) => {
    if (!t.trim()) {
      setError('Verification token is required.');
      setStatus('error');
      return;
    }
    setStatus('verifying');
    setError(null);
    try {
      await api.post('/auth/verify-email', { token: t.trim() });
      setStatus('verified');
    } catch (err: any) {
      setStatus('error');
      setError(formatApiError(err, 'Invalid or expired email verification token.'));
    }
  };

  useEffect(() => {
    if (initialToken) {
      void verify(initialToken);
    }
  }, [initialToken]);

  return (
    <AuthLayout maxWidthClass="col-12 col-md-8 col-lg-6 col-xl-5">
      <GlassPanel glow className="p-4 p-md-5 text-center">
        <div
          className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
          style={{
            width: 56,
            height: 56,
            background: status === 'verified' ? 'rgba(33, 217, 139, 0.16)' : 'rgba(40, 120, 255, 0.16)',
            border: `1px solid ${status === 'verified' ? 'rgba(33, 217, 139, 0.4)' : 'rgba(24, 213, 245, 0.36)'}`,
          }}
        >
          <i className={`bi ${status === 'verified' ? 'bi-patch-check-fill text-success' : 'bi-envelope-open-fill text-info'} fs-3`} />
        </div>

        <h3 className="fw-bold mb-1 text-white">Email Verification</h3>
        <p className="small text-secondary mb-4">
          Confirm your email address to activate full Civiora civic notifications and account recovery.
        </p>

        {status === 'verifying' && (
          <div className="py-3 text-info small">
            <span className="spinner-border spinner-border-sm me-2" />
            Verifying token...
          </div>
        )}

        {status === 'verified' && (
          <div>
            <div className="alert alert-success small py-2 mb-4">
              Your email address has been verified cleanly.
            </div>
            <Link to="/login" className="text-decoration-none">
              <GlassButton variant="primary" size="md" glow className="w-100">
                Continue to Sign In
              </GlassButton>
            </Link>
          </div>
        )}

        {(status === 'idle' || status === 'error') && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verify(token);
            }}
            className="d-flex flex-column gap-3 text-start"
          >
            {error && <div className="alert alert-danger small py-2 mb-0">{error}</div>}
            <GlassInput
              label="Verification Token"
              type="text"
              required
              placeholder="Paste verification token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <GlassButton type="submit" variant="primary" size="md" glow className="w-100">
              Verify Email Address
            </GlassButton>
            <div className="text-center small mt-1">
              <Link to="/login" className="text-info text-decoration-none">
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </GlassPanel>
    </AuthLayout>
  );
};

export default VerifyEmailPage;
