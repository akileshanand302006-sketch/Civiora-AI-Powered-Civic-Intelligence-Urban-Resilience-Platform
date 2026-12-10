// ============================================================
// User Controller
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import argon2 from 'argon2';
import { User } from './user.model.js';
import { NotFoundError, BadRequestError, ForbiddenError } from '../../utils/errors.js';
import {
  ALL_ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  normalizeRole,
  resolveEffectivePermissions,
  type Role,
} from '@civicpulse/shared';
import { escapeRegex } from '../../utils/regex.js';
import { recordAuditLog } from '../security/audit.service.js';
import { Department } from '../organizations/department.model.js';
import { assertRoleQuotaAvailable } from '../auth/auth.service.js';

export async function getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await User.findById(req.user!.sub).populate('departmentId', 'name code');
    if (!user) {
      throw new NotFoundError('User');
    }

    const serialized = user.toJSON() as Record<string, any>;
    const effectivePermissions = resolveEffectivePermissions(
      serialized.role,
      serialized.delegatedPermissions || [],
    );

    res.json({
      success: true,
      data: { ...serialized, permissions: effectivePermissions },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // Never allow users to modify role, permissions, organizationId, or departmentId through profile updates
    const allowedProfileFields = ['firstName', 'lastName', 'phone', 'avatarUrl'];
    const updateData: Record<string, any> = {};

    if (req.body.profile && typeof req.body.profile === 'object') {
      for (const f of allowedProfileFields) {
        if (req.body.profile[f] !== undefined) {
          updateData[`profile.${f}`] = req.body.profile[f];
        }
      }
    }
    if (req.body.preferences && typeof req.body.preferences === 'object') {
      if (req.body.preferences.theme) updateData['preferences.theme'] = req.body.preferences.theme;
      if (req.body.preferences.language) updateData['preferences.language'] = req.body.preferences.language;
      if (req.body.preferences.notifications) {
        updateData['preferences.notifications'] = req.body.preferences.notifications;
      }
    }

    const user = await User.findByIdAndUpdate(req.user!.sub, { $set: updateData }, { new: true });
    if (!user) {
      throw new NotFoundError('User');
    }

    res.json({
      success: true,
      data: user,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMyAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { availabilityStatus } = req.body;
    if (!['available', 'busy', 'off_duty', 'unavailable'].includes(availabilityStatus)) {
      throw new BadRequestError('Invalid availability status');
    }

    const user = await User.findByIdAndUpdate(
      req.user!.sub,
      { $set: { availabilityStatus } },
      { new: true },
    );
    if (!user) throw new NotFoundError('User');

    // Synchronize WorkerAvailability collection so dispatch eligibility stays consistent
    try {
      const { WorkerAvailability } = await import('../operations/workerAvailability.model.js');
      const mappedWorkerStatus =
        availabilityStatus === 'available'
          ? 'available'
          : availabilityStatus === 'busy'
          ? 'busy'
          : 'offline';
      await WorkerAvailability.findOneAndUpdate(
        { userId: user._id, organizationId: user.organizationId },
        {
          $set: {
            status: mappedWorkerStatus,
            lastHeartbeat: new Date(),
          },
          $setOnInsert: {
            userId: user._id,
            organizationId: user.organizationId,
            activeWorkOrderCount: 0,
            maxConcurrentOrders: user.maxConcurrentJobs || 5,
          },
        },
        { upsert: true },
      );
    } catch {
      // non-blocking sync
    }

    res.json({ success: true, data: user, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const orgId =
      actor.role === 'system_admin' && typeof req.query.organizationId === 'string' && req.query.organizationId
        ? req.query.organizationId
        : actor.org;
    const rawRole = req.query.role as string;
    const role = rawRole ? normalizeRole(rawRole) || rawRole : undefined;
    const search = req.query.search as string;
    const departmentId = req.query.departmentId as string;

    const query: Record<string, any> = { deletedAt: { $exists: false } };
    if (orgId) query.organizationId = orgId;
    if (req.query.includeInactive !== 'true') query.isActive = true;
    if (role) query.role = role;

    if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
      query.departmentId = actor.departmentId;
    } else if (departmentId) {
      query.departmentId = departmentId;
    }

    if (search) {
      const escaped = escapeRegex(search.trim());
      query.$or = [
        { 'profile.firstName': { $regex: escaped, $options: 'i' } },
        { 'profile.lastName': { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const users = await User.find(query)
      .populate('departmentId', 'name code')
      .select('-security.mfaSecret')
      .sort({ createdAt: -1 })
      .limit(200);

    res.json({
      success: true,
      data: users,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query: Record<string, any> = { _id: req.params.id, deletedAt: { $exists: false } };
    if (req.user!.role !== 'system_admin') {
      query.organizationId = req.user!.org;
    }

    const user = await User.findOne(query)
      .populate('departmentId', 'name code')
      .select('-security.mfaSecret');

    if (!user) {
      throw new NotFoundError('User');
    }

    res.json({
      success: true,
      data: user,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function provisionUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const {
      email,
      password,
      firstName,
      lastName,
      phone,
      role: rawRole,
      departmentId,
      skills,
      serviceAreas,
      organizationId: bodyOrgId,
    } = req.body;

    if (!email || !password || !firstName || !lastName) {
      throw new BadRequestError('Email, password, firstName, and lastName are required');
    }

    const role = normalizeRole(rawRole) || 'citizen';
    if (!ALL_ROLES.includes(role)) {
      throw new BadRequestError('Invalid role');
    }

    if (actor.role !== 'system_admin' && role === 'system_admin') {
      throw new ForbiddenError('Tenant admins cannot provision SYSTEM_ADMIN accounts');
    }

    const targetOrgId = actor.role === 'system_admin' && bodyOrgId ? bodyOrgId : actor.org;
    const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
    if (existing) {
      throw new BadRequestError('A user with this email already exists');
    }

    await assertRoleQuotaAvailable(targetOrgId, role);

    if (departmentId) {
      const dept = await Department.findOne({ _id: departmentId, organizationId: targetOrgId });
      if (!dept) {
        throw new BadRequestError('Department does not belong to target organization');
      }
    }

    const passwordHash = await argon2.hash(String(password), {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    const user = await User.create({
      organizationId: targetOrgId,
      email: String(email).toLowerCase().trim(),
      passwordHash,
      profile: { firstName, lastName, phone },
      role,
      permissions: ROLE_PERMISSIONS[role] || [],
      delegatedPermissions: [],
      departmentId: departmentId || undefined,
      skills: Array.isArray(skills) ? skills : [],
      serviceAreas: Array.isArray(serviceAreas) ? serviceAreas : [],
      accountStatus: 'active',
      isActive: true,
      security: { emailVerified: true, failedLoginAttempts: 0, mfaEnabled: false, lastPasswordChange: new Date() },
    });

    await recordAuditLog({
      organizationId: targetOrgId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'USER_PROVISIONED',
      resource: 'user',
      resourceId: user._id.toString(),
      after: { role, departmentId, email: user.email },
      reason: req.body.reason || 'Administrative account provisioning',
      ip: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ success: true, data: user, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const targetUserId = req.params.id;
    const rawRole = req.body.role as string;
    const newRole = normalizeRole(rawRole);

    if (!newRole || !ALL_ROLES.includes(newRole)) {
      throw new BadRequestError('A valid canonical role is required');
    }

    if (actor.role !== 'system_admin' && newRole === 'system_admin') {
      throw new ForbiddenError('Tenant admins cannot grant SYSTEM_ADMIN privileges');
    }

    const query: Record<string, any> = { _id: targetUserId };
    if (actor.role !== 'system_admin') {
      query.organizationId = actor.org;
    }

    const existing = await User.findOne(query);
    if (!existing) {
      throw new NotFoundError('User');
    }

    if (actor.role !== 'system_admin' && existing.role === 'system_admin') {
      throw new ForbiddenError('Tenant admins cannot modify SYSTEM_ADMIN accounts');
    }

    if (existing.role !== newRole) {
      await assertRoleQuotaAvailable(existing.organizationId, newRole, existing._id.toString());
    }

    const previousRole = existing.role;
    const newPermissions = resolveEffectivePermissions(newRole, existing.delegatedPermissions || []);

    existing.role = newRole;
    existing.permissions = newPermissions;
    await existing.save();

    await recordAuditLog({
      organizationId: existing.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'ROLE_CHANGED',
      resource: 'user',
      resourceId: existing._id.toString(),
      before: { role: previousRole },
      after: { role: newRole },
      reason: req.body.reason || 'Authorized role update',
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: existing,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateAccountStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { isActive, accountStatus, reason } = req.body;
    const query: Record<string, any> = { _id: req.params.id };
    if (actor.role !== 'system_admin') query.organizationId = actor.org;

    const target = await User.findOne(query);
    if (!target) throw new NotFoundError('User');
    if (actor.role !== 'system_admin' && target.role === 'system_admin') {
      throw new ForbiddenError('Tenant admins cannot alter SYSTEM_ADMIN status');
    }

    const before = { isActive: target.isActive, accountStatus: target.accountStatus };
    if (typeof isActive === 'boolean') target.isActive = isActive;
    if (accountStatus && ['active', 'suspended', 'locked', 'pending_verification'].includes(accountStatus)) {
      target.accountStatus = accountStatus;
      if (accountStatus === 'suspended' || accountStatus === 'locked') target.isActive = false;
      if (accountStatus === 'active' && isActive === undefined) target.isActive = true;
    }
    await target.save();

    await recordAuditLog({
      organizationId: target.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'USER_STATUS_UPDATED',
      resource: 'user',
      resourceId: target._id.toString(),
      before,
      after: { isActive: target.isActive, accountStatus: target.accountStatus },
      reason,
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({ success: true, data: target, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function assignDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { departmentId, skills, serviceAreas } = req.body;
    const query: Record<string, any> = { _id: req.params.id };
    if (actor.role !== 'system_admin') query.organizationId = actor.org;

    const target = await User.findOne(query);
    if (!target) throw new NotFoundError('User');

    if (departmentId) {
      const dept = await Department.findOne({ _id: departmentId, organizationId: target.organizationId });
      if (!dept) throw new BadRequestError('Department not found in target tenant');
      if (actor.role === 'manager' && actor.departmentId && String(dept._id) !== String(actor.departmentId)) {
        throw new ForbiddenError('Managers can only manage workers in their own department');
      }
    }

    const before = { departmentId: target.departmentId, skills: target.skills };
    if (departmentId !== undefined) target.departmentId = departmentId || undefined;
    if (Array.isArray(skills)) target.skills = skills;
    if (Array.isArray(serviceAreas)) target.serviceAreas = serviceAreas;
    await target.save();

    await recordAuditLog({
      organizationId: target.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'USER_DEPARTMENT_UPDATED',
      resource: 'user',
      resourceId: target._id.toString(),
      before,
      after: { departmentId: target.departmentId, skills: target.skills },
      reason: req.body.reason,
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({ success: true, data: target, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function updateDelegatedPermissions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { delegatedPermissions } = req.body;
    if (!Array.isArray(delegatedPermissions)) {
      throw new BadRequestError('delegatedPermissions array is required');
    }

    const validPerms = new Set<string>(Object.values(PERMISSIONS));
    const sanitized = delegatedPermissions.filter((p) => typeof p === 'string' && validPerms.has(p));

    if (actor.role !== 'system_admin') {
      const forbidden = sanitized.filter((p) => p === PERMISSIONS.TENANTS_MANAGE || p === PERMISSIONS.AI_MANAGE);
      if (forbidden.length > 0) {
        throw new ForbiddenError('Tenant admins cannot delegate platform-level permissions');
      }
    }

    const query: Record<string, any> = { _id: req.params.id };
    if (actor.role !== 'system_admin') query.organizationId = actor.org;

    const target = await User.findOne(query);
    if (!target) throw new NotFoundError('User');

    const before = { delegatedPermissions: target.delegatedPermissions || [] };
    target.delegatedPermissions = sanitized;
    target.permissions = resolveEffectivePermissions(target.role as Role, sanitized);
    await target.save();

    await recordAuditLog({
      organizationId: target.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'PERMISSION_CHANGED',
      resource: 'user',
      resourceId: target._id.toString(),
      before,
      after: { delegatedPermissions: sanitized },
      reason: req.body.reason || 'Delegated permission update',
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({ success: true, data: target, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

// ── User Civic Location Management ───────────────────────────────

export async function updateActiveLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = req.body?.location || req.body || {};
    const { latitude, longitude, formattedAddress, city, state, district, districtId } = payload;

    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      throw new BadRequestError('Valid latitude and longitude numbers are required');
    }

    if (latitude < -90 || latitude > 90) {
      throw new BadRequestError('Latitude must be between -90 and 90');
    }

    if (longitude < -180 || longitude > 180) {
      throw new BadRequestError('Longitude must be between -180 and 180');
    }

    const user = await User.findByIdAndUpdate(
      req.user!.sub,
      {
        $set: {
          lastSelectedLocation: {
            type: 'Point',
            coordinates: [longitude, latitude], // Canonical GeoJSON [lng, lat]
            formattedAddress: formattedAddress || `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
            city: city || 'Tamil Nadu',
            state: state || 'Tamil Nadu',
            district: district || undefined,
            districtId: districtId || undefined,
            selectedAt: new Date(),
          },
        },
      },
      { new: true },
    );

    if (!user) {
      throw new NotFoundError('User');
    }

    res.json({
      success: true,
      data: {
        lastSelectedLocation: user.lastSelectedLocation,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function getSavedLocations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await User.findById(req.user!.sub).select('savedLocations');
    if (!user) {
      throw new NotFoundError('User');
    }

    res.json({
      success: true,
      data: user.savedLocations || [],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function addSavedLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, type, location, isDefault } = req.body;

    if (!name || !location) {
      throw new BadRequestError('Name and location object are required');
    }

    const { latitude, longitude, formattedAddress, city, state, country, postalCode, placeId } = location;

    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      throw new BadRequestError('Valid latitude and longitude numbers are required');
    }

    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      throw new BadRequestError('Coordinates out of range (-90..90, -180..180)');
    }

    const user = await User.findById(req.user!.sub);
    if (!user) {
      throw new NotFoundError('User');
    }

    if (!user.savedLocations) {
      user.savedLocations = [];
    }

    if (isDefault && user.savedLocations.length > 0) {
      user.savedLocations.forEach((s) => {
        s.isDefault = false;
      });
    }

    const newLoc = {
      name,
      type: type || 'other',
      location: {
        type: 'Point' as const,
        coordinates: [longitude, latitude] as [number, number],
        formattedAddress: formattedAddress || `${latitude}, ${longitude}`,
        city,
        state,
        country,
        postalCode,
        placeId,
      },
      isDefault: Boolean(isDefault),
      createdAt: new Date(),
    };

    user.savedLocations.push(newLoc as any);
    await user.save();

    res.status(201).json({
      success: true,
      data: user.savedLocations,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteSavedLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { locationId } = req.params;
    const user = await User.findById(req.user!.sub);
    if (!user) {
      throw new NotFoundError('User');
    }

    user.savedLocations = (user.savedLocations || []).filter(
      (s: any) => s._id?.toString() !== locationId && s.id !== locationId,
    );
    await user.save();

    res.json({
      success: true,
      data: user.savedLocations,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}
