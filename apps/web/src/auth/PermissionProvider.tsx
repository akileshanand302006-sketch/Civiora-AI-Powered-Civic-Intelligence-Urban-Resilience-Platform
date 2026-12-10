import React, { createContext, useContext, useMemo } from 'react';
import { useAuthStore } from '../stores/authStore';
import { normalizeRole, type Role } from '../config/roles';
import { resolveEffectivePermissions, type Permission } from '../config/permissions';
import { buildAuthorizedNavigation, type RoleNavItem } from '../config/roleNavigation';

interface PermissionContextValue {
  role: Role | null;
  effectivePermissions: string[];
  navItems: RoleNavItem[];
  hasPermission: (perm: Permission | string) => boolean;
  hasAnyPermission: (...perms: Array<Permission | string>) => boolean;
  hasAllPermissions: (...perms: Array<Permission | string>) => boolean;
  hasRole: (...roles: Array<Role | string>) => boolean;
}

const PermissionContext = createContext<PermissionContextValue>({
  role: null,
  effectivePermissions: [],
  navItems: [],
  hasPermission: () => false,
  hasAnyPermission: () => false,
  hasAllPermissions: () => false,
  hasRole: () => false,
});

export const PermissionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const value = useMemo<PermissionContextValue>(() => {
    if (!isAuthenticated || !user) {
      return {
        role: null,
        effectivePermissions: [],
        navItems: [],
        hasPermission: () => false,
        hasAnyPermission: () => false,
        hasAllPermissions: () => false,
        hasRole: () => false,
      };
    }

    const role = normalizeRole(user.role) || user.role;
    const serverPerms =
      Array.isArray((user as any).effectivePermissions) && (user as any).effectivePermissions.length > 0
        ? (user as any).effectivePermissions
        : Array.isArray(user.permissions) && user.permissions.length > 0
          ? user.permissions
          : resolveEffectivePermissions(role, user.delegatedPermissions || []);

    const permSet = new Set<string>(serverPerms);
    const navItems = buildAuthorizedNavigation(role, serverPerms);

    return {
      role,
      effectivePermissions: serverPerms,
      navItems,
      hasPermission: (perm) => permSet.has(String(perm)),
      hasAnyPermission: (...perms) => perms.some((p) => permSet.has(String(p))),
      hasAllPermissions: (...perms) => perms.every((p) => permSet.has(String(p))),
      hasRole: (...roles) => roles.some((r) => (normalizeRole(String(r)) || String(r)) === role),
    };
  }, [isAuthenticated, user]);

  return <PermissionContext.Provider value={value}>{children}</PermissionContext.Provider>;
};

export function usePermissions(): PermissionContextValue {
  return useContext(PermissionContext);
}
