import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const fieldWorkerNavigation: RoleNavigationItem[] = [
  { id: 'worker-overview', label: 'My Dashboard', path: '/worker/dashboard', icon: 'bi-house-gear', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
  { id: 'new-assignments', label: 'My Assignments', path: '/worker/dashboard?tab=new-assignments', icon: 'bi-bell-fill', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_ACCEPT], badgeKey: 'newAssignments' },
  { id: 'accepted-jobs', label: "Today's Schedule", path: '/worker/dashboard?tab=accepted-jobs', icon: 'bi-calendar2-check', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_START] },
  { id: 'in-progress', label: 'Active Work Session', path: '/worker/dashboard?tab=in-progress', icon: 'bi-play-circle', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_UPDATE_PROGRESS] },
  { id: 'paused-jobs', label: 'Work Progress & Pauses', path: '/worker/dashboard?tab=paused-jobs', icon: 'bi-pause-circle', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_RESUME] },
  { id: 'pending-completion', label: 'Completion Submission', path: '/worker/dashboard?tab=pending-completion', icon: 'bi-hourglass-split', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_SUBMIT_COMPLETION] },
  { id: 'rework-requests', label: 'Rework Requests', path: '/worker/dashboard?tab=rework-requests', icon: 'bi-arrow-counterclockwise', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_SUBMIT_COMPLETION], badgeKey: 'rework' },
  { id: 'work-history', label: 'Work History', path: '/worker/dashboard?tab=work-history', icon: 'bi-clock-history', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
  { id: 'intelligence-reports', label: 'My Performance', path: '/worker/dashboard?tab=intelligence-reports', icon: 'bi-graph-up', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
  { id: 'notifications', label: 'Notifications', path: '/worker/dashboard?tab=notifications', icon: 'bi-bell', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'my-profile', label: 'Profile & Availability', path: '/worker/dashboard?tab=my-profile', icon: 'bi-person-gear', allowedRoles: [ROLES.FIELD_WORKER], requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
];
