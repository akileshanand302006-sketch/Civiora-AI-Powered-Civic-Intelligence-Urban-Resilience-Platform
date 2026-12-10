import React from 'react';
import { usePermissions } from '../../auth/PermissionProvider';
import { AccessDenied } from './AccessDenied';
import type { Permission } from '../../config/permissions';

interface PermissionGuardProps {
  permissions: Array<Permission | string>;
  mode?: 'all' | 'any';
  children: React.ReactNode;
  fallback?: React.ReactNode;
  renderAccessDenied?: boolean;
}

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  permissions,
  mode = 'all',
  children,
  fallback = null,
  renderAccessDenied = false,
}) => {
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const allowed =
    mode === 'any' ? hasAnyPermission(...permissions) : hasAllPermissions(...permissions);

  if (!allowed) {
    return renderAccessDenied ? (
      <AccessDenied requiredDetail={`Required permissions (${mode}): ${permissions.join(', ')}`} />
    ) : (
      <>{fallback}</>
    );
  }
  return <>{children}</>;
};
