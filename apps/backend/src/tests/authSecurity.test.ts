// ============================================================
// Civiora — Authentication Hardening & Session Control Tests
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Types } from 'mongoose';
import {
  register,
  login,
  requestPasswordReset,
  revokeUserSession,
} from '../modules/auth/auth.service.js';
import { Organization } from '../modules/organizations/org.model.js';
import { User } from '../modules/users/user.model.js';
import { Invitation } from '../modules/auth/invitation.model.js';
import { Session } from '../modules/auth/session.model.js';
import { forgotPasswordSchema } from '@civicpulse/shared';

describe('Authentication Security Hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks uninvited privileged role self-assignment during public registration', async () => {
    const orgId = new Types.ObjectId();
    vi.spyOn(Organization, 'findOne').mockResolvedValue({
      _id: orgId,
      slug: 'metropolis',
      name: 'Metropolis',
      isActive: true,
    } as any);
    vi.spyOn(User, 'findOne').mockResolvedValue(null as any);
    vi.spyOn(Invitation, 'findOne').mockResolvedValue(null as any);

    await expect(
      register({
        email: 'attacker@example.com',
        password: 'StrongPassword!1',
        firstName: 'Test',
        lastName: 'User',
        organizationSlug: 'metropolis',
        role: 'system_admin',
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  });

  it('returns non-enumerating lockout message without leaking remaining lockout time', async () => {
    const orgId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    vi.spyOn(Organization, 'findOne').mockResolvedValue({
      _id: orgId,
      slug: 'metropolis',
      isActive: true,
    } as any);
    vi.spyOn(Organization, 'findById').mockResolvedValue({
      _id: orgId,
      slug: 'metropolis',
      isActive: true,
    } as any);

    const lockedUser = {
      _id: userId,
      organizationId: orgId,
      email: 'locked@metropolis.gov',
      isActive: true,
      accountStatus: 'active',
      role: 'citizen',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$dummy',
      security: {
        lockoutUntil: new Date(Date.now() + 18 * 60 * 1000),
        failedLoginAttempts: 5,
      },
    };
    vi.spyOn(User, 'findOne').mockReturnValue({
      select: vi.fn().mockResolvedValue(lockedUser),
    } as any);

    await expect(
      login(
        { email: 'locked@metropolis.gov', password: 'WrongPassword!1', organizationSlug: 'metropolis' },
        { userAgent: 'Vitest', ip: '127.0.0.1' },
      ),
    ).rejects.toMatchObject({
      message: 'Sign-in is temporarily unavailable. Please try again later or contact support.',
    });
  });

  it('accepts forgot-password schema and service calls cleanly when organizationSlug is omitted', async () => {
    const parsed = forgotPasswordSchema.safeParse({ email: 'citizen@metropolis.gov' });
    expect(parsed.success).toBe(true);

    const findUserSpy = vi.spyOn(User, 'findOne').mockResolvedValue(null as any);
    await expect(requestPasswordReset('citizen@metropolis.gov')).resolves.toBeUndefined();
    expect(findUserSpy).toHaveBeenCalledTimes(1);
  });

  it('prevents users from revoking sessions belonging to another user', async () => {
    const sessionFindSpy = vi.spyOn(Session, 'findOne').mockResolvedValue(null as any);
    const attackerId = new Types.ObjectId().toString();
    const targetSessionId = new Types.ObjectId().toString();

    await expect(revokeUserSession(attackerId, targetSessionId)).rejects.toMatchObject({
      statusCode: 404,
      code: 'SESSION_NOT_FOUND',
    });
    expect(sessionFindSpy).toHaveBeenCalledWith({
      _id: targetSessionId,
      userId: attackerId,
    });
  });
});
