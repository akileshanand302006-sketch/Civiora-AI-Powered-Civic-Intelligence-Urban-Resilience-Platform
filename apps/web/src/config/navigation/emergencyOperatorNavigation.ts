import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const emergencyOperatorNavigation: RoleNavigationItem[] = [
  { id: 'emergency-overview', label: 'Emergency Overview', path: '/emergency/dashboard', icon: 'bi-broadcast', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
  { id: 'critical-incidents', label: 'Critical Incident Queue', path: '/emergency/dashboard?tab=critical-incidents', icon: 'bi-exclamation-triangle-fill', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
  { id: 'emergency-map', label: 'Live Emergency Map', path: '/live-map?filter=emergency', externalPath: '/live-map?filter=emergency', icon: 'bi-geo', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
  { id: 'incident-triage', label: 'Incident Triage', path: '/emergency/dashboard?tab=incident-triage', icon: 'bi-funnel', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.INCIDENT_TRIAGE] },
  { id: 'escalation-centre', label: 'Escalation Centre', path: '/emergency/dashboard?tab=escalation-centre', icon: 'bi-arrow-up-right-circle', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.INCIDENT_ESCALATE] },
  { id: 'department-coordination', label: 'Response Coordination', path: '/emergency/dashboard?tab=department-coordination', icon: 'bi-diagram-3', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE] },
  { id: 'active-responses', label: 'Active Emergency Operations', path: '/emergency/dashboard?tab=active-responses', icon: 'bi-lightning-charge', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT] },
  { id: 'emergency-notifications', label: 'Emergency Notifications', path: '/emergency/dashboard?tab=emergency-notifications', icon: 'bi-bell', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ] },
  { id: 'incident-history', label: 'Incident History', path: '/emergency/dashboard?tab=incident-history', icon: 'bi-clock-history', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.REPORTS_READ_TENANT] },
  { id: 'emergency-reports', label: 'Emergency Reports', path: '/emergency/dashboard?tab=emergency-reports', icon: 'bi-file-earmark-arrow-down', allowedRoles: [ROLES.EMERGENCY_OPERATOR], requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
];
