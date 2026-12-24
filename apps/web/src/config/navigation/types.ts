import type { Permission, Role } from '@civicpulse/shared';

export interface RoleNavigationItem {
  id: string;
  label: string;
  path: string;
  icon: string;
  allowedRoles: Role[];
  requiredPermissions?: Permission[];
  badgeKey?: string;
  externalPath?: string;
}

export interface TopNavbarLink {
  id: string;
  label: string;
  to: string;
  icon: string;
  requiresAuth?: boolean;
  requiredPermissions?: Permission[];
  allowedRoles?: Role[];
}
