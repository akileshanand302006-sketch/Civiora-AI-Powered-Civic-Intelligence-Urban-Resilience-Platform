// ============================================================
// Environment Configuration
// ============================================================
// Validates all required environment variables at startup.
// Fails fast with clear messages if anything is missing.
// ============================================================

import fs from 'fs';
import path from 'path';
import { z } from 'zod';

// Load .env automatically if not already loaded into process.env
if (!process.env.MONGODB_URI && typeof process.loadEnvFile === 'function') {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../.env'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        process.loadEnvFile(p);
        break;
      } catch {}
    }
  }
}

const envSchema = z.object({
  // General
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  API_VERSION: z.string().default('v1'),
  APP_NAME: z.string().default('Civiora'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),

  // MongoDB (no embedded live credentials in repository defaults)
  MONGODB_URI: z
    .string()
    .default('mongodb://127.0.0.1:27017/civiora'),

  // Redis
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // JWT & Key Rotation
  JWT_ACCESS_SECRET: z.string().min(32).default('civiora-dev-access-secret-minimum-32-characters-secure'),
  JWT_ACCESS_PREVIOUS_SECRET: z.string().default(''),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(32).default('civiora-dev-refresh-secret-minimum-32-characters-secure'),
  JWT_REFRESH_EXPIRY: z.string().default('7d'),
  JWT_MFA_SECRET: z.string().min(32).default('civiora-dev-mfa-secret-minimum-32-characters-secure'),
  JWT_MFA_EXPIRY: z.string().default('5m'),

  // Application-Layer Field Encryption (AES-256-GCM) & Signed Evidence URLs
  FIELD_ENCRYPTION_KEY: z.string().default(''),
  FIELD_ENCRYPTION_PREVIOUS_KEYS: z.string().default(''),
  EVIDENCE_SIGNING_SECRET: z.string().default('civiora-dev-evidence-signing-secret-32chars'),
  SENTRY_DSN: z.string().default(''),

  // Argon2
  ARGON2_MEMORY_COST: z.coerce.number().default(65536),
  ARGON2_TIME_COST: z.coerce.number().default(3),
  ARGON2_PARALLELISM: z.coerce.number().default(4),

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: z.string().default(''),
  CLOUDINARY_API_KEY: z.string().default(''),
  CLOUDINARY_API_SECRET: z.string().default(''),
  CLOUDINARY_UPLOAD_PRESET: z.string().default('civicpulse_evidence'),

  // AI Service
  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  AI_SERVICE_KEY: z.string().default('dev-ai-service-key'),

  // Civiora AI Operations Agent (Optional Cloud LLM + LiveKit Voice)
  AI_AGENT_PROVIDER: z.enum(['auto', 'gemini', 'openai', 'deterministic']).default('auto'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  AI_AGENT_TIMEOUT_MS: z.coerce.number().default(18000),
  LIVEKIT_URL: z.string().default(''),
  LIVEKIT_API_KEY: z.string().default(''),
  LIVEKIT_API_SECRET: z.string().default(''),

  // Email & Resend Delivery Provider
  EMAIL_PROVIDER: z.enum(['resend', 'sendgrid', 'console']).default('resend'),
  EMAIL_API_KEY: z.string().default(''),
  EMAIL_FROM: z.string().default('onboarding@resend.dev'),
  EMAIL_REPLY_TO: z.string().default(''),
  RESEND_API_KEY: z.string().default(''),
  RESEND_FROM_EMAIL: z.string().default('onboarding@resend.dev'),
  RESEND_WEBHOOK_SECRET: z.string().default(''),
  MUNICIPAL_RECEIVER_EMAIL: z.string().default('akileshanand302006@gmail.com'),
  EMAIL_DELIVERY_ENABLED: z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(false),
  EMAIL_NOTIFICATIONS_ENABLED: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional(),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  APP_BASE_URL: z.string().url().optional(),

  // WebSocket
  WS_CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(900_000), // 15 min
  RATE_LIMIT_MAX: z.coerce.number().default(100),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().default(10),

  // Logging
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  LOG_FORMAT: z.enum(['json', 'pretty']).default('pretty'),
});

export type Env = z.infer<typeof envSchema>;

function validateEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const formatted = result.error.format();
    const missing = Object.entries(formatted)
      .filter(([key, val]) => key !== '_errors' && val && typeof val === 'object' && '_errors' in val)
      .map(([key, val]) => `  ${key}: ${(val as { _errors: string[] })._errors.join(', ')}`)
      .join('\n');

    console.error('❌ Environment validation failed:\n' + missing);
    process.exit(1);
  }

  return result.data;
}

export const env = validateEnv();
