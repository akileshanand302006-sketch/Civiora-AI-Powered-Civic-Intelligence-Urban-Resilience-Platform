import { create } from 'zustand';
import {
  api,
  clearAllStoredAuth,
  getStoredAccessToken,
  getStoredRefreshToken,
  getStoredUserJson,
} from '../services/api';
import { resetSocket } from '../services/socketService';
import type { User } from '@civicpulse/shared';

export interface AuthUser extends User {
  effectivePermissions?: string[];
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (userData: AuthUser, token: string, refreshToken?: string, rememberMe?: boolean) => void;
  logout: () => Promise<void>;
  clearSessionState: () => void;
  updateUser: (userData: Partial<AuthUser>) => void;
  initialize: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: true,

  login: (userData: AuthUser, token: string, refreshToken?: string, rememberMe = true) => {
    clearAllStoredAuth();
    const storage = rememberMe ? localStorage : sessionStorage;
    storage.setItem('cp_access_token', token);
    if (refreshToken) {
      storage.setItem('cp_refresh_token', refreshToken);
    }
    storage.setItem('cp_user', JSON.stringify(userData));
    resetSocket();
    set({ user: userData, token, isAuthenticated: true, isLoading: false });
  },

  clearSessionState: () => {
    clearAllStoredAuth();
    resetSocket();
    set({ user: null, token: null, isAuthenticated: false, isLoading: false });
  },

  logout: async () => {
    try {
      const refreshToken = getStoredRefreshToken();
      await api.post('/auth/logout', refreshToken ? { refreshToken } : {}).catch(() => {});
    } finally {
      get().clearSessionState();
    }
  },

  updateUser: (userData: Partial<AuthUser>) => {
    const current = get().user;
    if (current) {
      const updated = { ...current, ...userData };
      const storage = sessionStorage.getItem('cp_access_token') ? sessionStorage : localStorage;
      storage.setItem('cp_user', JSON.stringify(updated));
      set({ user: updated });
    }
  },

  initialize: async () => {
    const token = getStoredAccessToken();
    const storedUser = getStoredUserJson();

    if (token && storedUser) {
      try {
        const user = JSON.parse(storedUser) as AuthUser;
        set({ user, token, isAuthenticated: true, isLoading: false });
      } catch {
        set({ isLoading: false });
      }
    }

    try {
      const res = await api.get('/auth/me');
      const serverUser = res.data?.data?.user || res.data?.data;
      const effectivePermissions = res.data?.data?.effectivePermissions || serverUser?.permissions;
      if (serverUser) {
        const enriched: AuthUser = { ...serverUser, effectivePermissions };
        const storage = sessionStorage.getItem('cp_access_token') ? sessionStorage : localStorage;
        storage.setItem('cp_user', JSON.stringify(enriched));
        set({
          user: enriched,
          token: token || 'cookie-session',
          isAuthenticated: true,
          isLoading: false,
        });
      } else {
        set({ isLoading: false });
      }
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403 || !token) {
        get().clearSessionState();
      } else {
        set({ isLoading: false });
      }
    }
  },
}));
