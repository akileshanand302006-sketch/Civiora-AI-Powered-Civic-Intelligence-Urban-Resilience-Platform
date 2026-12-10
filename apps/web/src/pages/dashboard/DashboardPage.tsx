import React from 'react';
import { useAuthStore, type AuthUser } from '../../stores/authStore';
import { normalizeRole } from '../../config/roles';
import { AccessDenied } from '../../components/security/AccessDenied';
import { SystemAdminDashboard } from '../../dashboards/SystemAdminDashboard';
import { TenantAdminDashboard } from '../../dashboards/TenantAdminDashboard';
import { DepartmentManagerDashboard } from '../../dashboards/DepartmentManagerDashboard';
import { DepartmentOfficerDashboard } from '../../dashboards/DepartmentOfficerDashboard';
import { FieldWorkerDashboard } from '../../dashboards/FieldWorkerDashboard';
import { CitizenDashboard } from '../../dashboards/CitizenDashboard';
import { EmergencyOperatorDashboard } from '../../dashboards/EmergencyOperatorDashboard';
import { ModeratorDashboard } from '../../dashboards/ModeratorDashboard';
import { SecurityAuditorDashboard } from '../../dashboards/SecurityAuditorDashboard';

export const DashboardPage: React.FC = () => {
  const user = useAuthStore((s: { user: AuthUser | null }) => s.user);
  if (!user) {
    return <AccessDenied title="Session Required" message="Sign in to view your Civiora role dashboard." />;
  }

  const role = normalizeRole(user.role);
  switch (role) {
    case 'system_admin':
      return <SystemAdminDashboard />;
    case 'tenant_admin':
      return <TenantAdminDashboard />;
    case 'manager':
      return <DepartmentManagerDashboard />;
    case 'officer':
      return <DepartmentOfficerDashboard />;
    case 'field_worker':
      return <FieldWorkerDashboard />;
    case 'citizen':
      return <CitizenDashboard />;
    case 'emergency_operator':
      return <EmergencyOperatorDashboard />;
    case 'moderator':
      return <ModeratorDashboard />;
    case 'security_auditor':
      return <SecurityAuditorDashboard />;
    default:
      return <AccessDenied requiredDetail={`Unrecognized role: ${String(user.role)}`} />;
  }
};
