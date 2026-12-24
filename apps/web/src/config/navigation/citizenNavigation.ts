import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const citizenNavigation: RoleNavigationItem[] = [
  { id: 'citizen-overview', label: 'Home', path: '/citizen/dashboard', icon: 'bi-compass', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
  { id: 'report-issue', label: 'Report an Issue', path: '/report', externalPath: '/report', icon: 'bi-plus-circle-fill', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_CREATE] },
  { id: 'my-reports', label: 'My Reports', path: '/citizen/dashboard?tab=my-reports', icon: 'bi-journal-check', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
  { id: 'city-map', label: 'Live City Map', path: '/live-map', externalPath: '/live-map', icon: 'bi-map', allowedRoles: [ROLES.CITIZEN] },
  { id: 'nearby-issues', label: 'Nearby Civic Issues', path: '/citizen/dashboard?tab=nearby-issues', icon: 'bi-pin-map', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
  { id: 'track-issues', label: 'Track Report', path: '/citizen/dashboard?tab=track-issues', icon: 'bi-geo-alt', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
  { id: 'notifications', label: 'Notifications', path: '/citizen/dashboard?tab=notifications', icon: 'bi-bell', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'feedback-reviews', label: 'Feedback & Support', path: '/citizen/dashboard?tab=feedback-reviews', icon: 'bi-star', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
  { id: 'my-profile', label: 'My Profile', path: '/citizen/dashboard?tab=my-profile', icon: 'bi-person', allowedRoles: [ROLES.CITIZEN], requiredPermissions: [PERMISSIONS.USER_READ_SELF] },
];
