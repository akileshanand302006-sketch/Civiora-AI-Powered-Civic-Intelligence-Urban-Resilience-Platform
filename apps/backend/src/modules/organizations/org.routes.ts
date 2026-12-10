// ============================================================
// Organization Routes
// ============================================================

import { Router } from 'express';
import { PERMISSIONS } from '@civicpulse/shared';
import * as orgController from './org.controller.js';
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
import { validateRequest } from '../../middleware/validateRequest.js';
import { createOrganizationSchema } from '@civicpulse/shared';

const router = Router();

// Department endpoints within tenant
router.get(
  '/departments',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  orgController.listDepartments,
);

router.post(
  '/departments',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('system_admin', 'tenant_admin', 'manager'),
  requireAnyPermission(PERMISSIONS.DEPARTMENTS_MANAGE, PERMISSIONS.DEPARTMENT_MANAGE),
  requireTenantAccess,
  orgController.createDepartment,
);

router.patch(
  '/departments/:deptId',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('system_admin', 'tenant_admin', 'manager'),
  requireAnyPermission(PERMISSIONS.DEPARTMENTS_MANAGE, PERMISSIONS.DEPARTMENT_MANAGE),
  orgController.updateDepartment,
);

router.get('/', orgController.list);
router.get('/:slug', orgController.getBySlug);

router.post(
  '/',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('system_admin'),
  requirePermission(PERMISSIONS.TENANTS_MANAGE),
  validateRequest({ body: createOrganizationSchema }),
  orgController.create,
);

router.patch(
  '/:id',
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('system_admin', 'tenant_admin'),
  orgController.update,
);

export default router;
