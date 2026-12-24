import { create } from 'zustand';
import {
  api,
  clearAllStoredAuth,
  getStoredAccessToken,
  runSingleFlightRefresh,
  setInMemoryAccessToken,
} from '../services/api';
import { resetSocket } from '../services/socketService';
import { queryClient } from '../services/queryClient';
import { useIntelligenceStore } from './intelligenceStore';
import type { User } from '@civicpulse/shared';

export interface AuthUser extends User {
  effectivePermissions?: string[];
}

export const AUTH_BROADCAST_CHANNEL = 'civiora_auth';

function broadcastAuthMessage(type: 'LOGOUT' | 'ACCOUNT_SWITCH', userId?: string): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.postMessage({ type, userId, at: Date.now() });
    ch.close();
  } catch {
    // Graceful no-op when BroadcastChannel is restricted
  }
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (userData: AuthUser, token: string, refreshToken?: string, rememberMe?: boolean) => void;
  logout: () => Promise<void>;
  clearSessionState: (broadcast?: boolean) => void;
  updateUser: (userData: Partial<AuthUser>) => void;
  initialize: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: true,

  login: (userData: AuthUser, token: string) => {
    const prevUserId = get().user?.id;
    clearAllStoredAuth();
    void queryClient.cancelQueries();
    queryClient.clear();
    useIntelligenceStore.getState().resetOnLogout();

    // Token lives strictly in volatile memory (refresh token stays in HttpOnly cookie)
    setInMemoryAccessToken(token);
    resetSocket();

    if (prevUserId && prevUserId !== userData.id) {
      broadcastAuthMessage('ACCOUNT_SWITCH', userData.id);
    }

    set({ user: userData, token: null, isAuthenticated: true, isLoading: false });
  },

  clearSessionState: (broadcast = true) => {
    clearAllStoredAuth();
    void queryClient.cancelQueries();
    queryClient.clear();
    useIntelligenceStore.getState().resetOnLogout();
    resetSocket();
    if (broadcast) {
      broadcastAuthMessage('LOGOUT');
    }
    set({ user: null, token: null, isAuthenticated: false, isLoading: false });
  },

  logout: async () => {
    try {
      await api.post('/auth/logout', {}).catch(() => {});
    } finally {
      get().clearSessionState(true);
    }
  },

  updateUser: (userData: Partial<AuthUser>) => {
    const current = get().user;
    if (current) {
      set({ user: { ...current, ...userData } });
    }
  },

  initialize: async () => {
    // Purge any legacy persisted storage tokens on boot
    const existingMem = getStoredAccessToken();
    try {
      if (!existingMem) {
        await runSingleFlightRefresh().catch(() => null);
      }
      const res = await api.get('/auth/me');
      const serverUser = res.data?.data?.user || res.data?.data;
      const effectivePermissions = res.data?.data?.effectivePermissions || serverUser?.permissions;
      if (serverUser) {
        const enriched: AuthUser = { ...serverUser, effectivePermissions };
        set({
          user: enriched,
          token: null,
          isAuthenticated: true,
          isLoading: false,
        });
      } else {
        get().clearSessionState(false);
      }
    } catch {
      get().clearSessionState(false);
    }
  },
}));
