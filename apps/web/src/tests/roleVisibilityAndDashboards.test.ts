// ============================================================
// Civiora — Part 16 Frontend Role Navigation & Visibility Tests
// Ensures all 9 roles only expose authorized features
// ============================================================

import { describe, it, expect } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS, resolveEffectivePermissions } from '../config/permissions';
import { ALL_ROLES } from '../config/roles';
import { buildAuthorizedNavigation, ROLE_NAVIGATION_CONFIG } from '../config/roleNavigation';
import {
  ROLE_DASHBOARD_PATHS,
  getDashboardPathForRole,
  resolveRoleSidebarNav,
  resolveTopNavbarLinks,
} from '../config/navigation/navigationResolver';
import { buildFallbackRoleList, formatApiError } from '../components/auth/RoleSelectorGrid';

describe('Role-Based UI Navigation & Feature Visibility Matrix', () => {
  it('defines navigation configurations for all 9 authoritative roles', () => {
    expect(ALL_ROLES.length).toBe(9);
    for (const role of ALL_ROLES) {
      expect(ROLE_NAVIGATION_CONFIG[role]).toBeDefined();
      expect(ROLE_NAVIGATION_CONFIG[role].length).toBeGreaterThanOrEqual(5);
    }
  });

  it('gives SYSTEM_ADMIN platform-level controls while isolating TENANT_ADMIN from global tenants & AI settings', () => {
    const sysIds = buildAuthorizedNavigation('system_admin', ROLE_PERMISSIONS.system_admin).map((n) => n.id);
    expect(sysIds).toContain('tenant-management');
    expect(sysIds).toContain('role-management');
    expect(sysIds).toContain('ai-management');
    expect(sysIds).toContain('audit-logs');

    const tenantIds = buildAuthorizedNavigation('tenant_admin', ROLE_PERMISSIONS.tenant_admin).map((n) => n.id);
    expect(tenantIds).toContain('departments');
    expect(tenantIds).toContain('sla-configuration');
    expect(tenantIds).not.toContain('tenant-management');
    expect(tenantIds).not.toContain('ai-management');
  });

  it('restricts DEPARTMENT_MANAGER to department dispatch/approval without global role/tenant controls', () => {
    const mgrIds = buildAuthorizedNavigation('manager', ROLE_PERMISSIONS.manager).map((n) => n.id);
    expect(mgrIds).toContain('worker-assignment');
    expect(mgrIds).toContain('completion-approvals');
    expect(mgrIds).toContain('rework-queue');
    expect(mgrIds).not.toContain('role-management');
    expect(mgrIds).not.toContain('tenant-management');
  });

  it('hides Completion Review from DEPARTMENT_OFFICER unless server grants delegated permission', () => {
    const baseOfficerIds = buildAuthorizedNavigation('officer', ROLE_PERMISSIONS.officer).map((n) => n.id);
    expect(baseOfficerIds).toContain('report-verification');
    expect(baseOfficerIds).toContain('job-monitoring');
    expect(baseOfficerIds).not.toContain('completion-review');
    expect(baseOfficerIds).not.toContain('worker-assignment');

    const delegatedPerms = resolveEffectivePermissions('officer', [PERMISSIONS.JOBS_REVIEW_COMPLETION]);
    const delegatedIds = buildAuthorizedNavigation('officer', delegatedPerms).map((n) => n.id);
    expect(delegatedIds).toContain('completion-review');
  });

  it('isolates FIELD_WORKER from worker assignment, approval, and moderation screens', () => {
    const workerIds = buildAuthorizedNavigation('field_worker', ROLE_PERMISSIONS.field_worker).map((n) => n.id);
    expect(workerIds).toContain('new-assignments');
    expect(workerIds).toContain('in-progress');
    expect(workerIds).toContain('paused-jobs');
    expect(workerIds).toContain('rework-requests');
    expect(workerIds).not.toContain('worker-assignment');
    expect(workerIds).not.toContain('completion-approvals');
    expect(workerIds).not.toContain('role-management');
  });

  it('isolates CITIZEN from internal management, worker, moderator, and audit tools', () => {
    const citIds = buildAuthorizedNavigation('citizen', ROLE_PERMISSIONS.citizen).map((n) => n.id);
    expect(citIds).toContain('report-issue');
    expect(citIds).toContain('my-reports');
    expect(citIds).toContain('track-issues');
    expect(citIds).not.toContain('worker-assignment');
    expect(citIds).not.toContain('audit-logs');
    expect(citIds).not.toContain('completion-approvals');
  });

  it('enforces read-only auditor view and scoped emergency/moderator views', () => {
    const emIds = buildAuthorizedNavigation('emergency_operator', ROLE_PERMISSIONS.emergency_operator).map((n) => n.id);
    expect(emIds).toContain('critical-incidents');
    expect(emIds).toContain('department-coordination');
    expect(emIds).not.toContain('tenant-management');

    const modIds = buildAuthorizedNavigation('moderator', ROLE_PERMISSIONS.moderator).map((n) => n.id);
    expect(modIds).toContain('pending-reviews');
    expect(modIds).toContain('duplicate-reports');
    expect(modIds).not.toContain('worker-assignment');
    expect(modIds).not.toContain('completion-approvals');

    const audIds = buildAuthorizedNavigation('security_auditor', ROLE_PERMISSIONS.security_auditor).map((n) => n.id);
    expect(audIds).toContain('audit-explorer');
    expect(audIds).toContain('export-audit');
    expect(audIds).not.toContain('report-issue');
    expect(audIds).not.toContain('worker-assignment');
  });

  it('configures 3-seat quota display for all roles except field_worker and citizen, and formats field validation details', () => {
    const fallback = buildFallbackRoleList();
    expect(fallback.length).toBe(9);
    for (const item of fallback) {
      if (item.role === 'citizen' || item.role === 'field_worker') {
        expect(item.unlimited).toBe(true);
        expect(item.limit).toBeNull();
      } else {
        expect(item.unlimited).toBe(false);
        expect(item.limit).toBe(3);
        expect(item.remaining).toBe(3);
      }
    }

    const formatted = formatApiError(
      { response: { data: { error: { message: 'Request validation failed', details: { password: 'Password must contain a number' } } } } },
      'Fallback',
    );
    expect(formatted).toContain('password: Password must contain a number');
  });

  it('maps every role to a distinct dashboard route and filters top navbar destinations strictly by permission', () => {
    expect(Object.keys(ROLE_DASHBOARD_PATHS).length).toBe(9);
    expect(getDashboardPathForRole('SYSTEM_ADMIN')).toBe('/admin/dashboard');
    expect(getDashboardPathForRole('TENANT_ADMIN')).toBe('/tenant/dashboard');
    expect(getDashboardPathForRole('DEPARTMENT_MANAGER')).toBe('/manager/dashboard');
    expect(getDashboardPathForRole('DEPARTMENT_OFFICER')).toBe('/officer/dashboard');
    expect(getDashboardPathForRole('FIELD_WORKER')).toBe('/worker/dashboard');
    expect(getDashboardPathForRole('CITIZEN')).toBe('/citizen/dashboard');
    expect(getDashboardPathForRole('EMERGENCY_OPERATOR')).toBe('/emergency/dashboard');
    expect(getDashboardPathForRole('MODERATOR')).toBe('/moderator/dashboard');
    expect(getDashboardPathForRole('SECURITY_AUDITOR')).toBe('/auditor/dashboard');

    // Security auditor never sees 'Report Issue' or 'Live Map' in top navbar
    const auditorTopIds = resolveTopNavbarLinks(true, 'security_auditor', ROLE_PERMISSIONS.security_auditor).map((i) => i.id);
    expect(auditorTopIds).not.toContain('report-issue');
    expect(auditorTopIds).not.toContain('live-map');
    expect(auditorTopIds).toContain('command-center');

    // Moderator never sees 'Report Issue'
    const modTopIds = resolveTopNavbarLinks(true, 'moderator', ROLE_PERMISSIONS.moderator).map((i) => i.id);
    expect(modTopIds).not.toContain('report-issue');

    // Citizen sees 'Report Issue' & 'Live Map' & their own /citizen/dashboard workspace
    const citTop = resolveTopNavbarLinks(true, 'citizen', ROLE_PERMISSIONS.citizen);
    expect(citTop.map((i) => i.id)).toContain('report-issue');
    expect(citTop.find((i) => i.id === 'command-center')?.to).toBe('/citizen/dashboard');

    // Every sidebar nav resolves exclusively items matching that role
    for (const r of ALL_ROLES) {
      const items = resolveRoleSidebarNav(r, ROLE_PERMISSIONS[r]);
      expect(items.every((it) => it.allowedRoles.includes(r))).toBe(true);
    }
  });
});
