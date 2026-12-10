// ============================================================
// Civiora — Resolution Verification, Approval & PDF Dispatch Service
// Separation of duties, immutable resolution documents, Resend delivery,
// and tamper-evident event logging
// ============================================================

import { Types } from 'mongoose';
import crypto from 'crypto';
import { Incident } from '../incidents/incident.model.js';
import { WorkSession } from './workSession.model.js';
import { Assignment } from './assignment.model.js';
import { WorkerAvailability } from './workerAvailability.model.js';
import { ResolutionDocument, type IResolutionDocument } from '../reports/resolutionDocument.model.js';
import { generateResolutionPdf } from '../reports/pdfGenerator.service.js';
import { recordChainedIncidentEvent } from '../incidents/incidentEvent.model.js';
import { Notification } from '../notifications/notification.model.js';
import { User } from '../users/user.model.js';
import { Department } from '../organizations/department.model.js';
import { logger } from '../../utils/logger.js';
import { emitToOrg } from '../../socket/socketServer.js';
import { SOCKET_EVENTS, INCIDENT_CATEGORY_LABELS } from '@civicpulse/shared';
import { BadRequestError, NotFoundError, ForbiddenError, StateConflictError } from '../../utils/errors.js';
import { dispatchIncidentLifecycleNotification } from '../notifications/emailNotification.service.js';

/**
 * Department Officer, Manager, or Admin approves completed work.
 * Enforces separation of duties (worker cannot approve own work).
 */
export async function approveResolution(params: {
  incidentIdStr: string;
  verifierIdStr: string;
  verifierRole: string;
  reviewNotes?: string;
  assignmentIdStr?: string;
  workSessionIdStr?: string;
}): Promise<{
  resolutionDocument: IResolutionDocument;
  incident: any;
  pdfBuffer: Buffer;
  emailDispatched: boolean;
}> {
  const { incidentIdStr, verifierIdStr, verifierRole, reviewNotes, assignmentIdStr, workSessionIdStr } = params;

  const incidentQuery = Types.ObjectId.isValid(incidentIdStr)
    ? { _id: new Types.ObjectId(incidentIdStr) }
    : { incidentNumber: incidentIdStr };

  const incident = await Incident.findOne(incidentQuery)
    .populate('reportedBy', 'email profile')
    .populate('assignedTo', 'email profile');

  if (!incident) {
    throw new NotFoundError('Incident');
  }

  // Find associated WorkSession (prefer explicit assignment worker's latest session)
  const linkedAssignmentPreview = assignmentIdStr && Types.ObjectId.isValid(assignmentIdStr)
    ? await Assignment.findById(assignmentIdStr).lean()
    : await Assignment.findOne({ incidentId: incident._id }).sort({ createdAt: -1 }).lean();

  const workSession = workSessionIdStr && Types.ObjectId.isValid(workSessionIdStr)
    ? await WorkSession.findById(workSessionIdStr)
    : await WorkSession.findOne({
        incidentId: incident._id,
        ...(linkedAssignmentPreview?.assignedTo ? { workerId: linkedAssignmentPreview.assignedTo } : {}),
      }).sort({ createdAt: -1 });

  if (!workSession) {
    throw new BadRequestError('Cannot approve resolution: No work session was found for this incident.');
  }
  if (workSession.sessionStatus !== 'completed') {
    throw new StateConflictError(
      `Cannot approve resolution until field work completion is submitted (session is currently '${workSession.sessionStatus}').`,
    );
  }

  // Separation of duties: Worker cannot approve their own work
  if (String(workSession.workerId) === verifierIdStr) {
    throw new ForbiddenError(
      'Accountability Policy Violation: The field worker who executed the repair cannot self-approve their resolution. An authorized Officer or Manager must verify.'
    );
  }

  const verifier = await User.findById(verifierIdStr);
  if (!verifier) {
    throw new NotFoundError('Verifier User');
  }
  if (
    verifierRole !== 'system_admin' &&
    String(verifier.organizationId) !== String(incident.organizationId)
  ) {
    throw new ForbiddenError('Cannot approve completion across tenant boundaries.');
  }

  const worker = await User.findById(workSession.workerId);
  const workerName = worker?.profile
    ? `${worker.profile.firstName} ${worker.profile.lastName}`.trim()
    : 'Assigned Field Worker';

  const verifierName = verifier.profile
    ? `${verifier.profile.firstName} ${verifier.profile.lastName}`.trim()
    : 'Department Authority';

  let departmentName = 'Municipal Operations';
  if (incident.departmentId) {
    const dept = await Department.findById(incident.departmentId);
    if (dept) departmentName = dept.name;
  }

  // Determine resolution document version
  const lastDoc = await ResolutionDocument.findOne({ incidentId: incident._id }).sort({ version: -1 });
  const version = lastDoc ? lastDoc.version + 1 : 1;
  const resolutionId = `RES-${incident.incidentNumber}-V${version}`;
  const filename = `Civiora_Resolution_${incident.incidentNumber}_v${version}.pdf`;

  const now = new Date();

  // Generate Preliminary SHA-256 Hash placeholder
  const initialHash = crypto
    .createHash('sha256')
    .update(`${resolutionId}|${incident.incidentNumber}|${now.toISOString()}|${verifierIdStr}`)
    .digest('hex');

  const categoryLabel = (INCIDENT_CATEGORY_LABELS as Record<string, string>)[incident.category] || incident.category;

  // Generate Authoritative Final Resolution PDF Buffer
  const pdfBuffer = await generateResolutionPdf({
    incidentNumber: incident.incidentNumber,
    title: incident.title,
    categoryLabel,
    locationAddress: incident.location.address,
    coordinates: incident.location.coordinates,
    submittedAt: incident.createdAt,
    resolvedAt: now,
    startedAt: workSession.startedAt,
    completedAt: workSession.completedAt || now,
    elapsedSeconds: workSession.elapsedSeconds,
    activeWorkSeconds: workSession.activeWorkSeconds,
    workerName,
    verifierName,
    verifierRole: verifierRole.replace('_', ' ').toUpperCase(),
    departmentName,
    completionSummary: workSession.completionSummary || 'Civic infrastructure repair verified to operational standards.',
    inspectionNotes: workSession.inspectionNotes,
    materialsUsed: workSession.materialsUsed,
    resolutionId,
    version,
    contentHash: initialHash,
  });

  // Calculate strict SHA-256 digest of the actual generated PDF
  const finalContentHash = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

  // Mark previous ResolutionDocument versions as superseded before creating new approved version
  await ResolutionDocument.updateMany(
    { incidentId: incident._id, status: 'approved' },
    { $set: { status: 'superseded' } },
  );

  // Persist ResolutionDocument
  const resolutionDocument = await ResolutionDocument.create({
    resolutionId,
    incidentId: incident._id,
    incidentNumber: incident.incidentNumber,
    organizationId: incident.organizationId,
    version,
    filename,
    contentHash: finalContentHash,
    pdfBufferBase64: pdfBuffer.toString('base64'),
    pdfSizeBytes: pdfBuffer.length,
    workSessionId: workSession._id,
    approvedBy: verifier._id,
    verifierName,
    workerName,
    departmentName,
    startedAt: workSession.startedAt,
    completedAt: workSession.completedAt || now,
    totalDurationSeconds: workSession.elapsedSeconds,
    activeDurationSeconds: workSession.activeWorkSeconds,
    completionSummary: workSession.completionSummary || 'Repairs completed and inspected.',
    workPerformed: workSession.completionSummary || 'Repairs completed and inspected.',
    materialsUsed: workSession.materialsUsed ? [workSession.materialsUsed] : [],
    inspectionNotes: workSession.inspectionNotes,
    resolutionCategory: workSession.resolutionCategory || incident.category,
    reviewStatus: 'APPROVED',
    reviewRemarks: reviewNotes,
    reviewedAt: now,
    status: 'approved',
    generatedAt: now,
  });

  // Update linked Assignment and decrement WorkerAvailability load atomically
  const linkedAssignment =
    assignmentIdStr && Types.ObjectId.isValid(assignmentIdStr)
      ? await Assignment.findById(assignmentIdStr)
      : await Assignment.findOne({
          incidentId: incident._id,
          jobStatus: { $in: ['COMPLETION_SUBMITTED', 'IN_PROGRESS', 'PAUSED', 'ACCEPTED', 'ASSIGNED', 'REWORK_REQUIRED'] },
        }).sort({ createdAt: -1 });

  if (linkedAssignment) {
    linkedAssignment.jobStatus = 'APPROVED';
    linkedAssignment.status = 'completed';
    linkedAssignment.completedAt = now;
    if (linkedAssignment.completionSubmission) {
      linkedAssignment.completionSubmission.reviewStatus = 'APPROVED';
      linkedAssignment.completionSubmission.reviewerId = verifier._id;
      linkedAssignment.completionSubmission.reviewRemarks = reviewNotes;
      linkedAssignment.completionSubmission.reviewedAt = now;
    }
    linkedAssignment.timeline.push({
      status: 'completed',
      timestamp: now,
      performedBy: verifier._id,
      notes: reviewNotes || 'Completion approved by manager',
    });
    await linkedAssignment.save();

    await WorkerAvailability.updateOne(
      { userId: linkedAssignment.assignedTo, organizationId: incident.organizationId, activeWorkOrderCount: { $gt: 0 } },
      { $inc: { activeWorkOrderCount: -1 }, $set: { status: 'available' } },
    ).catch(() => undefined);
  }

  // Transition Incident to RESOLVED
  const previousStatus = incident.status;
  incident.status = 'resolved' as any;
  incident.resolutionDocumentId = resolutionDocument._id;
  incident.resolution = {
    resolvedAt: now,
    resolvedBy: verifier._id,
    resolutionNotes: reviewNotes || 'Work inspected, approved and verified by department command.',
    verifiedByHuman: true,
  };
  incident.timeline.push({
    action: 'RESOLUTION_APPROVED',
    performedBy: verifier._id,
    timestamp: now,
    details: {
      resolutionId,
      version,
      contentHash: finalContentHash,
      notes: reviewNotes,
    },
  });
  await incident.save();

  // Record Chained Audit Event with SHA-256 link
  await recordChainedIncidentEvent({
    incidentId: incident._id,
    organizationId: incident.organizationId,
    actorId: verifier._id,
    action: 'RESOLUTION_APPROVED',
    eventType: 'RESOLUTION_APPROVED',
    fromStatus: previousStatus,
    toStatus: 'resolved',
    notes: `Resolution approved by ${verifierName}. Version: ${version}, SHA-256: ${finalContentHash.substring(0, 16)}...`,
    changeSummary: reviewNotes || 'Resolution verified and closed',
    correlationId: resolutionId,
  });

  // In-App Notifications
  // 1. Notify Citizen
  if (incident.reportedBy) {
    const reporterId = (incident.reportedBy as any)._id || incident.reportedBy;
    await Notification.create({
      userId: reporterId,
      organizationId: incident.organizationId,
      type: 'INCIDENT_RESOLVED',
      title: '🎉 Hazard Resolved',
      message: `Your reported incident #${incident.incidentNumber} (${incident.title}) has been successfully resolved and verified.`,
      data: {
        incidentId: incident._id,
        incidentNumber: incident.incidentNumber,
        resolutionId,
      },
    });
  }

  // 2. Notify Field Worker
  if (workSession.workerId) {
    await Notification.create({
      userId: workSession.workerId,
      organizationId: incident.organizationId,
      type: 'RESOLUTION_APPROVED',
      title: '✓ Work Order Approved',
      message: `Your repair work on #${incident.incidentNumber} was verified and approved by ${verifierName}.`,
      data: {
        incidentId: incident._id,
        incidentNumber: incident.incidentNumber,
        resolutionId,
      },
    });
  }

  // 3. Single idempotent email & role broadcast (eliminating duplicate emails)
  emitToOrg(String(incident.organizationId), SOCKET_EVENTS.INCIDENT_UPDATED, incident.toJSON());

  const emailDispatched = await dispatchIncidentLifecycleNotification({
    incident,
    job: linkedAssignment,
    eventType: 'RESOLUTION_APPROVED',
    pdfBuffer,
    pdfFilename: filename,
    notes: workSession.completionSummary || reviewNotes,
    actorName: verifierName,
    cycleKey: `res_v${version}`,
  })
    .then((r) => r.dispatched > 0 || r.queued > 0)
    .catch((emailErr) => {
      logger.warn({ err: emailErr.message }, '[approveResolution] Multi-role resolution email dispatch notice');
      return false;
    });

  return {
    resolutionDocument,
    incident,
    pdfBuffer,
    emailDispatched,
  };
}

/**
 * Rejects resolution or requests additional field evidence
 */
export async function rejectResolution(params: {
  incidentIdStr: string;
  verifierIdStr: string;
  reason: string;
  assignmentIdStr?: string;
}): Promise<any> {
  const { incidentIdStr, verifierIdStr, reason, assignmentIdStr } = params;

  if (!reason || reason.trim().length === 0) {
    throw new BadRequestError('A specific reason is required to reject or request evidence');
  }

  const incidentQuery = Types.ObjectId.isValid(incidentIdStr)
    ? { _id: new Types.ObjectId(incidentIdStr) }
    : { incidentNumber: incidentIdStr };

  const incident = await Incident.findOne(incidentQuery);
  if (!incident) {
    throw new NotFoundError('Incident');
  }

  const previousStatus = incident.status;
  incident.status = 'in_progress' as any;
  incident.timeline.push({
    action: 'RESOLUTION_REJECTED',
    performedBy: new Types.ObjectId(verifierIdStr),
    timestamp: new Date(),
    details: { reason },
  });
  await incident.save();

  // Transition explicit Assignment (or latest) to REWORK_REQUIRED while preserving completion history
  const linkedAssignment =
    assignmentIdStr && Types.ObjectId.isValid(assignmentIdStr)
      ? await Assignment.findById(assignmentIdStr)
      : await Assignment.findOne({ incidentId: incident._id }).sort({ createdAt: -1 });

  // Re-open WorkSession in paused state (so review wait time does not inflate active work seconds)
  const workSession = await WorkSession.findOne({
    incidentId: incident._id,
    ...(linkedAssignment?.assignedTo ? { workerId: linkedAssignment.assignedTo } : {}),
  }).sort({ createdAt: -1 });
  const now = new Date();
  if (workSession) {
    workSession.sessionStatus = 'paused';
    workSession.pausedAt = now;
    workSession.completedAt = undefined;
    workSession.pauseHistory.push({
      pausedAt: now,
      reason: `Rework requested by verifier: ${reason}`,
    });
    await workSession.save();

    // Notify field worker
    await Notification.create({
      userId: workSession.workerId,
      organizationId: incident.organizationId,
      type: 'RESOLUTION_REWORK_REQUESTED',
      title: 'Action Required: Rework Requested',
      message: `Your resolution for #${incident.incidentNumber} requires revision. Feedback: ${reason}`,
      data: { incidentId: incident._id, incidentNumber: incident.incidentNumber },
    });
  }

  if (linkedAssignment) {
    // Archive snapshot into reworkHistory so original evidence is never lost
    if (linkedAssignment.completionSubmission?.workSummary) {
      if (!Array.isArray(linkedAssignment.reworkHistory)) {
        linkedAssignment.reworkHistory = [];
      }
      linkedAssignment.reworkHistory.push({
        workSummary: linkedAssignment.completionSubmission.workSummary,
        workPerformed: linkedAssignment.completionSubmission.workPerformed,
        materialsUsed: linkedAssignment.completionSubmission.materialsUsed,
        beforePhotos: linkedAssignment.completionSubmission.beforePhotos,
        afterPhotos: linkedAssignment.completionSubmission.afterPhotos,
        evidenceIds: linkedAssignment.completionSubmission.evidenceIds,
        remarks: linkedAssignment.completionSubmission.remarks,
        submittedAt: linkedAssignment.completionSubmission.submittedAt || now,
        submittedBy: linkedAssignment.completionSubmission.submittedBy || linkedAssignment.assignedTo,
        reviewerId: new Types.ObjectId(verifierIdStr),
        reworkReason: reason,
        correctiveActions: reason,
        reviewedAt: now,
      });
    }

    linkedAssignment.jobStatus = 'REWORK_REQUIRED';
    linkedAssignment.status = 'rejected';
    linkedAssignment.reworkInstructions = reason;
    linkedAssignment.reworkCount = (linkedAssignment.reworkCount || 0) + 1;
    if (linkedAssignment.completionSubmission) {
      linkedAssignment.completionSubmission.reviewStatus = 'REJECTED';
      linkedAssignment.completionSubmission.reviewerId = new Types.ObjectId(verifierIdStr);
      linkedAssignment.completionSubmission.reviewRemarks = reason;
      linkedAssignment.completionSubmission.reviewedAt = now;
    }
    linkedAssignment.timeline.push({
      status: 'rejected',
      timestamp: now,
      performedBy: new Types.ObjectId(verifierIdStr),
      notes: `Rework requested: ${reason}`,
    });
    await linkedAssignment.save();
  }

  await recordChainedIncidentEvent({
    incidentId: incident._id,
    organizationId: incident.organizationId,
    actorId: new Types.ObjectId(verifierIdStr),
    action: 'RESOLUTION_REJECTED',
    eventType: 'RESOLUTION_REJECTED',
    fromStatus: previousStatus,
    toStatus: 'in_progress',
    notes: `Resolution rejected: ${reason}`,
    reason,
  });

  emitToOrg(String(incident.organizationId), SOCKET_EVENTS.INCIDENT_UPDATED, incident.toJSON());

  return incident;
}
