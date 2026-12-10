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
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { GlassNotificationCapsule } from './design-system/components/GlassNotificationCapsule';
import { useToastStore } from './stores/toastStore';

export const App: React.FC = () => {
  const { toasts, removeToast } = useToastStore();

  return (
    <AppErrorBoundary>
      <AuthProvider>
        <PermissionProvider>
          <LocationProvider>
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

            {/* Role-Based Command Center Dashboard */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <LocationRequiredRoute>
                    <DashboardPage />
                  </LocationRequiredRoute>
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
                <ProtectedRoute>
                  <LocationRequiredRoute>
                    <LiveCityMapPage />
                  </LocationRequiredRoute>
                </ProtectedRoute>
              }
            />

            <Route path="/analytics" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          </Routes>
            <GlassNotificationCapsule notifications={toasts} onDismiss={removeToast} />
          </LocationProvider>
        </PermissionProvider>
      </AuthProvider>
    </AppErrorBoundary>
  );
};

export default App;
