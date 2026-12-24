// ============================================================
// Rate Limiter Middleware (Redis-Backed Distributed Store + Fallback)
// Protects Auth, General APIs, AI Inference & Private Uploads
// ============================================================

import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';

/**
 * Custom lightweight ioredis store compatible with express-rate-limit v7.
 * Falls back cleanly to a local bounded map when Redis is offline in dev,
 * while logging and enforcing strict auth/AI rate thresholds.
 */
function createDistributedRateLimitStore(prefix: string, windowMs: number) {
  const localHits = new Map<string, { totalHits: number; resetAt: number }>();

  return {
    async increment(key: string): Promise<{ totalHits: number; resetTime: Date }> {
      const namespacedKey = `rl:${prefix}:${key}`;
      try {
        const redis = getRedis();
        if (redis.status === 'ready') {
          const totalHits = await redis.incr(namespacedKey);
          if (totalHits === 1) {
            await redis.pexpire(namespacedKey, windowMs);
          }
          const ttlMs = await redis.pttl(namespacedKey);
          return {
            totalHits,
            resetTime: new Date(Date.now() + Math.max(1000, ttlMs)),
          };
        }
      } catch {
        // Explicit degraded in-process counter when Redis unreachable
      }

      const now = Date.now();
      const entry = localHits.get(namespacedKey);
      if (!entry || entry.resetAt <= now) {
        const fresh = { totalHits: 1, resetAt: now + windowMs };
        localHits.set(namespacedKey, fresh);
        return { totalHits: 1, resetTime: new Date(fresh.resetAt) };
      }
      entry.totalHits += 1;
      if (localHits.size > 5000) {
        for (const [k, v] of localHits) {
          if (v.resetAt <= now) localHits.delete(k);
        }
      }
      return { totalHits: entry.totalHits, resetTime: new Date(entry.resetAt) };
    },

    async decrement(key: string): Promise<void> {
      const namespacedKey = `rl:${prefix}:${key}`;
      try {
        const redis = getRedis();
        if (redis.status === 'ready') {
          await redis.decr(namespacedKey);
          return;
        }
      } catch {
        // ignore
      }
      const entry = localHits.get(namespacedKey);
      if (entry && entry.totalHits > 0) entry.totalHits -= 1;
    },

    async resetKey(key: string): Promise<void> {
      const namespacedKey = `rl:${prefix}:${key}`;
      try {
        const redis = getRedis();
        if (redis.status === 'ready') await redis.del(namespacedKey);
      } catch {
        // ignore
      }
      localHits.delete(namespacedKey);
    },
  };
}

function skipInLocalDev(req: any): boolean {
  if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') return true;
  const ip = req.ip || req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip.includes('localhost');
}

export const apiRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.NODE_ENV === 'development' ? 50000 : env.RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createDistributedRateLimitStore('api', env.RATE_LIMIT_WINDOW_MS),
  skip: skipInLocalDev,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests. Please try again later.', requestId: '' },
  },
  keyGenerator: (req) => req.user?.sub || req.ip || req.socket.remoteAddress || 'unknown',
});

export const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.NODE_ENV === 'development' ? 50000 : env.RATE_LIMIT_AUTH_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createDistributedRateLimitStore('auth', env.RATE_LIMIT_WINDOW_MS),
  skip: skipInLocalDev,
  message: {
    success: false,
    error: { code: 'AUTH_RATE_LIMIT_EXCEEDED', message: 'Too many authentication attempts. Please try again later.', requestId: '' },
  },
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.body?.email || '').toLowerCase()}`,
});

export const aiRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createDistributedRateLimitStore('ai', 60_000),
  skip: skipInLocalDev,
  message: {
    success: false,
    error: { code: 'AI_RATE_LIMIT_EXCEEDED', message: 'AI request quota reached. Please wait a minute before retrying.', requestId: '' },
  },
  keyGenerator: (req) => req.user?.sub || req.ip || 'unknown',
});

export const uploadRateLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createDistributedRateLimitStore('upload', 60_000),
  skip: skipInLocalDev,
  message: {
    success: false,
    error: { code: 'UPLOAD_RATE_LIMIT_EXCEEDED', message: 'Too many upload requests. Please slow down.', requestId: '' },
  },
  keyGenerator: (req) => req.user?.sub || req.ip || 'unknown',
});
