import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const moderatorNavigation: RoleNavigationItem[] = [
  { id: 'moderation-overview', label: 'Moderation Overview', path: '/moderator/dashboard', icon: 'bi-shield-check', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'pending-reviews', label: 'Pending Moderation', path: '/moderator/dashboard?tab=pending-reviews', icon: 'bi-inboxes', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'suspicious-flagged', label: 'Suspicious Reports', path: '/moderator/dashboard?tab=suspicious-flagged', icon: 'bi-flag', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'duplicate-reports', label: 'Duplicate Detection', path: '/moderator/dashboard?tab=duplicate-reports', icon: 'bi-files', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'spam-detection', label: 'Spam Detection', path: '/moderator/dashboard?tab=spam-detection', icon: 'bi-slash-circle', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'evidence-review', label: 'Evidence Review', path: '/moderator/dashboard?tab=evidence-review', icon: 'bi-camera', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'citizen-history', label: 'Citizen Report History', path: '/moderator/dashboard?tab=citizen-history', icon: 'bi-person-lines-fill', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
  { id: 'escalated-cases', label: 'Escalated Cases', path: '/moderator/dashboard?tab=escalated-cases', icon: 'bi-exclamation-diamond', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'moderation-analytics', label: 'Moderation Analytics', path: '/moderator/dashboard?tab=moderation-analytics', icon: 'bi-bar-chart', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  { id: 'moderation-history', label: 'Moderation Audit History', path: '/moderator/dashboard?tab=moderation-history', icon: 'bi-journal-bookmark', allowedRoles: [ROLES.MODERATOR], requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
];
