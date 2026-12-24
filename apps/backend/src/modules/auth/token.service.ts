// ============================================================
// Token Service
// Strict JWT Generation & Verification (alg allowlist, iss, aud, jti)
// + Key Rotation & Refresh Token Family Hashing
// ============================================================

import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../../config/env.js';
import type { JwtPayload } from '../../middleware/authenticate.js';
import type { IUser } from '../users/user.model.js';

export const JWT_ISSUER = 'civicpulse';
export const JWT_API_AUDIENCE = 'civicpulse-api';
export const JWT_MFA_AUDIENCE = 'civicpulse-mfa';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Generate an access token (JWT) containing user identity claims + unique jti.
 */
export function generateAccessToken(
  user: IUser,
  sessionId: string,
): string {
  const payload = {
    sub: user._id.toString(),
    org: user.organizationId.toString(),
    role: user.role as JwtPayload['role'],
    email: user.email,
    sessionId,
  };

  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_EXPIRY as any,
    issuer: JWT_ISSUER,
    audience: JWT_API_AUDIENCE,
    jwtid: crypto.randomUUID(),
  });
}

/**
 * Strict JWT verification enforcing:
 * - HS256 algorithm allowlist (blocks 'none' or asymmetric confusion)
 * - Exact issuer and audience
 * - Expiration & nbf checks
 * - Non-empty sub & jti claims
 * - Zero-downtime rotation support via JWT_ACCESS_PREVIOUS_SECRET
 */
export function verifyAccessTokenStrict(token: string): JwtPayload {
  const secrets = [env.JWT_ACCESS_SECRET, env.JWT_ACCESS_PREVIOUS_SECRET]
    .map((s) => s.trim())
    .filter(Boolean);

  let lastErr: unknown;
  for (const secret of secrets) {
    try {
      const decoded = jwt.verify(token, secret, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_API_AUDIENCE,
        clockTolerance: 5,
      }) as JwtPayload & { jti?: string };

      if (!decoded?.sub || !decoded?.jti || !decoded?.sessionId) {
        throw new jwt.JsonWebTokenError('Missing required token identity claims (sub/jti/sessionId)');
      }
      return decoded;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw err;
      }
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new jwt.JsonWebTokenError('Invalid access token');
}

/**
 * Generate an opaque refresh token (random bytes, not JWT).
 * Store a hash — never store the raw token.
 */
export function generateRefreshToken(): {
  token: string;
  hash: string;
} {
  const token = crypto.randomBytes(48).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, hash };
}

/**
 * Verify a refresh token against a stored hash.
 */
export function verifyRefreshToken(token: string, storedHash: string): boolean {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const hashBuf = Buffer.from(hash);
  const storedBuf = Buffer.from(storedHash);
  if (hashBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(hashBuf, storedBuf);
}

/**
 * Generate a token family ID for refresh token rotation tracking.
 */
export function generateTokenFamily(): string {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Generate a short-lived MFA token (used between login and MFA verification).
 */
export function generateMfaToken(userId: string, sessionId: string): string {
  return jwt.sign(
    { sub: userId, sessionId, purpose: 'mfa' },
    env.JWT_MFA_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_MFA_EXPIRY as any,
      issuer: JWT_ISSUER,
      audience: JWT_MFA_AUDIENCE,
      jwtid: crypto.randomUUID(),
    },
  );
}

/**
 * Verify an MFA token strictly.
 */
export function verifyMfaToken(token: string): { sub: string; sessionId: string } {
  const payload = jwt.verify(token, env.JWT_MFA_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_MFA_AUDIENCE,
  }) as {
    sub: string;
    sessionId: string;
    purpose: string;
  };

  if (payload.purpose !== 'mfa' || !payload.sub || !payload.sessionId) {
    throw new Error('Invalid MFA token purpose or claims');
  }

  return { sub: payload.sub, sessionId: payload.sessionId };
}

/**
 * Generate a random token for email verification / password reset.
 */
export function generateRandomToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Hash a token for secure storage (email verification, password reset).
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Calculate expiry duration in seconds from a string like "15m", "7d" */
export function parseExpiryToSeconds(expiry: string): number {
  const match = expiry.match(/^(\d+)([smhd])$/);
  if (!match) return 900; // default 15 min

  const value = parseInt(match[1]!, 10);
  const unit = match[2]!;

  switch (unit) {
    case 's': return value;
    case 'm': return value * 60;
    case 'h': return value * 3600;
    case 'd': return value * 86400;
    default: return 900;
  }
}
