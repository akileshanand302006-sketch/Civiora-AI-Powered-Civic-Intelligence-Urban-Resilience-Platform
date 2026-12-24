// ============================================================
// Civiora — Governance, Analytics, Moderation, Emergency & Evidence APIs
// Role-scoped MongoDB aggregations and controlled workflows.
// ============================================================

import { Router, type Request, type Response, type NextFunction } from 'express';
import { Types } from 'mongoose';
import multer from 'multer';
import fs from 'fs';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requirePermission,
  requireRole,
  requireTenantAccess,
} from '../../middleware/authorize.js';
import { Incident } from '../incidents/incident.model.js';
import { Assignment } from './assignment.model.js';
import { WorkSession } from './workSession.model.js';
import { User } from '../users/user.model.js';
import { Organization } from '../organizations/org.model.js';
import { Department } from '../organizations/department.model.js';
import { ModerationRecord } from '../incidents/moderationRecord.model.js';
import { EmergencyEvent } from '../notifications/emergencyEvent.model.js';
import { Evidence } from '../incidents/evidence.model.js';
import { SecurityEvent } from '../security/securityEvent.model.js';
import { AIPredictionMetadata } from '../ai/aiPredictionMetadata.model.js';
import { storeEvidenceImageSecurely, resolvePrivateEvidenceFile } from '../ai/imageStorage.service.js';
import { recordAuditLog } from '../security/audit.service.js';
import { createSignedResourceToken, verifySignedResourceToken } from '../../utils/encryption.service.js';
import { dispatchRoleNotifications } from '../notifications/notificationDispatcher.service.js';
import { BadRequestError, ForbiddenError, NotFoundError, UnprocessableError } from '../../utils/errors.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

export const analyticsRouter = Router();
export const moderationRouter = Router();
export const emergencyRouter = Router();
export const evidenceRouter = Router();

// ── 1. Role-Scoped Real Analytics Endpoint ──────────────────────

analyticsRouter.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

analyticsRouter.get('/overview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const orgId = actor.role === 'system_admin' && typeof req.query.organizationId === 'string' && req.query.organizationId
      ? new Types.ObjectId(req.query.organizationId)
      : actor.org && Types.ObjectId.isValid(actor.org)
        ? new Types.ObjectId(actor.org)
        : undefined;

    const baseIncidentMatch: Record<string, any> = {};
    const baseJobMatch: Record<string, any> = {};
    if (orgId && actor.role !== 'system_admin') {
      baseIncidentMatch.organizationId = orgId;
      baseJobMatch.organizationId = orgId;
    } else if (orgId && typeof req.query.organizationId === 'string') {
      baseIncidentMatch.organizationId = orgId;
      baseJobMatch.organizationId = orgId;
    }

    if (actor.role === 'citizen') {
      baseIncidentMatch.reportedBy = new Types.ObjectId(actor.sub);
    } else if (actor.role === 'field_worker') {
      baseJobMatch.assignedTo = new Types.ObjectId(actor.sub);
    } else if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
      baseIncidentMatch.departmentId = new Types.ObjectId(actor.departmentId);
      baseJobMatch.departmentId = new Types.ObjectId(actor.departmentId);
    }

    const now = new Date();
    const [
      totalReports,
      resolvedReports,
      verifiedReports,
      reopenedReports,
      underReviewReports,
      emergencyIncidents,
      slaBreachedReports,
      activeJobs,
      pendingApprovals,
      reworkJobs,
      overdueJobs,
      workerCompletedAgg,
      totalUsers,
      totalTenants,
      totalDepartments,
      aiPredictionCount,
      moderationPendingCount,
      securityEventsCount,
      categoryBreakdown,
    ] = await Promise.all([
      Incident.countDocuments(baseIncidentMatch),
      Incident.countDocuments({ ...baseIncidentMatch, status: { $in: ['resolved', 'closed'] } }),
      Incident.countDocuments({ ...baseIncidentMatch, status: 'verified' }),
      Incident.countDocuments({ ...baseIncidentMatch, status: 'reopened' }),
      Incident.countDocuments({ ...baseIncidentMatch, status: { $in: ['reported', 'triaged'] } }),
      Incident.countDocuments({ ...baseIncidentMatch, isEmergency: true, status: { $nin: ['resolved', 'closed'] } }),
      Incident.countDocuments({ ...baseIncidentMatch, 'sla.breached': true }),
      Assignment.countDocuments({ ...baseJobMatch, jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] } }),
      Assignment.countDocuments({ ...baseJobMatch, jobStatus: 'COMPLETION_SUBMITTED' }),
      Assignment.countDocuments({ ...baseJobMatch, jobStatus: 'REWORK_REQUIRED' }),
      Assignment.countDocuments({
        ...baseJobMatch,
        jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED', 'REWORK_REQUIRED'] },
        slaDeadline: { $lt: now },
      }),
      WorkSession.aggregate([
        {
          $match: {
            ...(actor.role === 'field_worker' ? { workerId: new Types.ObjectId(actor.sub) } : {}),
            ...(orgId && actor.role !== 'system_admin' ? { organizationId: orgId } : {}),
            sessionStatus: 'completed',
          },
        },
        {
          $group: {
            _id: null,
            avgActiveSeconds: { $avg: '$activeWorkSeconds' },
            totalActiveSeconds: { $sum: '$activeWorkSeconds' },
            completedSessions: { $sum: 1 },
          },
        },
      ]),
      actor.role === 'system_admin'
        ? User.countDocuments({ isActive: true })
        : orgId
          ? User.countDocuments({ organizationId: orgId, isActive: true })
          : 0,
      actor.role === 'system_admin' ? Organization.countDocuments({ isActive: true }) : 1,
      orgId ? Department.countDocuments({ organizationId: orgId, isActive: true }) : Department.countDocuments({ isActive: true }),
      actor.role === 'system_admin' ? AIPredictionMetadata.countDocuments({}) : 0,
      ModerationRecord.countDocuments({ ...(orgId ? { organizationId: orgId } : {}), decision: 'pending' }),
      ['security_auditor', 'system_admin', 'tenant_admin'].includes(actor.role)
        ? SecurityEvent.countDocuments(orgId && actor.role !== 'system_admin' ? { organizationId: orgId } : {})
        : 0,
      Incident.aggregate([
        { $match: baseIncidentMatch },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
    ]);

    const workStats = workerCompletedAgg[0] || {
      avgActiveSeconds: 0,
      totalActiveSeconds: 0,
      completedSessions: 0,
    };

    const resolutionRate = totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : 0;
    const slaComplianceRate =
      totalReports > 0 ? Math.max(0, Math.round(((totalReports - slaBreachedReports) / totalReports) * 100)) : 100;

    res.json({
      success: true,
      data: {
        role: actor.role,
        summary: {
          totalReports,
          underReviewReports,
          verifiedReports,
          resolvedReports,
          reopenedReports,
          emergencyIncidents,
          activeJobs,
          pendingApprovals,
          reworkJobs,
          overdueJobs,
          resolutionRate,
          slaComplianceRate,
          totalUsers,
          totalTenants,
          totalDepartments,
          aiPredictionCount,
          moderationPendingCount,
          securityEventsCount,
          avgCompletionMinutes: Math.round((workStats.avgActiveSeconds || 0) / 60),
          totalActiveWorkHours: Math.round(((workStats.totalActiveSeconds || 0) / 3600) * 10) / 10,
          completedSessions: workStats.completedSessions || 0,
        },
        byCategory: categoryBreakdown.map((c: any) => ({ category: c._id, count: c.count })),
        generatedAt: now.toISOString(),
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

// ── 2. Moderation Queue & Decision APIs ─────────────────────────

moderationRouter.use(
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('moderator', 'tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.REPORTS_MODERATE),
  requireTenantAccess,
);

moderationRouter.get('/queue', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const filter: Record<string, any> = {};
    if (actor.role !== 'system_admin') filter.organizationId = new Types.ObjectId(actor.org);

    const [incidents, records] = await Promise.all([
      Incident.find({
        ...filter,
        status: { $in: ['reported', 'triaged', 'rejected'] },
      })
        .populate('reportedBy', 'profile email trust')
        .sort({ createdAt: -1 })
        .limit(80)
        .lean(),
      ModerationRecord.find(filter)
        .populate('incidentId', 'incidentNumber title category status')
        .populate('moderatorId', 'profile email')
        .sort({ updatedAt: -1 })
        .limit(80)
        .lean(),
    ]);

    res.json({ success: true, data: { incidents, records }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

moderationRouter.post('/:incidentId/decision', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const { decision, reason, duplicateOfIncidentId, clarificationMessage, flagType } = req.body;
    const validDecisions = [
      'approved_authentic',
      'marked_duplicate',
      'flagged_suspicious',
      'removed_inappropriate',
      'clarification_requested',
      'escalated',
    ];
    if (!validDecisions.includes(decision)) {
      throw new UnprocessableError('Invalid moderation decision');
    }

    const incident = await Incident.findById(req.params.incidentId);
    if (!incident) throw new NotFoundError('Incident');
    if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cannot moderate report outside your tenant');
    }

    const now = new Date();
    const record = await ModerationRecord.create({
      organizationId: incident.organizationId,
      incidentId: incident._id,
      moderatorId: new Types.ObjectId(actor.sub),
      decision,
      reason: reason || decision,
      duplicateOfIncidentId:
        duplicateOfIncidentId && Types.ObjectId.isValid(duplicateOfIncidentId)
          ? new Types.ObjectId(duplicateOfIncidentId)
          : undefined,
      clarificationMessage,
      flagType,
      reviewedAt: now,
    });

    if (decision === 'marked_duplicate' && duplicateOfIncidentId && Types.ObjectId.isValid(duplicateOfIncidentId)) {
      incident.cluster.isMaster = false;
      incident.cluster.masterIncidentId = new Types.ObjectId(duplicateOfIncidentId);
      incident.status = 'rejected';
      await Incident.findByIdAndUpdate(duplicateOfIncidentId, {
        $addToSet: { 'cluster.linkedReports': incident._id },
        $inc: { 'cluster.totalReports': 1 },
      });
    } else if (decision === 'removed_inappropriate') {
      incident.status = 'rejected';
    } else if (decision === 'approved_authentic' && incident.status === 'reported') {
      incident.status = 'verified';
    } else if (decision === 'escalated') {
      incident.isEmergency = true;
      incident.priority = 'critical';
    }

    incident.timeline.push({
      action: `MODERATION_${decision.toUpperCase()}`,
      performedBy: new Types.ObjectId(actor.sub),
      timestamp: now,
      details: { reason, duplicateOfIncidentId, clarificationMessage },
    });
    await incident.save();

    await Promise.allSettled([
      recordAuditLog({
        organizationId: incident.organizationId,
        userId: actor.sub,
        actorRole: actor.role,
        action: `MODERATION_${decision.toUpperCase()}`,
        resource: 'incident',
        resourceId: incident._id.toString(),
        after: { decision, duplicateOfIncidentId },
        reason,
      }),
      clarificationMessage || decision === 'removed_inappropriate'
        ? dispatchRoleNotifications({
            organizationId: incident.organizationId,
            recipientIds: [incident.reportedBy],
            type: 'MODERATION_UPDATE',
            title: `Update on Report #${incident.incidentNumber}`,
            body: clarificationMessage || `Moderation decision recorded: ${reason || decision}.`,
            relatedIncidentId: incident._id,
          })
        : Promise.resolve(),
    ]);

    res.json({ success: true, data: { incident, record }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

// ── 3. Emergency Operator Coordination APIs ─────────────────────

emergencyRouter.use(
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
  requireRole('emergency_operator', 'system_admin', 'tenant_admin', 'manager'),
  requireTenantAccess,
);

emergencyRouter.get('/incidents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const filter: Record<string, any> = {
      $or: [{ isEmergency: true }, { priority: 'critical' }],
    };
    if (actor.role !== 'system_admin') filter.organizationId = new Types.ObjectId(actor.org);

    const [incidents, broadcasts, departments] = await Promise.all([
      Incident.find(filter)
        .populate('departmentId', 'name code contactEmail')
        .populate('assignedTo', 'profile email')
        .sort({ createdAt: -1 })
        .limit(60),
      EmergencyEvent.find(actor.role !== 'system_admin' ? { organizationId: new Types.ObjectId(actor.org) } : {})
        .sort({ createdAt: -1 })
        .limit(20),
      Department.find(actor.role !== 'system_admin' ? { organizationId: new Types.ObjectId(actor.org), isActive: true } : { isActive: true }),
    ]);

    res.json({ success: true, data: { incidents, broadcasts, departments }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

emergencyRouter.post('/:incidentId/coordinate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const { departmentId, priority, actionNotes, broadcastAlert } = req.body;
    const incident = await Incident.findById(req.params.incidentId);
    if (!incident) throw new NotFoundError('Incident');
    if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cannot coordinate emergency across tenants');
    }

    const now = new Date();
    incident.isEmergency = true;
    incident.priority = priority || 'critical';
    if (departmentId && Types.ObjectId.isValid(departmentId)) {
      incident.departmentId = new Types.ObjectId(departmentId);
    }
    if (incident.status === 'reported') {
      incident.status = 'verified';
    }
    incident.timeline.push({
      action: 'EMERGENCY_COORDINATED',
      performedBy: new Types.ObjectId(actor.sub),
      timestamp: now,
      details: { departmentId, priority: incident.priority, actionNotes },
    });
    await incident.save();

    let broadcast = null;
    if (broadcastAlert) {
      broadcast = await EmergencyEvent.create({
        organizationId: incident.organizationId,
        incidentId: incident._id,
        title: `EMERGENCY: ${incident.title}`,
        description: actionNotes || incident.description,
        severity: 'critical',
        isActive: true,
        acknowledgedBy: [new Types.ObjectId(actor.sub)],
      });
    }

    const managers = await User.find({
      organizationId: incident.organizationId,
      role: { $in: ['manager', 'officer'] },
      ...(departmentId && Types.ObjectId.isValid(departmentId) ? { departmentId: new Types.ObjectId(departmentId) } : {}),
      isActive: true,
    }).select('_id');

    await Promise.allSettled([
      recordAuditLog({
        organizationId: incident.organizationId,
        userId: actor.sub,
        actorRole: actor.role,
        action: 'EMERGENCY_COORDINATED',
        resource: 'incident',
        resourceId: incident._id.toString(),
        after: { departmentId, priority: incident.priority },
        reason: actionNotes,
      }),
      dispatchRoleNotifications({
        organizationId: incident.organizationId,
        recipientIds: managers.map((m) => m._id),
        type: 'EMERGENCY_INCIDENT',
        title: `CRITICAL EMERGENCY: #${incident.incidentNumber}`,
        body: actionNotes || `Immediate departmental dispatch requested for ${incident.title}.`,
        priority: 'critical',
        relatedIncidentId: incident._id,
      }),
    ]);

    res.json({ success: true, data: { incident, broadcast }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

// ── 4. Private Authenticated Evidence Upload & Download ─────────

evidenceRouter.use(authenticate, checkSessionRevocation, requireActiveAccount);

evidenceRouter.post('/upload', upload.single('image'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    if (!req.file) throw new BadRequestError('Evidence image file is required');
    const incidentId = req.body.incidentId;
    const phase = ['report', 'before', 'during', 'after'].includes(req.body.phase) ? req.body.phase : 'report';
    if (!incidentId || !Types.ObjectId.isValid(incidentId)) {
      throw new BadRequestError('Valid incidentId is required');
    }

    const incident = await Incident.findById(incidentId);
    if (!incident) throw new NotFoundError('Incident');
    if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cannot upload evidence to another tenant incident');
    }

    const stored = await storeEvidenceImageSecurely(req.file.buffer, req.file.mimetype);
    const ev = await Evidence.create({
      incidentId: incident._id,
      organizationId: incident.organizationId,
      uploadedBy: new Types.ObjectId(actor.sub),
      type: 'image',
      phase,
      storageKey: stored.storageKey,
      storageUrl: `/api/v1/evidence/${stored.sha256}`,
      mimeType: stored.mimeType,
      fileSize: stored.fileSize,
      sha256Hash: stored.sha256,
    });
    ev.storageUrl = `/api/v1/evidence/${ev._id.toString()}`;
    await ev.save();

    if (phase === 'before' || phase === 'after' || phase === 'during') {
      incident.resolutionEvidence.push(ev._id);
    } else {
      incident.evidence.push(ev._id);
    }
    await incident.save();

    await recordAuditLog({
      organizationId: incident.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'EVIDENCE_UPLOADED',
      resource: 'evidence',
      resourceId: ev._id.toString(),
      after: { phase, sha256: stored.sha256 },
    });

    res.status(201).json({ success: true, data: ev, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

evidenceRouter.get('/:id/signed-url', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const ev = await Evidence.findById(req.params.id);
    if (!ev) throw new NotFoundError('Evidence');
    if (actor.role !== 'system_admin' && String(ev.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cross-tenant evidence access denied');
    }
    if (actor.role === 'citizen') {
      const incident = await Incident.findById(ev.incidentId).select('reportedBy').lean();
      if (incident && String(incident.reportedBy) !== String(actor.sub)) {
        throw new ForbiddenError('Citizens may only access evidence for their own reports');
      }
    }
    const sig = createSignedResourceToken({
      resourceId: ev._id.toString(),
      userId: actor.sub,
      ttlSeconds: 60,
    });
    res.json({
      success: true,
      data: {
        url: `/api/v1/evidence/${ev._id.toString()}?sig=${encodeURIComponent(sig)}`,
        expiresInSeconds: 60,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

evidenceRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const actor = req.user!;
    const ev = await Evidence.findById(req.params.id);
    if (!ev) throw new NotFoundError('Evidence');
    if (req.query.sig && !verifySignedResourceToken(String(req.query.sig), ev._id.toString(), actor.sub)) {
      throw new ForbiddenError('Signed evidence URL is invalid or expired');
    }
    if (actor.role !== 'system_admin' && String(ev.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cross-tenant evidence access denied');
    }
    if (actor.role === 'citizen') {
      const incident = await Incident.findById(ev.incidentId).select('reportedBy').lean();
      if (incident && String(incident.reportedBy) !== String(actor.sub)) {
        throw new ForbiddenError('Citizens may only access evidence for their own reports');
      }
    }

    await recordAuditLog({
      organizationId: ev.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'EVIDENCE_ACCESSED',
      resource: 'evidence',
      resourceId: ev._id.toString(),
      ip: req.ip,
      requestId: req.requestId,
    });

    const absPath = resolvePrivateEvidenceFile(ev.storageKey);
    if (!absPath || !fs.existsSync(absPath)) {
      res.status(404).json({ success: false, error: { message: 'Evidence binary not found on disk' } });
      return;
    }

    res.setHeader('Content-Type', ev.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(absPath);
  } catch (err) {
    next(err);
  }
});
