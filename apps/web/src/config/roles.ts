import {
  ALL_ROLES,
  ROLES,
  ROLE_LABELS,
  ROLE_HIERARCHY,
  ROLE_TO_SPEC_CODE,
  normalizeRole,
  type Role,
  type RoleSpecCode,
} from '@civicpulse/shared';

export {
  ALL_ROLES,
  ROLES,
  ROLE_LABELS,
  ROLE_HIERARCHY,
  ROLE_TO_SPEC_CODE,
  normalizeRole,
  type Role,
  type RoleSpecCode,
};

export const ROLE_ACCENTS: Record<Role, { badge: string; gradient: string; subtitle: string }> = {
  system_admin: {
    badge: '#7DB2FF',
    gradient: 'linear-gradient(135deg, rgba(23,70,162,0.52), rgba(9,23,71,0.72))',
    subtitle: 'Platform Architecture, Tenant Governance & Audit Oversight',
  },
  tenant_admin: {
    badge: '#3B82F6',
    gradient: 'linear-gradient(135deg, rgba(59,130,246,0.34), rgba(13,44,142,0.58))',
    subtitle: 'Municipal Tenant Administration, Departments & SLA Policies',
  },
  manager: {
    badge: '#7DB2FF',
    gradient: 'linear-gradient(135deg, rgba(59,130,246,0.32), rgba(23,70,162,0.54))',
    subtitle: 'Department Dispatch, Eligible Worker Assignment & Approval Gate',
  },
  officer: {
    badge: '#E6F0FF',
    gradient: 'linear-gradient(135deg, rgba(125,178,255,0.22), rgba(9,23,71,0.68))',
    subtitle: 'Report Verification, Classification Review & Operational Monitoring',
  },
  field_worker: {
    badge: '#30D158',
    gradient: 'linear-gradient(135deg, rgba(48,209,88,0.20), rgba(13,44,142,0.45))',
    subtitle: 'Mobile-First Field Execution, Time Sessions & Completion Evidence',
  },
  citizen: {
    badge: '#7DB2FF',
    gradient: 'linear-gradient(135deg, rgba(59,130,246,0.26), rgba(9,23,71,0.58))',
    subtitle: 'Civic Issue Reporting, Live Progress Tracking & Resolution Feedback',
  },
  emergency_operator: {
    badge: '#FF453A',
    gradient: 'linear-gradient(135deg, rgba(255,69,58,0.24), rgba(9,23,71,0.62))',
    subtitle: 'Critical Hazard Command, Cross-Department Coordination & Escalation',
  },
  moderator: {
    badge: '#FF9F0A',
    gradient: 'linear-gradient(135deg, rgba(255,159,10,0.22), rgba(13,44,142,0.48))',
    subtitle: 'Report Quality Triage, Duplicate Clustering & Content Moderation',
  },
  security_auditor: {
    badge: '#7DB2FF',
    gradient: 'linear-gradient(135deg, rgba(23,70,162,0.45), rgba(9,23,71,0.72))',
    subtitle: 'Independent Read-Only Audit Trail, Auth Monitoring & Compliance',
  },
};
