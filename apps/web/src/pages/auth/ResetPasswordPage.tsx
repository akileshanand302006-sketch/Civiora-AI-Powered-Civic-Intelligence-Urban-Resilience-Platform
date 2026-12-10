import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { GlassPanel, GlassInput, GlassButton } from '../../design-system/components';
import { mapAuthError } from '../../utils/authValidation';

export const ResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [token, setToken] = useState(searchParams.get('token') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const checks = useMemo(
    () => [
      { label: '8+ chars', ok: password.length >= 8 },
      { label: 'Lowercase', ok: /[a-z]/.test(password) },
      { label: 'Uppercase', ok: /[A-Z]/.test(password) },
      { label: 'Number', ok: /[0-9]/.test(password) },
      { label: 'Symbol', ok: /[^a-zA-Z0-9]/.test(password) },
    ],
    [password],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token.trim()) {
      setError('Reset token is required.');
      return;
    }
    if (checks.some((c) => !c.ok)) {
      setError('Password must meet all security complexity requirements.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/reset-password', { token: token.trim(), password });
      setSuccess(true);
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err: any) {
      setError(mapAuthError(err, 'Invalid or expired reset token.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout maxWidthClass="col-12 col-md-8 col-lg-6 col-xl-5">
      <GlassPanel glow className="p-4 p-md-5">
        <div className="text-center mb-4">
          <div
            className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
            style={{
              width: 52,
              height: 52,
              background: 'rgba(128, 87, 255, 0.16)',
              border: '1px solid rgba(167, 139, 250, 0.36)',
            }}
          >
            <i className="bi bi-key-fill fs-3 text-info" />
          </div>
          <h3 className="fw-bold mb-1 text-white">Choose a New Password</h3>
          <p className="small text-secondary mb-0">
            Verify your reset token and configure a strong Argon2id-protected password.
          </p>
        </div>

        {error && (
          <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
            <i className="bi bi-exclamation-octagon-fill me-2" />
            {error}
          </div>
        )}
        {success ? (
          <div className="alert alert-success small text-center py-3 mb-0">
            Password updated successfully. Redirecting to Sign In...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
            <GlassInput
              label="Password Reset Token"
              type="text"
              required
              placeholder="Paste your reset token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <div>
              <GlassInput
                label="New Password"
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Min 8 chars, A-Z, a-z, 0-9, symbol"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <div className="d-flex justify-content-end mt-1">
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="btn btn-link btn-sm text-secondary p-0 text-decoration-none"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Hide password' : 'Show password'}
                </button>
              </div>
            </div>
            <div className="d-flex flex-wrap gap-1">
              {checks.map((rule) => (
                <span
                  key={rule.label}
                  className="badge rounded-pill"
                  style={{
                    background: rule.ok ? 'rgba(33, 217, 139, 0.16)' : 'rgba(130, 160, 220, 0.14)',
                    color: rule.ok ? '#21D98B' : '#A0ADC3',
                    fontSize: '0.68rem',
                  }}
                >
                  {rule.ok ? '✓ ' : ''}{rule.label}
                </span>
              ))}
            </div>
            <GlassInput
              label="Confirm New Password"
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="Re-enter new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
            <GlassButton type="submit" variant="primary" size="md" loading={loading} glow className="w-100">
              Update Password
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

export default ResetPasswordPage;
