// ============================================================
// Civiora — Authenticated Application-Layer Field Encryption
// AES-256-GCM with Key Versioning & Non-Destructive Key Rotation
// ============================================================

import crypto from 'crypto';
import { env } from '../config/env.js';

const ENVELOPE_PREFIX = 'enc:v1';

function deriveKey(rawSecret: string): Buffer {
  return crypto.createHash('sha256').update(rawSecret).digest();
}

function getActiveEncryptionSecret(): string {
  const configured = env.FIELD_ENCRYPTION_KEY?.trim();
  if (configured && configured.length >= 16) return configured;
  // Deterministic non-production dev key fallback derived from JWT secret (never empty)
  return `dev-field-key:${env.JWT_ACCESS_SECRET}`;
}

function getKeyRing(): Buffer[] {
  const secrets = [
    getActiveEncryptionSecret(),
    ...(env.FIELD_ENCRYPTION_PREVIOUS_KEYS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ];
  return secrets.map(deriveKey);
}

export function isEncryptedValue(value?: string | null): boolean {
  return Boolean(value && value.startsWith(`${ENVELOPE_PREFIX}:`));
}

/**
 * Encrypts sensitive string field using AES-256-GCM authenticated encryption.
 * Returns versioned envelope: `enc:v1:<iv_b64>:<tag_b64>:<cipher_b64>`.
 */
export function encryptSensitiveField(plaintext: string): string {
  if (!plaintext) return plaintext;
  if (isEncryptedValue(plaintext)) return plaintext;

  const key = deriveKey(getActiveEncryptionSecret());
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENVELOPE_PREFIX}:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts versioned AES-256-GCM envelope across active and rotated keys.
 */
export function decryptSensitiveField(value: string): string {
  if (!value || !isEncryptedValue(value)) return value;
  const parts = value.split(':');
  if (parts.length !== 5) {
    throw new Error('Malformed encrypted field envelope');
  }
  const [, , ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64!, 'base64url');
  const tag = Buffer.from(tagB64!, 'base64url');
  const data = Buffer.from(dataB64!, 'base64url');

  for (const key of getKeyRing()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const out = Buffer.concat([decipher.update(data), decipher.final()]);
      return out.toString('utf8');
    } catch {
      // Try previous rotated key
    }
  }
  throw new Error('Unable to decrypt sensitive field with configured keyring');
}

/**
 * Signed short-lived download token (~60s default) for private evidence/reports.
 */
export function createSignedResourceToken(params: {
  resourceId: string;
  userId: string;
  ttlSeconds?: number;
}): string {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 60);
  const payload = `${params.resourceId}.${params.userId}.${exp}`;
  const sig = crypto
    .createHmac('sha256', env.EVIDENCE_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedResourceToken(
  token: string,
  expectedResourceId: string,
  expectedUserId: string,
): boolean {
  const parts = (token || '').split('.');
  if (parts.length !== 4) return false;
  const [resourceId, userId, expStr, sig] = parts;
  if (resourceId !== expectedResourceId || userId !== expectedUserId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const expectedSig = crypto
    .createHmac('sha256', env.EVIDENCE_SIGNING_SECRET)
    .update(`${resourceId}.${userId}.${expStr}`)
    .digest('base64url');

  const a = Buffer.from(sig!);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
