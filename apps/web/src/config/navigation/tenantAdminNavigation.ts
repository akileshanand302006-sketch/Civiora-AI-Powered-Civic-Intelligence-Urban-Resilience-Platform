import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const tenantAdminNavigation: RoleNavigationItem[] = [
  { id: 'tenant-overview', label: 'Overview', path: '/tenant/dashboard', icon: 'bi-building-check', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'tenant-live-map', label: 'Tenant Live Map', path: '/live-map', externalPath: '/live-map', icon: 'bi-map', allowedRoles: [ROLES.TENANT_ADMIN] },
  { id: 'tenant-reports', label: 'Civic Reports', path: '/tenant/dashboard?tab=tenant-reports', icon: 'bi-journal-richtext', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
  { id: 'departments', label: 'Departments', path: '/tenant/dashboard?tab=departments', icon: 'bi-diagram-3', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.DEPARTMENTS_MANAGE] },
  { id: 'department-managers', label: 'Department Personnel', path: '/tenant/dashboard?tab=department-managers', icon: 'bi-person-badge', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
  { id: 'tenant-users', label: 'User Management', path: '/tenant/dashboard?tab=tenant-users', icon: 'bi-people', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
  { id: 'performance-analytics', label: 'Department Performance', path: '/tenant/dashboard?tab=performance-analytics', icon: 'bi-graph-up-arrow', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'operational-jobs', label: 'Resource Management', path: '/tenant/dashboard?tab=operational-jobs', icon: 'bi-tools', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'tenant-exports', label: 'Analytics & Reports', path: '/tenant/dashboard?tab=tenant-exports', icon: 'bi-download', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  { id: 'tenant-notifications', label: 'Notification Centre', path: '/tenant/dashboard?tab=tenant-notifications', icon: 'bi-bell', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'tenant-audit', label: 'Tenant Audit History', path: '/tenant/dashboard?tab=tenant-audit', icon: 'bi-file-earmark-lock', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'sla-configuration', label: 'Tenant Settings', path: '/tenant/dashboard?tab=sla-configuration', icon: 'bi-stopwatch', allowedRoles: [ROLES.TENANT_ADMIN], requiredPermissions: [PERMISSIONS.SLA_MANAGE] },
];
