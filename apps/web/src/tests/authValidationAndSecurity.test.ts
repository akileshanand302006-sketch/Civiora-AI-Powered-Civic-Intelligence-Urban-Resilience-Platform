// ============================================================
// Civiora — Authentication Validation, Redirect Sanitization &
// Session Storage Tier Security Tests
// ============================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  normalizeEmailInput,
  validateEmail,
  validateLoginPassword,
  sanitizeInternalRedirect,
  mapAuthError,
} from '../utils/authValidation';
import { useAuthStore } from '../stores/authStore';
import { getStoredAccessToken } from '../services/api';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

describe('Auth Validation & Hardening Utilities', () => {
  beforeEach(() => {
    if (typeof globalThis.localStorage === 'undefined') {
      vi.stubGlobal('localStorage', createMemoryStorage());
    } else {
      localStorage.clear();
    }
    if (typeof globalThis.sessionStorage === 'undefined') {
      vi.stubGlobal('sessionStorage', createMemoryStorage());
    } else {
      sessionStorage.clear();
    }
  });

  afterEach(() => {
    useAuthStore.getState().clearSessionState();
    vi.unstubAllGlobals();
  });

  describe('normalizeEmailInput & validateEmail', () => {
    it('normalizes mixed-case whitespace emails consistently', () => {
      expect(normalizeEmailInput('  Admin.User@City.GOV  ')).toBe('admin.user@city.gov');
    });

    it('rejects empty or malformed email addresses cleanly', () => {
      expect(validateEmail('')).toBe('Email address is required.');
      expect(validateEmail('not-an-email')).toBe('Enter a valid email address.');
      expect(validateEmail('citizen@')).toBe('Enter a valid email address.');
      expect(validateEmail('priya@metropolis.gov')).toBeNull();
    });
  });

  describe('validateLoginPassword', () => {
    it('requires a non-empty password without logging or exposing input', () => {
      expect(validateLoginPassword('')).toBe('Password is required.');
      expect(validateLoginPassword('ValidSecret!1')).toBeNull();
    });
  });

  describe('sanitizeInternalRedirect (Open Redirect Prevention)', () => {
    it('preserves valid relative application paths', () => {
      expect(sanitizeInternalRedirect('/dashboard')).toBe('/dashboard');
      expect(sanitizeInternalRedirect('/report?category=pothole#step2')).toBe('/report?category=pothole#step2');
    });

    it('rejects external origins, protocol-relative URLs, backslash spoofs, and javascript payloads', () => {
      expect(sanitizeInternalRedirect('https://evil.example/phish')).toBe('/dashboard');
      expect(sanitizeInternalRedirect('//evil.example/phish')).toBe('/dashboard');
      expect(sanitizeInternalRedirect('/\\evil.example')).toBe('/dashboard');
      expect(sanitizeInternalRedirect('javascript:alert(1)')).toBe('/dashboard');
      expect(sanitizeInternalRedirect(null, '/setup-location')).toBe('/setup-location');
    });
  });

  describe('mapAuthError', () => {
    it('maps network failures, rate limits, locks, and HTTP status codes to safe messages', () => {
      expect(mapAuthError({})).toContain('Unable to connect');
      expect(mapAuthError({ response: { status: 423 } })).toContain('Sign-in is temporarily unavailable');
      expect(mapAuthError({ response: { status: 429 } })).toContain('Too many authentication attempts');
      expect(mapAuthError({ response: { status: 503 } })).toContain('temporarily unavailable');
      expect(
        mapAuthError({ response: { status: 401, data: { error: { message: 'Account locked: 4m' } } } }),
      ).toBe('Invalid email or password.');
      expect(
        mapAuthError({
          response: {
            status: 400,
            data: { error: { details: { password: ['Must contain uppercase'] } } },
          },
        }),
      ).toContain('password: Must contain uppercase');
    });
  });

  describe('useAuthStore Remember-Me Storage Tier Isolation', () => {
    const sampleUser = {
      id: 'user-1',
      email: 'citizen@metropolis.gov',
      profile: {
        firstName: 'Priya',
        lastName: 'Sharma',
      },
      role: 'citizen' as const,
      organizationId: 'org-1',
      permissions: ['reports:create'],
      trust: {
        score: 100,
        verifiedReports: 0,
        falseReports: 0,
        spamFlags: 0,
        lastUpdated: '2026-12-05T00:00:00.000Z',
      },
      security: {
        mfaEnabled: false,
        emailVerified: true,
        failedLoginAttempts: 0,
        lastPasswordChange: '2026-12-05T00:00:00.000Z',
      },
      preferences: {
        theme: 'dark' as const,
        notifications: { inApp: true, email: true, push: false, sms: false },
        language: 'en',
      },
      isActive: true,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };

    it('holds access tokens strictly in volatile memory and never writes tokens to localStorage or sessionStorage', () => {
      useAuthStore.getState().login(sampleUser, 'acc-1', 'ref-1', true);
      expect(getStoredAccessToken()).toBe('acc-1');
      expect(localStorage.getItem('cp_access_token')).toBeNull();
      expect(localStorage.getItem('cp_refresh_token')).toBeNull();
      expect(sessionStorage.getItem('cp_access_token')).toBeNull();
    });

    it('purges in-memory tokens and legacy storage cleanly on clearSessionState', () => {
      localStorage.setItem('cp_access_token', 'legacy-stale-token');
      useAuthStore.getState().login(sampleUser, 'acc-2', 'ref-2', false);
      expect(getStoredAccessToken()).toBe('acc-2');
      expect(localStorage.getItem('cp_access_token')).toBeNull();

      useAuthStore.getState().clearSessionState();
      expect(getStoredAccessToken()).toBeNull();
      expect(sessionStorage.getItem('cp_access_token')).toBeNull();
      expect(localStorage.getItem('cp_access_token')).toBeNull();
    });
  });
});
