import React from 'react';
import {
  ALL_ROLES,
  ROLE_LABELS,
  ROLE_ICONS,
  getRoleAccountLimit,
  type Role,
} from '@civicpulse/shared';
import { SpecularButton } from '../reactbits';

export interface RoleQuotaInfo {
  role: Role;
  label: string;
  icon: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
  available: boolean;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  type: string;
}

interface RoleSelectorGridProps {
  selectedRole: Role | 'auto';
  onSelectRole: (role: Role | 'auto') => void;
  roles: RoleQuotaInfo[];
  loading?: boolean;
  allowAuto?: boolean;
  disableFullRoles?: boolean;
}

const ROLE_ORDER: Role[] = [
  'citizen',
  'field_worker',
  'officer',
  'manager',
  'emergency_operator',
  'moderator',
  'tenant_admin',
  'system_admin',
  'security_auditor',
];

export function buildFallbackRoleList(): RoleQuotaInfo[] {
  return ROLE_ORDER.filter((r) => ALL_ROLES.includes(r)).map((role) => {
    const limit = getRoleAccountLimit(role);
    return {
      role,
      label: ROLE_LABELS[role],
      icon: ROLE_ICONS[role],
      limit,
      used: 0,
      remaining: limit,
      unlimited: limit === null,
      available: true,
    };
  });
}

export function formatApiError(err: any, fallback: string): string {
  const errObj = err?.response?.data?.error;
  if (!errObj) {
    return err?.message || fallback;
  }
  const details = errObj.details;
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const parts = Object.entries(details)
      .filter(([, v]) => typeof v === 'string' || Array.isArray(v))
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
    if (parts.length > 0) {
      return parts.join(' • ');
    }
  }
  return errObj.message || fallback;
}

export const RoleSelectorGrid: React.FC<RoleSelectorGridProps> = ({
  selectedRole,
  onSelectRole,
  roles,
  loading = false,
  allowAuto = false,
  disableFullRoles = false,
}) => {
  const displayRoles = roles.length > 0 ? roles : buildFallbackRoleList();
  const orderedRoles = [...displayRoles].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
  );

  return (
    <div>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <label className="form-label mb-0 fw-semibold small text-light">
          Choose Role
        </label>
        <span className="small text-secondary" style={{ fontSize: '0.75rem' }}>
          {loading
            ? 'Loading seat counts...'
            : 'Limit: 3 accounts/role (Citizen & Field Worker unlimited)'}
        </span>
      </div>

      {allowAuto && (
        <SpecularButton
          type="button"
          size="sm"
          radius={14}
          tint={selectedRole === 'auto' ? '#3B82F6' : '#0D2C8E'}
          tintOpacity={selectedRole === 'auto' ? 0.36 : 0.28}
          blur={16}
          textColor="#E6F0FF"
          lineColor="#7DB2FF"
          baseColor={selectedRole === 'auto' ? '#3B82F6' : '#1746A2'}
          intensity={selectedRole === 'auto' ? 1 : 0.7}
          idleIntensity={selectedRole === 'auto' ? 0.55 : 0.24}
          onClick={() => onSelectRole('auto')}
          className="w-100 mb-2 justify-content-between px-3 py-2"
        >
          <span className="d-flex align-items-center gap-2 small fw-medium">
            <i className="bi bi-magic text-info" />
            <span>Auto-detect my registered role</span>
          </span>
          <span className="badge rounded-pill bg-primary bg-opacity-30 text-light">
            Any Role
          </span>
        </SpecularButton>
      )}

      <div className="row g-2">
        {orderedRoles.map((item) => {
          const isSelected = selectedRole === item.role;
          const isFull = !item.unlimited && (item.remaining ?? 0) <= 0;
          const isDisabled = disableFullRoles && isFull;

          let badgeBg = 'rgba(125, 178, 255, 0.18)';
          let badgeColor = '#7DB2FF';
          let badgeText = `${item.remaining ?? 0}/${item.limit ?? 3} left`;

          if (item.unlimited) {
            badgeBg = 'rgba(48, 209, 88, 0.16)';
            badgeColor = '#30D158';
            badgeText = 'Unlimited';
          } else if (isFull) {
            badgeBg = 'rgba(255, 69, 58, 0.18)';
            badgeColor = '#FF6961';
            badgeText = `0/${item.limit ?? 3} left`;
          } else if ((item.remaining ?? 0) === 1) {
            badgeBg = 'rgba(255, 159, 10, 0.18)';
            badgeColor = '#FFB340';
            badgeText = `1/${item.limit ?? 3} left`;
          }

          return (
            <div className="col-12 col-sm-6 col-md-4" key={item.role}>
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => onSelectRole(item.role)}
                className="w-100 text-start p-2 rounded-3 h-100 d-flex flex-column justify-content-between gap-1"
                style={{
                  background: isSelected
                    ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.44), rgba(13, 44, 142, 0.68))'
                    : 'linear-gradient(135deg, rgba(23, 70, 162, 0.28), rgba(9, 23, 71, 0.56))',
                  backdropFilter: 'blur(16px)',
                  WebkitBackdropFilter: 'blur(16px)',
                  border: 'none',
                  boxShadow: isSelected
                    ? '0 0 0 1px rgba(59, 130, 246, 0.6), 0 8px 22px -6px rgba(59, 130, 246, 0.42)'
                    : '0 4px 12px -4px rgba(3, 8, 28, 0.48)',
                  color: isDisabled ? '#5F8AD1' : '#E6F0FF',
                  opacity: isDisabled ? 0.55 : 1,
                  cursor: isDisabled ? 'not-allowed' : 'pointer',
                  transition: 'all 0.18s ease',
                }}
              >
                <div className="d-flex align-items-center justify-content-between gap-1 w-100">
                  <i
                    className={`bi ${item.icon}`}
                    style={{
                      color: isSelected ? '#7DB2FF' : '#A9C5F5',
                      fontSize: '0.95rem',
                    }}
                  />
                  <span
                    className="badge rounded-pill fw-semibold"
                    style={{
                      background: badgeBg,
                      color: badgeColor,
                      fontSize: '0.67rem',
                      padding: '0.22rem 0.48rem',
                    }}
                  >
                    {badgeText}
                  </span>
                </div>
                <div className="fw-semibold" style={{ fontSize: '0.78rem', lineHeight: 1.2 }}>
                  {item.label}
                </div>
                <div className="text-secondary" style={{ fontSize: '0.68rem' }}>
                  {item.unlimited
                    ? `${item.used} active • No limit`
                    : `${item.used}/${item.limit ?? 3} used • ${item.remaining ?? 0} remaining`}
                </div>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
