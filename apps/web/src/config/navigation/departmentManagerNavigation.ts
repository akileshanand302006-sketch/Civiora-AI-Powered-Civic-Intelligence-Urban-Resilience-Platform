import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const departmentManagerNavigation: RoleNavigationItem[] = [
  { id: 'department-overview', label: 'Overview', path: '/manager/dashboard', icon: 'bi-speedometer2', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'department-map', label: 'Department Live Map', path: '/live-map', externalPath: '/live-map', icon: 'bi-map', allowedRoles: [ROLES.MANAGER] },
  { id: 'incoming-reports', label: 'Incoming Incidents', path: '/manager/dashboard?tab=incoming-reports', icon: 'bi-inbox', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'unassigned-issues', label: 'Unassigned Issues', path: '/manager/dashboard?tab=unassigned-issues', icon: 'bi-exclamation-circle', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_ASSIGN], badgeKey: 'unassigned' },
  { id: 'worker-assignment', label: 'Assignment Centre', path: '/manager/dashboard?tab=worker-assignment', icon: 'bi-person-check', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_ASSIGN] },
  { id: 'worker-management', label: 'Field Workers', path: '/manager/dashboard?tab=worker-management', icon: 'bi-people-fill', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.USERS_READ] },
  { id: 'active-jobs', label: 'Active Jobs', path: '/manager/dashboard?tab=active-jobs', icon: 'bi-lightning', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'completion-approvals', label: 'Completion Reviews', path: '/manager/dashboard?tab=completion-approvals', icon: 'bi-patch-check', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION], badgeKey: 'pendingApprovals' },
  { id: 'rework-queue', label: 'Rework Management', path: '/manager/dashboard?tab=rework-queue', icon: 'bi-arrow-repeat', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION], badgeKey: 'rework' },
  { id: 'all-jobs', label: 'Resolved Issues', path: '/manager/dashboard?tab=all-jobs', icon: 'bi-check2-all', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'department-analytics', label: 'Department Analytics', path: '/manager/dashboard?tab=department-analytics', icon: 'bi-bar-chart', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'intelligence-reports', label: 'Reports & Exports', path: '/manager/dashboard?tab=intelligence-reports', icon: 'bi-file-earmark-arrow-down', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  { id: 'notifications', label: 'Notifications', path: '/manager/dashboard?tab=notifications', icon: 'bi-bell', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'overdue-jobs', label: 'Department Settings & SLA', path: '/manager/dashboard?tab=overdue-jobs', icon: 'bi-sliders', allowedRoles: [ROLES.MANAGER], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT], badgeKey: 'overdue' },
];
