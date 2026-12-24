// ============================================================
// Incident Controller
// ============================================================

import { type Request, type Response, type NextFunction } from 'express';
import * as incidentService from './incident.service.js';
import { BadRequestError } from '../../utils/errors.js';

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const incident = await incidentService.createIncident(user.sub, user.org, req.body);

    res.status(201).json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.user ? req.user.org : (req.query.orgId as string);
    const queryFilters: any = { ...req.query };

    if ((req.query.myReports === 'true' || req.user?.role === 'citizen') && req.user?.sub && req.query.publicFeed !== 'true') {
      queryFilters.reportedBy = req.user.sub;
    }
    if (req.query.assignedToMe === 'true' && req.user?.sub) {
      queryFilters.assignedTo = req.user.sub;
    }
    if (req.query.emergencyOnly === 'true') {
      queryFilters.emergencyOnly = true;
    }
    if (req.query.isEmergency === 'true') {
      queryFilters.isEmergency = true;
    } else if (req.query.isEmergency === 'false') {
      queryFilters.isEmergency = false;
    }

    const result = await incidentService.getIncidents(orgId || undefined, queryFilters);

    res.json({
      success: true,
      data: result.incidents,
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.user ? req.user.org : (req.query.orgId as string);
    const incident = await incidentService.getIncidentById(req.params.id as string, orgId);

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function getNearby(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.user ? req.user.org : (req.query.orgId as string);
    const lng = parseFloat(req.query.lng as string);
    const lat = parseFloat(req.query.lat as string);
    const radius = req.query.radiusMeters ? parseFloat(req.query.radiusMeters as string) : 5000;

    if (isNaN(lng) || isNaN(lat)) {
      throw new BadRequestError('Valid lng and lat coordinates are required');
    }

    const incidents = await incidentService.getNearbyIncidents(orgId, lng, lat, radius);

    res.json({
      success: true,
      data: incidents,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const targetStatus = String(req.body.status || '').toLowerCase();

    if (user.role === 'field_worker' && ['resolved', 'closed', 'assigned', 'rejected'].includes(targetStatus)) {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Field workers cannot mark reports resolved/closed or assign jobs directly. Use /worker/jobs/:jobId/* endpoints.',
        },
      });
      return;
    }

    if (['resolved', 'closed'].includes(targetStatus)) {
      const { Assignment } = await import('../operations/assignment.model.js');
      const linked = await Assignment.findOne({ incidentId: req.params.id }).sort({ createdAt: -1 }).lean();
      if (linked && linked.jobStatus !== 'APPROVED') {
        res.status(409).json({
          success: false,
          error: {
            code: 'COMPLETION_SUBMISSION_REQUIRED',
            message: 'Cannot mark incident resolved without an approved worker completion submission via /manager/jobs/:jobId/approve-completion.',
          },
        });
        return;
      }
    }

    const incident = await incidentService.updateIncidentStatus(
      req.params.id as string,
      user.org,
      user.sub,
      req.body.status,
      req.body.notes,
    );

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function assign(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const incident = await incidentService.assignIncident(
      req.params.id as string,
      user.org,
      user.sub,
      req.body.assignedTo,
      req.body.departmentId,
    );

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function resolve(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const incident = await incidentService.resolveIncident(
      req.params.id as string,
      user.org,
      user.sub,
      req.body.notes || 'Resolved by field officer',
      req.body.evidenceIds,
    );

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyVote(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const incident = await incidentService.submitVerificationVote(
      req.params.id as string,
      user.org,
      user.sub,
      req.body.response,
    );

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function metrics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.user ? req.user.org : (req.query.orgId as string | undefined);
    const result = await incidentService.getIncidentMetrics(orgId || undefined);

    res.json({
      success: true,
      data: result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyOfficial(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { Incident } = await import('./incident.model.js');
    const { Department } = await import('../organizations/department.model.js');
    const { recordChainedIncidentEvent } = await import('./incidentEvent.model.js');
    const { recordAuditLog } = await import('../security/audit.service.js');
    const { mapAiCategoryToCanonical, INCIDENT_STATUSES } = await import('@civicpulse/shared');
    const { Types } = await import('mongoose');

    const query: Record<string, any> = { _id: req.params.id };
    if (actor.role !== 'system_admin') query.organizationId = actor.org;

    const incident = await Incident.findOne(query);
    if (!incident) {
      res.status(404).json({ success: false, error: { code: 'INCIDENT_NOT_FOUND', message: 'Incident not found' } });
      return;
    }

    const previousState = {
      category: incident.category,
      priority: incident.priority,
      departmentId: incident.departmentId,
      status: incident.status,
    };

    const { category, priority, departmentId, status, notes } = req.body;
    if (category) incident.category = mapAiCategoryToCanonical(category);
    if (priority && ['low', 'medium', 'high', 'critical'].includes(priority)) {
      incident.priority = priority;
    }
    if (departmentId && Types.ObjectId.isValid(departmentId)) {
      const dept = await Department.findOne({ _id: departmentId, organizationId: incident.organizationId }).lean();
      if (!dept) {
        throw new BadRequestError('Target department does not belong to this tenant');
      }
      incident.departmentId = new Types.ObjectId(departmentId);
    }
    if (status === 'verified' || status === 'triaged' || status === 'rejected') {
      incident.status = status;
    } else if (incident.status === INCIDENT_STATUSES.REPORTED) {
      incident.status = INCIDENT_STATUSES.VERIFIED;
    }

    incident.timeline.push({
      action: 'OFFICIALLY_VERIFIED',
      performedBy: new Types.ObjectId(actor.sub),
      timestamp: new Date(),
      details: { previousState, notes, category: incident.category, priority: incident.priority },
    });
    await incident.save();

    await Promise.allSettled([
      recordChainedIncidentEvent({
        incidentId: incident._id,
        organizationId: incident.organizationId,
        actorId: new Types.ObjectId(actor.sub),
        action: 'OFFICIALLY_VERIFIED',
        eventType: 'OFFICIALLY_VERIFIED',
        fromStatus: previousState.status,
        toStatus: incident.status,
        notes: notes || 'Report verified and classified by department official',
      }),
      recordAuditLog({
        organizationId: incident.organizationId,
        userId: actor.sub,
        actorRole: actor.role,
        action: 'REPORT_VERIFIED_OR_CORRECTED',
        resource: 'incident',
        resourceId: incident._id.toString(),
        before: previousState,
        after: { category: incident.category, priority: incident.priority, departmentId: incident.departmentId, status: incident.status },
        reason: notes,
        ip: req.ip,
        requestId: req.requestId,
      }),
    ]);

    res.json({ success: true, data: incident, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function reopenReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { Incident } = await import('./incident.model.js');
    const { recordChainedIncidentEvent } = await import('./incidentEvent.model.js');
    const { recordAuditLog } = await import('../security/audit.service.js');
    const { INCIDENT_STATUSES } = await import('@civicpulse/shared');
    const { Types } = await import('mongoose');

    const incident = await Incident.findById(req.params.id);
    if (!incident) {
      res.status(404).json({ success: false, error: { code: 'INCIDENT_NOT_FOUND', message: 'Incident not found' } });
      return;
    }

    const reason = (req.body?.reason || req.body?.notes || 'Citizen requested reopening / review').trim();
    const prevStatus = incident.status;
    incident.status = INCIDENT_STATUSES.REOPENED;
    incident.timeline.push({
      action: 'REPORT_REOPENED',
      performedBy: new Types.ObjectId(actor.sub),
      timestamp: new Date(),
      details: { reason },
    });
    await incident.save();

    await Promise.allSettled([
      recordChainedIncidentEvent({
        incidentId: incident._id,
        organizationId: incident.organizationId,
        actorId: new Types.ObjectId(actor.sub),
        action: 'REOPENED',
        eventType: 'REOPENED',
        fromStatus: prevStatus,
        toStatus: INCIDENT_STATUSES.REOPENED,
        notes: reason,
        reason,
      }),
      recordAuditLog({
        organizationId: incident.organizationId,
        userId: actor.sub,
        actorRole: actor.role,
        action: 'REPORT_REOPENED',
        resource: 'incident',
        resourceId: incident._id.toString(),
        before: { status: prevStatus },
        after: { status: INCIDENT_STATUSES.REOPENED },
        reason,
      }),
    ]);

    res.json({ success: true, data: incident, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/incidents/:id/audit-chain
 * Returns the cryptographically verified SHA-256 append-only event ledger
 */
export async function getAuditChain(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params.id as string;
    if (!id) {
      res.status(400).json({ success: false, error: { message: 'Incident ID is required' } });
      return;
    }
    const { verifyIncidentAuditChain } = await import('./incidentEvent.model.js');
    const { Incident } = await import('./incident.model.js');
    const { Types } = await import('mongoose');

    const query: Record<string, any> = Types.ObjectId.isValid(id)
      ? { _id: new Types.ObjectId(id) }
      : { incidentNumber: id };

    const incident = await Incident.findOne(query).select('_id incidentNumber status title');
    if (!incident) {
      res.status(404).json({ success: false, error: { message: 'Incident not found' } });
      return;
    }

    const chain = await verifyIncidentAuditChain(incident._id);

    res.json({
      success: true,
      data: {
        incidentNumber: incident.incidentNumber,
        status: incident.status,
        auditChain: chain,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/incidents/:id/sla
 * Calculates and returns authoritative SLA milestones and compliance
 */
export async function getSla(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params.id as string;
    if (!id) {
      res.status(400).json({ success: false, error: { message: 'Incident ID is required' } });
      return;
    }
    const { Incident } = await import('./incident.model.js');
    const { WorkSession } = await import('../operations/workSession.model.js');
    const { Types } = await import('mongoose');

    const query: Record<string, any> = Types.ObjectId.isValid(id)
      ? { _id: new Types.ObjectId(id) }
      : { incidentNumber: id };

    const incident = await Incident.findOne(query);
    if (!incident) {
      res.status(404).json({ success: false, error: { message: 'Incident not found' } });
      return;
    }

    const workSession = await WorkSession.findOne({ incidentId: incident._id }).sort({ createdAt: -1 });

    const submittedAt = incident.createdAt;
    const resolvedAt = incident.resolution?.resolvedAt;
    const startedAt = workSession?.startedAt;
    const completedAt = workSession?.completedAt;

    // SLA targets based on priority
    const targetHours =
      incident.priority === 'critical' || incident.isEmergency ? 4 : incident.priority === 'high' ? 12 : 24;

    const deadline = new Date(submittedAt.getTime() + targetHours * 60 * 60 * 1000);
    const now = new Date();

    const isResolved = incident.status === 'resolved' || incident.status === 'closed';
    const finalResolutionTime = resolvedAt || completedAt || now;
    const totalDurationSeconds = Math.round((finalResolutionTime.getTime() - submittedAt.getTime()) / 1000);
    const activeWorkSeconds = workSession?.activeWorkSeconds || 0;

    const isBreached = totalDurationSeconds > targetHours * 3600;

    res.json({
      success: true,
      data: {
        incidentNumber: incident.incidentNumber,
        priority: incident.priority,
        targetHours,
        deadline,
        isBreached,
        isResolved,
        submittedAt,
        startedAt,
        completedAt,
        resolvedAt,
        totalDurationSeconds,
        activeWorkSeconds,
        timeRemainingSeconds: isResolved ? 0 : Math.max(0, Math.round((deadline.getTime() - now.getTime()) / 1000)),
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function checkDuplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { Incident } = await import('./incident.model.js');
    const { findDuplicateCandidates } = await import('./deduplication.service.js');

    const reportId = req.params.id ? String(req.params.id) : undefined;
    let orgId = req.user?.org || (req.body?.organizationId as string | undefined);
    let coordinates = req.body?.coordinates as [number, number] | undefined;
    let category = req.body?.category as string | undefined;
    let title = req.body?.title as string | undefined;
    let description = req.body?.description as string | undefined;
    let infrastructureAssetId = req.body?.infrastructureAssetId as string | undefined;

    if (reportId) {
      const incident = await Incident.findById(reportId).lean();
      if (!incident) {
        res.status(404).json({ success: false, error: { message: 'Incident not found' } });
        return;
      }
      orgId = String(incident.organizationId);
      coordinates = coordinates || incident.location?.coordinates;
      category = category || incident.category;
      title = title || incident.title;
      description = description || incident.description;
      infrastructureAssetId = infrastructureAssetId || (incident.infrastructureAssetId ? String(incident.infrastructureAssetId) : undefined);
    }

    if (!orgId || !Array.isArray(coordinates) || coordinates.length !== 2 || !category) {
      throw new BadRequestError('organizationId, coordinates [lng, lat], and category are required');
    }

    const result = await findDuplicateCandidates({
      organizationId: orgId,
      reportId,
      coordinates,
      category,
      title,
      description,
      infrastructureAssetId,
      radiusMeters: req.body?.radiusMeters ? Number(req.body.radiusMeters) : undefined,
      windowDays: req.body?.windowDays ? Number(req.body.windowDays) : undefined,
    });

    if (reportId) {
      await Incident.updateOne(
        { _id: reportId },
        {
          $set: {
            duplicateAnalysis: {
              matchStatus: result.overallStatus,
              topCandidateId: result.topCandidate ? result.topCandidate.candidateId : undefined,
              topScore: result.topCandidate ? result.topCandidate.scores.composite : undefined,
              checkedAt: new Date(),
            },
          },
        }
      );
    }

    res.json({ success: true, data: result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
}

export async function getSimilarIncidents(req: Request, res: Response, next: NextFunction): Promise<void> {
  return checkDuplicates(req, res, next);
}

export async function listClusters(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { listClustersForOrg } = await import('./deduplication.service.js');
    const clusters = await listClustersForOrg(req.user!, req.query.limit ? Number(req.query.limit) : 50);
    res.json({ success: true, data: clusters });
  } catch (err) {
    next(err);
  }
}

export async function getClusterById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { IncidentCluster } = await import('./cluster.model.js');
    const { Types } = await import('mongoose');
    const cid = String(req.params.clusterId || '');
    if (!Types.ObjectId.isValid(cid)) throw new BadRequestError('Invalid clusterId');
    const cluster = await IncidentCluster.findById(cid)
      .populate('masterIncidentId', 'incidentNumber title category priority status location')
      .populate('linkedIncidentIds', 'incidentNumber title category priority status location createdAt');
    if (!cluster) {
      res.status(404).json({ success: false, error: { message: 'Incident cluster not found' } });
      return;
    }
    if (req.user!.role !== 'system_admin' && String(cluster.organizationId) !== String(req.user!.org)) {
      res.status(403).json({ success: false, error: { message: 'Cross-tenant cluster access denied' } });
      return;
    }
    res.json({ success: true, data: cluster });
  } catch (err) {
    next(err);
  }
}

export async function linkClusterReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { linkReportToCluster } = await import('./deduplication.service.js');
    const cluster = await linkReportToCluster({
      clusterIdOrMasterId: String(req.params.clusterId || ''),
      reportId: String(req.body?.reportId || ''),
      actor: req.user!,
      reason: req.body?.reason,
    });
    res.json({ success: true, data: cluster });
  } catch (err) {
    next(err);
  }
}

export async function unlinkClusterReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { unlinkReportFromCluster } = await import('./deduplication.service.js');
    const cluster = await unlinkReportFromCluster({
      clusterId: String(req.params.clusterId || ''),
      reportId: String(req.body?.reportId || ''),
      actor: req.user!,
      reason: req.body?.reason,
    });
    res.json({ success: true, data: cluster });
  } catch (err) {
    next(err);
  }
}
