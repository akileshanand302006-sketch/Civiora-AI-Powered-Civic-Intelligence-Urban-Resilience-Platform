// ============================================================
// Auth Controller
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import * as authService from './auth.service.js';
import { env } from '../../config/env.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  extractCookieValue,
} from '../../middleware/authenticate.js';
import { clearCsrfCookie, issueCsrfCookie } from '../../middleware/csrf.js';
import { parseExpiryToSeconds } from './token.service.js';
import { UnauthorizedError } from '../../utils/errors.js';

function setAuthCookies(res: Response, accessToken?: string, refreshToken?: string): void {
  const isProd = env.NODE_ENV === 'production';
  const sameSite: 'none' | 'lax' = isProd ? 'none' : 'lax';
  if (accessToken) {
    res.cookie(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite,
      maxAge: parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY) * 1000,
      path: '/',
    });
  }
  if (refreshToken) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite,
      maxAge: parseExpiryToSeconds(env.JWT_REFRESH_EXPIRY) * 1000,
      path: '/',
    });
  }
  issueCsrfCookie(res);
}

function clearAuthCookies(res: Response): void {
  const isProd = env.NODE_ENV === 'production';
  const sameSite: 'none' | 'lax' = isProd ? 'none' : 'lax';
  res.clearCookie(ACCESS_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite, path: '/' });
  res.clearCookie(REFRESH_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite, path: '/' });
  clearCsrfCookie(res);
}

export async function getCsrfToken(_req: Request, res: Response): Promise<void> {
  const csrfToken = issueCsrfCookie(res);
  res.json({ success: true, data: { csrfToken } });
}

export async function roleAvailability(req: Request, res: Response, next: NextFunction) {
  try {
    const slug = typeof req.query.organizationSlug === 'string' ? req.query.organizationSlug : undefined;
    const data = await authService.getRoleAvailability(slug);
    res.json({
      success: true,
      data,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await authService.register(req.body);
    const sessionResult = await authService.issueSessionForUser(user, {
      userAgent: req.headers['user-agent'] || '',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      requestId: req.requestId,
    });

    setAuthCookies(res, sessionResult.accessToken, sessionResult.refreshToken);

    res.status(201).json({
      success: true,
      data: {
        user,
        accessToken: sessionResult.accessToken,
        refreshToken: sessionResult.refreshToken,
        tokens: {
          accessToken: sessionResult.accessToken,
          refreshToken: sessionResult.refreshToken,
          expiresIn: sessionResult.expiresIn,
        },
        expiresIn: sessionResult.expiresIn,
        message: 'Registration successful. Your account is ready.',
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.login(req.body, {
      userAgent: req.headers['user-agent'] || '',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      requestId: req.requestId,
    });

    if (result.mfaRequired) {
      res.json({
        success: true,
        data: {
          mfaRequired: true,
          requiresMfa: true,
          mfaToken: result.mfaToken,
        },
        requestId: req.requestId,
      });
      return;
    }

    setAuthCookies(res, result.accessToken, result.refreshToken);

    res.json({
      success: true,
      data: {
        mfaRequired: false,
        requiresMfa: false,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        tokens: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          expiresIn: result.expiresIn,
        },
        expiresIn: result.expiresIn,
        user: result.user,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyMfa(req: Request, res: Response, next: NextFunction) {
  try {
    const { mfaToken, code } = req.body;
    const result = await authService.verifyMfa(mfaToken, code, {
      userAgent: req.headers['user-agent'] || '',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      requestId: req.requestId,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresIn: result.expiresIn,
        user: result.user,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const refreshToken = req.body?.refreshToken || extractCookieValue(req, REFRESH_COOKIE_NAME);
    if (!refreshToken) {
      throw new UnauthorizedError('Refresh token required');
    }
    const result = await authService.refreshTokens(refreshToken, {
      userAgent: req.headers['user-agent'] || '',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      requestId: req.requestId,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresIn: result.expiresIn,
        user: result.user,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    const refreshToken = req.body?.refreshToken || extractCookieValue(req, REFRESH_COOKIE_NAME);
    await authService.logout(req.user?.sessionId, refreshToken, {
      userId: req.user?.sub,
      organizationId: req.user?.org,
      actorRole: req.user?.role,
      ip: req.ip,
      requestId: req.requestId,
    });
    clearAuthCookies(res);

    res.json({
      success: true,
      data: { message: 'Logged out successfully' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutAll(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.user) {
      await authService.logoutAll(req.user.sub, {
        organizationId: req.user.org,
        actorRole: req.user.role,
        ip: req.ip,
        requestId: req.requestId,
      });
    }
    clearAuthCookies(res);

    res.json({
      success: true,
      data: { message: 'All sessions revoked' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmail(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.verifyEmail(req.body.token);

    res.json({
      success: true,
      data: { message: 'Email verified successfully' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.requestPasswordReset(
      req.body.email,
      req.body.organizationSlug,
      { ip: req.ip || '0.0.0.0', requestId: req.requestId },
    );

    // Always return success to prevent email enumeration
    res.json({
      success: true,
      data: { message: 'If an account exists, a password reset link has been sent.' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.resetPassword(
      req.body.token,
      req.body.password,
      { ip: req.ip || '0.0.0.0', requestId: req.requestId },
    );

    res.json({
      success: true,
      data: { message: 'Password reset successful. Please log in with your new password.' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function setupMfa(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.setupMfa(req.user!.sub);

    res.json({
      success: true,
      data: result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmMfa(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.confirmMfa(req.user!.sub, req.body.code);

    res.json({
      success: true,
      data: { message: 'MFA enabled successfully' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function me(req: Request, res: Response, next: NextFunction) {
  try {
    const { User } = await import('../users/user.model.js');
    const { resolveEffectivePermissions } = await import('@civicpulse/shared');
    const userDoc = await User.findById(req.user!.sub);
    const serialized = userDoc ? (userDoc.toJSON() as Record<string, any>) : null;
    const effectivePermissions = serialized
      ? resolveEffectivePermissions(serialized.role, serialized.delegatedPermissions || [])
      : req.user?.effectivePermissions || [];

    res.json({
      success: true,
      data: {
        user: serialized ? { ...serialized, permissions: effectivePermissions } : null,
        effectivePermissions,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function listSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const sessions = await authService.listUserSessions(req.user!.sub);
    res.json({
      success: true,
      data: {
        sessions: sessions.map((s) => ({
          ...s,
          isCurrent: s.id === req.user!.sessionId,
        })),
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeSession(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.revokeUserSession(req.user!.sub, req.params.sessionId as string, {
      organizationId: req.user!.org,
      actorRole: req.user!.role,
      ip: req.ip || '0.0.0.0',
      requestId: req.requestId,
    });

    if (req.params.sessionId === req.user!.sessionId) {
      clearAuthCookies(res);
    }

    res.json({
      success: true,
      data: { message: 'Session revoked successfully' },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}
