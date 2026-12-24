import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering failure' };
  }

  componentDidCatch(error: Error) {
    console.error('[Civiora UI ErrorBoundary]:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-vh-100 d-flex align-items-center justify-content-center p-4" style={{ background: '#091747', color: '#E6F0FF' }}>
          <div className="p-4 rounded-4 text-center" style={{ maxWidth: 460, background: 'rgba(13, 44, 142, 0.55)' }}>
            <h5 className="fw-bold mb-2">Workspace Recovery Needed</h5>
            <p className="small text-secondary mb-3">{this.state.message}</p>
            <button
              type="button"
              className="btn btn-primary btn-sm rounded-pill px-4"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

import { ROLES } from '@civicpulse/shared';
import { AuthProvider } from './auth/AuthProvider';
import { PermissionProvider } from './auth/PermissionProvider';
import { LocationProvider } from './contexts/LocationContext';
import { ProtectedRoute, GuestRoute, LocationRequiredRoute } from './auth/ProtectedRoute';
import { PERMISSIONS } from './config/permissions';
import { PublicLayout } from './layouts/PublicLayout';
import { LandingPage } from './pages/landing/LandingPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { MfaVerifyPage } from './pages/auth/MfaVerifyPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { VerifyEmailPage } from './pages/auth/VerifyEmailPage';
import { UnauthorizedPage } from './pages/auth/UnauthorizedPage';
import { SessionExpiredPage } from './pages/auth/SessionExpiredPage';
import { LocationSetupPage } from './pages/location/LocationSetupPage';
import { ContactPage } from './pages/contact/ContactPage';
import { ReportIncidentPage } from './pages/citizen/ReportIncidentPage';
import { LiveCityMapPage } from './pages/map/LiveCityMapPage';
import { IntelligenceWorkspacePage } from './pages/intelligence/IntelligenceWorkspacePage';
import { RoleDashboardRedirect } from './routes/RoleBasedRouter';
import { SystemAdminDashboard } from './dashboards/SystemAdminDashboard';
import { TenantAdminDashboard } from './dashboards/TenantAdminDashboard';
import { DepartmentManagerDashboard } from './dashboards/DepartmentManagerDashboard';
import { DepartmentOfficerDashboard } from './dashboards/DepartmentOfficerDashboard';
import { FieldWorkerDashboard } from './dashboards/FieldWorkerDashboard';
import { CitizenDashboard } from './dashboards/CitizenDashboard';
import { EmergencyOperatorDashboard } from './dashboards/EmergencyOperatorDashboard';
import { ModeratorDashboard } from './dashboards/ModeratorDashboard';
import { SecurityAuditorDashboard } from './dashboards/SecurityAuditorDashboard';
import { GlassNotificationCapsule } from './design-system/components/GlassNotificationCapsule';
import { useToastStore } from './stores/toastStore';
import { useAuthStore } from './stores/authStore';

const IdentityBoundRoutes: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const userId = useAuthStore((s) => s.user?.id || 'guest');
  return <React.Fragment key={userId}>{children}</React.Fragment>;
};

export const App: React.FC = () => {
  const { toasts, removeToast } = useToastStore();

  return (
    <AppErrorBoundary>
      <AuthProvider>
        <PermissionProvider>
          <LocationProvider>
            <IdentityBoundRoutes>
            <Routes>
              <Route element={<PublicLayout />}>
                {/* Public Routes */}
                <Route path="/" element={<LandingPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
                <Route path="/register" element={<GuestRoute><RegisterPage /></GuestRoute>} />
                <Route path="/mfa" element={<MfaVerifyPage />} />
                <Route path="/forgot-password" element={<GuestRoute><ForgotPasswordPage /></GuestRoute>} />
                <Route path="/reset-password" element={<GuestRoute><ResetPasswordPage /></GuestRoute>} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/unauthorized" element={<UnauthorizedPage />} />
                <Route path="/session-expired" element={<SessionExpiredPage />} />

                {/* Authenticated Route: Location Setup */}
                <Route
                  path="/setup-location"
                  element={
                    <ProtectedRoute>
                      <LocationSetupPage />
                    </ProtectedRoute>
                  }
                />

                {/* Legacy /dashboard resolves automatically to caller's dedicated role route */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <RoleDashboardRedirect />
                    </ProtectedRoute>
                  }
                />

                {/* ── Nine Separate Role-Protected Dashboard Routes ─────────── */}
                <Route
                  path="/admin/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.SYSTEM_ADMIN]}>
                      <LocationRequiredRoute><SystemAdminDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/tenant/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.TENANT_ADMIN]}>
                      <LocationRequiredRoute><TenantAdminDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/manager/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.MANAGER]}>
                      <LocationRequiredRoute><DepartmentManagerDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/officer/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.OFFICER]}>
                      <LocationRequiredRoute><DepartmentOfficerDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/worker/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.FIELD_WORKER]}>
                      <LocationRequiredRoute><FieldWorkerDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/citizen/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.CITIZEN]}>
                      <LocationRequiredRoute><CitizenDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/emergency/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.EMERGENCY_OPERATOR]}>
                      <LocationRequiredRoute><EmergencyOperatorDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/moderator/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.MODERATOR]}>
                      <LocationRequiredRoute><ModeratorDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/auditor/dashboard"
                  element={
                    <ProtectedRoute allowedRoles={[ROLES.SECURITY_AUDITOR]}>
                      <LocationRequiredRoute><SecurityAuditorDashboard /></LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />

                {/* Citizen / Authorized Issue Reporting */}
                <Route
                  path="/report"
                  element={
                    <ProtectedRoute requiredPermissions={[PERMISSIONS.REPORTS_CREATE]}>
                      <LocationRequiredRoute>
                        <ReportIncidentPage />
                      </LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />

                {/* Geospatial Command Map */}
                <Route
                  path="/live-map"
                  element={
                    <ProtectedRoute
                      allowedRoles={[
                        ROLES.SYSTEM_ADMIN,
                        ROLES.TENANT_ADMIN,
                        ROLES.MANAGER,
                        ROLES.OFFICER,
                        ROLES.FIELD_WORKER,
                        ROLES.CITIZEN,
                        ROLES.EMERGENCY_OPERATOR,
                      ]}
                    >
                      <LocationRequiredRoute>
                        <LiveCityMapPage />
                      </LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />

                {/* Dedicated Full-Screen Civiora AI Operations Workspace */}
                <Route
                  path="/intelligence"
                  element={
                    <ProtectedRoute>
                      <LocationRequiredRoute>
                        <IntelligenceWorkspacePage />
                      </LocationRequiredRoute>
                    </ProtectedRoute>
                  }
                />

                <Route path="/analytics" element={<Navigate to="/dashboard" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
            </IdentityBoundRoutes>
            <GlassNotificationCapsule notifications={toasts} onDismiss={removeToast} />
          </LocationProvider>
        </PermissionProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
};

export default App;
