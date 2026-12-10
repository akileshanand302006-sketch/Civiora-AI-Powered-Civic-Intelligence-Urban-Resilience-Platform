// ============================================================
// Civiora — Unified Job Assignment, Worker Execution & Review Service
// Enforces 3 independent lifecycles:
//   1. Report Status (Incident.reportStatus)
//   2. Job Status (Assignment.jobStatus)
//   3. Completion Review Status (completionSubmission.reviewStatus)
// ============================================================

import { Types } from 'mongoose';
import {
  INCIDENT_STATUSES,
  JOB_STATUS_TRANSITIONS,
  type JobStatus,
} from '@civicpulse/shared';

function formatToIST(dateInput: Date | string): string {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(dt);
}
import { Assignment, type IAssignment } from './assignment.model.js';
import { WorkerAvailability } from './workerAvailability.model.js';
import { WorkSession } from './workSession.model.js';
import { Incident } from '../incidents/incident.model.js';
import { Evidence } from '../incidents/evidence.model.js';
import { User } from '../users/user.model.js';
import { Department } from '../organizations/department.model.js';
import { ResolutionDocument } from '../reports/resolutionDocument.model.js';
import { recordChainedIncidentEvent } from '../incidents/incidentEvent.model.js';
import { recordAuditLog } from '../security/audit.service.js';
import { dispatchRoleNotifications } from '../notifications/notificationDispatcher.service.js';
import { dispatchIncidentLifecycleNotification } from '../notifications/emailNotification.service.js';
import {
  startWorkSession,
  pauseWorkSession,
  resumeWorkSession,
  completeWorkSession,
} from './workSession.service.js';
import { approveResolution, rejectResolution } from './resolution.service.js';
import {
  ForbiddenError,
  NotFoundError,
  StateConflictError,
  UnprocessableError,
} from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';
import { emitToOrg, emitToUser } from '../../socket/socketServer.js';
import { SOCKET_EVENTS } from '@civicpulse/shared';

export interface EligibleWorkerSummary {
  id: string;
  name: string;
  email: string;
  departmentId?: string;
  departmentName?: string;
  skills: string[];
  serviceAreas: string[];
  availabilityStatus: string;
  activeJobs: number;
  maxConcurrentJobs: number;
  distanceKm?: number;
  eligible: boolean;
  ineligibilityReason?: string;
  recommendationScore: number;
  scoreBreakdown?: {
    skill: number;
    availability: number;
    workload: number;
    serviceArea: number;
    distance: number;
  };
}

export interface RankingWeights {
  skill: number;
  availability: number;
  workload: number;
  serviceArea: number;
  distance: number;
}

export const DEFAULT_WORKER_RANKING_WEIGHTS: RankingWeights = {
  skill: 30,
  availability: 25,
  workload: 20,
  serviceArea: 15,
  distance: 10,
};

const ACTIVE_JOB_STATUSES: JobStatus[] = [
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'PAUSED',
  'BLOCKED',
  'COMPLETION_SUBMITTED',
  'REWORK_REQUIRED',
];

export function haversineDistanceKm(
  coordA?: [number, number],
  coordB?: [number, number],
): number | undefined {
  if (!coordA || !coordB || coordA.length !== 2 || coordB.length !== 2) return undefined;
  const [lon1, lat1] = coordA;
  const [lon2, lat2] = coordB;
  if ([lon1, lat1, lon2, lat2].some((v) => !Number.isFinite(v) || (lon1 === 0 && lat1 === 0) || (lon2 === 0 && lat2 === 0))) {
    return undefined;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function validateJobTransition(fromStatus: JobStatus, toStatus: JobStatus): void {
  const allowed = JOB_STATUS_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new StateConflictError(
      `Invalid job status transition from '${fromStatus}' to '${toStatus}'. Allowed: ${allowed.join(', ') || 'none'}`,
      { currentState: fromStatus, attemptedState: toStatus, allowedTransitions: allowed },
    );
  }
}

export function evaluateWorkerEligibility(params: {
  worker: any;
  activeJobs: number;
  departmentId?: string;
  category?: string;
  wardOrCity?: string;
  incidentCoordinates?: [number, number];
  availabilityRecord?: any;
  departmentName?: string;
  weights?: Partial<RankingWeights>;
}): EligibleWorkerSummary {
  const {
    worker,
    activeJobs,
    departmentId,
    category,
    wardOrCity,
    incidentCoordinates,
    availabilityRecord,
    departmentName,
    weights: customWeights,
  } = params;
  const w: RankingWeights = { ...DEFAULT_WORKER_RANKING_WEIGHTS, ...(customWeights || {}) };
  const maxJobs = Number(worker.maxConcurrentJobs || availabilityRecord?.maxConcurrentOrders || 5);
  const availStatus = String(availabilityRecord?.status || worker.availabilityStatus || 'available');
  const isActiveAccount = Boolean(worker.isActive) && !worker.deletedAt && (!worker.accountStatus || worker.accountStatus === 'active');

  const reasons: string[] = [];
  if (!isActiveAccount) reasons.push('Account inactive or suspended');
  if (availStatus === 'off_duty' || availStatus === 'unavailable' || availStatus === 'offline') {
    reasons.push(`Worker availability is '${availStatus}'`);
  }
  if (activeJobs >= maxJobs) {
    reasons.push(`Workload limit reached (${activeJobs}/${maxJobs})`);
  }
  if (departmentId && worker.departmentId && String(worker.departmentId._id || worker.departmentId) !== String(departmentId)) {
    reasons.push('Different department');
  }

  const skills: string[] = Array.isArray(worker.skills) ? worker.skills : [];
  const skillMatched = category
    ? skills.some((s) => s.toLowerCase().includes(category.toLowerCase()) || category.toLowerCase().includes(s.toLowerCase()))
    : false;

  const serviceAreas: string[] = Array.isArray(worker.serviceAreas) ? worker.serviceAreas : [];
  const serviceAreaMatched = wardOrCity
    ? serviceAreas.some((area) => wardOrCity.toLowerCase().includes(area.toLowerCase()) || area.toLowerCase().includes(wardOrCity.toLowerCase()))
    : serviceAreas.length > 0;

  // Reject stale (>24h) or coarse IP-derived coordinates when computing proximity
  const liveUpdatedAt = availabilityRecord?.currentLocation?.updatedAt
    ? new Date(availabilityRecord.currentLocation.updatedAt).getTime()
    : 0;
  const isFreshLiveCoords = liveUpdatedAt > 0 && Date.now() - liveUpdatedAt < 24 * 60 * 60 * 1000;
  const workerCoords = isFreshLiveCoords
    ? availabilityRecord?.currentLocation?.coordinates
    : worker.lastSelectedLocation?.source !== 'ip'
    ? worker.lastSelectedLocation?.coordinates
    : undefined;
  const distanceKm = haversineDistanceKm(incidentCoordinates, workerCoords);

  const skillPts = skillMatched ? w.skill : Math.round(w.skill * 0.35);
  const availPts = availStatus === 'available' ? w.availability : Math.round(w.availability * 0.45);
  const workloadPts = Math.round(w.workload * Math.max(0, 1 - activeJobs / Math.max(1, maxJobs)));
  const areaPts = serviceAreaMatched ? w.serviceArea : Math.round(w.serviceArea * 0.3);
  const distPts =
    distanceKm !== undefined ? Math.round(w.distance * Math.max(0, 1 - Math.min(20, distanceKm) / 20)) : 0;

  let score = skillPts + availPts + workloadPts + areaPts + distPts;
  if (reasons.length > 0) score = 0;

  return {
    id: String(worker._id || worker.id),
    name: worker.profile ? `${worker.profile.firstName} ${worker.profile.lastName}`.trim() : worker.email,
    email: worker.email,
    departmentId: worker.departmentId ? String(worker.departmentId._id || worker.departmentId) : undefined,
    departmentName: departmentName || worker.departmentId?.name || 'Municipal Field Ops',
    skills,
    serviceAreas,
    availabilityStatus: availStatus,
    activeJobs,
    maxConcurrentJobs: maxJobs,
    distanceKm,
    eligible: reasons.length === 0,
    ineligibilityReason: reasons.length > 0 ? reasons.join('; ') : undefined,
    recommendationScore: score,
    scoreBreakdown: reasons.length === 0
      ? {
          skill: skillPts,
          availability: availPts,
          workload: workloadPts,
          serviceArea: areaPts,
          distance: distPts,
        }
      : undefined,
  };
}

// ── Manager Queries & Assignment Lifecycle ──────────────────────

export async function listUnassignedJobs(actor: JwtPayload) {
  const activeAssignments = await Assignment.find({
    ...(actor.role !== 'system_admin' ? { organizationId: new Types.ObjectId(actor.org) } : {}),
    jobStatus: { $in: ACTIVE_JOB_STATUSES },
  })
    .select('incidentId')
    .lean();

  const activeIncidentIds = activeAssignments.map((a) => a.incidentId);

  const query: Record<string, any> = {
    status: { $in: ['reported', 'verified', 'triaged', 'reopened'] },
    ...(activeIncidentIds.length > 0 ? { _id: { $nin: activeIncidentIds } } : {}),
  };
  if (actor.role !== 'system_admin') query.organizationId = new Types.ObjectId(actor.org);
  if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
    query.$or = [
      { departmentId: new Types.ObjectId(actor.departmentId) },
      { departmentId: { $exists: false } },
      { departmentId: null },
    ];
  }

  return Incident.find(query)
    .populate('departmentId', 'name code')
    .populate('reportedBy', 'profile email')
    .sort({ isEmergency: -1, priority: -1, createdAt: 1 })
    .limit(100);
}

export async function listOverdueJobs(actor: JwtPayload) {
  const query: Record<string, any> = {
    jobStatus: { $in: ACTIVE_JOB_STATUSES },
    slaDeadline: { $lt: new Date() },
  };
  if (actor.role !== 'system_admin') query.organizationId = new Types.ObjectId(actor.org);
  if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
    query.departmentId = new Types.ObjectId(actor.departmentId);
  }
  return Assignment.find(query)
    .populate('incidentId', 'incidentNumber title category location priority isEmergency status')
    .populate('assignedTo', 'profile email')
    .populate('departmentId', 'name code')
    .sort({ slaDeadline: 1 })
    .limit(100);
}

export async function listEligibleWorkersForIncident(
  actor: JwtPayload,
  options: { incidentId?: string; departmentId?: string },
): Promise<EligibleWorkerSummary[]> {
  let targetOrgId = actor.org;
  let deptId = options.departmentId || actor.departmentId;
  let category: string | undefined;
  let incidentCoords: [number, number] | undefined;

  if (options.incidentId) {
    const incident = await Incident.findById(options.incidentId).lean();
    if (!incident) throw new NotFoundError('Incident');
    if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
      throw new ForbiddenError('Cannot inspect workers for another tenant incident');
    }
    targetOrgId = String(incident.organizationId);
    deptId = options.departmentId || (incident.departmentId ? String(incident.departmentId) : deptId);
    category = incident.category;
    incidentCoords = incident.location?.coordinates;

    if (!deptId && category) {
      const matchedDept = await Department.findOne({
        organizationId: incident.organizationId,
        categories: category,
        isActive: true,
      })
        .sort({ createdAt: 1 })
        .lean();
      if (matchedDept) deptId = String(matchedDept._id);
    }

    // If caller is a department manager and incident had no assigned department, favor manager's own department
    if (!incident.departmentId && actor.role === 'manager' && actor.departmentId) {
      deptId = actor.departmentId;
    }
  }

  const wardOrCity = options.incidentId
    ? ((await Incident.findById(options.incidentId).select('location').lean())?.location as any)?.ward ||
      ((await Incident.findById(options.incidentId).select('location').lean())?.location as any)?.city ||
      ((await Incident.findById(options.incidentId).select('location').lean())?.location as any)?.address
    : undefined;

  const workerQuery: Record<string, any> = {
    organizationId: new Types.ObjectId(targetOrgId),
    role: 'field_worker',
    deletedAt: { $exists: false },
  };
  if (deptId && Types.ObjectId.isValid(deptId)) {
    workerQuery.$or = [
      { departmentId: new Types.ObjectId(deptId) },
      { departmentId: { $exists: false } },
      { departmentId: null },
    ];
  }

  let workers = await User.find(workerQuery)
    .populate('departmentId', 'name code')
    .select('-security.mfaSecret')
    .lean();

  // If strictly scoped department returned zero workers, expand org-wide so manager can see candidates & reasons
  if (workers.length === 0 && workerQuery.$or) {
    delete workerQuery.$or;
    workers = await User.find(workerQuery)
      .populate('departmentId', 'name code')
      .select('-security.mfaSecret')
      .lean();
  }

  const workerIds = workers.map((w) => w._id);
  const [activeAssignments, availRecords] = await Promise.all([
    Assignment.aggregate([
      {
        $match: {
          assignedTo: { $in: workerIds },
          jobStatus: { $in: ACTIVE_JOB_STATUSES },
        },
      },
      { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
    ]),
    WorkerAvailability.find({ userId: { $in: workerIds } }).lean(),
  ]);

  const countMap = new Map<string, number>();
  for (const row of activeAssignments) countMap.set(String(row._id), row.count);
  const availMap = new Map<string, any>();
  for (const rec of availRecords) availMap.set(String(rec.userId), rec);

  return workers
    .map((w) =>
      evaluateWorkerEligibility({
        worker: w,
        activeJobs: countMap.get(String(w._id)) || 0,
        departmentId: deptId,
        category,
        wardOrCity,
        incidentCoordinates: incidentCoords,
        availabilityRecord: availMap.get(String(w._id)),
      }),
    )
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.recommendationScore - a.recommendationScore);
}

async function assertEligibleAssignee(
  actor: JwtPayload,
  workerId: string,
  organizationId: Types.ObjectId,
  departmentId?: Types.ObjectId,
) {
  const worker = await User.findById(workerId);
  if (!worker || worker.role !== 'field_worker') {
    throw new UnprocessableError('Selected assignee must be an active field worker');
  }
  if (!worker.isActive || worker.deletedAt || (worker.accountStatus && worker.accountStatus !== 'active')) {
    throw new UnprocessableError('Cannot assign inactive or suspended worker');
  }
  if (String(worker.organizationId) !== String(organizationId)) {
    throw new ForbiddenError('Cross-tenant worker assignment is prohibited');
  }
  if (departmentId && worker.departmentId && String(worker.departmentId) !== String(departmentId)) {
    throw new ForbiddenError('Cross-department assignment is prohibited without coordination approval');
  }
  if (
    actor.role === 'manager' &&
    actor.departmentId &&
    worker.departmentId &&
    String(worker.departmentId) !== String(actor.departmentId)
  ) {
    throw new ForbiddenError('Managers may only assign workers within their own department');
  }

  const [activeCount, avail] = await Promise.all([
    Assignment.countDocuments({ assignedTo: worker._id, jobStatus: { $in: ACTIVE_JOB_STATUSES } }),
    WorkerAvailability.findOne({ userId: worker._id }).lean(),
  ]);

  const maxAllowed = Number(worker.maxConcurrentJobs || avail?.maxConcurrentOrders || 5);
  const availStatusStr = String(avail?.status || worker.availabilityStatus || 'available');
  if (['off_duty', 'offline', 'unavailable'].includes(availStatusStr)) {
    throw new UnprocessableError('Selected worker is currently unavailable for dispatch');
  }
  if (activeCount >= maxAllowed) {
    throw new StateConflictError(`Worker has reached concurrent workload limit (${activeCount}/${maxAllowed})`);
  }

  return worker;
}

export async function assignJob(
  actor: JwtPayload,
  targetId: string,
  payload: {
    workerId: string;
    departmentId?: string;
    priority?: 'low' | 'medium' | 'high' | 'critical';
    dueAt?: string;
    reason?: string;
  },
) {
  if (!payload.workerId) throw new UnprocessableError('workerId is required');

  // targetId can be either an existing Assignment (UNASSIGNED/DECLINED) or an Incident ID
  let existingAssignment = await Assignment.findById(targetId);
  const incident = existingAssignment
    ? await Incident.findById(existingAssignment.incidentId)
    : await Incident.findById(targetId);

  if (!incident) throw new NotFoundError('Incident');

  if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant assignment is prohibited');
  }

  let resolvedDeptId =
    payload.departmentId && Types.ObjectId.isValid(payload.departmentId)
      ? new Types.ObjectId(payload.departmentId)
      : incident.departmentId;

  if (!resolvedDeptId && actor.role === 'manager' && actor.departmentId && Types.ObjectId.isValid(actor.departmentId)) {
    resolvedDeptId = new Types.ObjectId(actor.departmentId);
  }

  if (!resolvedDeptId) {
    const deptMatch = await Department.findOne({
      organizationId: incident.organizationId,
      categories: incident.category,
      isActive: true,
    })
      .sort({ createdAt: 1 })
      .lean();
    if (deptMatch) resolvedDeptId = deptMatch._id;
  }

  const worker = await assertEligibleAssignee(
    actor,
    payload.workerId,
    incident.organizationId,
    resolvedDeptId,
  );

  // If no specific Assignment ID was supplied, check for a prior DECLINED/UNASSIGNED/CANCELLED assignment to reuse
  if (!existingAssignment) {
    const activeExisting = await Assignment.findOne({
      incidentId: incident._id,
      jobStatus: { $in: ACTIVE_JOB_STATUSES },
    });
    if (activeExisting) {
      throw new StateConflictError(
        'An active assignment already exists for this report. Use reassign if you want to transfer ownership.',
      );
    }
    const reusable = await Assignment.findOne({
      incidentId: incident._id,
      jobStatus: { $in: ['UNASSIGNED', 'DECLINED', 'CANCELLED'] },
    }).sort({ createdAt: -1 });
    if (reusable) existingAssignment = reusable;
  } else {
    const activeExisting = await Assignment.findOne({
      incidentId: incident._id,
      jobStatus: { $in: ACTIVE_JOB_STATUSES },
    });
    if (activeExisting && String(activeExisting._id) !== String(existingAssignment._id)) {
      throw new StateConflictError(
        'An active assignment already exists for this report. Use reassign if you want to transfer ownership.',
      );
    }
  }

  const now = new Date();
  const dueDate = payload.dueAt
    ? new Date(payload.dueAt)
    : incident.sla?.deadline || new Date(Date.now() + 4 * 60 * 60 * 1000);

  // Atomic conditional guard on Incident when claiming an unassigned report concurrently
  if (!existingAssignment) {
    const claimed = await Incident.findOneAndUpdate(
      {
        _id: incident._id,
        status: { $in: ['reported', 'verified', 'triaged', 'reopened'] },
        $or: [{ assignedTo: { $exists: false } }, { assignedTo: null }],
      },
      {
        $set: {
          assignedTo: worker._id,
          departmentId: resolvedDeptId || worker.departmentId,
          status: INCIDENT_STATUSES.ASSIGNED,
        },
      },
      { new: true },
    );
    if (!claimed) {
      throw new StateConflictError('This report was already assigned concurrently; please refresh.');
    }
  }

  if (existingAssignment) {
    const updated = await Assignment.findOneAndUpdate(
      {
        _id: existingAssignment._id,
        $or: [
          { assignmentVersion: existingAssignment.assignmentVersion ?? 1 },
          { assignmentVersion: { $exists: false } },
        ],
      },
      {
        $set: {
          assignedTo: worker._id,
          assignedBy: new Types.ObjectId(actor.sub),
          departmentId: resolvedDeptId || worker.departmentId,
          status: 'assigned',
          jobStatus: 'ASSIGNED',
          priority: payload.priority || existingAssignment.priority || incident.priority,
          slaDeadline: dueDate,
          notes: payload.reason || existingAssignment.notes || 'Assigned by manager',
        },
        $inc: { assignmentVersion: 1 },
        $push: {
          timeline: {
            status: 'assigned',
            timestamp: now,
            performedBy: new Types.ObjectId(actor.sub),
            notes: payload.reason || 'Assigned to field worker',
          },
          assignmentHistory: {
            previousWorkerId: existingAssignment.assignedTo,
            newWorkerId: worker._id,
            assignedBy: new Types.ObjectId(actor.sub),
            action: 'assigned',
            reason: payload.reason,
            timestamp: now,
          },
        },
      },
      { new: true },
    );
    if (!updated) throw new StateConflictError('Concurrent assignment conflict detected; please refresh and retry.');
    existingAssignment = updated;
  } else {
    existingAssignment = await Assignment.create({
      organizationId: incident.organizationId,
      incidentId: incident._id,
      assignedTo: worker._id,
      assignedBy: new Types.ObjectId(actor.sub),
      departmentId: resolvedDeptId || worker.departmentId,
      status: 'assigned',
      jobStatus: 'ASSIGNED',
      assignmentVersion: 1,
      priority: payload.priority || incident.priority || 'medium',
      notes: payload.reason || 'Assigned by department manager',
      slaDeadline: dueDate,
      timeline: [
        {
          status: 'assigned',
          timestamp: now,
          performedBy: new Types.ObjectId(actor.sub),
          notes: payload.reason || 'Assigned by department manager',
        },
      ],
      assignmentHistory: [
        {
          newWorkerId: worker._id,
          assignedBy: new Types.ObjectId(actor.sub),
          action: 'assigned',
          reason: payload.reason,
          timestamp: now,
        },
      ],
    });
  }

  const prevIncidentStatus = incident.status;
  incident.assignedTo = worker._id;
  if (resolvedDeptId) incident.departmentId = resolvedDeptId;
  if (payload.priority) incident.priority = payload.priority;
  if (['reported', 'verified', 'triaged', 'reopened'].includes(incident.status)) {
    incident.status = INCIDENT_STATUSES.ASSIGNED;
  }
  incident.timeline.push({
    action: 'JOB_ASSIGNED',
    performedBy: new Types.ObjectId(actor.sub),
    timestamp: now,
    details: { assignmentId: existingAssignment._id, workerId: worker._id, reason: payload.reason },
  });
  await incident.save();

  await WorkerAvailability.findOneAndUpdate(
    { userId: worker._id, organizationId: incident.organizationId },
    { $inc: { activeWorkOrderCount: 1 }, $set: { status: 'busy' } },
    { upsert: true },
  );

  await Promise.allSettled([
    recordChainedIncidentEvent({
      incidentId: incident._id,
      organizationId: incident.organizationId,
      actorId: new Types.ObjectId(actor.sub),
      action: 'ASSIGNED',
      eventType: 'ASSIGNED',
      fromStatus: prevIncidentStatus,
      toStatus: incident.status,
      notes: `Assigned to ${worker.profile?.firstName ? `${worker.profile.firstName} ${worker.profile.lastName || ''}`.trim() : worker.email}`,
      reason: payload.reason,
    }),
    recordAuditLog({
      organizationId: incident.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'JOB_ASSIGNED',
      resource: 'assignment',
      resourceId: existingAssignment._id.toString(),
      after: { incidentId: incident._id, workerId: worker._id, priority: existingAssignment.priority, dueAt: dueDate },
      reason: payload.reason,
    }),
    dispatchRoleNotifications({
      organizationId: incident.organizationId,
      recipientIds: [worker._id],
      type: 'INCIDENT_ASSIGNED',
      title: `New Job Assigned: #${incident.incidentNumber}`,
      body: `${incident.title} (${incident.priority.toUpperCase()}) requires field action.`,
      priority: incident.priority,
      relatedIncidentId: incident._id,
      actionUrl: '/dashboard',
    }),
    dispatchIncidentLifecycleNotification({
      incident,
      job: existingAssignment,
      eventType: 'INCIDENT_ASSIGNED',
      notes: payload.reason,
      actorName: actor.email,
      cycleKey: `assign_v${existingAssignment.assignmentVersion || 1}`,
    }),
  ]);

  emitToUser(worker._id.toString(), SOCKET_EVENTS.INCIDENT_ASSIGNED, existingAssignment.toJSON());
  emitToOrg(incident.organizationId.toString(), SOCKET_EVENTS.INCIDENT_UPDATED, incident.toJSON());

  return existingAssignment;
}

export async function reassignJob(
  actor: JwtPayload,
  jobId: string,
  payload: {
    workerId: string;
    reason: string;
    priority?: 'low' | 'medium' | 'high' | 'critical';
    dueAt?: string;
  },
) {
  if (!payload.workerId || !payload.reason?.trim()) {
    throw new UnprocessableError('workerId and reassignment reason are required');
  }

  const job = await Assignment.findById(jobId);
  if (!job) throw new NotFoundError('Job Assignment', jobId);

  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cannot reassign job across tenants');
  }
  if (['APPROVED', 'CANCELLED'].includes(job.jobStatus)) {
    throw new StateConflictError(`Cannot reassign a job in '${job.jobStatus}' status`);
  }

  const previousWorkerId = job.assignedTo;
  const newWorker = await assertEligibleAssignee(actor, payload.workerId, job.organizationId, job.departmentId);
  const now = new Date();

  const updated = await Assignment.findOneAndUpdate(
    {
      _id: job._id,
      $or: [
        { assignmentVersion: job.assignmentVersion ?? 1 },
        { assignmentVersion: { $exists: false } },
      ],
    },
    {
      $set: {
        assignedTo: newWorker._id,
        assignedBy: new Types.ObjectId(actor.sub),
        status: 'assigned',
        jobStatus: 'ASSIGNED',
        priority: payload.priority || job.priority,
        slaDeadline: payload.dueAt ? new Date(payload.dueAt) : job.slaDeadline,
        notes: payload.reason,
      },
      $inc: { assignmentVersion: 1 },
      $push: {
        assignmentHistory: {
          previousWorkerId,
          newWorkerId: newWorker._id,
          assignedBy: new Types.ObjectId(actor.sub),
          action: 'reassigned',
          reason: payload.reason,
          timestamp: now,
        },
        timeline: {
          status: 'reassigned',
          timestamp: now,
          performedBy: new Types.ObjectId(actor.sub),
          notes: `Reassigned: ${payload.reason}`,
        },
      },
    },
    { new: true },
  );

  if (!updated) throw new StateConflictError('Concurrent reassignment conflict; please retry.');

  // Abandon any stale active/paused WorkSessions of previous worker so new worker starts clean
  if (previousWorkerId && String(previousWorkerId) !== String(newWorker._id)) {
    await WorkSession.updateMany(
      {
        incidentId: job.incidentId,
        workerId: previousWorkerId,
        sessionStatus: { $in: ['active', 'paused'] },
      },
      { $set: { sessionStatus: 'abandoned', completedAt: now } },
    ).catch(() => undefined);
  }

  const incidentDocForEmail = await Incident.findByIdAndUpdate(
    job.incidentId,
    {
      $set: { assignedTo: newWorker._id, status: INCIDENT_STATUSES.ASSIGNED },
      $push: {
        timeline: {
          action: 'JOB_REASSIGNED',
          performedBy: new Types.ObjectId(actor.sub),
          timestamp: now,
          details: { previousWorkerId, newWorkerId: newWorker._id, reason: payload.reason },
        },
      },
    },
    { new: true },
  );

  if (previousWorkerId && String(previousWorkerId) !== String(newWorker._id)) {
    await WorkerAvailability.updateOne(
      { userId: previousWorkerId, organizationId: job.organizationId, activeWorkOrderCount: { $gt: 0 } },
      { $inc: { activeWorkOrderCount: -1 } },
    ).catch(() => undefined);
    await WorkerAvailability.findOneAndUpdate(
      { userId: newWorker._id, organizationId: job.organizationId },
      { $inc: { activeWorkOrderCount: 1 }, $set: { status: 'busy' } },
      { upsert: true },
    );
  }

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'JOB_REASSIGNED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      before: { assignedTo: previousWorkerId },
      after: { assignedTo: newWorker._id },
      reason: payload.reason,
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: [newWorker._id],
      type: 'INCIDENT_ASSIGNED',
      title: 'Job Reassigned To You',
      body: `Work order updated and assigned to you: ${payload.reason}`,
      priority: updated.priority,
      relatedIncidentId: job.incidentId,
    }),
    dispatchIncidentLifecycleNotification({
      incident: incidentDocForEmail,
      job: updated,
      eventType: 'INCIDENT_ASSIGNED',
      notes: payload.reason,
      actorName: actor.email,
      cycleKey: `reassign_v${updated.assignmentVersion}`,
    }),
  ]);

  return updated;
}

export async function getJobAssignmentHistory(actor: JwtPayload, jobId: string) {
  const job = await Assignment.findById(jobId)
    .populate('assignmentHistory.previousWorkerId', 'profile email')
    .populate('assignmentHistory.newWorkerId', 'profile email')
    .populate('assignmentHistory.assignedBy', 'profile email role');
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Access denied');
  }
  return {
    jobId: job._id,
    incidentId: job.incidentId,
    currentStatus: job.jobStatus,
    assignmentHistory: job.assignmentHistory,
    timeline: job.timeline,
  };
}

// ── Worker Field Execution Lifecycle ────────────────────────────

async function getOwnedJobOrThrow(worker: JwtPayload, jobId: string): Promise<IAssignment> {
  const job = await Assignment.findById(jobId);
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (worker.role !== 'system_admin' && String(job.organizationId) !== String(worker.org)) {
    throw new ForbiddenError('Cross-tenant access denied');
  }
  if (String(job.assignedTo) !== String(worker.sub)) {
    throw new ForbiddenError('You can only execute jobs assigned directly to you');
  }
  return job;
}

export async function listWorkerJobs(worker: JwtPayload, jobStatus?: string) {
  const query: Record<string, any> = {
    assignedTo: new Types.ObjectId(worker.sub),
    organizationId: new Types.ObjectId(worker.org),
  };
  if (jobStatus) query.jobStatus = jobStatus;

  const jobs = await Assignment.find(query)
    .populate('incidentId', 'incidentNumber title category description status priority isEmergency location sla evidence departmentId createdAt')
    .populate('departmentId', 'name code contactEmail contactPhone')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  return jobs.map((j: any) => ({
    ...j,
    id: String(j._id),
    dueAtIST: j.slaDeadline ? formatToIST(j.slaDeadline) : undefined,
    assignedAtIST: j.createdAt ? formatToIST(j.createdAt) : undefined,
  }));
}

export async function acceptWorkerJob(worker: JwtPayload, jobId: string) {
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'ACCEPTED');

  const now = new Date();
  job.jobStatus = 'ACCEPTED';
  job.status = 'accepted';
  job.timeline.push({ status: 'accepted', timestamp: now, performedBy: new Types.ObjectId(worker.sub), notes: 'Accepted by worker' });
  job.assignmentHistory.push({
    newWorkerId: new Types.ObjectId(worker.sub),
    assignedBy: new Types.ObjectId(worker.sub),
    action: 'accepted',
    timestamp: now,
  });
  await job.save();

  const incDoc = await Incident.findByIdAndUpdate(job.incidentId, { $set: { status: INCIDENT_STATUSES.ACCEPTED } }, { new: true });
  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'JOB_ACCEPTED',
      resource: 'assignment',
      resourceId: job._id.toString(),
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: [job.assignedBy],
      type: 'JOB_ACCEPTED',
      title: 'Worker Accepted Job',
      body: `Assigned field worker accepted work order ${job._id}.`,
      relatedIncidentId: job.incidentId,
    }),
    dispatchIncidentLifecycleNotification({
      incident: incDoc,
      job,
      eventType: 'JOB_ACCEPTED',
      actorName: worker.email,
      cycleKey: `accept_v${job.assignmentVersion || 1}`,
    }),
  ]);

  return job;
}

export async function declineWorkerJob(worker: JwtPayload, jobId: string, reason: string) {
  if (!reason || reason.trim().length < 3) {
    throw new UnprocessableError('A decline reason (at least 3 characters) is required');
  }
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'DECLINED');

  const now = new Date();
  job.jobStatus = 'DECLINED';
  job.status = 'rejected';
  job.declineReason = reason.trim();
  job.timeline.push({ status: 'declined', timestamp: now, performedBy: new Types.ObjectId(worker.sub), notes: reason.trim() });
  job.assignmentHistory.push({
    previousWorkerId: new Types.ObjectId(worker.sub),
    assignedBy: new Types.ObjectId(worker.sub),
    action: 'declined',
    reason: reason.trim(),
    timestamp: now,
  });
  await job.save();

  const incDocFromUpdate = await Incident.findByIdAndUpdate(
    job.incidentId,
    {
      $set: { status: INCIDENT_STATUSES.TRIAGED, reportStatus: 'VERIFIED' },
      $unset: { assignedTo: 1 },
      $push: {
        timeline: {
          action: 'JOB_DECLINED_RETURNED_TO_QUEUE',
          performedBy: new Types.ObjectId(worker.sub),
          timestamp: now,
          details: { reason: reason.trim(), assignmentId: job._id },
        },
      },
    },
  );
  const incDocDecline = incDocFromUpdate || { _id: job.incidentId, organizationId: job.organizationId };

  await WorkerAvailability.updateOne(
    { userId: new Types.ObjectId(worker.sub), organizationId: job.organizationId, activeWorkOrderCount: { $gt: 0 } },
    { $inc: { activeWorkOrderCount: -1 }, $set: { status: 'available' } },
  ).catch(() => undefined);

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'JOB_DECLINED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      reason: reason.trim(),
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: [job.assignedBy],
      type: 'JOB_DECLINED',
      title: 'Job Declined — Returned to Queue',
      body: `Worker declined assignment: ${reason.trim()}. Reassignment required.`,
      priority: 'high',
      relatedIncidentId: job.incidentId,
    }),
    dispatchIncidentLifecycleNotification({
      incident: incDocDecline,
      job,
      eventType: 'JOB_DECLINED',
      notes: reason.trim(),
      actorName: worker.email,
      cycleKey: `decline_v${job.assignmentVersion || 1}_${Date.now()}`,
    }),
  ]);

  return job;
}

export async function startWorkerJob(worker: JwtPayload, jobId: string, notes?: string) {
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'IN_PROGRESS');

  // If resuming from REWORK_REQUIRED and paused session exists, resume it cleanly; otherwise start fresh session
  const existingPaused = await WorkSession.findOne({
    incidentId: job.incidentId,
    workerId: new Types.ObjectId(worker.sub),
    sessionStatus: 'paused',
  }).sort({ createdAt: -1 });

  const session = existingPaused
    ? await resumeWorkSession(existingPaused._id.toString(), worker.sub)
    : await startWorkSession(job.incidentId.toString(), worker.sub, worker.org, notes);

  job.jobStatus = 'IN_PROGRESS';
  job.status = 'in_progress';
  job.timeline.push({ status: 'in_progress', timestamp: new Date(), performedBy: new Types.ObjectId(worker.sub), notes: notes || 'Work started' });
  await job.save();

  await recordAuditLog({
    organizationId: job.organizationId,
    userId: worker.sub,
    actorRole: worker.role,
    action: 'WORK_STARTED',
    resource: 'work_session',
    resourceId: session._id.toString(),
  });

  return { job, session };
}

export async function pauseWorkerJob(worker: JwtPayload, jobId: string, reason: string) {
  if (!reason?.trim()) throw new UnprocessableError('Pause reason is required');
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'PAUSED');

  const activeSession = await WorkSession.findOne({
    incidentId: job.incidentId,
    workerId: new Types.ObjectId(worker.sub),
    sessionStatus: 'active',
  }).sort({ createdAt: -1 });

  const session = activeSession ? await pauseWorkSession(activeSession._id.toString(), worker.sub, reason.trim()) : null;

  job.jobStatus = 'PAUSED';
  job.timeline.push({ status: 'paused', timestamp: new Date(), performedBy: new Types.ObjectId(worker.sub), notes: reason.trim() });
  await job.save();

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'WORK_PAUSED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      reason: reason.trim(),
    }),
    Incident.findById(job.incidentId).then((incDoc) =>
      dispatchIncidentLifecycleNotification({
        incident: incDoc,
        job,
        eventType: 'WORK_PAUSED',
        notes: reason.trim(),
        actorName: worker.email,
      }),
    ),
  ]);

  return { job, session };
}

export async function resumeWorkerJob(worker: JwtPayload, jobId: string) {
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'IN_PROGRESS');

  const pausedSession = await WorkSession.findOne({
    incidentId: job.incidentId,
    workerId: new Types.ObjectId(worker.sub),
    sessionStatus: 'paused',
  }).sort({ createdAt: -1 });

  const session = pausedSession ? await resumeWorkSession(pausedSession._id.toString(), worker.sub) : null;

  job.jobStatus = 'IN_PROGRESS';
  job.status = 'in_progress';
  job.timeline.push({ status: 'in_progress', timestamp: new Date(), performedBy: new Types.ObjectId(worker.sub), notes: 'Work resumed' });
  await job.save();

  await recordAuditLog({
    organizationId: job.organizationId,
    userId: worker.sub,
    actorRole: worker.role,
    action: 'WORK_RESUMED',
    resource: 'assignment',
    resourceId: job._id.toString(),
  });

  return { job, session };
}

export async function blockWorkerJob(
  worker: JwtPayload,
  jobId: string,
  reasonOrPayload: string | { reason: string; category?: string; requiredAssistance?: string; imageUrl?: string },
) {
  const payload =
    typeof reasonOrPayload === 'string'
      ? { reason: reasonOrPayload, category: 'operational_obstacle' }
      : reasonOrPayload;
  const reason = payload?.reason;
  if (!reason || reason.trim().length < 5) {
    throw new UnprocessableError('A detailed blocker explanation is required');
  }
  const job = await getOwnedJobOrThrow(worker, jobId);
  validateJobTransition(job.jobStatus, 'BLOCKED');

  const now = new Date();
  const activeSession = await WorkSession.findOne({
    incidentId: job.incidentId,
    workerId: new Types.ObjectId(worker.sub),
    sessionStatus: 'active',
  }).sort({ createdAt: -1 });
  if (activeSession) {
    await pauseWorkSession(activeSession._id.toString(), worker.sub, `Blocked: ${reason.trim()}`);
  }

  job.jobStatus = 'BLOCKED';
  job.blockedReason = reason.trim();
  if (!Array.isArray(job.blockers)) job.blockers = [];
  job.blockers.push({
    category: payload.category || 'operational_obstacle',
    description: reason.trim(),
    requiredAssistance: payload.requiredAssistance,
    imageUrl: payload.imageUrl,
    reportedBy: new Types.ObjectId(worker.sub),
    reportedAt: now,
    resolved: false,
  });
  job.timeline.push({ status: 'blocked', timestamp: now, performedBy: new Types.ObjectId(worker.sub), notes: `BLOCKED: ${reason.trim()}` });
  await job.save();

  const incDoc = await Incident.findById(job.incidentId);
  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'JOB_BLOCKED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      reason: reason.trim(),
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: [job.assignedBy],
      type: 'JOB_BLOCKED',
      title: 'Field Job Marked Blocked',
      body: `Field worker reported blocker: ${reason.trim()}`,
      priority: 'high',
      relatedIncidentId: job.incidentId,
    }),
    dispatchIncidentLifecycleNotification({
      incident: incDoc,
      job,
      eventType: 'JOB_BLOCKED',
      notes: `${payload.category || 'Blocker'}: ${reason.trim()}${payload.requiredAssistance ? ` (Needs: ${payload.requiredAssistance})` : ''}`,
      actorName: worker.email,
    }),
  ]);

  return job;
}

export async function addWorkerProgress(
  worker: JwtPayload,
  jobId: string,
  payload: {
    notes: string;
    workPerformed?: string;
    materialsUsed?: string[];
    equipmentUsed?: string[];
    obstacles?: string;
    assistanceRequested?: boolean;
    percentComplete?: number;
    evidenceUrls?: string[];
  },
) {
  if (!payload.notes?.trim()) throw new UnprocessableError('Progress note is required');
  const job = await getOwnedJobOrThrow(worker, jobId);
  if (!['ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'REWORK_REQUIRED'].includes(job.jobStatus)) {
    throw new StateConflictError(`Cannot add progress updates when job status is '${job.jobStatus}'`);
  }
  const now = new Date();
  const clampedPct =
    typeof payload.percentComplete === 'number' && Number.isFinite(payload.percentComplete)
      ? Math.max(0, Math.min(100, Math.round(payload.percentComplete)))
      : undefined;

  job.progressUpdates.push({
    notes: payload.notes.trim(),
    workPerformed: payload.workPerformed?.trim(),
    materialsUsed: Array.isArray(payload.materialsUsed) ? payload.materialsUsed : undefined,
    equipmentUsed: Array.isArray(payload.equipmentUsed) ? payload.equipmentUsed : undefined,
    obstacles: payload.obstacles?.trim(),
    assistanceRequested: Boolean(payload.assistanceRequested),
    percentComplete: clampedPct,
    evidenceUrls: Array.isArray(payload.evidenceUrls) ? payload.evidenceUrls : [],
    performedBy: new Types.ObjectId(worker.sub),
    timestamp: now,
  });
  job.timeline.push({
    status: job.status,
    timestamp: now,
    performedBy: new Types.ObjectId(worker.sub),
    notes: `Progress update${clampedPct !== undefined ? ` (${clampedPct}%)` : ''}: ${payload.notes.trim()}`,
  });
  await job.save();

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'JOB_PROGRESS_UPDATED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      after: { percentComplete: clampedPct, notes: payload.notes.trim() },
    }),
    Incident.findById(job.incidentId).then((incDoc) =>
      dispatchIncidentLifecycleNotification({
        incident: incDoc,
        job,
        eventType: 'PROGRESS_SIGNIFICANT',
        notes: payload.notes.trim(),
        progressPercent: clampedPct,
        actorName: worker.email,
      }),
    ),
  ]);

  return job;
}

export async function submitWorkerCompletion(
  worker: JwtPayload,
  jobId: string,
  payload: {
    workSummary: string;
    workPerformed?: string;
    materialsUsed?: string[];
    equipmentUsed?: string[];
    beforePhotos?: string[];
    afterPhotos?: string[];
    evidenceIds?: string[];
    remarks?: string;
  },
) {
  if (!payload.workSummary || payload.workSummary.trim().length < 5) {
    throw new UnprocessableError('A detailed workSummary is required to submit completion');
  }

  const job = await getOwnedJobOrThrow(worker, jobId);
  if (job.jobStatus === 'BLOCKED') {
    throw new StateConflictError('Cannot submit completion while the job is BLOCKED. Resolve the blocker by resuming work first.');
  }
  validateJobTransition(job.jobStatus, 'COMPLETION_SUBMITTED');

  let session: { _id: Types.ObjectId } | null = await WorkSession.findOne({
    incidentId: job.incidentId,
    workerId: new Types.ObjectId(worker.sub),
    sessionStatus: { $in: ['active', 'paused'] },
  }).sort({ createdAt: -1 });

  if (!session) {
    // Recover legacy/seeded IN_PROGRESS job without a session if job is already IN_PROGRESS
    if (job.jobStatus === 'IN_PROGRESS') {
      session = await startWorkSession(
        job.incidentId.toString(),
        worker.sub,
        worker.org,
        'Auto-initialized work session for active field job',
      );
    } else {
      throw new StateConflictError('Start the job work session before submitting completion');
    }
  }
  const activeSessionId = session!._id.toString();

  const now = new Date();
  const validEvidenceIds = (payload.evidenceIds || [])
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));

  // Preserve previously submitted rework evidence if worker submits follow-up completion
  const prevEvIds = job.completionSubmission?.evidenceIds || [];
  const mergedEvidenceIds = Array.from(
    new Map([...prevEvIds, ...validEvidenceIds].map((id) => [String(id), id])).values(),
  );

  const linkedEvDocs =
    mergedEvidenceIds.length > 0
      ? await Evidence.find({ _id: { $in: mergedEvidenceIds }, incidentId: job.incidentId }).lean()
      : [];

  const resolvedBeforeUrls = Array.from(
    new Set([
      ...(job.completionSubmission?.beforePhotos || []),
      ...(payload.beforePhotos || []),
      ...linkedEvDocs.filter((e) => e.phase === 'before' && e.storageUrl).map((e) => e.storageUrl!),
    ]),
  );
  const resolvedAfterUrls = Array.from(
    new Set([
      ...(job.completionSubmission?.afterPhotos || []),
      ...(payload.afterPhotos || []),
      ...linkedEvDocs
        .filter((e) => (e.phase === 'after' || e.phase === 'during') && e.storageUrl)
        .map((e) => e.storageUrl!),
    ]),
  );

  const evidenceEntries = [
    ...resolvedBeforeUrls.map((url) => ({ url, type: 'before' as const, caption: 'Before repair', uploadedAt: now })),
    ...resolvedAfterUrls.map((url) => ({ url, type: 'after' as const, caption: 'After repair', uploadedAt: now })),
  ];

  const { workSession } = await completeWorkSession(activeSessionId, worker.sub, {
    completionSummary: payload.workSummary.trim(),
    inspectionNotes: payload.remarks,
    materialsUsed: Array.isArray(payload.materialsUsed) ? payload.materialsUsed.join(', ') : payload.materialsUsed,
    evidence: evidenceEntries,
  });
  job.jobStatus = 'COMPLETION_SUBMITTED';
  job.status = 'verification';
  job.completedAt = now;
  for (const evId of mergedEvidenceIds) {
    if (!job.resolutionEvidence.some((x) => String(x) === String(evId))) {
      job.resolutionEvidence.push(evId);
    }
  }
  job.completionSubmission = {
    workSummary: payload.workSummary.trim(),
    workPerformed: payload.workPerformed || payload.workSummary.trim(),
    materialsUsed: Array.isArray(payload.materialsUsed) ? payload.materialsUsed : [],
    equipmentUsed: Array.isArray(payload.equipmentUsed) ? payload.equipmentUsed : [],
    beforePhotos: resolvedBeforeUrls,
    afterPhotos: resolvedAfterUrls,
    evidenceIds: mergedEvidenceIds,
    remarks: payload.remarks,
    submittedAt: now,
    submittedBy: new Types.ObjectId(worker.sub),
    reviewStatus: 'PENDING',
  };
  job.timeline.push({
    status: 'verification',
    timestamp: now,
    performedBy: new Types.ObjectId(worker.sub),
    notes: `Completion submitted: ${payload.workSummary.trim()}`,
  });
  await job.save();

  const incDoc = await Incident.findById(job.incidentId);

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: worker.sub,
      actorRole: worker.role,
      action: 'WORK_COMPLETION_SUBMITTED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      after: { jobStatus: 'COMPLETION_SUBMITTED', activeWorkSeconds: workSession.activeWorkSeconds },
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: job.assignedBy ? [job.assignedBy] : [],
      type: 'COMPLETION_SUBMITTED',
      title: `Completion Ready for Review${incDoc?.incidentNumber ? `: #${incDoc.incidentNumber}` : ''}`,
      body: `Field worker submitted completion evidence: ${payload.workSummary.trim()}`,
      priority: job.priority,
      relatedIncidentId: job.incidentId,
      actionUrl: '/dashboard',
    }),
    dispatchIncidentLifecycleNotification({
      incident: incDoc,
      job,
      eventType: 'WORK_COMPLETED',
      notes: payload.workSummary.trim(),
      actorName: worker.email,
      cycleKey: `sub_${job.reworkCount || 0}`,
    }),
  ]);

  return { job, workSession };
}

export async function getWorkerJobHistory(actor: JwtPayload, jobId: string): Promise<any> {
  const job = await Assignment.findById(jobId).lean();
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Access denied');
  }
  if (actor.role === 'field_worker' && String(job.assignedTo) !== String(actor.sub)) {
    throw new ForbiddenError('Access denied');
  }

  const sessions = await WorkSession.find({ incidentId: job.incidentId }).sort({ createdAt: -1 }).lean();
  return {
    jobId: job._id,
    jobStatus: job.jobStatus,
    assignmentHistory: job.assignmentHistory,
    progressUpdates: job.progressUpdates,
    sessions: sessions.map((s) => ({
      ...s,
      startedAtIST: formatToIST(s.startedAt),
      completedAtIST: s.completedAt ? formatToIST(s.completedAt) : undefined,
      pausedAtIST: s.pausedAt ? formatToIST(s.pausedAt) : undefined,
    })),
  };
}

// ── Manager Completion Reviews ──────────────────────────────────

export async function listCompletionReviews(actor: JwtPayload) {
  const filter: Record<string, any> = {
    jobStatus: { $in: ['COMPLETION_SUBMITTED', 'REWORK_REQUIRED'] },
  };
  if (actor.role !== 'system_admin') filter.organizationId = new Types.ObjectId(actor.org);
  if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
    filter.departmentId = new Types.ObjectId(actor.departmentId);
  }

  return Assignment.find(filter)
    .populate('incidentId', 'incidentNumber title category location priority status')
    .populate('assignedTo', 'profile email')
    .populate('departmentId', 'name code')
    .sort({ updatedAt: -1 })
    .limit(100);
}

export async function getJobCompletionDetail(actor: JwtPayload, jobId: string) {
  const job = await Assignment.findById(jobId)
    .populate('incidentId')
    .populate('assignedTo', 'profile email')
    .populate('departmentId', 'name code')
    .populate('completionSubmission.evidenceIds', 'storageUrl phase mimeType uploadedAt sha256Hash')
    .populate('resolutionEvidence', 'storageUrl phase mimeType uploadedAt sha256Hash');
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Access denied');
  }
  const session = await WorkSession.findOne({ incidentId: job.incidentId }).sort({ createdAt: -1 }).lean();
  const docs = await ResolutionDocument.find({ incidentId: job.incidentId }).sort({ version: -1 }).lean();
  return { job, session, resolutionDocuments: docs };
}

export async function approveJobCompletion(actor: JwtPayload, jobId: string, reviewRemarks?: string) {
  const job = await Assignment.findById(jobId);
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant approval prohibited');
  }
  if (
    String(job.assignedTo) === String(actor.sub) ||
    (job.completionSubmission?.submittedBy && String(job.completionSubmission.submittedBy) === String(actor.sub))
  ) {
    throw new ForbiddenError('Separation of duties: cannot approve your own work');
  }
  if (job.jobStatus !== 'COMPLETION_SUBMITTED') {
    throw new StateConflictError(`Job must be in 'COMPLETION_SUBMITTED' status before approval (currently '${job.jobStatus}')`);
  }

  // Atomic optimistic lock so repeated concurrent approval calls cannot double-approve
  const claimedReview = await Assignment.findOneAndUpdate(
    {
      _id: job._id,
      jobStatus: 'COMPLETION_SUBMITTED',
      $or: [
        { assignmentVersion: job.assignmentVersion ?? 1 },
        { assignmentVersion: { $exists: false } },
      ],
    },
    { $inc: { assignmentVersion: 1 } },
    { new: true },
  );
  if (!claimedReview) {
    throw new StateConflictError('Completion review was already processed concurrently; refresh queue.');
  }

  let result;
  try {
    result = await approveResolution({
      incidentIdStr: job.incidentId.toString(),
      verifierIdStr: actor.sub,
      verifierRole: actor.role,
      reviewNotes: reviewRemarks,
      assignmentIdStr: job._id.toString(),
    });
  } catch (err) {
    // Roll back optimistic version increment if downstream resolution failed before commit
    await Assignment.updateOne({ _id: job._id }, { $inc: { assignmentVersion: -1 } }).catch(() => undefined);
    throw err;
  }

  await recordAuditLog({
    organizationId: job.organizationId,
    userId: actor.sub,
    actorRole: actor.role,
    action: 'COMPLETION_APPROVED',
    resource: 'assignment',
    resourceId: job._id.toString(),
    before: { jobStatus: 'COMPLETION_SUBMITTED' },
    after: { jobStatus: 'APPROVED', reportStatus: 'RESOLVED' },
    reason: reviewRemarks,
  });

  return result;
}

export async function requestJobRework(
  actor: JwtPayload,
  jobId: string,
  instructions: string,
  correctiveActions?: string,
) {
  if (!instructions || instructions.trim().length < 5) {
    throw new UnprocessableError('Rework instructions (at least 5 characters) are required');
  }
  const job = await Assignment.findById(jobId);
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant rework review prohibited');
  }
  if (String(job.assignedTo) === String(actor.sub)) {
    throw new ForbiddenError('Separation of duties violation');
  }
  if (job.jobStatus !== 'COMPLETION_SUBMITTED') {
    throw new StateConflictError(`Can only request rework when job status is 'COMPLETION_SUBMITTED' (currently '${job.jobStatus}')`);
  }

  const incident = await rejectResolution({
    incidentIdStr: job.incidentId.toString(),
    verifierIdStr: actor.sub,
    reason: instructions.trim(),
    assignmentIdStr: job._id.toString(),
  });

  const refreshedJob = await Assignment.findById(job._id);

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'REWORK_REQUESTED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      before: { jobStatus: 'COMPLETION_SUBMITTED' },
      after: { jobStatus: 'REWORK_REQUIRED' },
      reason: instructions.trim(),
    }),
    dispatchIncidentLifecycleNotification({
      incident,
      job: refreshedJob || job,
      eventType: 'REWORK_REQUIRED',
      notes: instructions.trim(),
      correctiveActions: correctiveActions || instructions.trim(),
      actorName: actor.email,
      cycleKey: `rework_${(refreshedJob?.reworkCount || 1)}`,
    }),
  ]);

  return { incident, job: refreshedJob };
}

export async function cancelJob(actor: JwtPayload, jobId: string, reason: string) {
  if (!reason || reason.trim().length < 3) {
    throw new UnprocessableError('Cancellation reason (at least 3 characters) is required');
  }
  const job = await Assignment.findById(jobId);
  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant job cancellation prohibited');
  }
  validateJobTransition(job.jobStatus, 'CANCELLED');

  const prevStatus = job.jobStatus;
  const now = new Date();
  job.jobStatus = 'CANCELLED';
  job.status = 'rejected';
  job.notes = reason.trim();
  job.assignmentHistory.push({
    previousWorkerId: job.assignedTo,
    assignedBy: new Types.ObjectId(actor.sub),
    action: 'cancelled',
    reason: reason.trim(),
    timestamp: now,
  });
  job.timeline.push({
    status: 'cancelled',
    timestamp: now,
    performedBy: new Types.ObjectId(actor.sub),
    notes: `Cancelled: ${reason.trim()}`,
  });
  await job.save();

  await Incident.findByIdAndUpdate(job.incidentId, {
    $set: { status: INCIDENT_STATUSES.TRIAGED, reportStatus: 'VERIFIED' },
    $unset: { assignedTo: 1 },
    $push: {
      timeline: {
        action: 'JOB_CANCELLED',
        performedBy: new Types.ObjectId(actor.sub),
        timestamp: now,
        details: { assignmentId: job._id, reason: reason.trim() },
      },
    },
  });

  if (job.assignedTo) {
    await WorkerAvailability.updateOne(
      { userId: job.assignedTo, organizationId: job.organizationId, activeWorkOrderCount: { $gt: 0 } },
      { $inc: { activeWorkOrderCount: -1 }, $set: { status: 'available' } },
    ).catch(() => undefined);
  }

  await Promise.allSettled([
    recordAuditLog({
      organizationId: job.organizationId,
      userId: actor.sub,
      actorRole: actor.role,
      action: 'JOB_CANCELLED',
      resource: 'assignment',
      resourceId: job._id.toString(),
      before: { jobStatus: prevStatus },
      after: { jobStatus: 'CANCELLED' },
      reason: reason.trim(),
    }),
    dispatchRoleNotifications({
      organizationId: job.organizationId,
      recipientIds: job.assignedTo ? [job.assignedTo] : [],
      type: 'JOB_CANCELLED',
      title: 'Work Order Cancelled',
      body: `Assignment was cancelled by management: ${reason.trim()}`,
      relatedIncidentId: job.incidentId,
    }),
  ]);

  return job;
}

export async function reopenJob(actor: JwtPayload, incidentIdOrJobId: string, reason: string) {
  if (!reason || reason.trim().length < 5) {
    throw new UnprocessableError('Reopen reason (at least 5 characters) is required');
  }
  const existingAssignment = await Assignment.findById(incidentIdOrJobId);
  const incident = existingAssignment
    ? await Incident.findById(existingAssignment.incidentId)
    : await Incident.findById(incidentIdOrJobId);

  if (!incident) throw new NotFoundError('Incident');
  if (actor.role !== 'system_admin' && String(incident.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant reopen prohibited');
  }

  const prevStatus = incident.status;
  const now = new Date();
  incident.status = INCIDENT_STATUSES.REOPENED;
  incident.reportStatus = 'REOPENED';
  incident.assignedTo = undefined;
  incident.timeline.push({
    action: 'REOPENED',
    performedBy: new Types.ObjectId(actor.sub),
    timestamp: now,
    details: { reason: reason.trim(), fromStatus: prevStatus },
  });
  await incident.save();

  await recordAuditLog({
    organizationId: incident.organizationId,
    userId: actor.sub,
    actorRole: actor.role,
    action: 'JOB_REOPENED',
    resource: 'incident',
    resourceId: incident._id.toString(),
    before: { status: prevStatus },
    after: { status: 'reopened', reportStatus: 'REOPENED' },
    reason: reason.trim(),
  });

  return incident;
}

export async function listManagerJobs(
  actor: JwtPayload,
  filters: {
    jobStatus?: string;
    priority?: string;
    departmentId?: string;
    category?: string;
    search?: string;
    sla?: 'overdue' | 'on_track' | 'all';
  } = {},
) {
  const query: Record<string, any> = {};
  if (actor.role !== 'system_admin') {
    query.organizationId = new Types.ObjectId(actor.org);
  }
  if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
    query.$or = [
      { departmentId: new Types.ObjectId(actor.departmentId) },
      { departmentId: { $exists: false } },
      { departmentId: null },
    ];
  } else if (filters.departmentId && Types.ObjectId.isValid(filters.departmentId)) {
    query.departmentId = new Types.ObjectId(filters.departmentId);
  }

  if (filters.jobStatus && filters.jobStatus !== 'all') {
    query.jobStatus = filters.jobStatus;
  }
  if (filters.priority && filters.priority !== 'all') {
    query.priority = filters.priority;
  }
  if (filters.sla === 'overdue') {
    query.slaDeadline = { $lt: new Date() };
    query.jobStatus = { $in: ACTIVE_JOB_STATUSES };
  }

  const jobs = await Assignment.find(query)
    .populate('incidentId', 'incidentNumber title category priority status reportStatus isEmergency location sla createdAt ai')
    .populate('assignedTo', 'profile email availabilityStatus skills departmentId')
    .populate('assignedBy', 'profile email role')
    .populate('departmentId', 'name code')
    .sort({ updatedAt: -1 })
    .limit(150)
    .lean();

  const searchLower = filters.search?.trim().toLowerCase();
  const catFilter = filters.category && filters.category !== 'all' ? filters.category.toLowerCase() : undefined;

  return jobs
    .filter((j: any) => {
      const inc = j.incidentId || {};
      if (catFilter && String(inc.category || '').toLowerCase() !== catFilter) return false;
      if (searchLower) {
        const workerName = j.assignedTo?.profile
          ? `${j.assignedTo.profile.firstName || ''} ${j.assignedTo.profile.lastName || ''}`.toLowerCase()
          : '';
        const haystack = [
          inc.incidentNumber,
          inc.title,
          inc.category,
          inc.location?.address,
          workerName,
          j.assignedTo?.email,
          j.jobStatus,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    })
    .map((j: any) => ({
      ...j,
      id: String(j._id),
      dueAtIST: j.slaDeadline ? formatToIST(j.slaDeadline) : undefined,
      assignedAtIST: j.createdAt ? formatToIST(j.createdAt) : undefined,
    }));
}

export async function getManagerAnalytics(actor: JwtPayload) {
  const orgMatch: Record<string, any> = {};
  const deptMatch: Record<string, any> = {};
  if (actor.role !== 'system_admin') {
    orgMatch.organizationId = new Types.ObjectId(actor.org);
    deptMatch.organizationId = new Types.ObjectId(actor.org);
  }
  if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
    deptMatch.$or = [
      { departmentId: new Types.ObjectId(actor.departmentId) },
      { departmentId: { $exists: false } },
      { departmentId: null },
    ];
  }

  const now = new Date();
  const [unassignedCount, jobStatusAgg, overdueCount, workersCount, incidentsTotal, resolvedCount] = await Promise.all([
    Incident.countDocuments({
      ...deptMatch,
      status: { $in: ['reported', 'verified', 'triaged', 'reopened'] },
    }),
    Assignment.aggregate([
      { $match: deptMatch },
      { $group: { _id: '$jobStatus', count: { $sum: 1 } } },
    ]),
    Assignment.countDocuments({
      ...deptMatch,
      jobStatus: { $in: ACTIVE_JOB_STATUSES },
      slaDeadline: { $lt: now },
    }),
    User.countDocuments({
      ...orgMatch,
      role: 'field_worker',
      isActive: true,
      deletedAt: { $exists: false },
    }),
    Incident.countDocuments(deptMatch),
    Incident.countDocuments({ ...deptMatch, status: { $in: ['resolved', 'closed'] } }),
  ]);

  const byJobStatus: Record<string, number> = {};
  let totalJobs = 0;
  for (const row of jobStatusAgg) {
    byJobStatus[String(row._id || 'UNKNOWN')] = row.count;
    totalJobs += row.count;
  }

  const inProgressCount = (byJobStatus.IN_PROGRESS || 0) + (byJobStatus.ACCEPTED || 0);
  const pausedOrBlockedCount = (byJobStatus.PAUSED || 0) + (byJobStatus.BLOCKED || 0);
  const pendingReviewCount = byJobStatus.COMPLETION_SUBMITTED || 0;
  const approvedCount = byJobStatus.APPROVED || 0;
  const reworkCount = byJobStatus.REWORK_REQUIRED || 0;
  const assignedCount = (byJobStatus.ASSIGNED || 0) + inProgressCount + pausedOrBlockedCount;

  const slaComplianceRate =
    totalJobs > 0 ? Math.max(0, Math.round(((totalJobs - overdueCount) / totalJobs) * 100)) : 100;

  return {
    totalIncomingReports: incidentsTotal,
    unassignedIssues: unassignedCount,
    assignedJobs: assignedCount,
    activeWorkers: workersCount,
    jobsInProgress: inProgressCount,
    pausedOrBlockedJobs: pausedOrBlockedCount,
    pendingCompletionReviews: pendingReviewCount,
    approvedCompletions: approvedCount,
    reworkRequests: reworkCount,
    overdueJobs: overdueCount,
    slaComplianceRate,
    resolutionRate: incidentsTotal > 0 ? Math.round((resolvedCount / incidentsTotal) * 100) : 0,
    byJobStatus,
  };
}

export async function getWorkerJobDetail(actor: JwtPayload, jobId: string): Promise<Record<string, any>> {
  const job = await Assignment.findById(jobId)
    .populate('incidentId')
    .populate('assignedBy', 'profile email role')
    .populate('departmentId', 'name code contactEmail contactPhone')
    .populate('resolutionEvidence', 'storageUrl phase mimeType uploadedAt sha256Hash')
    .populate('completionSubmission.evidenceIds', 'storageUrl phase mimeType uploadedAt sha256Hash')
    .lean();

  if (!job) throw new NotFoundError('Job Assignment', jobId);
  if (actor.role !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Access denied');
  }
  if (actor.role === 'field_worker' && String(job.assignedTo) !== String(actor.sub)) {
    throw new ForbiddenError('Job is not assigned to you');
  }

  const sessions = await WorkSession.find({
    incidentId: (job.incidentId as any)?._id || job.incidentId,
    workerId: job.assignedTo,
  })
    .sort({ createdAt: -1 })
    .lean();

  return {
    ...job,
    id: String(job._id),
    dueAtIST: job.slaDeadline ? formatToIST(job.slaDeadline) : undefined,
    assignedAtIST: job.createdAt ? formatToIST(job.createdAt) : undefined,
    sessions,
  };
}
