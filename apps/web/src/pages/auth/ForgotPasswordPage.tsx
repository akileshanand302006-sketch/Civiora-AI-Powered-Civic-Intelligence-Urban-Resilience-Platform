import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { GlassPanel, GlassInput, GlassButton } from '../../design-system/components';
import { mapAuthError, normalizeEmailInput, validateEmail } from '../../utils/authValidation';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailError = touched ? validateEmail(email) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    const normalized = normalizeEmailInput(email);
    const validationError = validateEmail(normalized);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email: normalized });
      setEmail(normalized);
      setSubmitted(true);
    } catch (err: any) {
      setError(mapAuthError(err, 'Unable to process password reset request right now.'));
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
              background: 'rgba(40, 120, 255, 0.16)',
              border: '1px solid rgba(24, 213, 245, 0.36)',
            }}
          >
            <i className="bi bi-envelope-check fs-3 text-info" />
          </div>
          <h3 className="fw-bold mb-1 text-white">Reset Account Password</h3>
          <p className="small text-secondary mb-0">
            Enter the email registered with your Civiora account to receive a time-limited reset link.
          </p>
        </div>

        {error && (
          <div className="alert alert-danger py-2 px-3 small mb-3 d-flex align-items-center gap-2" role="alert">
            <i className="bi bi-exclamation-octagon-fill flex-shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {submitted ? (
          <div className="text-center py-2">
            <div className="alert alert-success small py-3 mb-4" role="status">
              If an active account matches <strong>{email}</strong>, password reset instructions have been issued.
            </div>
            <div className="d-flex flex-column gap-2">
              <Link to="/reset-password" className="text-decoration-none">
                <GlassButton variant="primary" size="md" className="w-100">
                  Enter Reset Token
                </GlassButton>
              </Link>
              <Link to="/login" className="small text-info text-decoration-none mt-1">
                Return to Sign In
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
            <GlassInput
              label="Account Email Address"
              type="email"
              required
              autoComplete="email"
              icon="envelope"
              placeholder="name@municipality.gov"
              value={email}
              error={emailError || undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              onBlur={() => setTouched(true)}
            />
            <GlassButton type="submit" variant="primary" size="md" loading={loading} glow className="w-100">
              Send Reset Instructions
            </GlassButton>
            <div className="text-center small mt-2">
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

export default ForgotPasswordPage;
