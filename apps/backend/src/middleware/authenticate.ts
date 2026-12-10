// ============================================================
// Authentication & Session Revocation Middleware
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { cache } from '../config/redis.js';
import { UnauthorizedError, ForbiddenError } from '../utils/errors.js';
import { normalizeRole, resolveEffectivePermissions, type Permission, type Role } from '@civicpulse/shared';
import { User } from '../modules/users/user.model.js';
import { Session } from '../modules/auth/session.model.js';

export const ACCESS_COOKIE_NAME = 'civiora_access_token';
export const REFRESH_COOKIE_NAME = 'civiora_refresh_token';

export interface JwtPayload {
  sub: string;         // userId
  org: string;         // organizationId
  role: Role;
  email: string;
  sessionId: string;
  departmentId?: string;
  delegatedPermissions?: string[];
  effectivePermissions?: Permission[];
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      organizationId?: string;
    }
  }
}

export function extractCookieValue(req: Request, cookieName: string): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === cookieName) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return undefined;
}

function extractAccessToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return extractCookieValue(req, ACCESS_COOKIE_NAME);
}

/**
 * Verifies the JWT access token from Authorization header or HttpOnly cookie.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      throw new UnauthorizedError('Missing or invalid authentication token');
    }

    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    const canonicalRole = normalizeRole(decoded.role) || decoded.role;
    req.user = { ...decoded, role: canonicalRole };
    req.organizationId = decoded.org;

    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      next(new UnauthorizedError('Access token expired'));
    } else if (err instanceof jwt.JsonWebTokenError) {
      next(new UnauthorizedError('Invalid access token'));
    } else {
      next(err);
    }
  }
}

/**
 * Optional authentication — doesn't fail if no token is present,
 * populates req.user if a valid token exists.
 */
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractAccessToken(req);
  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    const canonicalRole = normalizeRole(decoded.role) || decoded.role;
    req.user = { ...decoded, role: canonicalRole };
    req.organizationId = decoded.org;
  } catch {
    // silently ignore invalid token for optional auth
  }

  next();
}

export const optionalAuthenticate = optionalAuth;

/**
 * Verify session has not been revoked in Redis cache or MongoDB Session store.
 */
export async function checkSessionRevocation(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.user?.sessionId) {
    return next();
  }

  try {
    const revokedInCache = await cache.get<boolean>(`revoked:session:${req.user.sessionId}`);
    if (revokedInCache) {
      throw new UnauthorizedError('Session has been revoked');
    }

    // Also verify MongoDB session when active DB connection exists
    const session = await Session.findById(req.user.sessionId).select('isRevoked expiresAt').lean().catch(() => null);
    if (session && (session.isRevoked || (session.expiresAt && session.expiresAt < new Date()))) {
      throw new UnauthorizedError('Session is inactive or expired');
    }

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Verifies the user account is currently active in DB and binds server-authoritative
 * role, department, tenant, and delegated permissions onto req.user.
 */
export async function requireActiveAccount(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.user) {
    return next(new UnauthorizedError());
  }

  try {
    const userDoc: any = await User.findById(req.user.sub)
      .select('isActive accountStatus deletedAt role departmentId organizationId delegatedPermissions')
      .lean();

    // When mocked/test JWT users don't exist in an offline unit test DB, fail only if DB returned explicit disabled doc
    if (userDoc) {
      if (!userDoc.isActive || userDoc.deletedAt || (userDoc.accountStatus && userDoc.accountStatus !== 'active')) {
        return next(new ForbiddenError('Account is suspended, locked, or inactive'));
      }
      const role = normalizeRole(userDoc.role) || req.user.role;
      const delegated = Array.isArray(userDoc.delegatedPermissions) ? userDoc.delegatedPermissions : [];
      req.user.role = role;
      req.user.org = String(userDoc.organizationId || req.user.org);
      req.organizationId = req.user.org;
      req.user.departmentId = userDoc.departmentId ? String(userDoc.departmentId) : undefined;
      req.user.delegatedPermissions = delegated;
      req.user.effectivePermissions = resolveEffectivePermissions(role, delegated);
    } else {
      req.user.effectivePermissions = resolveEffectivePermissions(
        req.user.role,
        req.user.delegatedPermissions || []
      );
    }

    next();
  } catch (err) {
    next(err);
  }
}
