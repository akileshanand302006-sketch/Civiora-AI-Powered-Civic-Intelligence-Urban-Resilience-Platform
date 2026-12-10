import { PERMISSIONS, type Permission, type Role } from '@civicpulse/shared';

export interface RoleNavItem {
  id: string;
  label: string;
  icon: string;
  section?: string;
  requiredPermissions?: Permission[];
  badgeKey?: string;
  externalPath?: string;
}

export const ROLE_NAVIGATION_CONFIG: Record<Role, RoleNavItem[]> = {
  system_admin: [
    { id: 'platform-overview', label: 'Platform Overview', icon: 'bi-cpu', requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
    { id: 'global-analytics', label: 'Global Analytics', icon: 'bi-bar-chart-line', requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
    { id: 'tenant-management', label: 'Tenant Management', icon: 'bi-buildings', requiredPermissions: [PERMISSIONS.TENANTS_MANAGE] },
    { id: 'department-management', label: 'Department Management', icon: 'bi-diagram-3', requiredPermissions: [PERMISSIONS.DEPARTMENTS_MANAGE] },
    { id: 'user-management', label: 'User Management', icon: 'bi-people', requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
    { id: 'role-management', label: 'Roles & Permissions', icon: 'bi-shield-lock', requiredPermissions: [PERMISSIONS.ROLES_MANAGE] },
    { id: 'all-reports', label: 'All Civic Reports', icon: 'bi-journal-text', requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
    { id: 'all-jobs', label: 'All Operational Jobs', icon: 'bi-briefcase', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'emergency-overview', label: 'Emergency Overview', icon: 'bi-exclamation-octagon', requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
    { id: 'ai-management', label: 'AI Model & Review Queue', icon: 'bi-stars', requiredPermissions: [PERMISSIONS.AI_MANAGE] },
    { id: 'notification-management', label: 'Notifications Delivery', icon: 'bi-bell', requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
    { id: 'integration-health', label: 'Integration Health', icon: 'bi-activity', requiredPermissions: [PERMISSIONS.AI_MANAGE] },
    { id: 'audit-logs', label: 'Security Audit Logs', icon: 'bi-file-earmark-lock', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'platform-reports', label: 'Platform Reports', icon: 'bi-file-earmark-arrow-down', requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  ],

  tenant_admin: [
    { id: 'tenant-overview', label: 'Tenant Overview', icon: 'bi-building-check', requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
    { id: 'departments', label: 'Departments', icon: 'bi-diagram-3', requiredPermissions: [PERMISSIONS.DEPARTMENTS_MANAGE] },
    { id: 'department-managers', label: 'Department Managers', icon: 'bi-person-badge', requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
    { id: 'tenant-users', label: 'Tenant Users', icon: 'bi-people', requiredPermissions: [PERMISSIONS.USERS_MANAGE] },
    { id: 'tenant-reports', label: 'Tenant Reports', icon: 'bi-journal-richtext', requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
    { id: 'operational-jobs', label: 'Operational Jobs', icon: 'bi-tools', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'performance-analytics', label: 'Performance Analytics', icon: 'bi-graph-up-arrow', requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
    { id: 'sla-configuration', label: 'SLA Configuration', icon: 'bi-stopwatch', requiredPermissions: [PERMISSIONS.SLA_MANAGE] },
    { id: 'tenant-notifications', label: 'Tenant Notifications', icon: 'bi-bell', requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
    { id: 'tenant-exports', label: 'Audit & Exports', icon: 'bi-download', requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  ],

  manager: [
    { id: 'department-overview', label: 'Department Overview', icon: 'bi-speedometer2', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'incoming-reports', label: 'Incoming Reports', icon: 'bi-inbox', requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
    { id: 'unassigned-issues', label: 'Unassigned Issues', icon: 'bi-exclamation-circle', requiredPermissions: [PERMISSIONS.JOBS_ASSIGN], badgeKey: 'unassigned' },
    { id: 'worker-assignment', label: 'Worker Assignment', icon: 'bi-person-check', requiredPermissions: [PERMISSIONS.JOBS_ASSIGN] },
    { id: 'all-jobs', label: 'All Department Jobs', icon: 'bi-list-task', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'active-jobs', label: 'Active Jobs', icon: 'bi-lightning', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'completion-approvals', label: 'Completion Approvals', icon: 'bi-patch-check', requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION], badgeKey: 'pendingApprovals' },
    { id: 'rework-queue', label: 'Rework Queue', icon: 'bi-arrow-repeat', requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION], badgeKey: 'rework' },
    { id: 'overdue-jobs', label: 'Overdue Jobs', icon: 'bi-alarm', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT], badgeKey: 'overdue' },
    { id: 'worker-management', label: 'Worker Workload', icon: 'bi-people-fill', requiredPermissions: [PERMISSIONS.USERS_READ] },
    { id: 'department-analytics', label: 'Department Analytics', icon: 'bi-bar-chart', requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
    { id: 'intelligence-reports', label: 'Reports & Exports', icon: 'bi-file-earmark-arrow-down', requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  ],

  officer: [
    { id: 'officer-overview', label: 'Officer Overview', icon: 'bi-clipboard2-pulse', requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
    { id: 'incoming-reports', label: 'Incoming Reports', icon: 'bi-inbox', requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
    { id: 'report-verification', label: 'Report Verification', icon: 'bi-check2-square', requiredPermissions: [PERMISSIONS.REPORTS_VERIFY] },
    { id: 'department-queue', label: 'Department Queue', icon: 'bi-collection', requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
    { id: 'job-monitoring', label: 'Job Monitoring', icon: 'bi-eye', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'completion-review', label: 'Completion Review', icon: 'bi-patch-check', requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION] },
    { id: 'escalations', label: 'Escalations & Overdue', icon: 'bi-arrow-up-right-circle', requiredPermissions: [PERMISSIONS.INCIDENT_ESCALATE] },
    { id: 'operational-history', label: 'Operational History', icon: 'bi-clock-history', requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  ],

  field_worker: [
    { id: 'worker-overview', label: 'My Overview', icon: 'bi-house-gear', requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
    { id: 'new-assignments', label: 'New Assignments', icon: 'bi-bell-fill', requiredPermissions: [PERMISSIONS.JOBS_ACCEPT], badgeKey: 'newAssignments' },
    { id: 'accepted-jobs', label: 'Accepted Jobs', icon: 'bi-check-circle', requiredPermissions: [PERMISSIONS.JOBS_START] },
    { id: 'in-progress', label: 'In Progress', icon: 'bi-play-circle', requiredPermissions: [PERMISSIONS.JOBS_UPDATE_PROGRESS] },
    { id: 'paused-jobs', label: 'Paused & Blocked', icon: 'bi-pause-circle', requiredPermissions: [PERMISSIONS.JOBS_RESUME] },
    { id: 'pending-completion', label: 'Pending Review', icon: 'bi-hourglass-split', requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
    { id: 'rework-requests', label: 'Rework Requests', icon: 'bi-arrow-counterclockwise', requiredPermissions: [PERMISSIONS.JOBS_SUBMIT_COMPLETION], badgeKey: 'rework' },
    { id: 'work-history', label: 'My Work History', icon: 'bi-clock-history', requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
    { id: 'notifications', label: 'Notifications', icon: 'bi-bell', requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
    { id: 'intelligence-reports', label: 'Reports & Exports', icon: 'bi-file-earmark-arrow-down', requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
    { id: 'my-profile', label: 'My Availability & Profile', icon: 'bi-person-gear', requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED] },
  ],

  citizen: [
    { id: 'citizen-overview', label: 'Citizen Overview', icon: 'bi-compass', requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
    { id: 'report-issue', label: 'Report an Issue', icon: 'bi-plus-circle-fill', requiredPermissions: [PERMISSIONS.REPORTS_CREATE], externalPath: '/report' },
    { id: 'my-reports', label: 'My Reports', icon: 'bi-journal-check', requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
    { id: 'track-issues', label: 'Track My Issues', icon: 'bi-geo-alt', requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
    { id: 'city-map', label: 'Map of Reported Issues', icon: 'bi-map', requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN], externalPath: '/live-map' },
    { id: 'notifications', label: 'Notifications', icon: 'bi-bell', requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
    { id: 'feedback-reviews', label: 'Feedback & Reopening', icon: 'bi-star', requiredPermissions: [PERMISSIONS.REPORTS_READ_OWN] },
    { id: 'my-profile', label: 'My Profile', icon: 'bi-person', requiredPermissions: [PERMISSIONS.USER_READ_SELF] },
  ],

  emergency_operator: [
    { id: 'emergency-overview', label: 'Emergency Overview', icon: 'bi-broadcast', requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
    { id: 'critical-incidents', label: 'Critical Incidents', icon: 'bi-exclamation-triangle-fill', requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
    { id: 'emergency-map', label: 'Emergency Map', icon: 'bi-geo', requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE], externalPath: '/live-map' },
    { id: 'department-coordination', label: 'Department Coordination', icon: 'bi-diagram-3', requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
    { id: 'active-responses', label: 'Active Responses', icon: 'bi-lightning-charge', requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
    { id: 'incident-history', label: 'Incident History', icon: 'bi-clock-history', requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
  ],

  moderator: [
    { id: 'moderation-overview', label: 'Moderation Overview', icon: 'bi-shield-check', requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
    { id: 'pending-reviews', label: 'Pending Reviews', icon: 'bi-inboxes', requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
    { id: 'duplicate-reports', label: 'Duplicate Reports', icon: 'bi-files', requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
    { id: 'suspicious-flagged', label: 'Suspicious & Flagged', icon: 'bi-flag', requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
    { id: 'moderation-history', label: 'Moderation History', icon: 'bi-journal-bookmark', requiredPermissions: [PERMISSIONS.REPORTS_MODERATE] },
  ],

  security_auditor: [
    { id: 'security-overview', label: 'Security Overview', icon: 'bi-shield-lock-fill', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'audit-explorer', label: 'Audit Log Explorer', icon: 'bi-search', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'role-permission-history', label: 'Role & Permission Changes', icon: 'bi-key', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'assignment-completion-audit', label: 'Assignment & Completion Audit', icon: 'bi-clipboard-check', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'evidence-access-audit', label: 'Evidence Access History', icon: 'bi-camera', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'auth-security-events', label: 'Auth & Threat Events', icon: 'bi-exclamation-diamond', requiredPermissions: [PERMISSIONS.AUDIT_READ] },
    { id: 'export-audit', label: 'Export Audit Reports', icon: 'bi-file-earmark-spreadsheet', requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  ],
};

/**
 * Dynamically filters role navigation items against server-issued effective permissions.
 */
export function buildAuthorizedNavigation(
  role: Role,
  effectivePermissions: readonly string[],
): RoleNavItem[] {
  const candidates = ROLE_NAVIGATION_CONFIG[role] || ROLE_NAVIGATION_CONFIG.citizen;
  const permSet = new Set(effectivePermissions);
  return candidates.filter((item) => {
    if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
    return item.requiredPermissions.every((reqPerm) => permSet.has(reqPerm));
  });
}
