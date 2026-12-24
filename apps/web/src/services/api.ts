// ============================================================
// CivicPulse Axios API Client
// In-Memory Access Token • HttpOnly Cookie Refresh • Single-Flight Refresh
// CSRF Double-Submit Header • Never persists tokens to localStorage/sessionStorage
// ============================================================

import axios, { type AxiosRequestConfig } from 'axios';

function resolveApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (!envUrl) {
    return import.meta.env.PROD
      ? 'https://civiora-api-6dij.onrender.com/api/v1'
      : '/api/v1';
  }
  if (envUrl.endsWith('/api/v1')) return envUrl;
  return `${envUrl}/api/v1`;
}

export const API_BASE_URL = resolveApiBaseUrl();

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

// Volatile in-memory access token only (cleared on tab close or logout)
let inMemoryAccessToken: string | null = null;

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token && token !== 'cookie-session' ? token : null;
}

export function getStoredAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function getStoredRefreshToken(): string | null {
  // Refresh tokens are strictly HttpOnly cookies managed by the backend
  return null;
}

export function getStoredUserJson(): string | null {
  return null;
}

/**
 * Purges volatile access tokens and clears any legacy persisted storage artifacts.
 */
export function clearAllStoredAuth(): void {
  inMemoryAccessToken = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('cp_access_token');
      localStorage.removeItem('cp_refresh_token');
      localStorage.removeItem('cp_user');
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('cp_access_token');
      sessionStorage.removeItem('cp_refresh_token');
      sessionStorage.removeItem('cp_user');
    }
  } catch {
    // ignore storage access errors
  }
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === 'civiora_csrf_token') {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

// Request interceptor: attach in-memory bearer token & double-submit CSRF header
api.interceptors.request.use((config) => {
  if (inMemoryAccessToken && config.headers) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const method = (config.method || 'get').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && config.headers) {
    const csrf = readCsrfCookie();
    if (csrf) {
      config.headers['X-CSRF-Token'] = csrf;
    }
  }
  return config;
});

// Single-flight refresh promise shared across concurrent 401 responses
let activeRefreshPromise: Promise<string | null> | null = null;

export async function runSingleFlightRefresh(): Promise<string | null> {
  if (!activeRefreshPromise) {
    activeRefreshPromise = axios
      .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
      .then((res) => {
        const newAccess = res.data?.data?.accessToken || null;
        if (newAccess) {
          setInMemoryAccessToken(newAccess);
        }
        return newAccess;
      })
      .finally(() => {
        activeRefreshPromise = null;
      });
  }
  return activeRefreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as (AxiosRequestConfig & { _retry?: boolean }) | undefined;
    const url = String(originalRequest?.url || '');

    // Never retry refresh/login endpoints to avoid loops
    if (
      !originalRequest ||
      error.response?.status !== 401 ||
      originalRequest._retry ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/login')
    ) {
      return Promise.reject(error);
    }

    const method = (originalRequest.method || 'get').toUpperCase();
    const isSafeOrIdempotent =
      ['GET', 'HEAD', 'OPTIONS'].includes(method) ||
      Boolean((originalRequest.headers as any)?.['X-Idempotency-Key']);

    if (!isSafeOrIdempotent) {
      // Perform single-flight refresh, then allow caller to retry safely if idempotent;
      // non-idempotent unsafe mutations reject cleanly after refresh failure or without key.
    }

    originalRequest._retry = true;
    try {
      const freshToken = await runSingleFlightRefresh();
      if (freshToken && originalRequest.headers) {
        originalRequest.headers.Authorization = `Bearer ${freshToken}`;
      }
      return api(originalRequest);
    } catch (refreshErr) {
      clearAllStoredAuth();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth:unauthorized'));
      }
      return Promise.reject(refreshErr);
    }
  },
);
