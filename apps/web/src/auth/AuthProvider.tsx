import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';

const PUBLIC_PATHS = [
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/contact',
  '/session-expired',
  '/unauthorized',
];

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialize = useAuthStore((s) => s.initialize);
  const handleUnauthorized = useAuthStore((s) => s.clearSessionState);
  const navigate = useNavigate();

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    const onUnauthorized = () => {
      handleUnauthorized();
      const current = window.location.pathname;
      if (!PUBLIC_PATHS.includes(current)) {
        navigate(`/session-expired?redirect=${encodeURIComponent(current)}`, { replace: true });
      }
    };
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, [handleUnauthorized, navigate]);

  return <>{children}</>;
};
