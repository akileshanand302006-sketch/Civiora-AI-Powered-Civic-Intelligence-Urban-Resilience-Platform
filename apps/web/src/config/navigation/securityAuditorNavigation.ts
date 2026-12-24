import { PERMISSIONS, ROLES } from '@civicpulse/shared';
import type { RoleNavigationItem } from './types';

export const securityAuditorNavigation: RoleNavigationItem[] = [
  { id: 'security-overview', label: 'Security Overview', path: '/auditor/dashboard', icon: 'bi-shield-lock-fill', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'audit-explorer', label: 'Audit Logs', path: '/auditor/dashboard?tab=audit-explorer', icon: 'bi-search', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'auth-security-events', label: 'Login Activity', path: '/auditor/dashboard?tab=auth-security-events', icon: 'bi-door-open', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'evidence-access-audit', label: 'Access History', path: '/auditor/dashboard?tab=evidence-access-audit', icon: 'bi-camera', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'role-permission-history', label: 'Permission Change History', path: '/auditor/dashboard?tab=role-permission-history', icon: 'bi-key', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.AUDIT_READ] },
  { id: 'assignment-completion-audit', label: 'Security Events', path: '/auditor/dashboard?tab=assignment-completion-audit', icon: 'bi-clipboard-check', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.SECURITY_VIEW] },
  { id: 'suspicious-activity', label: 'Suspicious Activity', path: '/auditor/dashboard?tab=suspicious-activity', icon: 'bi-exclamation-diamond', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.SECURITY_VIEW] },
  { id: 'export-audit', label: 'Compliance Reports', path: '/auditor/dashboard?tab=export-audit', icon: 'bi-file-earmark-spreadsheet', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
  { id: 'export-records', label: 'Export Audit Records', path: '/auditor/dashboard?tab=export-records', icon: 'bi-download', allowedRoles: [ROLES.SECURITY_AUDITOR], requiredPermissions: [PERMISSIONS.REPORTS_EXPORT] },
];
