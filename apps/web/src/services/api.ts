// ============================================================
// CivicPulse Axios API Client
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
  timeout: 60000, // 60s timeout accommodates Render free-tier cold starts
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

export function getStoredAccessToken(): string | null {
  return localStorage.getItem('cp_access_token') || sessionStorage.getItem('cp_access_token');
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem('cp_refresh_token') || sessionStorage.getItem('cp_refresh_token');
}

export function getStoredUserJson(): string | null {
  return localStorage.getItem('cp_user') || sessionStorage.getItem('cp_user');
}

export function clearAllStoredAuth(): void {
  localStorage.removeItem('cp_access_token');
  localStorage.removeItem('cp_refresh_token');
  localStorage.removeItem('cp_user');
  sessionStorage.removeItem('cp_access_token');
  sessionStorage.removeItem('cp_refresh_token');
  sessionStorage.removeItem('cp_user');
}

// Request interceptor: attach bearer token
api.interceptors.request.use((config) => {
  const token = getStoredAccessToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor: handle 401 auto-refresh
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            if (originalRequest.headers) {
              originalRequest.headers.Authorization = `Bearer ${token}`;
            }
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = getStoredRefreshToken();
        const res = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          refreshToken ? { refreshToken } : {},
          { withCredentials: true },
        );

        const newAccessToken = res.data.data.accessToken;
        const newRefreshToken = res.data.data.refreshToken;
        const useSessionOnly = Boolean(sessionStorage.getItem('cp_access_token') && !localStorage.getItem('cp_access_token'));
        const storage = useSessionOnly ? sessionStorage : localStorage;

        storage.setItem('cp_access_token', newAccessToken);
        if (newRefreshToken) {
          storage.setItem('cp_refresh_token', newRefreshToken);
        }

        processQueue(null, newAccessToken);

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        clearAllStoredAuth();
        window.dispatchEvent(new Event('auth:unauthorized'));
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);
