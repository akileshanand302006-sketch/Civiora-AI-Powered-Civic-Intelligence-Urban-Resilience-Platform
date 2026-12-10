// ============================================================
// Notification Routes
// ============================================================

import { Router } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  optionalAuthenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  getEmergencyBroadcasts,
  getNotificationOperations,
  retryNotificationDelivery,
  resendWebhook,
  flushOutboxNow,
} from './notification.controller.js';
import { requirePermission, requireRole, requireTenantAccess } from '../../middleware/authorize.js';

const router = Router();

router.get('/emergency', optionalAuthenticate, getEmergencyBroadcasts);
router.post('/webhooks/resend', resendWebhook);

router.use(authenticate, checkSessionRevocation, requireActiveAccount);
router.get('/', requirePermission(PERMISSIONS.NOTIFICATIONS_READ), getNotifications);
router.post('/read-all', requirePermission(PERMISSIONS.NOTIFICATIONS_READ), markAllAsRead);
router.patch('/:id/read', requirePermission(PERMISSIONS.NOTIFICATIONS_READ), markAsRead);
router.post('/:id/read', requirePermission(PERMISSIONS.NOTIFICATIONS_READ), markAsRead);
router.get(
  '/operations',
  requireRole('tenant_admin', 'system_admin'),
  requireTenantAccess,
  getNotificationOperations,
);
router.post(
  '/deliveries/:id/retry',
  requireRole('tenant_admin', 'system_admin'),
  retryNotificationDelivery,
);
router.post(
  '/outbox/flush',
  requireRole('tenant_admin', 'system_admin'),
  flushOutboxNow,
);

export default router;
