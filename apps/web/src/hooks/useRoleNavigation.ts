import { useMemo } from 'react';
import { useAuthStore } from '../stores/authStore';
import { usePermissions } from '../auth/PermissionProvider';
import {
  getDashboardPathForRole,
  resolveRoleSidebarNav,
  resolveTopNavbarLinks,
} from '../config/navigation/navigationResolver';

export function useRoleNavigation() {
  const { user, isAuthenticated } = useAuthStore();
  const { role, effectivePermissions } = usePermissions();

  return useMemo(() => {
    const dashboardPath = role ? getDashboardPathForRole(role) : '/dashboard';
    const sidebarNav = role ? resolveRoleSidebarNav(role, effectivePermissions) : [];
    const topNavLinks = resolveTopNavbarLinks(isAuthenticated, role || user?.role, effectivePermissions);

    return {
      role,
      dashboardPath,
      sidebarNav,
      topNavLinks,
      effectivePermissions,
    };
  }, [isAuthenticated, role, user?.role, effectivePermissions]);
}
