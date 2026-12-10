// ============================================================
// Field Operations & Work Orders Controller
// ============================================================

import type { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { Assignment, type AssignmentStatus } from './assignment.model.js';
import { SLAPolicy } from './sla.model.js';
import { WorkerAvailability } from './workerAvailability.model.js';
import { Incident } from '../incidents/incident.model.js';
import { assignJob } from './jobLifecycle.service.js';
import { recordAuditLog } from '../security/audit.service.js';

export async function getAssignments(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const orgId = user.org || req.organizationId;
    const filter: Record<string, any> = {};
    if (orgId && user.role !== 'system_admin') filter.organizationId = new Types.ObjectId(orgId);

    if (user.role === 'field_worker') {
      filter.assignedTo = new Types.ObjectId(user.sub);
    } else if ((user.role === 'manager' || user.role === 'officer') && user.departmentId) {
      filter.departmentId = new Types.ObjectId(user.departmentId);
    }

    if (req.query.status) filter.status = req.query.status;
    if (req.query.jobStatus) filter.jobStatus = req.query.jobStatus;

    const assignments = await Assignment.find(filter)
      .populate('incidentId', 'incidentNumber title category location risk priority isEmergency status departmentId')
      .populate('assignedTo', 'profile email role')
      .populate('departmentId', 'name code')
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({ success: true, data: assignments });
  } catch (err) {
    next(err);
  }
}

export async function createAssignment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { incidentId, assignedTo, departmentId, priority, notes, dueAt, slaDeadlineMinutes } = req.body;
    const computedDueAt =
      dueAt || (slaDeadlineMinutes ? new Date(Date.now() + Number(slaDeadlineMinutes) * 60 * 1000).toISOString() : undefined);

    const assignment = await assignJob(req.user!, String(incidentId), {
      workerId: String(assignedTo),
      departmentId,
      priority,
      dueAt: computedDueAt,
      reason: notes,
    });

    res.status(201).json({ success: true, data: assignment });
  } catch (err) {
    next(err);
  }
}

export async function updateAssignmentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const { id } = req.params;
    const { status, notes, coordinates, resolutionProofHash } = req.body;

    const assignment = await Assignment.findById(id);
    if (!assignment) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Work order not found' } });
      return;
    }

    // Strict lifecycle guard: prohibit generic status shortcuts from bypassing dedicated endpoints
    if (status === 'completed' || status === 'resolved') {
      res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message:
            user.role === 'field_worker'
              ? 'Field workers cannot mark assignments completed directly; submit completion via /worker/jobs/:jobId/submit-completion.'
              : 'Use /manager/jobs/:jobId/approve-completion after reviewing a valid worker completion submission.',
        },
      });
      return;
    }

    const legacyToJobStatus: Record<string, string> = {
      assigned: 'ASSIGNED',
      accepted: 'ACCEPTED',
      en_route: 'IN_PROGRESS',
      on_site: 'IN_PROGRESS',
      in_progress: 'IN_PROGRESS',
      evidence_submitted: 'COMPLETION_SUBMITTED',
      verification: 'COMPLETION_SUBMITTED',
      rejected: 'REWORK_REQUIRED',
      reassigned: 'ASSIGNED',
    };

    const targetJobStatus = status ? legacyToJobStatus[status] : undefined;
    if (status && !targetJobStatus) {
      res.status(409).json({
        success: false,
        error: { code: 'INVALID_TRANSITION', message: `Use dedicated lifecycle endpoints instead of generic status '${status}'.` },
      });
      return;
    }

    if (targetJobStatus && targetJobStatus !== assignment.jobStatus) {
      const { validateJobTransition } = await import('./jobLifecycle.service.js');
      validateJobTransition(assignment.jobStatus, targetJobStatus as any);
      if (targetJobStatus === 'COMPLETION_SUBMITTED' && !assignment.completionSubmission?.workSummary) {
        res.status(409).json({
          success: false,
          error: { code: 'SUBMISSION_REQUIRED', message: 'Submit completion via /worker/jobs/:jobId/submit-completion.' },
        });
        return;
      }
      assignment.jobStatus = targetJobStatus as any;
    }

    if (status) {
      assignment.status = status as AssignmentStatus;
    }
    if (notes) assignment.notes = notes;
    if (resolutionProofHash) assignment.resolutionProofHash = resolutionProofHash;

    const timelineEntry: any = {
      status: status || assignment.status,
      timestamp: new Date(),
      performedBy: user.sub,
      notes,
    };

    if (coordinates && coordinates.length === 2) {
      assignment.workerLocation = {
        type: 'Point',
        coordinates,
        updatedAt: new Date(),
      };
      timelineEntry.location = { type: 'Point', coordinates };
    }

    assignment.timeline.push(timelineEntry);
    await assignment.save();

    if (status === 'evidence_submitted' || status === 'verification') {
      await Incident.findByIdAndUpdate(assignment.incidentId, { status: 'awaiting_verification' });
    } else if (status === 'in_progress' || status === 'accepted') {
      await Incident.findByIdAndUpdate(assignment.incidentId, { status });
    }

    await recordAuditLog({
      organizationId: assignment.organizationId,
      userId: user.sub,
      actorRole: user.role,
      action: 'ASSIGNMENT_STATUS_UPDATED',
      resource: 'assignment',
      resourceId: assignment._id.toString(),
      after: { status: assignment.status, jobStatus: assignment.jobStatus },
      reason: notes,
    });

    res.json({ success: true, data: assignment });
  } catch (err) {
    next(err);
  }
}

export async function getSLAPolicies(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.user?.org || req.organizationId;
    const filter: Record<string, any> = { isActive: true };
    if (orgId && req.user?.role !== 'system_admin') filter.organizationId = new Types.ObjectId(orgId);
    const policies = await SLAPolicy.find(filter).sort({ priority: 1 });
    res.json({ success: true, data: policies });
  } catch (err) {
    next(err);
  }
}

export async function upsertSLAPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const { id, name, category, priority, isEmergency, responseTimeMinutes, resolutionTimeMinutes } = req.body;
    const orgId = new Types.ObjectId(actor.org);

    const policy = id
      ? await SLAPolicy.findOneAndUpdate(
          { _id: id, ...(actor.role !== 'system_admin' ? { organizationId: orgId } : {}) },
          {
            $set: {
              ...(name ? { name } : {}),
              ...(category ? { category } : {}),
              ...(priority ? { priority } : {}),
              ...(typeof isEmergency === 'boolean' ? { isEmergency } : {}),
              ...(responseTimeMinutes ? { responseTimeMinutes: Number(responseTimeMinutes) } : {}),
              ...(resolutionTimeMinutes ? { resolutionTimeMinutes: Number(resolutionTimeMinutes) } : {}),
            },
          },
          { new: true },
        )
      : await SLAPolicy.create({
          organizationId: orgId,
          name: name || `${category || 'general'}_${priority || 'medium'}`,
          category: category || 'other',
          priority: priority || 'medium',
          isEmergency: Boolean(isEmergency),
          responseTimeMinutes: Number(responseTimeMinutes || 60),
          resolutionTimeMinutes: Number(resolutionTimeMinutes || 1440),
          escalationRules: [],
          isActive: true,
        });

    await recordAuditLog({
      organizationId: orgId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'SLA_POLICY_UPDATED',
      resource: 'sla_policy',
      resourceId: policy?._id?.toString(),
      after: { name, category, priority, responseTimeMinutes, resolutionTimeMinutes },
    });

    res.status(id ? 200 : 201).json({ success: true, data: policy });
  } catch (err) {
    next(err);
  }
}

export async function updateWorkerHeartbeat(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const orgId = user?.org || user?.organizationId || req.organizationId;
    const userId = user?.sub || user?.userId;
    const { coordinates, status, speedKmph, batteryLevel } = req.body;

    const update: Record<string, any> = {
      lastHeartbeat: new Date(),
    };

    if (status) update.status = status;
    if (coordinates && coordinates.length === 2) {
      update.currentLocation = {
        type: 'Point',
        coordinates,
        speedKmph,
        batteryLevel,
        updatedAt: new Date(),
      };
    }

    const workerRecord = await WorkerAvailability.findOneAndUpdate(
      { userId, organizationId: orgId },
      { $set: update },
      { upsert: true, new: true }
    );

    res.json({ success: true, data: workerRecord });
  } catch (err) {
    next(err);
  }
}

// ── Work Session Lifecycle Handlers ─────────────────────────

export async function startWorkSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const orgId = user?.org || user?.organizationId;
    const { incidentId, notes } = req.body;

    if (!userId || !incidentId) {
      res.status(400).json({ success: false, error: { message: 'User ID and incident ID are required' } });
      return;
    }

    const { startWorkSession: startSession } = await import('./workSession.service.js');
    const session = await startSession(String(incidentId), String(userId), String(orgId || ''), notes);

    res.status(201).json({
      success: true,
      data: session,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function pauseWorkSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const id = req.params.id as string;
    const { reason } = req.body;

    if (!userId || !id) {
      res.status(400).json({ success: false, error: { message: 'Session ID and User ID are required' } });
      return;
    }

    const { pauseWorkSession: pauseSession } = await import('./workSession.service.js');
    const session = await pauseSession(id, String(userId), reason || 'Work paused by worker');

    res.json({
      success: true,
      data: session,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function resumeWorkSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const id = req.params.id as string;

    if (!userId || !id) {
      res.status(400).json({ success: false, error: { message: 'Session ID and User ID are required' } });
      return;
    }

    const { resumeWorkSession: resumeSession } = await import('./workSession.service.js');
    const session = await resumeSession(id, String(userId));

    res.json({
      success: true,
      data: session,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function completeWorkSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const id = req.params.id as string;

    if (!userId || !id) {
      res.status(400).json({ success: false, error: { message: 'Session ID and User ID are required' } });
      return;
    }

    const { completeWorkSession: completeSession } = await import('./workSession.service.js');
    const result = await completeSession(id, String(userId), req.body);

    res.json({
      success: true,
      data: result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function getIncidentWorkSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const incidentId = req.params.incidentId as string;
    if (!incidentId) {
      res.status(400).json({ success: false, error: { message: 'Incident ID is required' } });
      return;
    }
    const { getLatestWorkSession } = await import('./workSession.service.js');

    const session = await getLatestWorkSession(incidentId);

    res.json({
      success: true,
      data: session,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

// ── Resolution Approval & Verification Handlers ──────────────

export async function approveIncidentResolution(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const id = req.params.id as string;
    const { reviewNotes } = req.body;

    if (!userId || !id) {
      res.status(400).json({ success: false, error: { message: 'Incident ID and User ID are required' } });
      return;
    }

    const { approveResolution } = await import('./resolution.service.js');
    const result = await approveResolution({
      incidentIdStr: id,
      verifierIdStr: String(userId),
      verifierRole: String(user.role || 'manager'),
      reviewNotes,
    });

    res.json({
      success: true,
      data: {
        resolutionDocument: result.resolutionDocument,
        incident: result.incident,
        emailDispatched: result.emailDispatched,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function rejectIncidentResolution(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    const userId = user?.sub || user?.userId;
    const id = req.params.id as string;
    const { reason } = req.body;

    if (!userId || !id) {
      res.status(400).json({ success: false, error: { message: 'Incident ID and User ID are required' } });
      return;
    }

    const { rejectResolution } = await import('./resolution.service.js');
    const incident = await rejectResolution({
      incidentIdStr: id,
      verifierIdStr: String(userId),
      reason: reason || 'Revision requested by department officer',
    });

    res.json({
      success: true,
      data: incident,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}
