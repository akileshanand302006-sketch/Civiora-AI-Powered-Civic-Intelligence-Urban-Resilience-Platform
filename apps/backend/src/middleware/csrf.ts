// ============================================================
// Civiora — Double-Submit CSRF Protection for Cookie Auth
// Enforces matching CSRF cookie + X-CSRF-Token header for browser
// cookie-authenticated state-changing requests.
// ============================================================

import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, extractCookieValue } from './authenticate.js';
import { ForbiddenError } from '../utils/errors.js';
import { env } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'civiora_csrf_token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const CSRF_EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/mfa/verify',
  '/api/v1/notifications/webhooks/resend',
  '/api/notifications/webhooks/resend',
  '/api/inngest',
  '/api/v1/inngest',
]);

export function issueCsrfCookie(res: Response): string {
  const token = crypto.randomBytes(24).toString('base64url');
  const isProd = env.NODE_ENV === 'production';
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // readable by SPA double-submit header
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return token;
}

export function clearCsrfCookie(res: Response): void {
  const isProd = env.NODE_ENV === 'production';
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
  });
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return next();
  }
  if (CSRF_EXEMPT_PATHS.has(req.path) || CSRF_EXEMPT_PATHS.has(req.originalUrl.split('?')[0]!)) {
    return next();
  }

  // Only enforce CSRF cookie verification when request relies on auth cookies rather than explicit Bearer header
  const hasAuthCookie = Boolean(
    extractCookieValue(req, ACCESS_COOKIE_NAME) || extractCookieValue(req, REFRESH_COOKIE_NAME),
  );
  const hasBearerHeader = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (!hasAuthCookie || hasBearerHeader) {
    return next();
  }

  const cookieToken = extractCookieValue(req, CSRF_COOKIE_NAME);
  const headerToken = String(req.headers['x-csrf-token'] || '');

  if (!cookieToken || !headerToken) {
    return next(new ForbiddenError('Missing CSRF validation token for cookie-authenticated request'));
  }

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return next(new ForbiddenError('Invalid CSRF token'));
  }

  next();
}
