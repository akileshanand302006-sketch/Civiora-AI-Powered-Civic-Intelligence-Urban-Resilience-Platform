// ============================================================
// Secure Private Image Validation & Storage Workflow
// Stores citizen uploads privately (never inside public static paths)
// ============================================================

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../../config/env.js';
import { BadRequestError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const PRIVATE_EVIDENCE_DIR = path.resolve(process.cwd(), 'private_uploads', 'evidence');

export interface StoredEvidenceResult {
  storageKey: string;
  provider: 'local_private' | 'cloudinary';
  sha256: string;
  mimeType: string;
  fileSize: number;
  detectedFormat: 'jpeg' | 'png' | 'webp';
}

export function detectImageMagicBytes(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function validateImageBuffer(buffer: Buffer, mimeType: string): 'jpeg' | 'png' | 'webp' {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestError('Uploaded image file is empty.');
  }
  if (buffer.length > MAX_EVIDENCE_BYTES) {
    throw new BadRequestError('Image exceeds maximum 15 MB upload limit.');
  }
  const normMime = (mimeType || '').split(';')[0]?.trim().toLowerCase() || '';
  if (normMime && !ALLOWED_IMAGE_MIME.has(normMime)) {
    throw new BadRequestError('Invalid MIME type. Only JPEG, PNG, and WebP images are permitted.');
  }
  const detected = detectImageMagicBytes(buffer);
  if (!detected) {
    throw new BadRequestError('Invalid image binary header. File content does not match JPEG, PNG, or WebP.');
  }
  return detected;
}

/**
 * Store image securely outside public static directories (or via authenticated Cloudinary upload).
 * Never returns raw local filesystem paths or secret storage URLs to clients.
 */
export async function storeEvidenceImageSecurely(
  buffer: Buffer,
  mimeType: string
): Promise<StoredEvidenceResult> {
  const detectedFormat = validateImageBuffer(buffer, mimeType);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = detectedFormat === 'jpeg' ? 'jpg' : detectedFormat;
  const opaqueKey = `ev_${sha256.slice(0, 24)}_${Date.now()}.${ext}`;

  // If Cloudinary credentials are configured, upload privately using signed upload
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = 'civiora_private_evidence';
      const type = 'authenticated';
      const publicId = `ev_${sha256.slice(0, 24)}_${timestamp}`;
      const toSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}&type=${type}${env.CLOUDINARY_API_SECRET}`;
      const signature = crypto.createHash('sha1').update(toSign).digest('hex');

      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mimeType || `image/${ext}` }), opaqueKey);
      form.append('api_key', env.CLOUDINARY_API_KEY);
      form.append('timestamp', String(timestamp));
      form.append('folder', folder);
      form.append('public_id', publicId);
      form.append('type', type);
      form.append('signature', signature);

      const resp = await fetch(
        `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: 'POST', body: form, signal: AbortSignal.timeout(15000) }
      );
      if (resp.ok) {
        const data = (await resp.json()) as { public_id?: string };
        return {
          storageKey: data.public_id || `${folder}/${publicId}`,
          provider: 'cloudinary',
          sha256,
          mimeType: mimeType || `image/${ext}`,
          fileSize: buffer.length,
          detectedFormat,
        };
      }
      logger.warn({ status: resp.status }, 'Cloudinary authenticated upload failed; falling back to private local store');
    } catch (err) {
      logger.warn({ err }, 'Cloudinary upload error; falling back to private local store');
    }
  }

  await fs.mkdir(PRIVATE_EVIDENCE_DIR, { recursive: true });
  const targetPath = path.join(PRIVATE_EVIDENCE_DIR, path.basename(opaqueKey));
  await fs.writeFile(targetPath, buffer);

  return {
    storageKey: `private_evidence/${path.basename(opaqueKey)}`,
    provider: 'local_private',
    sha256,
    mimeType: mimeType || `image/${ext}`,
    fileSize: buffer.length,
    detectedFormat,
  };
}

export function resolvePrivateEvidenceFile(storageKey: string): string | null {
  if (!storageKey || !storageKey.startsWith('private_evidence/')) {
    return null;
  }
  const safeName = path.basename(storageKey);
  if (!safeName || safeName.includes('..') || safeName !== storageKey.slice('private_evidence/'.length)) {
    return null;
  }
  const resolved = path.resolve(PRIVATE_EVIDENCE_DIR, safeName);
  if (!resolved.startsWith(PRIVATE_EVIDENCE_DIR)) {
    return null;
  }
  return resolved;
}
