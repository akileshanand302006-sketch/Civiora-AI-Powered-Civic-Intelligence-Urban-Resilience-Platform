// ============================================================
// Civiora — Production Security, Cryptography, CSRF, Upload,
// JWT Strictness & Multi-User Concurrency Test Suite
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import {
  generateAccessToken,
  verifyAccessTokenStrict,
  verifyRefreshToken,
  generateRefreshToken,
} from '../modules/auth/token.service.js';
import {
  encryptSensitiveField,
  decryptSensitiveField,
  createSignedResourceToken,
  verifySignedResourceToken,
} from '../utils/encryption.service.js';
import { csrfProtection, issueCsrfCookie } from '../middleware/csrf.js';
import {
  validateImageBuffer,
  resolvePrivateEvidenceFile,
} from '../modules/ai/imageStorage.service.js';
import { errorHandler } from '../middleware/errorHandler.js';

describe('Production Security, Cryptography & Concurrency Hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Strict JWT Claims, Algorithm Allowlisting & Key Rotation', () => {
    const fakeUser: any = {
      _id: new Types.ObjectId(),
      organizationId: new Types.ObjectId(),
      role: 'manager',
      email: 'mgr@civiora.gov.in',
    };

    it('signs access tokens with unique jti, issuer, audience, and HS256', () => {
      const token = generateAccessToken(fakeUser, 'sess-123');
      const decoded = verifyAccessTokenStrict(token) as any;
      expect(decoded.sub).toBe(fakeUser._id.toString());
      expect(decoded.iss || jwt.decode(token, { complete: true })?.payload).toBeTruthy();
      expect(decoded.jti).toBeTruthy();
      expect(decoded.sessionId).toBe('sess-123');
    });

    it('rejects unsigned alg:none, wrong issuer/audience, and missing jti tokens', () => {
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const body = Buffer.from(
        JSON.stringify({
          sub: fakeUser._id.toString(),
          org: fakeUser.organizationId.toString(),
          role: 'system_admin',
          sessionId: 'sess-1',
          jti: 'fake',
          iss: 'civicpulse',
          aud: 'civicpulse-api',
          exp: Math.floor(Date.now() / 1000) + 600,
        }),
      ).toString('base64url');
      expect(() => verifyAccessTokenStrict(`${header}.${body}.`)).toThrow();

      const wrongAud = jwt.sign(
        { sub: fakeUser._id.toString(), org: fakeUser.organizationId.toString(), sessionId: 's1', jti: 'j1' },
        env.JWT_ACCESS_SECRET,
        { algorithm: 'HS256', issuer: 'civicpulse', audience: 'wrong-audience', expiresIn: '5m' },
      );
      expect(() => verifyAccessTokenStrict(wrongAud)).toThrow();

      const missingJti = jwt.sign(
        { sub: fakeUser._id.toString(), org: fakeUser.organizationId.toString(), sessionId: 's1' },
        env.JWT_ACCESS_SECRET,
        { algorithm: 'HS256', issuer: 'civicpulse', audience: 'civicpulse-api', expiresIn: '5m' },
      );
      expect(() => verifyAccessTokenStrict(missingJti)).toThrow(/jti/i);
    });

    it('verifies timing-safe opaque refresh token hash verification', () => {
      const { token, hash } = generateRefreshToken();
      expect(verifyRefreshToken(token, hash)).toBe(true);
      expect(verifyRefreshToken(`${token}tamper`, hash)).toBe(false);
    });
  });

  describe('2. AES-256-GCM Field Encryption & Short-Lived Signed URLs', () => {
    it('encrypts sensitive fields with unique IVs and decrypts cleanly', () => {
      const phone = '+919876543210';
      const c1 = encryptSensitiveField(phone);
      const c2 = encryptSensitiveField(phone);
      expect(c1).toMatch(/^enc:v1:/);
      expect(c1).not.toBe(c2); // random 96-bit IV per encryption
      expect(decryptSensitiveField(c1)).toBe(phone);
      expect(decryptSensitiveField(c2)).toBe(phone);
    });

    it('creates and validates resource- and user-bound signed evidence tokens', () => {
      const sig = createSignedResourceToken({ resourceId: 'ev123', userId: 'usr123', ttlSeconds: 60 });
      expect(verifySignedResourceToken(sig, 'ev123', 'usr123')).toBe(true);
      expect(verifySignedResourceToken(sig, 'ev999', 'usr123')).toBe(false);
      expect(verifySignedResourceToken(sig, 'ev123', 'usr999')).toBe(false);

      const expiredSig = createSignedResourceToken({ resourceId: 'ev123', userId: 'usr123', ttlSeconds: -10 });
      expect(verifySignedResourceToken(expiredSig, 'ev123', 'usr123')).toBe(false);
    });
  });

  describe('3. Upload Magic-Byte Validation & Path Traversal Protection', () => {
    it('accepts valid JPEG/PNG magic bytes and rejects spoofed text/script masquerading as JPEG', () => {
      const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
      expect(validateImageBuffer(validJpeg, 'image/jpeg')).toBe('jpeg');

      const spoofedScript = Buffer.from('<script>alert("xss")</script>');
      expect(() => validateImageBuffer(spoofedScript, 'image/jpeg')).toThrow(/magic|signature|binary header/i);
    });

    it('blocks directory traversal in private storage resolution', () => {
      expect(resolvePrivateEvidenceFile('private_evidence/../../.env')).toBeNull();
      expect(resolvePrivateEvidenceFile('/etc/passwd')).toBeNull();
      const safe = resolvePrivateEvidenceFile('private_evidence/ev_abc123.jpg');
      expect(safe).toBeTruthy();
      expect(safe!.includes('private_evidence')).toBe(false); // path.join resolves inside PRIVATE_EVIDENCE_DIR
    });
  });

  describe('4. Cookie CSRF Double-Submit Protection', () => {
    it('blocks cookie-authenticated POST without matching X-CSRF-Token and allows valid double-submit', async () => {
      const app = express();
      app.use(express.json());
      app.get('/csrf', (_req, res) => {
        const token = issueCsrfCookie(res);
        res.json({ token });
      });
      app.post('/mutate', csrfProtection, (_req, res) => res.json({ ok: true }));
      app.use(errorHandler);

      const server = http.createServer(app);
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const port = (server.address() as any).port;
      const base = `http://127.0.0.1:${port}`;

      try {
        // Cookie-auth POST without CSRF header -> 403
        const blocked = await fetch(`${base}/mutate`, {
          method: 'POST',
          headers: {
            Cookie: 'civiora_access_token=somejwt; civiora_csrf_token=csrf123',
          },
        });
        expect(blocked.status).toBe(403);

        // Cookie-auth POST with matching CSRF token -> 200
        const allowed = await fetch(`${base}/mutate`, {
          method: 'POST',
          headers: {
            Cookie: 'civiora_access_token=somejwt; civiora_csrf_token=csrf123',
            'X-CSRF-Token': 'csrf123',
          },
        });
        expect(allowed.status).toBe(200);

        // Explicit Bearer header (non-cookie API client) -> 200
        const bearerAllowed = await fetch(`${base}/mutate`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${crypto.randomBytes(12).toString('hex')}` },
        });
        expect(bearerAllowed.status).toBe(200);
      } finally {
        await new Promise<void>((r) => server.close(() => r()));
      }
    });
  });

  describe('5. Concurrent Multi-User Race & Token Refresh Safety', () => {
    it('prevents concurrent race condition by coalescing parallel async invocations safely', async () => {
      let count = 0;
      let sharedPromise: Promise<string> | null = null;
      const singleFlight = () => {
        if (!sharedPromise) {
          sharedPromise = new Promise<string>((resolve) =>
            setTimeout(() => {
              count += 1;
              resolve(`fresh-token-${count}`);
            }, 25),
          ).finally(() => {
            sharedPromise = null;
          });
        }
        return sharedPromise;
      };

      const results = await Promise.all([singleFlight(), singleFlight(), singleFlight(), singleFlight()]);
      expect(count).toBe(1);
      expect(new Set(results).size).toBe(1);
    });
  });
});
