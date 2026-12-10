// ============================================================
// User Routes
// ============================================================

import { Router } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import * as userController from './user.controller.js';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requireAnyPermission,
  requirePermission,
  requireRole,
  requireTenantAccess,
} from '../../middleware/authorize.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount);

// Current user profile routes
router.get('/me', userController.getMe);
router.patch('/me', userController.updateMe);
router.patch('/me/availability', requireRole('field_worker', 'manager', 'officer'), userController.updateMyAvailability);

// Current user location preferences & saved places
router.put('/me/locations/active', userController.updateActiveLocation);
router.get('/me/locations', userController.getSavedLocations);
router.post('/me/locations', userController.addSavedLocation);
router.delete('/me/locations/:locationId', userController.deleteSavedLocation);

// Organization user directory & management
router.get(
  '/',
  requireAnyPermission(
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.JOBS_ASSIGN,
    PERMISSIONS.REPORTS_VERIFY,
  ),
  requireTenantAccess,
  userController.list,
);

router.post(
  '/',
  requireRole('system_admin', 'tenant_admin'),
  requirePermission(PERMISSIONS.USERS_MANAGE),
  requireTenantAccess,
  userController.provisionUser,
);

router.get(
  '/:id',
  requireAnyPermission(PERMISSIONS.USERS_READ, PERMISSIONS.USERS_MANAGE, PERMISSIONS.JOBS_ASSIGN),
  userController.getById,
);

router.patch(
  '/:id/role',
  requireRole('tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  userController.updateRole,
);

router.patch(
  '/:id/status',
  requireRole('tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.USERS_MANAGE),
  userController.updateAccountStatus,
);

router.patch(
  '/:id/department',
  requireRole('tenant_admin', 'system_admin', 'manager'),
  requireAnyPermission(PERMISSIONS.USERS_MANAGE, PERMISSIONS.DEPARTMENTS_MANAGE),
  userController.assignDepartment,
);

router.patch(
  '/:id/permissions',
  requireRole('tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  userController.updateDelegatedPermissions,
);

export default router;
