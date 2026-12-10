const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailInput(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Email address is required.';
  if (trimmed.length > 254) return 'Email address must not exceed 254 characters.';
  if (!EMAIL_REGEX.test(trimmed)) return 'Enter a valid email address.';
  return null;
}

export function validateLoginPassword(raw: string): string | null {
  // Never trim or silently mutate passwords
  if (!raw || raw.length === 0) return 'Password is required.';
  if (raw.length > 256) return 'Password exceeds maximum permitted length.';
  return null;
}

/**
 * Prevents open-redirect vulnerabilities by allowing only safe internal paths.
 */
export function sanitizeInternalRedirect(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return fallback;
  if (trimmed.includes('://')) return fallback;
  return trimmed;
}

export function mapAuthError(err: any, fallback = 'Invalid email or password.'): string {
  if (!err?.response) {
    return 'Unable to connect. Please check your connection and try again.';
  }
  const status = err.response.status;
  const code = err.response.data?.error?.code;
  const serverMsg = err.response.data?.error?.message;

  if (status === 429 || code === 'AUTH_RATE_LIMIT_EXCEEDED' || code === 'RATE_LIMIT_EXCEEDED') {
    return 'Too many authentication attempts. Please try again later.';
  }
  if (status === 503 || status === 502 || status === 504) {
    return 'Authentication service is temporarily unavailable.';
  }
  if (status === 423 || (typeof serverMsg === 'string' && /temporarily locked|temporarily unavailable/i.test(serverMsg))) {
    return 'Sign-in is temporarily unavailable. Please try again later or contact support.';
  }
  if (status === 401) {
    return 'Invalid email or password.';
  }
  if (status === 403 && typeof serverMsg === 'string' && /inactive|suspended/i.test(serverMsg)) {
    return 'Your account is currently inactive. Contact your administrator.';
  }
  const details = err.response.data?.error?.details;
  if (status === 400 && details && typeof details === 'object' && !Array.isArray(details)) {
    const parts = Object.entries(details)
      .filter(([, v]) => typeof v === 'string' || Array.isArray(v))
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
    if (parts.length > 0) {
      return parts.join(' • ');
    }
  }
  if (typeof serverMsg === 'string' && serverMsg.trim()) {
    return serverMsg;
  }
  return fallback;
}
