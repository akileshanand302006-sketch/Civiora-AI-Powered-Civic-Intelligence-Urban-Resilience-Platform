import { PERMISSIONS, ROLES, normalizeRole, type Role } from '@civicpulse/shared';
import type { RoleNavigationItem, TopNavbarLink } from './types';
import { systemAdminNavigation } from './systemAdminNavigation';
import { tenantAdminNavigation } from './tenantAdminNavigation';
import { departmentManagerNavigation } from './departmentManagerNavigation';
import { departmentOfficerNavigation } from './departmentOfficerNavigation';
import { fieldWorkerNavigation } from './fieldWorkerNavigation';
import { citizenNavigation } from './citizenNavigation';
import { emergencyOperatorNavigation } from './emergencyOperatorNavigation';
import { moderatorNavigation } from './moderatorNavigation';
import { securityAuditorNavigation } from './securityAuditorNavigation';

export const ROLE_DASHBOARD_PATHS: Record<Role, string> = {
  [ROLES.SYSTEM_ADMIN]: '/admin/dashboard',
  [ROLES.TENANT_ADMIN]: '/tenant/dashboard',
  [ROLES.MANAGER]: '/manager/dashboard',
  [ROLES.OFFICER]: '/officer/dashboard',
  [ROLES.FIELD_WORKER]: '/worker/dashboard',
  [ROLES.CITIZEN]: '/citizen/dashboard',
  [ROLES.EMERGENCY_OPERATOR]: '/emergency/dashboard',
  [ROLES.MODERATOR]: '/moderator/dashboard',
  [ROLES.SECURITY_AUDITOR]: '/auditor/dashboard',
};

export function getDashboardPathForRole(roleInput?: Role | string | null): string {
  const canonical = normalizeRole(roleInput || undefined);
  if (!canonical) return '/citizen/dashboard';
  return ROLE_DASHBOARD_PATHS[canonical] || '/citizen/dashboard';
}

export const ROLE_NAVIGATION_MAP: Record<Role, RoleNavigationItem[]> = {
  [ROLES.SYSTEM_ADMIN]: systemAdminNavigation,
  [ROLES.TENANT_ADMIN]: tenantAdminNavigation,
  [ROLES.MANAGER]: departmentManagerNavigation,
  [ROLES.OFFICER]: departmentOfficerNavigation,
  [ROLES.FIELD_WORKER]: fieldWorkerNavigation,
  [ROLES.CITIZEN]: citizenNavigation,
  [ROLES.EMERGENCY_OPERATOR]: emergencyOperatorNavigation,
  [ROLES.MODERATOR]: moderatorNavigation,
  [ROLES.SECURITY_AUDITOR]: securityAuditorNavigation,
};

/**
 * Strictly filters sidebar items by both verified role and backend-issued effective permissions.
 * Never returns unauthorized, locked, or disabled placeholder entries.
 */
export function resolveRoleSidebarNav(
  roleInput: Role | string,
  effectivePermissions: readonly string[],
): RoleNavigationItem[] {
  const role = normalizeRole(String(roleInput)) || ROLES.CITIZEN;
  const candidates = ROLE_NAVIGATION_MAP[role] || [];
  const permSet = new Set(effectivePermissions);

  return candidates.filter((item) => {
    if (!item.allowedRoles.includes(role)) return false;
    if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
    return item.requiredPermissions.every((reqPerm) => permSet.has(reqPerm));
  });
}

/**
 * Builds the top PillNav destination list dynamically for guests vs authenticated roles.
 * Ensures unpermitted destinations (like /report for Security Auditor or Moderator) are never shown.
 */
export function resolveTopNavbarLinks(
  isAuthenticated: boolean,
  roleInput?: Role | string | null,
  effectivePermissions: readonly string[] = [],
): TopNavbarLink[] {
  if (!isAuthenticated || !roleInput) {
    return [
      { id: 'overview', label: 'Overview', to: '/', icon: 'house-door' },
      { id: 'live-map', label: 'Live Map', to: '/live-map', icon: 'map', requiresAuth: true },
      { id: 'report-issue', label: 'Report Issue', to: '/report', icon: 'megaphone', requiresAuth: true },
      { id: 'contact', label: 'Contact', to: '/contact', icon: 'envelope' },
      { id: 'command-center', label: 'Command Center', to: '/dashboard', icon: 'speedometer2', requiresAuth: true },
    ];
  }

  const role = normalizeRole(String(roleInput)) || ROLES.CITIZEN;
  const permSet = new Set(effectivePermissions);
  const roleDashboard = getDashboardPathForRole(role);

  const candidates: TopNavbarLink[] = [
    { id: 'overview', label: 'Overview', to: '/', icon: 'house-door' },
    {
      id: 'live-map',
      label: role === ROLES.EMERGENCY_OPERATOR ? 'Emergency Map' : 'Live Map',
      to: role === ROLES.EMERGENCY_OPERATOR ? '/live-map?filter=emergency' : '/live-map',
      icon: 'map',
      requiresAuth: true,
      allowedRoles: [
        ROLES.SYSTEM_ADMIN,
        ROLES.TENANT_ADMIN,
        ROLES.MANAGER,
        ROLES.OFFICER,
        ROLES.FIELD_WORKER,
        ROLES.CITIZEN,
        ROLES.EMERGENCY_OPERATOR,
      ],
    },
    {
      id: 'report-issue',
      label: 'Report Issue',
      to: '/report',
      icon: 'megaphone',
      requiresAuth: true,
      requiredPermissions: [PERMISSIONS.REPORTS_CREATE],
    },
    { id: 'intelligence', label: 'AI Ops', to: '/intelligence', icon: 'stars', requiresAuth: true },
    { id: 'contact', label: 'Contact', to: '/contact', icon: 'envelope' },
    {
      id: 'command-center',
      label: 'Workspace',
      to: roleDashboard,
      icon: 'speedometer2',
      requiresAuth: true,
    },
  ];

  return candidates.filter((item) => {
    if (item.allowedRoles && !item.allowedRoles.includes(role)) return false;
    if (item.requiredPermissions && !item.requiredPermissions.every((p) => permSet.has(p))) return false;
    return true;
  });
}
