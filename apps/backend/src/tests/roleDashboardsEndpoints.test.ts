// ============================================================
// Civiora — Backend Role-Specific Dashboard Endpoint RBAC Tests
// Verifies all 9 /<role>/dashboard routes authenticate and reject
// unauthorized roles and cross-tenant parameters.
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import express from 'express';
import http from 'http';
import { env } from '../config/env.js';
import { buildRoleDashboardRouter } from '../modules/dashboards/roleDashboard.routes.js';
import { User } from '../modules/users/user.model.js';
import { Session } from '../modules/auth/session.model.js';
import { errorHandler } from '../middleware/errorHandler.js';

function signToken(role: string, orgId: string, subId: string) {
  return jwt.sign(
    {
      sub: subId,
      org: orgId,
      role,
      email: `${role}@civiora.gov.in`,
      sessionId: new Types.ObjectId().toString(),
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      issuer: 'civicpulse',
      audience: 'civicpulse-api',
      jwtid: new Types.ObjectId().toString(),
      expiresIn: '10m',
    },
  );
}

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const app = express();
  app.use('/api/v1', buildRoleDashboardRouter());
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Role-Specific Dashboard API Route Protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated access across all 9 dashboard endpoints with 401', async () => {
    const endpoints = [
      '/admin/dashboard',
      '/tenant/dashboard',
      '/manager/dashboard',
      '/officer/dashboard',
      '/worker/dashboard',
      '/citizen/dashboard',
      '/emergency/dashboard',
      '/moderator/dashboard',
      '/auditor/dashboard',
    ];

    await withServer(async (baseUrl) => {
      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep}`);
        expect(res.status).toBe(401);
      }
    });
  });

  it('blocks unauthorized roles and cross-tenant query parameters with 403', async () => {
    const orgId = new Types.ObjectId().toString();
    const otherOrgId = new Types.ObjectId().toString();
    const userId = new Types.ObjectId().toString();

    vi.spyOn(Session, 'findById').mockReturnValue({
      select: () => ({ lean: async () => null }),
    } as any);

    vi.spyOn(User, 'findById').mockImplementation((() => ({
      select: () => ({
        lean: async () => ({
          _id: new Types.ObjectId(userId),
          email: 'citizen@civiora.gov.in',
          role: 'citizen',
          organizationId: new Types.ObjectId(orgId),
          isActive: true,
          accountStatus: 'active',
        }),
      }),
    })) as any);

    const citizenToken = signToken('citizen', orgId, userId);

    await withServer(async (baseUrl) => {
      const restrictedForCitizen = [
        '/admin/dashboard',
        '/tenant/dashboard',
        '/manager/dashboard',
        '/officer/dashboard',
        '/worker/dashboard',
        '/emergency/dashboard',
        '/moderator/dashboard',
        '/auditor/dashboard',
      ];
      for (const ep of restrictedForCitizen) {
        const res = await fetch(`${baseUrl}${ep}`, {
          headers: { Authorization: `Bearer ${citizenToken}` },
        });
        expect(res.status).toBe(403);
      }

      // Cross-tenant query blocked even on own role endpoint
      const crossTenantRes = await fetch(`${baseUrl}/citizen/dashboard?organizationId=${otherOrgId}`, {
        headers: { Authorization: `Bearer ${citizenToken}` },
      });
      expect(crossTenantRes.status).toBe(403);
    });
  });
});
