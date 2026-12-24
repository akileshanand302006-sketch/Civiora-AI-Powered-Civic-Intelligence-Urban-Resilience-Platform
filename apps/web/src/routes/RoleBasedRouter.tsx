import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore, type AuthUser } from '../stores/authStore';
import { getDashboardPathForRole } from '../config/navigation/navigationResolver';

/**
 * Automatically redirects an authenticated user from legacy `/dashboard`
 * to their dedicated role-specific workspace URL (e.g. `/manager/dashboard`).
 */
export const RoleDashboardRedirect: React.FC = () => {
  const user = useAuthStore((s: { user: AuthUser | null }) => s.user);
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getDashboardPathForRole(user.role)} replace />;
};
