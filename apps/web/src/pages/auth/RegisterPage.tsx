// ============================================================
// Civiora Register Page — Hardened Citizen Account Creation
// ============================================================

import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROLE_LABELS, type Role } from '@civicpulse/shared';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { getDashboardPathForRole } from '../../config/navigation/navigationResolver';
import { GlassSurface, GlassButton, GlassInput } from '../../design-system/components';
import { useRoleAvailability } from '../../components/auth/useRoleAvailability';
import { AnimatedContent, FadeContent } from '../../components/reactbits';
import { mapAuthError, normalizeEmailInput, validateEmail } from '../../utils/authValidation';

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useAuthStore((s) => s.login);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [orgSlug, setOrgSlug] = useState(searchParams.get('org') || 'metropolis');

  const [touched, setTouched] = useState({
    firstName: false,
    lastName: false,
    email: false,
    confirmPassword: false,
  });
  const [submittedAttempt, setSubmittedAttempt] = useState(false);

  const selectedRole: Role = 'citizen';
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const { organizations, refresh: refreshCounts } = useRoleAvailability(orgSlug);

  const passwordChecks = useMemo(
    () => [
      { label: '8+ chars', ok: password.length >= 8 },
      { label: 'Lowercase (a-z)', ok: /[a-z]/.test(password) },
      { label: 'Uppercase (A-Z)', ok: /[A-Z]/.test(password) },
      { label: 'Number (0-9)', ok: /[0-9]/.test(password) },
      { label: 'Symbol (!@#$...)', ok: /[^a-zA-Z0-9]/.test(password) },
    ],
    [password],
  );

  const firstNameError =
    (touched.firstName || submittedAttempt) && !firstName.trim()
      ? 'First name is required.'
      : null;
  const lastNameError =
    (touched.lastName || submittedAttempt) && !lastName.trim()
      ? 'Last name is required.'
      : null;
  const emailError =
    touched.email || submittedAttempt ? validateEmail(email) : null;
  const confirmError =
    (touched.confirmPassword || submittedAttempt) && confirmPassword !== password
      ? 'Passwords do not match.'
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedAttempt(true);
    setTouched({
      firstName: true,
      lastName: true,
      email: true,
      confirmPassword: true,
    });
    setError(null);

    const normalizedEmail = normalizeEmailInput(email);
    const emailValidation = validateEmail(normalizedEmail);

    if (!firstName.trim() || !lastName.trim()) {
      setError('First and last name are required.');
      return;
    }

    if (emailValidation) {
      setError(emailValidation);
      return;
    }

    if (passwordChecks.some((c) => !c.ok)) {
      setError(
        'Password must include at least 8 characters, uppercase, lowercase, a number, and a special character.',
      );
      return;
    }

    if (password !== confirmPassword) {
      setError('Password and confirmation password must match.');
      return;
    }

    if (!acceptedTerms) {
      setError('Please acknowledge the Civiora Citizen Service Terms and Privacy Policy.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/register', {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: normalizedEmail,
        password,
        phone: phone.trim() || undefined,
        organizationSlug: orgSlug.trim() || 'metropolis',
        role: selectedRole,
      });

      const data = res.data?.data;
      await refreshCounts(orgSlug);

      const accessToken = data?.tokens?.accessToken || data?.accessToken;
      const refreshToken = data?.tokens?.refreshToken || data?.refreshToken;

      if (data?.user && accessToken && refreshToken) {
        login(data.user, accessToken, refreshToken, true);
        setSuccess(`Account created as ${ROLE_LABELS[selectedRole]}! Launching workspace...`);
        const roleDashboard = getDashboardPathForRole(data.user?.role);
        const hasLocation = Boolean(localStorage.getItem('cp_selected_location'));
        setTimeout(() => {
          navigate(
            hasLocation ? roleDashboard : `/setup-location?redirect=${encodeURIComponent(roleDashboard)}`,
            { replace: true },
          );
        }, 700);
      } else {
        setSuccess(`Account created as ${ROLE_LABELS[selectedRole]}! Redirecting to sign in...`);
        setTimeout(() => {
          navigate(
            `/login?email=${encodeURIComponent(normalizedEmail)}&org=${encodeURIComponent(orgSlug.trim() || 'metropolis')}`,
          );
        }, 1200);
      }
    } catch (err: any) {
      setError(mapAuthError(err, 'Registration failed. Please check your details and try again.'));
      void refreshCounts(orgSlug);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container py-3 py-lg-4">
      <div className="row justify-content-center">
        <div className="col-12" style={{ maxWidth: 1080 }}>
          <FadeContent effect="fade" duration={0.45} trigger="mount">
            <GlassSurface
              tier="ultra"
              depth="3d"
              glow
              borderRadius={24}
              className="row g-0 overflow-hidden"
              style={{
                background: 'rgba(9, 23, 71, 0.72)',
                border: '1px solid rgba(125, 178, 255, 0.28)',
              }}
            >
              {/* Left Atmospheric Showcase Column */}
              <div
                className="col-12 col-lg-5 d-flex flex-column justify-content-between p-4 p-xl-5"
                style={{
                  background:
                    'linear-gradient(155deg, rgba(9, 23, 71, 0.84) 0%, rgba(13, 44, 142, 0.68) 55%, rgba(23, 70, 162, 0.52) 100%)',
                  borderRight: '1px solid rgba(125, 178, 255, 0.22)',
                }}
              >
                <div>
                  <span
                    className="d-inline-flex align-items-center gap-2 rounded-pill px-3 py-1 mb-4"
                    style={{
                      background: 'rgba(59, 130, 246, 0.18)',
                      border: '1px solid rgba(125, 178, 255, 0.42)',
                      color: '#E6F0FF',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                    }}
                  >
                    <span
                      className="rounded-circle"
                      style={{
                        width: 7,
                        height: 7,
                        background: '#21D98B',
                        boxShadow: '0 0 10px #21D98B',
                      }}
                    />
                    CITIZEN ONBOARDING
                  </span>

                  <h1
                    className="fw-bold mb-3"
                    style={{
                      fontSize: 'clamp(1.7rem, 2.4vw, 2.25rem)',
                      lineHeight: 1.15,
                      color: '#E6F0FF',
                    }}
                  >
                    Join the{' '}
                    <span
                      style={{
                        background: 'linear-gradient(90deg, #E6F0FF 0%, #7DB2FF 55%, #3B82F6 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Civiora
                    </span>{' '}
                    Civic Network
                  </h1>

                  <p className="mb-4" style={{ color: '#A9C5F5', fontSize: '0.94rem', lineHeight: 1.6 }}>
                    Report urban hazards with Vision AI verification, follow real-time dispatch progress, and strengthen local city resilience.
                  </p>
                </div>

                <div
                  className="p-3 small"
                  style={{
                    borderRadius: 16,
                    background: 'rgba(9, 23, 71, 0.72)',
                    border: '1px solid rgba(125, 178, 255, 0.3)',
                  }}
                >
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <span className="fw-semibold" style={{ color: '#E6F0FF' }}>
                      <i className="bi bi-shield-check text-info me-2" aria-hidden="true" />
                      Role Governance Policy
                    </span>
                    <span className="badge rounded-pill bg-success bg-opacity-25 text-success">
                      Citizen Default
                    </span>
                  </div>
                  <p className="mb-0" style={{ color: '#A9C5F5', fontSize: '0.78rem', lineHeight: 1.55 }}>
                    Self-registration creates verified Citizen accounts. Municipal staff, emergency dispatchers, and administrators require an administrator-issued invitation.
                  </p>
                </div>
              </div>

              {/* Right Registration Form Panel */}
              <div className="col-12 col-lg-7 p-4 p-md-5" style={{ background: 'rgba(9, 23, 71, 0.88)' }}>
                <AnimatedContent distance={18} duration={0.48} trigger="mount">
                  <div className="mb-4">
                    <h2 className="fw-bold mb-1" style={{ color: '#E6F0FF', fontSize: '1.75rem' }}>
                      Create Account
                    </h2>
                    <p className="mb-0" style={{ color: '#A9C5F5', fontSize: '0.9rem' }}>
                      Register your Citizen identity for municipality telemetry &amp; reporting
                    </p>
                  </div>

                  {error && (
                    <div
                      className="alert alert-danger py-2 px-3 small d-flex align-items-center gap-2 mb-3"
                      role="alert"
                      aria-live="polite"
                      style={{
                        background: 'rgba(255, 83, 107, 0.14)',
                        borderColor: 'rgba(255, 83, 107, 0.4)',
                        color: '#FF8A9A',
                        borderRadius: 12,
                      }}
                    >
                      <i className="bi bi-exclamation-octagon-fill flex-shrink-0" aria-hidden="true" />
                      <span>{error}</span>
                    </div>
                  )}

                  {success && (
                    <div
                      className="alert alert-success py-2 px-3 small d-flex align-items-center gap-2 mb-3"
                      role="status"
                      style={{
                        background: 'rgba(33, 217, 139, 0.14)',
                        borderColor: 'rgba(33, 217, 139, 0.4)',
                        color: '#21D98B',
                        borderRadius: 12,
                      }}
                    >
                      <i className="bi bi-check-circle-fill flex-shrink-0" aria-hidden="true" />
                      <span>{success}</span>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
                    <div>
                      <label htmlFor="register-org-select" className="form-label small fw-semibold text-light mb-1">
                        Municipality Tenant
                      </label>
                      {organizations.length > 0 ? (
                        <div className="row g-2">
                          <div className="col-12 col-sm-7">
                            <select
                              id="register-org-select"
                              className="form-select bg-dark text-light border-secondary border-opacity-25"
                              value={organizations.some((o) => o.slug === orgSlug) ? orgSlug : '__custom__'}
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') setOrgSlug(e.target.value);
                              }}
                            >
                              {organizations.map((org) => (
                                <option key={org.id} value={org.slug}>
                                  {org.name} ({org.slug})
                                </option>
                              ))}
                              <option value="__custom__">Custom Tenant Slug...</option>
                            </select>
                          </div>
                          <div className="col-12 col-sm-5">
                            <input
                              type="text"
                              required
                              aria-label="Municipality tenant slug"
                              className="form-control bg-dark text-light border-secondary border-opacity-25"
                              placeholder="metropolis"
                              value={orgSlug}
                              onChange={(e) => setOrgSlug(e.target.value)}
                            />
                          </div>
                        </div>
                      ) : (
                        <GlassInput
                          label="City / Organization Slug"
                          type="text"
                          required
                          icon="buildings"
                          placeholder="metropolis"
                          value={orgSlug}
                          onChange={(e) => setOrgSlug(e.target.value)}
                        />
                      )}
                    </div>

                    <div className="row g-2">
                      <div className="col-12 col-sm-6">
                        <GlassInput
                          id="register-first-name"
                          label="First Name"
                          type="text"
                          required
                          autoComplete="given-name"
                          placeholder="Priya"
                          value={firstName}
                          error={firstNameError || undefined}
                          onChange={(e) => {
                            setFirstName(e.target.value);
                            if (error) setError(null);
                          }}
                          onBlur={() => setTouched((prev) => ({ ...prev, firstName: true }))}
                        />
                      </div>
                      <div className="col-12 col-sm-6">
                        <GlassInput
                          id="register-last-name"
                          label="Last Name"
                          type="text"
                          required
                          autoComplete="family-name"
                          placeholder="Sharma"
                          value={lastName}
                          error={lastNameError || undefined}
                          onChange={(e) => {
                            setLastName(e.target.value);
                            if (error) setError(null);
                          }}
                          onBlur={() => setTouched((prev) => ({ ...prev, lastName: true }))}
                        />
                      </div>
                    </div>

                    <div className="row g-2">
                      <div className="col-12 col-sm-6">
                        <GlassInput
                          id="register-email"
                          label="Email Address"
                          type="email"
                          required
                          autoComplete="email"
                          icon="envelope"
                          placeholder="priya@example.com"
                          value={email}
                          error={emailError || undefined}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (error) setError(null);
                          }}
                          onBlur={() => {
                            setTouched((prev) => ({ ...prev, email: true }));
                            if (email) setEmail((v) => normalizeEmailInput(v));
                          }}
                        />
                      </div>
                      <div className="col-12 col-sm-6">
                        <GlassInput
                          id="register-phone"
                          label="Phone Number (Optional)"
                          type="tel"
                          autoComplete="tel"
                          icon="telephone"
                          placeholder="+91 98765 43210"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                        />
                      </div>
                    </div>

                    <div>
                      <GlassInput
                        id="register-password"
                        label="Password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        icon="key"
                        placeholder="Min 8 chars, A-Z, a-z, 0-9, !@#$"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError(null);
                        }}
                        rightElement={
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-1 text-decoration-none d-inline-flex align-items-center"
                            style={{ color: '#A0ADC3' }}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            aria-pressed={showPassword}
                            onClick={() => setShowPassword((v) => !v)}
                          >
                            <i className={`bi bi-${showPassword ? 'eye-slash' : 'eye'}`} aria-hidden="true" />
                          </button>
                        }
                      />
                      <div className="d-flex flex-wrap gap-1 mt-2">
                        {passwordChecks.map((rule) => (
                          <span
                            key={rule.label}
                            className="badge rounded-pill"
                            style={{
                              background: rule.ok
                                ? 'rgba(33, 217, 139, 0.16)'
                                : 'rgba(111, 125, 150, 0.16)',
                              color: rule.ok ? '#21D98B' : '#A0ADC3',
                              fontSize: '0.68rem',
                            }}
                          >
                            {rule.ok ? '✓ ' : ''}
                            {rule.label}
                          </span>
                        ))}
                      </div>
                    </div>

                    <GlassInput
                      id="register-confirm-password"
                      label="Confirm Password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      icon="shield-lock"
                      placeholder="Re-enter your password"
                      value={confirmPassword}
                      error={confirmError || undefined}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
                      rightElement={
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-1 text-decoration-none d-inline-flex align-items-center"
                          style={{ color: '#A0ADC3' }}
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                          aria-pressed={showConfirmPassword}
                          onClick={() => setShowConfirmPassword((v) => !v)}
                        >
                          <i
                            className={`bi bi-${showConfirmPassword ? 'eye-slash' : 'eye'}`}
                            aria-hidden="true"
                          />
                        </button>
                      }
                    />

                    <label className="d-flex align-items-start gap-2 user-select-none small" style={{ cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        className="form-check-input mt-1 flex-shrink-0"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        style={{
                          borderColor: 'rgba(125, 178, 255, 0.55)',
                          backgroundColor: acceptedTerms ? '#3B82F6' : 'rgba(9, 23, 71, 0.85)',
                        }}
                      />
                      <span style={{ color: '#A9C5F5', fontSize: '0.8rem', lineHeight: 1.45 }}>
                        I confirm my registration details are accurate and acknowledge Civiora&apos;s civic reporting guidelines and privacy notice.
                      </span>
                    </label>

                    <GlassButton
                      variant="primary"
                      size="md"
                      type="submit"
                      loading={loading}
                      aria-busy={loading}
                      glow
                      className="w-100 mt-1"
                    >
                      {loading ? 'Creating Account...' : `Create ${ROLE_LABELS[selectedRole]} Account`}
                    </GlassButton>
                  </form>

                  <div className="text-center mt-4 small" style={{ color: '#A9C5F5' }}>
                    Already have an account?{' '}
                    <Link
                      to={`/login?org=${encodeURIComponent(orgSlug.trim() || 'metropolis')}`}
                      className="fw-semibold text-decoration-none"
                      style={{ color: '#7DB2FF' }}
                    >
                      Sign In
                    </Link>
                  </div>
                </AnimatedContent>
              </div>
            </GlassSurface>
          </FadeContent>
        </div>
      </div>
    </div>
  );
};
