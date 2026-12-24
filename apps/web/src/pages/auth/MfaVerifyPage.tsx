import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { getDashboardPathForRole } from '../../config/navigation/navigationResolver';
import { GlassPanel, GlassInput, GlassButton } from '../../design-system/components';

export const MfaVerifyPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const login = useAuthStore((s) => s.login);
  const mfaToken = searchParams.get('token') || '';

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) {
      setError('Missing MFA challenge token. Please sign in again.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.post('/auth/mfa/verify', { mfaToken, code: code.trim() });
      const d = res.data?.data;
      login(d.user, d.accessToken, d.refreshToken);
      navigate(getDashboardPathForRole(d.user?.role), { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Invalid MFA verification code.');
      setLoading(false);
    }
  };

  return (
    <div className="container py-5">
      <div className="row justify-content-center">
        <div className="col-12 col-md-6 col-lg-4">
          <GlassPanel glow className="p-4">
            <h4 className="fw-bold text-center mb-2">Two-Factor Authentication</h4>
            <p className="small text-secondary text-center mb-4">
              Enter the 6-digit verification code from your authenticator application.
            </p>
            {error && <div className="alert alert-danger small py-2">{error}</div>}
            <form onSubmit={handleSubmit} className="d-flex flex-column gap-3">
              <GlassInput
                label="6-Digit TOTP Code"
                type="text"
                maxLength={6}
                required
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <GlassButton
                type="submit"
                variant="primary"
                size="md"
                loading={loading}
                disabled={code.trim().length < 6}
                glow
                className="w-100"
              >
                {loading ? 'Verifying...' : 'Verify & Continue'}
              </GlassButton>
            </form>
          </GlassPanel>
        </div>
      </div>
    </div>
  );
};

export default MfaVerifyPage;
