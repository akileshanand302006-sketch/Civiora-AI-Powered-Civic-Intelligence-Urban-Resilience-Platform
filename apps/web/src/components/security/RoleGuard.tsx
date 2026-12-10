import React from 'react';
import { usePermissions } from '../../auth/PermissionProvider';
import { AccessDenied } from './AccessDenied';
import type { Role } from '../../config/roles';

interface RoleGuardProps {
  allowedRoles: Array<Role | string>;
  children: React.ReactNode;
  fallback?: React.ReactNode;
  renderAccessDenied?: boolean;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({
  allowedRoles,
  children,
  fallback = null,
  renderAccessDenied = false,
}) => {
  const { hasRole } = usePermissions();
  if (!hasRole(...allowedRoles)) {
    return renderAccessDenied ? (
      <AccessDenied requiredDetail={`Allowed roles: ${allowedRoles.join(', ')}`} />
    ) : (
      <>{fallback}</>
    );
  }
  return <>{children}</>;
};
