// ============================================================
// Auth Service
// ============================================================
// Core authentication business logic — registration, login,
// token refresh, MFA, email verification, password reset.
// ============================================================

import argon2 from 'argon2';
import { env } from '../../config/env.js';
import { cache } from '../../config/redis.js';
import { User, type IUser } from '../users/user.model.js';
import { Organization } from '../organizations/org.model.js';
import { Department } from '../organizations/department.model.js';
import { Session, type ISession } from './session.model.js';
import { Invitation } from './invitation.model.js';
import {
  generateAccessToken,
  generateRefreshToken,
  generateTokenFamily,
  generateMfaToken,
  verifyMfaToken,
  generateRandomToken,
  hashToken,
  parseExpiryToSeconds,
} from './token.service.js';
import {
  UnauthorizedError,
  NotFoundError,
  BadRequestError,
  ForbiddenError,
  StateConflictError,
} from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import * as OTPAuth from 'otpauth';
import {
  ALL_ROLES,
  ROLE_ICONS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  RESTRICTED_ROLE_LIMIT,
  getRoleAccountLimit,
  isUnlimitedRole,
  normalizeRole,
  resolveEffectivePermissions,
  type Role,
} from '@civicpulse/shared';
import { recordAuditLog, recordSecurityEvent } from '../security/audit.service.js';
import { escapeRegex } from '../../utils/regex.js';

interface RegisterInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  organizationSlug?: string;
  role?: string;
}

interface LoginInput {
  email: string;
  password: string;
  organizationSlug?: string;
  role?: string;
}

interface DeviceInfo {
  userAgent: string;
  ip: string;
  requestId?: string;
}

interface AuthResult {
  mfaRequired: boolean;
  mfaToken?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: IUser;
}

// ── Argon2id Configuration ──────────────────────────────

const argon2Options: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: env.ARGON2_MEMORY_COST,
  timeCost: env.ARGON2_TIME_COST,
  parallelism: env.ARGON2_PARALLELISM,
};

// ── Max Failed Login Attempts ───────────────────────────

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes
// Valid Argon2id digest used to equalize timing when login email does not exist
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQxMjM0NTY3OA$R8N7kG4x4vY8rQ9J0wW6tL5mX2zP1vC9bN4kM8jQ7hE';

export interface RoleQuotaStatus {
  role: Role;
  label: string;
  icon: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
  available: boolean;
}

export async function assertRoleQuotaAvailable(
  organizationId: unknown,
  role: Role,
  excludeUserId?: string,
): Promise<void> {
  const limit = getRoleAccountLimit(role);
  if (limit === null) return;

  const filter: Record<string, any> = {
    organizationId,
    role,
    deletedAt: { $exists: false },
    isActive: true,
    accountStatus: { $ne: 'suspended' },
  };
  if (excludeUserId) {
    filter._id = { $ne: excludeUserId };
  }

  const used = await User.countDocuments(filter);
  if (used >= limit) {
    throw new StateConflictError(
      `The '${ROLE_LABELS[role]}' role has reached its maximum limit of ${limit} active accounts in this municipality (0 remaining). Choose Citizen, Field Worker, or another role with open seats.`,
      { role, limit, used, remaining: 0 },
    );
  }
}

export async function getRoleAvailability(organizationSlug?: string) {
  const organizations = await Organization.find({ isActive: true })
    .select('name slug type')
    .sort({ name: 1 })
    .lean();

  const rawSlug = (organizationSlug || 'metropolis').trim();
  const normalizedSlug = rawSlug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'metropolis';
  const safePattern = new RegExp(`^${escapeRegex(rawSlug)}$`, 'i');

  const targetOrg =
    organizations.find((o) => o.slug === normalizedSlug || safePattern.test(o.name)) ||
    organizations.find((o) => o.slug === 'metropolis') ||
    organizations[0] ||
    null;

  const countMap = new Map<string, number>();
  if (targetOrg) {
    const grouped = await User.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          organizationId: targetOrg._id,
          deletedAt: { $exists: false },
          isActive: true,
          accountStatus: { $ne: 'suspended' },
        },
      },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]);
    for (const row of grouped) {
      countMap.set(row._id, row.count);
    }
  }

  const roles: RoleQuotaStatus[] = ALL_ROLES.map((role) => {
    const used = countMap.get(role) ?? 0;
    const limit = getRoleAccountLimit(role);
    const unlimited = isUnlimitedRole(role);
    const remaining = limit === null ? null : Math.max(0, limit - used);
    return {
      role,
      label: ROLE_LABELS[role],
      icon: ROLE_ICONS[role],
      limit,
      used,
      remaining,
      unlimited,
      available: unlimited || (remaining !== null && remaining > 0),
    };
  });

  return {
    organization: targetOrg
      ? { id: String(targetOrg._id), name: targetOrg.name, slug: targetOrg.slug, type: targetOrg.type }
      : null,
    organizations: organizations.map((o) => ({
      id: String(o._id),
      name: o.name,
      slug: o.slug,
      type: o.type,
    })),
    limitPerRestrictedRole: RESTRICTED_ROLE_LIMIT,
    unlimitedRoles: ['citizen', 'field_worker'],
    roles,
  };
}

// ============================================================
// Registration
// ============================================================

export async function register(input: RegisterInput): Promise<IUser> {
  // 1. Resolve existing active organization tenant
  const rawSlug = (input.organizationSlug || 'metropolis').trim();
  const slug = rawSlug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'metropolis';
  const safeNamePattern = escapeRegex(rawSlug);

  let org = await Organization.findOne({
    $or: [{ slug }, { name: new RegExp(`^${safeNamePattern}$`, 'i') }],
    isActive: true,
  });

  if (!org) {
    org = await Organization.findOne({ slug: 'metropolis', isActive: true });
  }
  if (!org) {
    org = await Organization.findOne({ isActive: true });
  }
  if (!org) {
    throw new BadRequestError('Specified municipal organization was not found or is inactive.');
  }

  const normalizedEmail = input.email.toLowerCase().trim();

  // 2. Check if email already exists (including soft-deleted index collisions in same org)
  const existing = await User.findOne({
    $or: [
      { email: normalizedEmail, deletedAt: { $exists: false } },
      { organizationId: org._id, email: normalizedEmail },
    ],
  });
  if (existing) {
    throw new BadRequestError('An account with this email already exists. Please sign in with your password.');
  }

  // 3. Determine role (invitation overrides public choice; otherwise honor selected role within 3-seat cap)
  const invitation = await Invitation.findOne({
    organizationId: org._id,
    email: normalizedEmail,
    status: 'pending',
    expiresAt: { $gt: new Date() },
  });

  let role: Role = 'citizen';
  let departmentId: any = undefined;
  if (invitation) {
    role = invitation.role as Role;
    departmentId = invitation.departmentId;
  } else if (input.role && input.role !== 'auto') {
    const requested = normalizeRole(input.role);
    if (!requested) {
      throw new BadRequestError(`Invalid role '${input.role}'.`);
    }
    if (requested !== 'citizen') {
      throw new ForbiddenError(
        'Public registration creates Citizen accounts only. Municipal staff and privileged roles require an authorized administrator invitation.',
      );
    }
    role = 'citizen';
  }

  // Enforce max 3 accounts per restricted role (all roles except field_worker & citizen)
  await assertRoleQuotaAvailable(org._id, role);

  if (invitation) {
    invitation.status = 'accepted';
    invitation.acceptedAt = new Date();
    await invitation.save();
    logger.info({ email: normalizedEmail, role, dept: departmentId }, 'User claimed tenant-scoped invitation upon registration');
  }

  if (!departmentId && (role === 'manager' || role === 'officer' || role === 'field_worker')) {
    const defaultDept = await Department.findOne({ organizationId: org._id, isActive: true })
      .sort({ createdAt: 1 })
      .select('_id')
      .lean();
    if (defaultDept) {
      departmentId = defaultDept._id;
    }
  }

  // 4. Hash password with Argon2id
  const passwordHash = await argon2.hash(input.password, argon2Options);

  // 5. Generate email verification token (auto-verified until SMTP confirmation is required)
  const verificationToken = generateRandomToken();
  const verificationTokenHash = hashToken(verificationToken);

  const permissions = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS['citizen'];

  const user = await User.create({
    organizationId: org._id,
    email: normalizedEmail,
    passwordHash,
    profile: {
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
    },
    role,
    permissions,
    delegatedPermissions: [],
    ...(departmentId ? { departmentId } : {}),
    accountStatus: 'active',
    lastSelectedLocation: undefined,
    trust: {
      score: 50,
      verifiedReports: 0,
      falseReports: 0,
      spamFlags: 0,
      lastUpdated: new Date(),
    },
    security: {
      mfaEnabled: false,
      emailVerified: true,
      emailVerificationToken: verificationTokenHash,
      emailVerificationExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h
      failedLoginAttempts: 0,
      lastPasswordChange: new Date(),
    },
    preferences: {
      theme: 'dark',
      notifications: { inApp: true, email: true, push: true, sms: false },
      language: 'en',
    },
    isActive: true,
  });

  void recordAuditLog({
    organizationId: org._id,
    userId: user._id,
    actorRole: role,
    action: 'USER_REGISTERED',
    resource: 'user',
    resourceId: user._id.toString(),
    after: { role, departmentId, email: user.email },
  });
  logger.info({ userId: user._id, role }, 'User registered');

  return user;
}

export async function issueSessionForUser(user: IUser, device: DeviceInfo): Promise<AuthResult> {
  const tokenFamily = generateTokenFamily();
  const { token: refreshToken, hash: refreshTokenHash } = generateRefreshToken();
  const expiresIn = parseExpiryToSeconds(env.JWT_REFRESH_EXPIRY);

  const session = await Session.create({
    userId: user._id,
    organizationId: user.organizationId,
    tokenFamily,
    refreshTokenHash,
    previousRefreshTokenHashes: [],
    deviceInfo: parseDeviceInfo(device.userAgent),
    ip: device.ip,
    lastActiveAt: new Date(),
    expiresAt: new Date(Date.now() + expiresIn * 1000),
  });

  const effectivePermissions = resolveEffectivePermissions(
    user.role as Role,
    user.delegatedPermissions || [],
  );
  const accessToken = generateAccessToken(user, session._id.toString());

  await cache.set(
    `user:permissions:${user._id}`,
    effectivePermissions,
    parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
  );

  return {
    mfaRequired: false,
    accessToken,
    refreshToken,
    expiresIn: parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    user,
  };
}

// ============================================================
// Login
// ============================================================

export async function login(input: LoginInput, device: DeviceInfo): Promise<AuthResult> {
  const email = input.email.toLowerCase().trim();

  // 1. Find user by email (prefer matching org slug if provided)
  let user: any = null;
  if (input.organizationSlug) {
    const slug = input.organizationSlug.toLowerCase().trim();
    const org = await Organization.findOne({ slug, isActive: true });
    if (org) {
      user = await User.findOne({
        organizationId: org._id,
        email,
        deletedAt: { $exists: false },
      }).select('+passwordHash +security.mfaSecret');
    }
  }

  if (!user) {
    user = await User.findOne({
      email,
      deletedAt: { $exists: false },
    }).select('+passwordHash +security.mfaSecret');
  }

  if (!user || !user.isActive || (user.accountStatus && user.accountStatus !== 'active')) {
    await argon2.verify(DUMMY_ARGON2_HASH, input.password).catch(() => false);
    void recordSecurityEvent({
      organizationId: user?.organizationId,
      type: 'failed_login',
      severity: 'low',
      userId: user?._id,
      ip: device.ip,
      details: { reason: user ? 'account_inactive' : 'unknown_account' },
    });
    throw new UnauthorizedError('Invalid credentials');
  }

  // Verify user's organization is active
  if (user.organizationId) {
    const org = await Organization.findById(user.organizationId);
    if (org && !org.isActive) {
      throw new UnauthorizedError('Organization account is inactive');
    }
  }

  // 3. Enforce account lockout across all environments (generic message to prevent timing/lockout enumeration)
  if (user.security.lockoutUntil && user.security.lockoutUntil > new Date()) {
    const remaining = Math.ceil(
      (user.security.lockoutUntil.getTime() - Date.now()) / 60000,
    );
    void recordSecurityEvent({
      organizationId: user.organizationId,
      type: 'brute_force',
      severity: 'high',
      userId: user._id,
      ip: device.ip,
      details: { remainingMinutes: remaining },
    });
    throw new UnauthorizedError(
      'Sign-in is temporarily unavailable. Please try again later or contact support.',
    );
  }

  // 4. Verify password strictly with Argon2id (never bypass password checks)
  const validPassword = await argon2.verify(user.passwordHash, input.password).catch(() => false);

  if (!validPassword) {
    const attempts = (user.security.failedLoginAttempts || 0) + 1;
    const updates: Record<string, unknown> = {
      'security.failedLoginAttempts': attempts,
    };

    if (attempts >= MAX_FAILED_ATTEMPTS) {
      updates['security.lockoutUntil'] = new Date(Date.now() + LOCKOUT_DURATION_MS);
      logger.warn({ userId: user._id, attempts }, 'Account locked due to failed attempts');
    }

    await User.updateOne({ _id: user._id }, { $set: updates });
    await Promise.allSettled([
      recordAuditLog({
        organizationId: user.organizationId,
        userId: user._id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_FAILED',
        resource: 'session',
        ip: device.ip,
        userAgent: device.userAgent,
        requestId: device.requestId,
        status: 'failure',
        reason: `Failed attempt #${attempts}`,
      }),
      recordSecurityEvent({
        organizationId: user.organizationId,
        type: attempts >= MAX_FAILED_ATTEMPTS ? 'brute_force' : 'failed_login',
        severity: attempts >= MAX_FAILED_ATTEMPTS ? 'high' : 'low',
        userId: user._id,
        ip: device.ip,
        details: { attempts },
      }),
    ]);
    throw new UnauthorizedError('Invalid credentials');
  }

  // 5. Optional role verification if caller selected a role on Login page
  if (input.role && input.role !== 'auto') {
    const requestedRole = normalizeRole(input.role);
    if (!requestedRole) {
      throw new BadRequestError(`Invalid role '${input.role}'.`);
    }
    if (user.role !== requestedRole) {
      const actualLabel = ROLE_LABELS[user.role as Role] || user.role;
      const requestedLabel = ROLE_LABELS[requestedRole] || requestedRole;
      throw new ForbiddenError(
        `This account is registered as '${actualLabel}', not '${requestedLabel}'. Select '${actualLabel}' (or Auto-Detect) to sign in, or register a new '${requestedLabel}' account.`,
      );
    }
  }

  // 6. Reset failed attempts on successful password
  if (user.security.failedLoginAttempts > 0 || user.security.lockoutUntil) {
    await User.updateOne(
      { _id: user._id },
      { $set: { 'security.failedLoginAttempts': 0, 'security.lockoutUntil': null } },
    );
  }

  // 7. Create session (or MFA challenge)
  if (user.security.mfaEnabled) {
    const tokenFamily = generateTokenFamily();
    const { hash: refreshTokenHash } = generateRefreshToken();
    const expiresIn = parseExpiryToSeconds(env.JWT_REFRESH_EXPIRY);
    const mfaSession = await Session.create({
      userId: user._id,
      organizationId: user.organizationId,
      tokenFamily,
      refreshTokenHash,
      previousRefreshTokenHashes: [],
      deviceInfo: parseDeviceInfo(device.userAgent),
      ip: device.ip,
      lastActiveAt: new Date(),
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    });
    const mfaToken = generateMfaToken(user._id.toString(), mfaSession._id.toString());
    return { mfaRequired: true, mfaToken };
  }

  const authResult = await issueSessionForUser(user, device);

  void recordAuditLog({
    organizationId: user.organizationId,
    userId: user._id,
    actorRole: user.role,
    action: 'AUTH_LOGIN_SUCCESS',
    resource: 'session',
    ip: device.ip,
    userAgent: device.userAgent,
    requestId: device.requestId,
  });

  logger.info({ userId: user._id, role: user.role }, 'User logged in');

  return authResult;
}

// ============================================================
// MFA Verification
// ============================================================

export async function verifyMfa(
  mfaToken: string,
  code: string,
  device?: DeviceInfo,
): Promise<AuthResult> {
  const { sub: userId, sessionId } = verifyMfaToken(mfaToken);

  const user = await User.findById(userId).select('+security.mfaSecret');
  if (!user || !user.isActive || !user.security.mfaEnabled || !user.security.mfaSecret) {
    throw new UnauthorizedError('Invalid MFA configuration');
  }

  const totp = new OTPAuth.TOTP({
    issuer: 'Civiora',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: user.security.mfaSecret,
  });

  const delta = totp.validate({ token: code, window: 1 });
  if (delta === null) {
    void recordSecurityEvent({
      organizationId: user.organizationId,
      type: 'mfa_failure',
      severity: 'medium',
      userId: user._id,
      ip: device?.ip,
    });
    throw new UnauthorizedError('Invalid MFA code');
  }

  const session = await Session.findById(sessionId);
  if (!session || session.isRevoked || (session.expiresAt && session.expiresAt < new Date())) {
    throw new UnauthorizedError('Session not found or expired');
  }

  const accessToken = generateAccessToken(user, session._id.toString());
  const { token: refreshToken, hash: refreshTokenHash } = generateRefreshToken();
  session.previousRefreshTokenHashes = [
    ...(session.previousRefreshTokenHashes || []).slice(-4),
    session.refreshTokenHash,
  ];
  session.refreshTokenHash = refreshTokenHash;
  session.lastActiveAt = new Date();
  await session.save();

  const effectivePermissions = resolveEffectivePermissions(
    user.role as Role,
    user.delegatedPermissions || [],
  );
  await cache.set(
    `user:permissions:${user._id}`,
    effectivePermissions,
    parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
  );

  void recordAuditLog({
    organizationId: user.organizationId,
    userId: user._id,
    actorRole: user.role,
    action: 'AUTH_MFA_VERIFIED',
    resource: 'session',
    resourceId: session._id.toString(),
    ip: device?.ip,
    requestId: device?.requestId,
  });

  return {
    mfaRequired: false,
    accessToken,
    refreshToken,
    expiresIn: parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    user,
  };
}

// ============================================================
// Token Refresh (O(1) lookup + Token Family Reuse Revocation)
// ============================================================

export async function refreshTokens(
  refreshToken: string,
  device: DeviceInfo,
): Promise<AuthResult> {
  const tokenHash = hashToken(refreshToken);
  const matchedSession: ISession | null = await Session.findOne({
    $or: [
      { refreshTokenHash: tokenHash },
      { previousRefreshTokenHashes: tokenHash },
    ],
  });

  if (!matchedSession) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  // Detect token reuse or already revoked session -> revoke entire token family!
  const isReusedOldToken = (matchedSession.previousRefreshTokenHashes || []).includes(tokenHash);
  if (matchedSession.isRevoked || isReusedOldToken) {
    await Session.updateMany(
      { tokenFamily: matchedSession.tokenFamily },
      { $set: { isRevoked: true } },
    );
    await cache.set(
      `revoked:session:${matchedSession._id}`,
      true,
      parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    );
    void recordSecurityEvent({
      organizationId: matchedSession.organizationId,
      type: 'token_reuse',
      severity: 'critical',
      userId: matchedSession.userId,
      ip: device.ip,
      details: { tokenFamily: matchedSession.tokenFamily },
    });
    logger.warn({ ip: device.ip, userId: matchedSession.userId }, 'Refresh token reuse detected — family revoked');
    throw new UnauthorizedError('Refresh token reuse detected; sessions revoked');
  }

  if (matchedSession.expiresAt && matchedSession.expiresAt < new Date()) {
    matchedSession.isRevoked = true;
    await matchedSession.save();
    throw new UnauthorizedError('Refresh session expired');
  }

  const user = await User.findById(matchedSession.userId);
  if (!user || !user.isActive || (user.accountStatus && user.accountStatus !== 'active')) {
    throw new UnauthorizedError('User not found or inactive');
  }

  const { token: newRefreshToken, hash: newRefreshTokenHash } = generateRefreshToken();
  matchedSession.previousRefreshTokenHashes = [
    ...(matchedSession.previousRefreshTokenHashes || []).slice(-4),
    matchedSession.refreshTokenHash,
  ];
  matchedSession.refreshTokenHash = newRefreshTokenHash;
  matchedSession.lastActiveAt = new Date();
  matchedSession.ip = device.ip;
  await matchedSession.save();

  const accessToken = generateAccessToken(user, matchedSession._id.toString());

  return {
    mfaRequired: false,
    accessToken,
    refreshToken: newRefreshToken,
    expiresIn: parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    user,
  };
}

// ============================================================
// Logout
// ============================================================

export async function logout(
  sessionId?: string,
  refreshToken?: string,
  auditContext?: { userId?: string; organizationId?: string; actorRole?: string; ip?: string; requestId?: string },
): Promise<void> {
  let targetSessionId = sessionId;
  let orgId = auditContext?.organizationId;
  let userId = auditContext?.userId;

  if (!targetSessionId && refreshToken) {
    const tokenHash = hashToken(refreshToken);
    const found = await Session.findOne({ refreshTokenHash: tokenHash }).select('_id userId organizationId').lean();
    if (found) {
      targetSessionId = found._id.toString();
      orgId = found.organizationId?.toString();
      userId = found.userId?.toString();
    }
  }

  if (targetSessionId) {
    await Session.updateOne({ _id: targetSessionId }, { $set: { isRevoked: true } });
    await cache.set(
      `revoked:session:${targetSessionId}`,
      true,
      parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    );
    void recordAuditLog({
      organizationId: orgId,
      userId,
      actorRole: auditContext?.actorRole,
      action: 'AUTH_LOGOUT',
      resource: 'session',
      resourceId: targetSessionId,
      ip: auditContext?.ip,
      requestId: auditContext?.requestId,
    });
    logger.info({ sessionId: targetSessionId }, 'Session revoked');
  }
}

export async function logoutAll(
  userId: string,
  auditContext?: { organizationId?: string; actorRole?: string; ip?: string; requestId?: string },
): Promise<void> {
  const sessions = await Session.find({ userId, isRevoked: false });

  for (const session of sessions) {
    session.isRevoked = true;
    await session.save();
    await cache.set(
      `revoked:session:${session._id}`,
      true,
      parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    );
  }

  void recordAuditLog({
    organizationId: auditContext?.organizationId,
    userId,
    actorRole: auditContext?.actorRole,
    action: 'AUTH_LOGOUT_ALL',
    resource: 'session',
    after: { revokedCount: sessions.length },
    ip: auditContext?.ip,
    requestId: auditContext?.requestId,
  });

  logger.info({ userId, count: sessions.length }, 'All sessions revoked');
}

export async function listUserSessions(userId: string) {
  const sessions = await Session.find({
    userId,
    isRevoked: false,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastActiveAt: -1 })
    .limit(20)
    .lean();

  return sessions.map((s) => ({
    id: s._id.toString(),
    deviceInfo: s.deviceInfo,
    ip: s.ip,
    approximateLocation: s.approximateLocation,
    lastActiveAt: s.lastActiveAt,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
  }));
}

export async function revokeUserSession(
  userId: string,
  sessionId: string,
  auditContext?: { organizationId?: string; actorRole?: string; ip?: string; requestId?: string },
): Promise<void> {
  const session = await Session.findOne({ _id: sessionId, userId });
  if (!session) {
    throw new NotFoundError('Session');
  }

  if (!session.isRevoked) {
    session.isRevoked = true;
    await session.save();
    await cache.set(
      `revoked:session:${session._id}`,
      true,
      parseExpiryToSeconds(env.JWT_ACCESS_EXPIRY),
    );
  }

  void recordAuditLog({
    organizationId: auditContext?.organizationId || session.organizationId,
    userId,
    actorRole: auditContext?.actorRole,
    action: 'SESSION_REVOKED',
    resource: 'session',
    resourceId: session._id.toString(),
    ip: auditContext?.ip,
    requestId: auditContext?.requestId,
  });

  logger.info({ userId, sessionId }, 'User session revoked');
}

// ============================================================
// Email Verification
// ============================================================

export async function verifyEmail(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    'security.emailVerificationToken': tokenHash,
    'security.emailVerificationExpiry': { $gt: new Date() },
  }).select('+security.emailVerificationToken');

  if (!user) {
    throw new BadRequestError('Invalid or expired verification token', 'INVALID_VERIFICATION_TOKEN');
  }

  user.security.emailVerified = true;
  user.security.emailVerificationToken = undefined;
  user.security.emailVerificationExpiry = undefined;
  await user.save();

  void recordAuditLog({
    organizationId: user.organizationId,
    userId: user._id,
    actorRole: user.role,
    action: 'AUTH_EMAIL_VERIFIED',
    resource: 'user',
    resourceId: user._id.toString(),
  });

  logger.info({ userId: user._id }, 'Email verified');
}

// ============================================================
// Password Reset
// ============================================================

export async function requestPasswordReset(
  email: string,
  organizationSlug?: string,
  auditContext?: { ip?: string; requestId?: string },
): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();
  let user: IUser | null = null;

  if (organizationSlug) {
    const org = await Organization.findOne({ slug: organizationSlug, isActive: true });
    if (!org) return; // don't reveal org existence
    user = await User.findOne({
      organizationId: org._id,
      email: normalizedEmail,
      isActive: true,
      deletedAt: { $exists: false },
    });
  } else {
    user = await User.findOne({
      email: normalizedEmail,
      isActive: true,
      deletedAt: { $exists: false },
    });
  }

  if (!user) return; // don't reveal user existence

  const resetToken = generateRandomToken();
  const resetTokenHash = hashToken(resetToken);

  user.security.passwordResetToken = resetTokenHash;
  user.security.passwordResetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await user.save();

  void recordAuditLog({
    organizationId: user.organizationId,
    userId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_RESET_REQUESTED',
    resource: 'user',
    resourceId: user._id.toString(),
    ip: auditContext?.ip,
    requestId: auditContext?.requestId,
  });

  try {
    const { dispatchIncidentLifecycleNotification } = await import('../notifications/emailNotification.service.js');
    const portalBase = (env.APP_BASE_URL || env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    await dispatchIncidentLifecycleNotification({
      eventType: 'AUTH_PASSWORD_RESET',
      organizationId: user.organizationId,
      customRecipients: [
        {
          email: user.email,
          role: user.role,
          name: user.profile ? `${user.profile.firstName} ${user.profile.lastName}`.trim() : undefined,
          userId: user._id.toString(),
        },
      ],
      resetLink: `${portalBase}/login?resetToken=${encodeURIComponent(resetToken)}`,
      cycleKey: `pwd_${Date.now()}`,
    });
  } catch (emailErr: any) {
    logger.warn({ err: emailErr?.message }, 'Non-blocking password reset email dispatch notice');
  }

  logger.info({ userId: user._id }, 'Password reset requested');
}

export async function resetPassword(
  token: string,
  newPassword: string,
  auditContext?: { ip?: string; requestId?: string },
): Promise<void> {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    'security.passwordResetToken': tokenHash,
    'security.passwordResetExpiry': { $gt: new Date() },
  }).select('+security.passwordResetToken');

  if (!user) {
    throw new BadRequestError('Invalid or expired reset token', 'INVALID_RESET_TOKEN');
  }

  user.passwordHash = await argon2.hash(newPassword, argon2Options);
  user.security.passwordResetToken = undefined;
  user.security.passwordResetExpiry = undefined;
  user.security.lastPasswordChange = new Date();
  user.security.failedLoginAttempts = 0;
  user.security.lockoutUntil = undefined;
  await user.save();

  // Revoke all existing sessions cleanly
  await logoutAll(user._id.toString(), {
    organizationId: user.organizationId.toString(),
    actorRole: user.role,
    ip: auditContext?.ip,
    requestId: auditContext?.requestId,
  });

  void recordAuditLog({
    organizationId: user.organizationId,
    userId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_RESET_COMPLETED',
    resource: 'user',
    resourceId: user._id.toString(),
    ip: auditContext?.ip,
    requestId: auditContext?.requestId,
  });

  logger.info({ userId: user._id }, 'Password reset completed');
}

// ============================================================
// MFA Setup
// ============================================================

export async function setupMfa(userId: string): Promise<{ secret: string; qrCodeUrl: string }> {
  const user = await User.findById(userId);
  if (!user) throw new NotFoundError('User');

  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'CivicPulse',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  // Store secret (will be confirmed after first successful verification)
  await User.updateOne(
    { _id: userId },
    { $set: { 'security.mfaSecret': secret.base32 } },
  );

  const qrCodeUrl = totp.toString();

  return { secret: secret.base32, qrCodeUrl };
}

export async function confirmMfa(userId: string, code: string): Promise<void> {
  const user = await User.findById(userId).select('+security.mfaSecret');
  if (!user || !user.security.mfaSecret) {
    throw new BadRequestError('MFA not set up');
  }

  const totp = new OTPAuth.TOTP({
    issuer: 'CivicPulse',
    label: user.email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: user.security.mfaSecret,
  });

  const delta = totp.validate({ token: code, window: 1 });
  if (delta === null) {
    throw new BadRequestError('Invalid MFA code');
  }

  user.security.mfaEnabled = true;
  await user.save();

  logger.info({ userId }, 'MFA enabled');
}

// ============================================================
// Helpers
// ============================================================

function parseDeviceInfo(userAgent: string) {
  // Simplified device parsing — in production use ua-parser-js
  const isAndroid = /android/i.test(userAgent);
  const isiOS = /iphone|ipad|ipod/i.test(userAgent);
  const isMobile = isAndroid || isiOS || /mobile/i.test(userAgent);
  const isTablet = /tablet|ipad/i.test(userAgent);

  let os = 'Unknown';
  if (isAndroid) os = 'Android';
  else if (isiOS) os = 'iOS';
  else if (/windows/i.test(userAgent)) os = 'Windows';
  else if (/mac/i.test(userAgent)) os = 'macOS';
  else if (/linux/i.test(userAgent)) os = 'Linux';

  let browser = 'Unknown';
  if (/chrome/i.test(userAgent) && !/edg/i.test(userAgent)) browser = 'Chrome';
  else if (/firefox/i.test(userAgent)) browser = 'Firefox';
  else if (/safari/i.test(userAgent) && !/chrome/i.test(userAgent)) browser = 'Safari';
  else if (/edg/i.test(userAgent)) browser = 'Edge';

  return {
    userAgent,
    os,
    browser,
    deviceType: (isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop') as 'mobile' | 'desktop' | 'tablet',
    deviceName: `${browser} on ${os}`,
  };
}
