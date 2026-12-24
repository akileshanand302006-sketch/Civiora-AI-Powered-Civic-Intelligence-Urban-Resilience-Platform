import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const systemAdminNavigation: RoleNavigationItem[] = [
  { id: 'platform-overview', label: 'Overview', path: '/admin/dashboard', icon: 'bi-cpu', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'global-live-map', label: 'Global Live City Map', path: '/live-map', externalPath: '/live-map', icon: 'bi-map', allowedRoles: [ROLES.SYSTEM_ADMIN] },
  { id: 'all-reports', label: 'All Civic Reports', path: '/admin/dashboard?tab=all-reports', icon: 'bi-journal-text', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
  { id: 'tenant-management', label: 'Tenant Management', path: '/admin/dashboard?tab=tenant-management', icon: 'bi-buildings', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.TENANTS_MANAGE] },
  { id: 'department-management', label: 'Department Management', path: '/admin/dashboard?tab=department-management', icon: 'bi-diagram-3', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.DEPARTMENTS_MANAGE] },
  { id: 'user-management', label: 'User Management', path: '/admin/dashboard?tab=user-management', icon: 'bi-people', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
  { id: 'role-management', label: 'Role & Permission Management', path: '/admin/dashboard?tab=role-management', icon: 'bi-shield-lock', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.ROLES_MANAGE] },
  { id: 'global-analytics', label: 'System Analytics', path: '/admin/dashboard?tab=global-analytics', icon: 'bi-bar-chart-line', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'ai-management', label: 'AI Intelligence & Model Health', path: '/admin/dashboard?tab=ai-management', icon: 'bi-stars', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.AI_MANAGE] },
  { id: 'notification-management', label: 'Notification Centre', path: '/admin/dashboard?tab=notification-management', icon: 'bi-bell', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'email-monitoring', label: 'Email Delivery Monitoring', path: '/admin/dashboard?tab=email-monitoring', icon: 'bi-envelope-check', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'audit-logs', label: 'System Audit Logs', path: '/admin/dashboard?tab=audit-logs', icon: 'bi-file-earmark-lock', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'security-monitoring', label: 'Security Monitoring', path: '/admin/dashboard?tab=security-monitoring', icon: 'bi-shield-exclamation', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.SECURITY_VIEW] },
  { id: 'integration-health', label: 'Integration Health', path: '/admin/dashboard?tab=integration-health', icon: 'bi-activity', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.AI_MANAGE] },
  { id: 'system-settings', label: 'System Settings', path: '/admin/dashboard?tab=system-settings', icon: 'bi-sliders', allowedRoles: [ROLES.SYSTEM_ADMIN], requiredPermissions: [PERMISSIONS.TENANTS_MANAGE] },
];
