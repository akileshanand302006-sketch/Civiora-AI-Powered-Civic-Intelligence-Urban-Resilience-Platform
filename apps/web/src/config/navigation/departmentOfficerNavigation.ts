import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const departmentOfficerNavigation: RoleNavigationItem[] = [
  { id: 'officer-overview', label: 'Overview', path: '/officer/dashboard', icon: 'bi-clipboard2-pulse', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'report-verification', label: 'Verification Queue', path: '/officer/dashboard?tab=report-verification', icon: 'bi-check2-square', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_VERIFY] },
  { id: 'incoming-reports', label: 'Incident Details', path: '/officer/dashboard?tab=incoming-reports', icon: 'bi-inbox', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'ai-analysis-review', label: 'AI Analysis Review', path: '/officer/dashboard?tab=ai-analysis-review', icon: 'bi-stars', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_VERIFY] },
  { id: 'evidence-inspection', label: 'Evidence Inspection', path: '/officer/dashboard?tab=evidence-inspection', icon: 'bi-camera', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.EVIDENCE_REVIEW] },
  { id: 'duplicate-reports', label: 'Duplicate Reports', path: '/officer/dashboard?tab=duplicate-reports', icon: 'bi-files', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'job-monitoring', label: 'Job Monitoring', path: '/officer/dashboard?tab=job-monitoring', icon: 'bi-eye', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'escalations', label: 'Escalated Incidents', path: '/officer/dashboard?tab=escalations', icon: 'bi-arrow-up-right-circle', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.INCIDENT_ESCALATE] },
  { id: 'verified-reports', label: 'Verified Reports', path: '/officer/dashboard?tab=verified-reports', icon: 'bi-patch-check', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'rejected-reports', label: 'Rejected Reports', path: '/officer/dashboard?tab=rejected-reports', icon: 'bi-x-circle', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.REPORTS_READ_DEPARTMENT] },
  { id: 'department-map', label: 'Department Map', path: '/live-map', externalPath: '/live-map', icon: 'bi-map', allowedRoles: [ROLES.OFFICER] },
  { id: 'verification-analytics', label: 'Verification Analytics', path: '/officer/dashboard?tab=verification-analytics', icon: 'bi-bar-chart', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.ANALYTICS_READ] },
  { id: 'notifications', label: 'Notifications', path: '/officer/dashboard?tab=notifications', icon: 'bi-bell', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  // Only visible when delegated explicitly by backend
  { id: 'completion-review', label: 'Completion Review', path: '/officer/dashboard?tab=completion-review', icon: 'bi-clipboard-check', allowedRoles: [ROLES.OFFICER], requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION] },
];
