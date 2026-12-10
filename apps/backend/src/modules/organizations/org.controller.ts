// ============================================================
// Organization Controller
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import { Organization } from './org.model.js';
import { Department } from './department.model.js';
import { User } from '../users/user.model.js';
import { NotFoundError, ConflictError, ForbiddenError, BadRequestError } from '../../utils/errors.js';
import { recordAuditLog } from '../security/audit.service.js';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const includeInactive = req.user?.role === 'system_admin' && req.query.includeInactive === 'true';
    const filter = includeInactive ? {} : { isActive: true };
    const orgs = await Organization.find(filter).select('name slug type branding settings isActive subscription createdAt');
    res.json({
      success: true,
      data: orgs,
    });
  } catch (err) {
    next(err);
  }
}

export async function getBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const org = await Organization.findOne({ slug: req.params.slug });
    if (!org) {
      throw new NotFoundError('Organization');
    }

    res.json({
      success: true,
      data: org,
    });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const existing = await Organization.findOne({ slug: req.body.slug });
    if (existing) {
      throw new ConflictError('Organization', 'slug');
    }

    const org = await Organization.create(req.body);
    await recordAuditLog({
      organizationId: org._id,
      userId: req.user?.sub,
      actorRole: req.user?.role,
      action: 'TENANT_CREATED',
      resource: 'organization',
      resourceId: org._id.toString(),
      after: { name: org.name, slug: org.slug },
      ip: req.ip,
      requestId: req.requestId,
    });
    res.status(201).json({
      success: true,
      data: org,
    });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    if (actor.role !== 'system_admin' && String(req.params.id) !== String(actor.org)) {
      throw new ForbiddenError('Tenant admins can only update their own tenant settings');
    }

    const allowedFields: Record<string, unknown> = {};
    if (req.body.name) allowedFields.name = req.body.name;
    if (req.body.branding) allowedFields.branding = req.body.branding;
    if (req.body.settings) allowedFields.settings = req.body.settings;
    if (actor.role === 'system_admin') {
      if (typeof req.body.isActive === 'boolean') allowedFields.isActive = req.body.isActive;
      if (req.body.subscription) allowedFields.subscription = req.body.subscription;
    }

    const existing = await Organization.findById(req.params.id);
    if (!existing) throw new NotFoundError('Organization');

    const before = { name: existing.name, isActive: existing.isActive };
    const org = await Organization.findByIdAndUpdate(req.params.id, { $set: allowedFields }, { new: true });

    await recordAuditLog({
      organizationId: existing._id,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'TENANT_UPDATED',
      resource: 'organization',
      resourceId: existing._id.toString(),
      before,
      after: allowedFields,
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: org,
    });
  } catch (err) {
    next(err);
  }
}

// ── Department Management within Tenant ─────────────────────────

export async function listDepartments(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const orgId =
      actor.role === 'system_admin' && typeof req.query.organizationId === 'string' && req.query.organizationId
        ? req.query.organizationId
        : actor.org;

    const filter: Record<string, any> = {};
    if (orgId) filter.organizationId = orgId;
    if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId && req.query.all !== 'true') {
      filter._id = actor.departmentId;
    }

    const departments = await Department.find(filter)
      .populate('managerId', 'profile email role')
      .sort({ name: 1 });

    res.json({ success: true, data: departments, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function createDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const targetOrgId = actor.role === 'system_admin' && req.body.organizationId ? req.body.organizationId : actor.org;
    const { name, code, description, categories, managerId, contactEmail, contactPhone } = req.body;

    if (!name || !code || !contactEmail) {
      throw new BadRequestError('Department name, code, and contactEmail are required');
    }

    if (managerId) {
      const mgr = await User.findOne({ _id: managerId, organizationId: targetOrgId });
      if (!mgr) throw new BadRequestError('Assigned manager not found in tenant');
    }

    const dept = await Department.create({
      organizationId: targetOrgId,
      name,
      code: String(code).toUpperCase().trim(),
      description,
      categories: Array.isArray(categories) ? categories : [],
      managerId: managerId || undefined,
      contactEmail,
      contactPhone,
      isActive: true,
    });

    await recordAuditLog({
      organizationId: targetOrgId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'DEPARTMENT_CREATED',
      resource: 'department',
      resourceId: dept._id.toString(),
      after: { name: dept.name, code: dept.code, managerId },
      ip: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ success: true, data: dept, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function updateDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const query: Record<string, any> = { _id: req.params.deptId };
    if (actor.role !== 'system_admin') query.organizationId = actor.org;

    const dept = await Department.findOne(query);
    if (!dept) throw new NotFoundError('Department');

    if (actor.role === 'manager' && actor.departmentId && String(dept._id) !== String(actor.departmentId)) {
      throw new ForbiddenError('Managers can only update their own department');
    }

    const before = { name: dept.name, managerId: dept.managerId, isActive: dept.isActive };
    const { name, description, categories, managerId, contactEmail, contactPhone, isActive } = req.body;
    if (name !== undefined) dept.name = name;
    if (description !== undefined) dept.description = description;
    if (Array.isArray(categories)) dept.categories = categories;
    if (managerId !== undefined) dept.managerId = managerId || undefined;
    if (contactEmail !== undefined) dept.contactEmail = contactEmail;
    if (contactPhone !== undefined) dept.contactPhone = contactPhone;
    if (typeof isActive === 'boolean' && (actor.role === 'system_admin' || actor.role === 'tenant_admin')) {
      dept.isActive = isActive;
    }
    await dept.save();

    await recordAuditLog({
      organizationId: dept.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'DEPARTMENT_UPDATED',
      resource: 'department',
      resourceId: dept._id.toString(),
      before,
      after: { name: dept.name, managerId: dept.managerId, isActive: dept.isActive },
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({ success: true, data: dept, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}
