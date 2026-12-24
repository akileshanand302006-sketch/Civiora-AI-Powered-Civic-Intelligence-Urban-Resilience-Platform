import type { Role } from '@civicpulse/shared';
import {
  ROLE_DASHBOARD_PATHS,
  ROLE_NAVIGATION_MAP,
  getDashboardPathForRole,
  resolveRoleSidebarNav,
  resolveTopNavbarLinks,
} from './navigation/navigationResolver';
import type { RoleNavigationItem } from './navigation/types';

export type RoleNavItem = RoleNavigationItem;
export const ROLE_NAVIGATION_CONFIG = ROLE_NAVIGATION_MAP;
export { ROLE_DASHBOARD_PATHS, getDashboardPathForRole, resolveTopNavbarLinks };

/**
 * Dynamically filters role navigation items against server-issued effective permissions.
 */
export function buildAuthorizedNavigation(
  role: Role,
  effectivePermissions: readonly string[],
): RoleNavigationItem[] {
  return resolveRoleSidebarNav(role, effectivePermissions);
}
