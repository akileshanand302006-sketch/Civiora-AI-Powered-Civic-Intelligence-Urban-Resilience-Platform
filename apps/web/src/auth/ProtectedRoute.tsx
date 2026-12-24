import React from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useLocationStore } from '../stores/locationStore';
import { usePermissions } from '../auth/PermissionProvider';
import { GlassSurface } from '../design-system/components';
import { sanitizeInternalRedirect } from '../utils/authValidation';
import { getDashboardPathForRole } from '../config/navigation/navigationResolver';
import type { Role } from '../config/roles';
import type { Permission } from '../config/permissions';

interface ProtectedRouteProps {
  children?: React.ReactNode;
  allowedRoles?: Array<Role | string>;
  requiredPermissions?: Array<Permission | string>;
}

/**
 * Guards authenticated and role/permission-scoped routes.
 * Silently redirects unauthorized manual URL visits directly to the user's
 * verified role dashboard — never rendering restricted page content or exposure banners.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  allowedRoles,
  requiredPermissions,
}) => {
  const { isAuthenticated, isLoading, user } = useAuthStore();
  const { role, hasRole, hasAllPermissions } = usePermissions();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="d-flex align-items-center justify-content-center py-5" style={{ minHeight: '60vh' }}>
        <GlassSurface tier="medium" depth="subtle" className="p-4 text-center" style={{ borderRadius: '18px' }}>
          <div className="spinner-border text-info mb-2" role="status" />
          <div className="small text-secondary">Verifying authenticated Civiora session...</div>
        </GlassSurface>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  const ownDashboard = getDashboardPathForRole(role || user?.role);

  if (allowedRoles && allowedRoles.length > 0 && !hasRole(...allowedRoles)) {
    return <Navigate to={ownDashboard} replace />;
  }

  if (requiredPermissions && requiredPermissions.length > 0 && !hasAllPermissions(...requiredPermissions)) {
    return <Navigate to={ownDashboard} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

export const GuestRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, user } = useAuthStore();
  const [searchParams] = useSearchParams();

  if (isLoading) {
    return (
      <div className="d-flex align-items-center justify-content-center py-5" style={{ minHeight: '60vh' }}>
        <GlassSurface tier="medium" depth="subtle" className="p-4 text-center" style={{ borderRadius: '18px' }}>
          <div className="spinner-border text-info mb-2" role="status" />
          <div className="small text-secondary">Checking session state...</div>
        </GlassSurface>
      </div>
    );
  }

  if (isAuthenticated) {
    const fallback = getDashboardPathForRole(user?.role);
    const target = sanitizeInternalRedirect(searchParams.get('redirect'), fallback);
    return <Navigate to={target === '/dashboard' ? fallback : target} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};

export const LocationRequiredRoute: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { selectedLocation } = useLocationStore();
  const location = useLocation();

  if (!selectedLocation && location.pathname !== '/setup-location') {
    return <Navigate to={`/setup-location?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};
