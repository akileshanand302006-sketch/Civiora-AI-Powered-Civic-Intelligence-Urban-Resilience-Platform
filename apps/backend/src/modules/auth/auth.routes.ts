// ============================================================
// Auth Routes
// ============================================================

import { Router } from 'express';
import * as authController from './auth.controller.js';
import {
  authenticate,
  optionalAuthenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { authRateLimiter } from '../../middleware/rateLimiter.js';
import {
  registerSchema,
  loginSchema,
  mfaVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '@civicpulse/shared';
import { z } from 'zod';

const router = Router();

// Public routes (rate-limited)
router.get('/csrf-token', authController.getCsrfToken);
router.get(
  '/role-availability',
  authRateLimiter,
  authController.roleAvailability,
);

router.post(
  '/register',
  authRateLimiter,
  validateRequest({ body: registerSchema }),
  authController.register,
);

router.post(
  '/login',
  authRateLimiter,
  validateRequest({ body: loginSchema }),
  authController.login,
);

router.post(
  '/mfa/verify',
  authRateLimiter,
  validateRequest({ body: mfaVerifySchema }),
  authController.verifyMfa,
);

router.post(
  '/refresh',
  authRateLimiter,
  validateRequest({ body: z.object({ refreshToken: z.string().min(1).optional() }) }),
  authController.refresh,
);

router.post(
  '/verify-email',
  authRateLimiter,
  validateRequest({ body: z.object({ token: z.string().min(1) }) }),
  authController.verifyEmail,
);

router.post(
  '/forgot-password',
  authRateLimiter,
  validateRequest({ body: forgotPasswordSchema }),
  authController.forgotPassword,
);

router.post(
  '/reset-password',
  authRateLimiter,
  validateRequest({ body: resetPasswordSchema }),
  authController.resetPassword,
);

// Protected routes (logout also accepts optionalAuthenticate + cookie/refreshToken so expired access tokens still log out cleanly)
router.post(
  '/logout',
  optionalAuthenticate,
  authController.logout,
);

router.post(
  '/logout-all',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  authController.logoutAll,
);

router.post(
  '/mfa/setup',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  authController.setupMfa,
);

router.post(
  '/mfa/confirm',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  validateRequest({ body: z.object({ code: z.string().length(6) }) }),
  authController.confirmMfa,
);

router.get(
  '/me',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  authController.me,
);

router.get(
  '/sessions',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  authController.listSessions,
);

router.delete(
  '/sessions/:sessionId',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  validateRequest({
    params: z.object({
      sessionId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid session identifier'),
    }),
  }),
  authController.revokeSession,
);

export default router;
