// ============================================================
// Role Definitions
// ============================================================

export const ROLES = {
  CITIZEN: 'citizen',
  FIELD_WORKER: 'field_worker',
  OFFICER: 'officer',
  MANAGER: 'manager',
  EMERGENCY_OPERATOR: 'emergency_operator',
  MODERATOR: 'moderator',
  TENANT_ADMIN: 'tenant_admin',
  SYSTEM_ADMIN: 'system_admin',
  SECURITY_AUDITOR: 'security_auditor',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LABELS: Record<Role, string> = {
  citizen: 'Citizen',
  field_worker: 'Field Worker',
  officer: 'Department Officer',
  manager: 'Department Manager',
  emergency_operator: 'Emergency Operator',
  moderator: 'Moderator',
  tenant_admin: 'Tenant Administrator',
  system_admin: 'System Administrator',
  security_auditor: 'Security Auditor',
};

export const ROLE_ICONS: Record<Role, string> = {
  citizen: 'bi-person',
  field_worker: 'bi-tools',
  officer: 'bi-building',
  manager: 'bi-graph-up',
  emergency_operator: 'bi-exclamation-triangle',
  moderator: 'bi-shield-check',
  tenant_admin: 'bi-gear',
  system_admin: 'bi-terminal',
  security_auditor: 'bi-lock',
};

/** Hierarchy level — higher number = more authority */
export const ROLE_HIERARCHY: Record<Role, number> = {
  citizen: 0,
  field_worker: 1,
  officer: 2,
  manager: 3,
  emergency_operator: 3,
  moderator: 3,
  tenant_admin: 4,
  system_admin: 5,
  security_auditor: 4,
};

/** Roles that can self-register */
export const SELF_REGISTERABLE_ROLES: Role[] = [
  ROLES.CITIZEN,
];

/** Roles that require admin provisioning */
export const ADMIN_PROVISIONED_ROLES: Role[] = [
  ROLES.FIELD_WORKER,
  ROLES.OFFICER,
  ROLES.MANAGER,
  ROLES.EMERGENCY_OPERATOR,
  ROLES.MODERATOR,
  ROLES.TENANT_ADMIN,
  ROLES.SYSTEM_ADMIN,
  ROLES.SECURITY_AUDITOR,
];

/** Canonical uppercase role codes matching security/RBAC policy specs */
export const ROLE_SPEC_CODES = {
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
  TENANT_ADMIN: 'TENANT_ADMIN',
  DEPARTMENT_MANAGER: 'DEPARTMENT_MANAGER',
  DEPARTMENT_OFFICER: 'DEPARTMENT_OFFICER',
  FIELD_WORKER: 'FIELD_WORKER',
  CITIZEN: 'CITIZEN',
  EMERGENCY_OPERATOR: 'EMERGENCY_OPERATOR',
  MODERATOR: 'MODERATOR',
  SECURITY_AUDITOR: 'SECURITY_AUDITOR',
} as const;

export type RoleSpecCode = (typeof ROLE_SPEC_CODES)[keyof typeof ROLE_SPEC_CODES];

export const ROLE_TO_SPEC_CODE: Record<Role, RoleSpecCode> = {
  system_admin: 'SYSTEM_ADMIN',
  tenant_admin: 'TENANT_ADMIN',
  manager: 'DEPARTMENT_MANAGER',
  officer: 'DEPARTMENT_OFFICER',
  field_worker: 'FIELD_WORKER',
  citizen: 'CITIZEN',
  emergency_operator: 'EMERGENCY_OPERATOR',
  moderator: 'MODERATOR',
  security_auditor: 'SECURITY_AUDITOR',
};

const SPEC_CODE_TO_ROLE: Record<string, Role> = {
  SYSTEM_ADMIN: 'system_admin',
  TENANT_ADMIN: 'tenant_admin',
  DEPARTMENT_MANAGER: 'manager',
  MANAGER: 'manager',
  DEPARTMENT_OFFICER: 'officer',
  OFFICER: 'officer',
  FIELD_WORKER: 'field_worker',
  CITIZEN: 'citizen',
  EMERGENCY_OPERATOR: 'emergency_operator',
  MODERATOR: 'moderator',
  SECURITY_AUDITOR: 'security_auditor',
};

export function normalizeRole(input?: string | null): Role | null {
  if (!input) return null;
  const trimmed = input.trim();
  if ((ALL_ROLES as string[]).includes(trimmed)) {
    return trimmed as Role;
  }
  const upper = trimmed.toUpperCase();
  return SPEC_CODE_TO_ROLE[upper] ?? null;
}

export const ALL_ROLES: Role[] = Object.values(ROLES);

/** Roles with unlimited accounts; all other operational/admin roles are capped at 3 per municipality */
export const UNLIMITED_ROLES: readonly Role[] = [ROLES.CITIZEN, ROLES.FIELD_WORKER];

export const RESTRICTED_ROLE_LIMIT = 3;

export function isUnlimitedRole(role: Role): boolean {
  return UNLIMITED_ROLES.includes(role);
}

export function getRoleAccountLimit(role: Role): number | null {
  return isUnlimitedRole(role) ? null : RESTRICTED_ROLE_LIMIT;
}
