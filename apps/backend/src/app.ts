// ============================================================
// Express Application Setup
// ============================================================

import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { env } from './config/env.js';
import { corsOptions } from './config/cors.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { csrfProtection } from './middleware/csrf.js';
import { aiRateLimiter, apiRateLimiter, uploadRateLimiter } from './middleware/rateLimiter.js';
import { logger } from './utils/logger.js';

// Route imports
import authRoutes from './modules/auth/auth.routes.js';
import healthRoutes from './modules/health/health.routes.js';
import incidentRoutes from './modules/incidents/incident.routes.js';
import orgRoutes from './modules/organizations/org.routes.js';
import userRoutes from './modules/users/user.routes.js';
import locationRoutes from './modules/locations/location.routes.js';
import operationsRoutes from './modules/operations/operations.routes.js';
import managerRoutes from './modules/operations/manager.routes.js';
import dispatchRoutes from './modules/operations/dispatch.routes.js';
import infrastructureRoutes from './modules/locations/infrastructure.routes.js';
import geospatialRoutes from './modules/locations/geospatial.routes.js';
import resilienceRoutes from './modules/analytics/resilience.routes.js';
import voiceRoutes from './modules/voice/voice.routes.js';
import predictionsRoutes from './modules/predictions/predictions.routes.js';
import intelligenceOpsRoutes from './modules/analytics/intelligenceOps.routes.js';
import workerRoutes from './modules/operations/worker.routes.js';
import {
  analyticsRouter,
  moderationRouter,
  emergencyRouter,
  evidenceRouter,
} from './modules/operations/governance.routes.js';
import notificationRoutes from './modules/notifications/notification.routes.js';
import enterpriseReportRoutes from './modules/reports/report.routes.js';
import securityRoutes from './modules/security/security.routes.js';
import aiRoutes from './modules/ai/ai.routes.js';
import intelligenceRoutes from './modules/intelligence/routes/agent.routes.js';
import contactRoutes from './modules/contact/contact.routes.js';
import { buildRoleDashboardRouter } from './modules/dashboards/roleDashboard.routes.js';
import { inngestHandler } from './inngest/index.js';

const app = express();

// ── Security Headers ──────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: env.NODE_ENV === 'production'
    ? {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://maps.googleapis.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'https:', 'blob:'],
          connectSrc: ["'self'", 'https:', 'wss:'],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: [],
        },
      }
    : false,
  crossOriginEmbedderPolicy: false,
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(self)');
  next();
});

// ── CORS (Dynamic origin support for Vercel, Render & Local)
app.use(cors(corsOptions));

// ── Body Parsing ──────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Compression ───────────────────────────────────────────
app.use(compression());

// ── Request ID ────────────────────────────────────────────
app.use(requestIdMiddleware);

// ── Request Logging ───────────────────────────────────────
if (env.NODE_ENV !== 'test') {
  app.use(morgan('short', {
    stream: {
      write: (message: string) => logger.info(message.trim()),
    },
  }));
}

// ── Trust proxy (for rate limiter behind reverse proxy) ──
app.set('trust proxy', 1);

// ── Rate Limiting & CSRF Protection ───────────────────────
app.use('/api/', apiRateLimiter);
app.use(`/api/${env.API_VERSION}/`, apiRateLimiter);
app.use('/api/', csrfProtection);

// ── Routes ────────────────────────────────────────────────
const apiPrefix = `/api/${env.API_VERSION}`;

// Health (no auth required, no rate limit) — available at /health, /ready, and /api/v1/health
app.use('/', healthRoutes);
app.use(apiPrefix, healthRoutes);

// Auth
app.use(`${apiPrefix}/auth`, authRoutes);

// Organizations
app.use(`${apiPrefix}/organizations`, orgRoutes);

// Users
app.use(`${apiPrefix}/users`, userRoutes);

// Enterprise Intelligence Report Generation Centre (mounts before legacy /:id incidentRoutes)
app.use(`${apiPrefix}/reports`, enterpriseReportRoutes);
app.use('/api/reports', enterpriseReportRoutes);

// Incidents & Municipal Reports
app.use(`${apiPrefix}/incidents`, incidentRoutes);
app.use(`${apiPrefix}/reports`, incidentRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/reports', incidentRoutes);

// Locations & Geospatial Infrastructure
app.use(`${apiPrefix}/locations`, locationRoutes);

// Operations, Work Orders & SLA Policies
app.use(`${apiPrefix}/operations`, operationsRoutes);

// Dedicated Role-Scoped Dashboard Summary Endpoints (/api/<role>/dashboard & /api/v1/<role>/dashboard)
const roleDashboardRouter = buildRoleDashboardRouter();
app.use('/api', roleDashboardRouter);
app.use(apiPrefix, roleDashboardRouter);

// Dedicated Role-Scoped Manager & Worker Lifecycles (Part 6 & Part 7)
app.use('/api/manager', managerRoutes);
app.use(`${apiPrefix}/manager`, managerRoutes);
app.use('/api/dispatch', dispatchRoutes);
app.use(`${apiPrefix}/dispatch`, dispatchRoutes);
app.use('/api/infrastructure', infrastructureRoutes);
app.use(`${apiPrefix}/infrastructure`, infrastructureRoutes);
app.use('/api/geospatial', geospatialRoutes);
app.use(`${apiPrefix}/geospatial`, geospatialRoutes);
app.use('/api/analytics/resilience-index', resilienceRoutes);
app.use(`${apiPrefix}/analytics/resilience-index`, resilienceRoutes);
app.use('/api/analytics', intelligenceOpsRoutes);
app.use(`${apiPrefix}/analytics`, intelligenceOpsRoutes);
app.use('/api/voice', voiceRoutes);
app.use(`${apiPrefix}/voice`, voiceRoutes);
app.use('/api/predictions', predictionsRoutes);
app.use(`${apiPrefix}/predictions`, predictionsRoutes);
app.use('/api/worker', workerRoutes);
app.use(`${apiPrefix}/worker`, workerRoutes);

// Governance, Real Analytics, Moderation, Emergency & Private Evidence
app.use(`${apiPrefix}/analytics`, analyticsRouter);
app.use(`${apiPrefix}/moderation`, moderationRouter);
app.use(`${apiPrefix}/emergency`, emergencyRouter);
app.use(`${apiPrefix}/evidence`, uploadRateLimiter, evidenceRouter);

// Notifications & Emergency Broadcasts
app.use(`${apiPrefix}/notifications`, notificationRoutes);
app.use('/api/notifications', notificationRoutes);

// Security Threat & Audit Logs
app.use(`${apiPrefix}/security`, securityRoutes);

// AI Intelligence Engine (YOLO11, PaddleOCR, Qwen2.5-VL, CLIP, YOLO11-seg)
app.use(`${apiPrefix}/ai`, aiRateLimiter, aiRoutes);

// Civiora Autonomous AI Operations Agent (LangGraph + Tools + Approvals + Voice)
app.use(`${apiPrefix}/intelligence`, aiRateLimiter, intelligenceRoutes);
app.use('/api/intelligence', aiRateLimiter, intelligenceRoutes);

// Contact Center & Inquiries
app.use(`${apiPrefix}/contact`, contactRoutes);
app.use('/api/contact', contactRoutes);

// Inngest Event-Driven Workflows (Single API route for Resend automation & SLA delays)
app.use('/api/inngest', inngestHandler);
app.use(`${apiPrefix}/inngest`, inngestHandler);

// ── 404 Handler ───────────────────────────────────────────
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested endpoint does not exist',
      requestId: (req as any).requestId || 'unknown',
    },
  });
});

// ── Global Error Handler ──────────────────────────────────
app.use(errorHandler);

export default app;
