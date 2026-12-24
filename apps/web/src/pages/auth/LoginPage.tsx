// ============================================================
// Civiora Login Page — Production Split-Screen Authentication
// ============================================================

import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROLE_LABELS, normalizeRole, type Role } from '@civicpulse/shared';
import { api, API_BASE_URL } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import { getDashboardPathForRole } from '../../config/navigation/navigationResolver';
import { GlassSurface, GlassInput, GlassButton } from '../../design-system/components';
import { RoleSelectorGrid } from '../../components/auth/RoleSelectorGrid';
import { useRoleAvailability } from '../../components/auth/useRoleAvailability';
import { AnimatedContent, FadeContent } from '../../components/reactbits';
import {
  mapAuthError,
  normalizeEmailInput,
  sanitizeInternalRedirect,
  validateEmail,
  validateLoginPassword,
} from '../../utils/authValidation';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useAuthStore((s) => s.login);

  const initialRoleParam = searchParams.get('role');
  const parsedInitialRole = initialRoleParam ? normalizeRole(initialRoleParam) : null;

  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [orgSlug, setOrgSlug] = useState(searchParams.get('org') || 'metropolis');
  const [selectedRole, setSelectedRole] = useState<Role | 'auto'>(parsedInitialRole || 'auto');
  const [showPassword, setShowPassword] = useState(false);
  const [showWorkspacePanel, setShowWorkspacePanel] = useState(Boolean(parsedInitialRole));

  const [touched, setTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<'checking' | 'online' | 'waking'>('checking');

  const { roles, organizations, loading: loadingCounts, refresh: refreshCounts } =
    useRoleAvailability(orgSlug);

  useEffect(() => {
    let active = true;
    const base = API_BASE_URL.replace(/\/api\/v1$/, '');
    fetch(`${base}/api/v1/health`)
      .then((r) => (active ? setServerStatus(r.ok ? 'online' : 'waking') : undefined))
      .catch(() => (active ? setServerStatus('waking') : undefined));
    return () => {
      active = false;
    };
  }, []);

  const emailError =
    touched.email || submittedAttempt ? validateEmail(email) : null;
  const passwordError =
    touched.password || submittedAttempt ? validateLoginPassword(password) : null;

  const selectedQuota =
    selectedRole === 'auto'
      ? null
      : roles.find((r) => r.role === selectedRole) || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedAttempt(true);
    setTouched({ email: true, password: true });

    const normalizedEmail = normalizeEmailInput(email);
    const emailValidation = validateEmail(normalizedEmail);
    const passwordValidation = validateLoginPassword(password);

    if (emailValidation || passwordValidation) {
      setError(emailValidation || passwordValidation);
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const res = await api.post('/auth/login', {
        email: normalizedEmail,
        password,
        organizationSlug: orgSlug.trim() || 'metropolis',
        ...(selectedRole !== 'auto' ? { role: selectedRole } : {}),
      });

      const data = res.data?.data;
      if (data?.mfaRequired || data?.requiresMfa) {
        navigate(`/mfa?token=${encodeURIComponent(data.mfaToken)}`);
        return;
      }

      const accessToken = data.tokens?.accessToken || data.accessToken;
      const refreshToken = data.tokens?.refreshToken || data.refreshToken;
      login(data.user, accessToken, refreshToken, rememberMe);

      const safeRedirect = sanitizeInternalRedirect(searchParams.get('redirect'), '');
      const hasLocation = Boolean(localStorage.getItem('cp_selected_location'));
      const roleDashboard = getDashboardPathForRole(data.user?.role);

      if (safeRedirect && safeRedirect !== '/dashboard') {
        navigate(safeRedirect, { replace: true });
      } else if (!hasLocation) {
        navigate(`/setup-location?redirect=${encodeURIComponent(roleDashboard)}`, { replace: true });
      } else {
        navigate(roleDashboard, { replace: true });
      }
    } catch (err: any) {
      if (!err?.response) {
        setServerStatus('waking');
      }
      setError(mapAuthError(err, 'Invalid email or password.'));
      setLoading(false);
    }
  };

  const registerHref = `/register?org=${encodeURIComponent(orgSlug.trim() || 'metropolis')}`;

  return (
    <div className="container py-3 py-lg-4">
      <div className="row justify-content-center">
        <div className="col-12" style={{ maxWidth: 1060 }}>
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
              {/* Left Atmospheric Showcase Column — keeps rotating Earth visible behind glass */}
              <div
                className="col-12 col-lg-5 d-flex flex-column justify-content-between p-4 p-xl-5 position-relative"
                style={{
                  background:
                    'linear-gradient(155deg, rgba(9, 23, 71, 0.84) 0%, rgba(13, 44, 142, 0.68) 55%, rgba(23, 70, 162, 0.52) 100%)',
                  borderRight: '1px solid rgba(125, 178, 255, 0.22)',
                }}
              >
                <div>
                  <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
                    <span
                      className="d-inline-flex align-items-center gap-2 rounded-pill px-3 py-1"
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
                          background: '#7DB2FF',
                          boxShadow: '0 0 10px #3B82F6',
                        }}
                      />
                      CIVIORA AI OS
                    </span>

                    <span
                      className="badge rounded-pill fw-semibold"
                      style={{
                        background:
                          serverStatus === 'online'
                            ? 'rgba(33, 217, 139, 0.14)'
                            : 'rgba(255, 181, 71, 0.16)',
                        color: serverStatus === 'online' ? '#21D98B' : '#FFB547',
                        border: `1px solid ${
                          serverStatus === 'online'
                            ? 'rgba(33, 217, 139, 0.32)'
                            : 'rgba(255, 181, 71, 0.32)'
                        }`,
                        fontSize: '0.7rem',
                      }}
                    >
                      Gateway:{' '}
                      {serverStatus === 'online'
                        ? 'Online'
                        : serverStatus === 'waking'
                          ? 'Waking Up'
                          : 'Checking'}
                    </span>
                  </div>

                  <h1
                    className="fw-bold mb-3"
                    style={{
                      fontSize: 'clamp(1.75rem, 2.5vw, 2.35rem)',
                      lineHeight: 1.15,
                      color: '#E6F0FF',
                      letterSpacing: '-0.02em',
                    }}
                  >
                    Welcome Back to{' '}
                    <span
                      style={{
                        background: 'linear-gradient(90deg, #E6F0FF 0%, #7DB2FF 55%, #3B82F6 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Civiora
                    </span>
                  </h1>

                  <p className="mb-4" style={{ color: '#A9C5F5', fontSize: '0.96rem', lineHeight: 1.6 }}>
                    Sign in to access your intelligent civic operations workspace. One platform. Connected communities. Smarter cities.
                  </p>

                  <div
                    className="mb-4"
                    style={{
                      width: 68,
                      height: 3,
                      borderRadius: 99,
                      background: 'linear-gradient(90deg, #3B82F6, #7DB2FF)',
                    }}
                  />
                </div>

                <div className="d-flex flex-column gap-3 mt-2">
                  <div className="d-flex align-items-start gap-3">
                    <div
                      className="rounded-3 d-flex align-items-center justify-content-center flex-shrink-0"
                      style={{
                        width: 36,
                        height: 36,
                        background: 'rgba(59, 130, 246, 0.22)',
                        border: '1px solid rgba(125, 178, 255, 0.42)',
                        color: '#7DB2FF',
                      }}
                    >
                      <i className="bi bi-cpu" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="fw-semibold small" style={{ color: '#E6F0FF' }}>
                        Automatic Role Routing
                      </div>
                      <div style={{ color: '#A9C5F5', fontSize: '0.78rem' }}>
                        Identifies your verified municipal privileges and workspace automatically.
                      </div>
                    </div>
                  </div>

                  <div className="d-flex align-items-start gap-3">
                    <div
                      className="rounded-3 d-flex align-items-center justify-content-center flex-shrink-0"
                      style={{
                        width: 36,
                        height: 36,
                        background: 'rgba(23, 70, 162, 0.34)',
                        border: '1px solid rgba(125, 178, 255, 0.42)',
                        color: '#E6F0FF',
                      }}
                    >
                      <i className="bi bi-shield-lock" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="fw-semibold small" style={{ color: '#E6F0FF' }}>
                        Zero-Trust Session Protection
                      </div>
                      <div style={{ color: '#A9C5F5', fontSize: '0.78rem' }}>
                        Argon2id credentials, rotating refresh families, and audited access tokens.
                      </div>
                    </div>
                  </div>

                  <div
                    className="rounded-3 px-3 py-2 mt-1 d-flex align-items-center justify-content-between"
                    style={{
                      background: 'rgba(9, 23, 71, 0.65)',
                      border: '1px solid rgba(125, 178, 255, 0.28)',
                    }}
                  >
                    <span style={{ color: '#A9C5F5', fontSize: '0.76rem' }}>Active Tenant</span>
                    <span className="fw-semibold small text-info">{orgSlug || 'metropolis'}</span>
                  </div>
                </div>
              </div>

              {/* Right Authentication Form Card */}
              <div className="col-12 col-lg-7 p-4 p-md-5" style={{ background: 'rgba(9, 23, 71, 0.88)' }}>
                <AnimatedContent distance={18} duration={0.48} trigger="mount">
                  <div className="mb-4">
                    <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                      <h2 className="fw-bold mb-0" style={{ color: '#E6F0FF', fontSize: '1.85rem' }}>
                        Welcome
                      </h2>
                      <span
                        className="badge rounded-pill"
                        style={{
                          background: 'rgba(23, 70, 162, 0.4)',
                          color: '#7DB2FF',
                          border: '1px solid rgba(125, 178, 255, 0.4)',
                          fontSize: '0.72rem',
                        }}
                      >
                        {selectedRole === 'auto' ? 'Auto Role' : ROLE_LABELS[selectedRole]}
                      </span>
                    </div>
                    <p className="mb-0" style={{ color: '#A9C5F5', fontSize: '0.92rem' }}>
                      Sign in with Email to enter your Civiora console
                    </p>
                  </div>

                  {error && (
                    <div
                      className="alert alert-danger py-2 px-3 small mb-3 d-flex align-items-center gap-2"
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

                  <form onSubmit={handleSubmit} className="d-flex flex-column gap-3" noValidate>
                    <GlassInput
                      id="login-email"
                      label="Email Address"
                      type="email"
                      required
                      autoComplete="email"
                      icon="envelope"
                      placeholder="name@municipality.gov"
                      value={email}
                      error={emailError || undefined}
                      aria-invalid={Boolean(emailError)}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError(null);
                      }}
                      onBlur={() => {
                        setTouched((prev) => ({ ...prev, email: true }));
                        if (email) setEmail((v) => normalizeEmailInput(v));
                      }}
                    />

                    <GlassInput
                      id="login-password"
                      label="Password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      icon="lock"
                      placeholder="Enter your password"
                      value={password}
                      error={passwordError || undefined}
                      aria-invalid={Boolean(passwordError)}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                      rightElement={
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-1 text-decoration-none d-inline-flex align-items-center"
                          style={{ color: '#A0ADC3' }}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword((prev) => !prev)}
                        >
                          <i
                            className={`bi bi-${showPassword ? 'eye-slash' : 'eye'}`}
                            aria-hidden="true"
                          />
                        </button>
                      }
                    />

                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-1">
                      <label className="d-inline-flex align-items-center gap-2 user-select-none" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          style={{
                            borderColor: 'rgba(125, 178, 255, 0.55)',
                            backgroundColor: rememberMe ? '#3B82F6' : 'rgba(9, 23, 71, 0.85)',
                          }}
                        />
                        <span className="small" style={{ color: '#A9C5F5' }}>
                          Remember me
                        </span>
                      </label>

                      <Link
                        to="/forgot-password"
                        className="small fw-medium text-decoration-none"
                        style={{ color: '#7DB2FF' }}
                      >
                        Forgot password?
                      </Link>
                    </div>

                    <GlassButton
                      type="submit"
                      variant="primary"
                      size="md"
                      loading={loading}
                      aria-busy={loading}
                      glow
                      className="w-100 mt-1"
                    >
                      {loading
                        ? 'Signing In...'
                        : selectedRole === 'auto'
                          ? 'Sign In'
                          : `Sign In as ${ROLE_LABELS[selectedRole]}`}
                    </GlassButton>
                  </form>

                  {/* Optional Secondary Workspace & Role Seat Drawer */}
                  <div className="mt-4 pt-3" style={{ borderTop: '1px solid rgba(111, 125, 150, 0.22)' }}>
                    <div className="d-flex align-items-center justify-content-between">
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none d-inline-flex align-items-center gap-2"
                        style={{ color: '#A0ADC3' }}
                        aria-expanded={showWorkspacePanel}
                        onClick={() => setShowWorkspacePanel((v) => !v)}
                      >
                        <i
                          className={`bi bi-${showWorkspacePanel ? 'chevron-up' : 'sliders'}`}
                          aria-hidden="true"
                        />
                        <span>Workspace tenant &amp; role seats</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void refreshCounts(orgSlug)}
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        style={{ color: '#18D5F5', fontSize: '0.76rem' }}
                      >
                        <i className="bi bi-arrow-clockwise me-1" aria-hidden="true" />
                        Refresh seats
                      </button>
                    </div>

                    {showWorkspacePanel && (
                      <div
                        className="mt-3 p-3 rounded-3 d-flex flex-column gap-3"
                        style={{
                          background: 'rgba(9, 15, 30, 0.72)',
                          border: '1px solid rgba(111, 125, 150, 0.26)',
                        }}
                      >
                        <div>
                          <label htmlFor="tenant-select" className="form-label small fw-semibold text-light mb-1">
                            Municipality Tenant
                          </label>
                          {organizations.length > 0 ? (
                            <div className="row g-2">
                              <div className="col-12 col-sm-7">
                                <select
                                  id="tenant-select"
                                  className="form-select form-select-sm bg-dark text-light border-secondary border-opacity-25"
                                  value={
                                    organizations.some((o) => o.slug === orgSlug)
                                      ? orgSlug
                                      : '__custom__'
                                  }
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
                                  aria-label="Custom municipality tenant slug"
                                  className="form-control form-control-sm bg-dark text-light border-secondary border-opacity-25"
                                  placeholder="metropolis"
                                  value={orgSlug}
                                  onChange={(e) => setOrgSlug(e.target.value)}
                                />
                              </div>
                            </div>
                          ) : (
                            <input
                              id="tenant-select"
                              type="text"
                              className="form-control form-control-sm bg-dark text-light border-secondary border-opacity-25"
                              placeholder="metropolis"
                              value={orgSlug}
                              onChange={(e) => setOrgSlug(e.target.value)}
                            />
                          )}
                        </div>

                        <RoleSelectorGrid
                          selectedRole={selectedRole}
                          onSelectRole={setSelectedRole}
                          roles={roles}
                          loading={loadingCounts}
                          allowAuto
                        />

                        {selectedQuota && (
                          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 small">
                            <span style={{ color: '#A9C5F5' }}>
                              Role Filter: <strong className="text-info">{ROLE_LABELS[selectedQuota.role]}</strong>
                            </span>
                            <span className="fw-semibold">
                              {selectedQuota.unlimited ? (
                                <span style={{ color: '#21D98B' }}>
                                  Unlimited ({selectedQuota.used} active)
                                </span>
                              ) : (
                                <span style={{ color: selectedQuota.remaining === 0 ? '#FF536B' : '#7DB2FF' }}>
                                  {selectedQuota.remaining} / {selectedQuota.limit} remaining ({selectedQuota.used} used)
                                </span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="text-center mt-4 small" style={{ color: '#A9C5F5' }}>
                    Don&apos;t have an account?{' '}
                    <Link
                      to={registerHref}
                      className="fw-semibold text-decoration-none"
                      style={{ color: '#7DB2FF' }}
                    >
                      Register Now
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
