import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AUTH_BROADCAST_CHANNEL, useAuthStore } from '../stores/authStore';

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

  // Cross-tab logout & account-switch synchronization via BroadcastChannel
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.onmessage = (event) => {
        const type = event?.data?.type;
        if (type === 'LOGOUT') {
          handleUnauthorized(false);
          const current = window.location.pathname;
          if (!PUBLIC_PATHS.includes(current)) {
            navigate('/login', { replace: true });
          }
        } else if (type === 'ACCOUNT_SWITCH') {
          void initialize();
        }
      };
    } catch {
      // ignore BroadcastChannel failures in restricted environments
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [handleUnauthorized, initialize, navigate]);

  useEffect(() => {
    const onUnauthorized = () => {
      handleUnauthorized(false);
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
