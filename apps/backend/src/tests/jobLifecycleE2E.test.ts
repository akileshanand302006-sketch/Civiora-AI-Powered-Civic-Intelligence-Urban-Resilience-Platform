// ============================================================
// Civiora — End-to-End Job Assignment, Completion, Rework,
// Cancellation, Concurrency & RBAC Lifecycle Integration Tests
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Types } from 'mongoose';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  hasPermission,
} from '@civicpulse/shared';
import * as auditService from '../modules/security/audit.service.js';
import * as notifDispatcher from '../modules/notifications/notificationDispatcher.service.js';
import * as workSessionService from '../modules/operations/workSession.service.js';
import * as resolutionService from '../modules/operations/resolution.service.js';
import * as incidentEventModel from '../modules/incidents/incidentEvent.model.js';
import {
  assignJob,
  acceptWorkerJob,
  declineWorkerJob,
  startWorkerJob,
  pauseWorkerJob,
  resumeWorkerJob,
  addWorkerProgress,
  submitWorkerCompletion,
  requestJobRework,
  approveJobCompletion,
  cancelJob,
  reopenJob,
  listUnassignedJobs,
  listOverdueJobs,
} from '../modules/operations/jobLifecycle.service.js';
import { updateAssignmentStatus } from '../modules/operations/operations.controller.js';
import { updateStatus as updateIncidentStatusController } from '../modules/incidents/incident.controller.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { WorkSession } from '../modules/operations/workSession.model.js';
import { WorkerAvailability } from '../modules/operations/workerAvailability.model.js';
import { Evidence } from '../modules/incidents/evidence.model.js';
import { User } from '../modules/users/user.model.js';
import type { JwtPayload } from '../middleware/authenticate.js';

const ORG_ID = new Types.ObjectId().toString();
const DEPT_ID = new Types.ObjectId().toString();
const MANAGER_ID = new Types.ObjectId().toString();
const WORKER_ID = new Types.ObjectId().toString();
const INCIDENT_ID = new Types.ObjectId().toString();
const JOB_ID = new Types.ObjectId().toString();
const SESSION_ID = new Types.ObjectId().toString();
const EVIDENCE_BEFORE_ID = new Types.ObjectId().toString();
const EVIDENCE_AFTER_ID = new Types.ObjectId().toString();

const managerActor: JwtPayload = {
  sub: MANAGER_ID,
  org: ORG_ID,
  role: 'manager',
  departmentId: DEPT_ID,
  email: 'manager@civiora.test',
  sessionId: 'sess-mgr',
  iat: 0,
  exp: 0,
};

const workerActor: JwtPayload = {
  sub: WORKER_ID,
  org: ORG_ID,
  role: 'field_worker',
  departmentId: DEPT_ID,
  email: 'worker@civiora.test',
  sessionId: 'sess-wrk',
  iat: 0,
  exp: 0,
};

const citizenActor: JwtPayload = {
  sub: new Types.ObjectId().toString(),
  org: ORG_ID,
  role: 'citizen',
  email: 'citizen@civiora.test',
  sessionId: 'sess-cit',
  iat: 0,
  exp: 0,
};

describe('Civiora End-to-End Job Assignment, Execution & Completion Lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function stubCommonServices() {
    vi.spyOn(auditService, 'recordAuditLog').mockResolvedValue(undefined as any);
    vi.spyOn(notifDispatcher, 'dispatchRoleNotifications').mockResolvedValue([] as any);
    vi.spyOn(incidentEventModel, 'recordChainedIncidentEvent').mockResolvedValue(undefined as any);
  }

  it('walks an issue cleanly through Assign -> Accept -> Start -> Pause -> Resume -> Progress + Evidence -> Submit -> Rework -> Resubmit -> Approve & Resolve', async () => {
    stubCommonServices();

    const incidentState: any = {
      _id: new Types.ObjectId(INCIDENT_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      departmentId: new Types.ObjectId(DEPT_ID),
      reportedBy: new Types.ObjectId(citizenActor.sub),
      incidentNumber: 'INC-2026-E2E1',
      title: 'Deep arterial pothole on Anna Salai',
      category: 'pothole',
      priority: 'high',
      status: 'verified',
      reportStatus: 'VERIFIED',
      timeline: [],
      toJSON: () => incidentState,
      save: vi.fn().mockImplementation(async () => incidentState),
    };

    const jobState: any = {
      _id: new Types.ObjectId(JOB_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      incidentId: new Types.ObjectId(INCIDENT_ID),
      departmentId: new Types.ObjectId(DEPT_ID),
      assignedTo: new Types.ObjectId(WORKER_ID),
      assignedBy: new Types.ObjectId(MANAGER_ID),
      status: 'assigned',
      jobStatus: 'ASSIGNED',
      assignmentVersion: 1,
      priority: 'high',
      timeline: [],
      assignmentHistory: [],
      progressUpdates: [],
      resolutionEvidence: [],
      toJSON: () => jobState,
      save: vi.fn().mockImplementation(async () => jobState),
    };

    const sessionState: any = {
      _id: new Types.ObjectId(SESSION_ID),
      workSessionId: 'WS-E2E-01',
      incidentId: new Types.ObjectId(INCIDENT_ID),
      workerId: new Types.ObjectId(WORKER_ID),
      sessionStatus: 'active',
      startedAt: new Date(),
      activeWorkSeconds: 420,
    };

    // 1. Manager assigns eligible ROAD worker atomically
    vi.spyOn(Incident, 'findById').mockReturnValue({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue(incidentState),
      }),
      then: (resolve: any) => Promise.resolve(incidentState).then(resolve),
    } as any);
    vi.spyOn(User, 'findById').mockResolvedValue({
      _id: new Types.ObjectId(WORKER_ID),
      email: 'worker@civiora.test',
      profile: { firstName: 'Deadpool', lastName: 'Worker' },
      role: 'field_worker',
      isActive: true,
      accountStatus: 'active',
      organizationId: new Types.ObjectId(ORG_ID),
      departmentId: new Types.ObjectId(DEPT_ID),
      maxConcurrentJobs: 5,
    } as any);
    vi.spyOn(Assignment, 'countDocuments').mockResolvedValue(0 as any);
    vi.spyOn(WorkerAvailability, 'findOne').mockReturnValue({
      lean: vi.fn().mockResolvedValue({ status: 'available', maxConcurrentOrders: 5 }),
    } as any);
    vi.spyOn(Assignment, 'findOne').mockReturnValue({
      sort: vi.fn().mockResolvedValue(null),
      then: (resolve: any) => Promise.resolve(null).then(resolve),
    } as any);
    vi.spyOn(Incident, 'findOneAndUpdate').mockResolvedValue(incidentState);
    vi.spyOn(Assignment, 'create').mockResolvedValue(jobState);
    vi.spyOn(WorkerAvailability, 'findOneAndUpdate').mockResolvedValue({} as any);

    const assigned = await assignJob(managerActor, INCIDENT_ID, {
      workerId: WORKER_ID,
      priority: 'high',
      reason: 'Nearest qualified road repair specialist',
    });
    expect(assigned.jobStatus).toBe('ASSIGNED');
    expect(incidentState.status).toBe('assigned');

    // 2. Worker accepts assignment
    vi.spyOn(Assignment, 'findById').mockResolvedValue(jobState);
    const accepted = await acceptWorkerJob(workerActor, JOB_ID);
    expect(accepted.jobStatus).toBe('ACCEPTED');

    // 3. Worker starts work session
    vi.spyOn(WorkSession, 'findOne').mockReturnValueOnce({
      sort: vi.fn().mockResolvedValue(null),
    } as any);
    vi.spyOn(workSessionService, 'startWorkSession').mockResolvedValue(sessionState);
    const started = await startWorkerJob(workerActor, JOB_ID, { notes: 'Arrived on site' });
    expect(started.job.jobStatus).toBe('IN_PROGRESS');

    // 4. Worker pauses then resumes work
    vi.spyOn(WorkSession, 'findOne').mockReturnValue({
      sort: vi.fn().mockResolvedValue(sessionState),
    } as any);
    vi.spyOn(workSessionService, 'pauseWorkSession').mockImplementation(async () => {
      sessionState.sessionStatus = 'paused';
      return sessionState;
    });
    const paused = await pauseWorkerJob(workerActor, JOB_ID, 'Waiting for asphalt delivery');
    expect(paused.job.jobStatus).toBe('PAUSED');

    vi.spyOn(workSessionService, 'resumeWorkSession').mockImplementation(async () => {
      sessionState.sessionStatus = 'active';
      return sessionState;
    });
    const resumed = await resumeWorkerJob(workerActor, JOB_ID);
    expect(resumed.job.jobStatus).toBe('IN_PROGRESS');

    // 5. Worker logs field progress
    const progressJob = await addWorkerProgress(workerActor, JOB_ID, {
      notes: 'Pothole milled and tack coat applied',
      percentComplete: 65,
    });
    expect(progressJob.progressUpdates).toHaveLength(1);
    expect(progressJob.progressUpdates[0].percentComplete).toBe(65);

    // 6. Worker submits completion with before/after Evidence IDs
    vi.spyOn(Evidence, 'find').mockReturnValue({
      lean: vi.fn().mockResolvedValue([
        { _id: new Types.ObjectId(EVIDENCE_BEFORE_ID), phase: 'before', storageUrl: `/api/v1/evidence/${EVIDENCE_BEFORE_ID}` },
        { _id: new Types.ObjectId(EVIDENCE_AFTER_ID), phase: 'after', storageUrl: `/api/v1/evidence/${EVIDENCE_AFTER_ID}` },
      ]),
    } as any);
    vi.spyOn(workSessionService, 'completeWorkSession').mockResolvedValue({
      workSession: { ...sessionState, sessionStatus: 'completed' },
      incident: incidentState,
    } as any);

    const submitted = await submitWorkerCompletion(workerActor, JOB_ID, {
      workSummary: 'Hot-mix asphalt laid and compacted',
      materialsUsed: ['Asphalt 40kg', 'Bitumen emulsion'],
      evidenceIds: [EVIDENCE_BEFORE_ID, EVIDENCE_AFTER_ID],
      remarks: 'Traffic cones cleared',
    });
    expect(submitted.job.jobStatus).toBe('COMPLETION_SUBMITTED');
    expect(submitted.job.completionSubmission?.beforePhotos).toEqual([`/api/v1/evidence/${EVIDENCE_BEFORE_ID}`]);
    expect(submitted.job.completionSubmission?.afterPhotos).toEqual([`/api/v1/evidence/${EVIDENCE_AFTER_ID}`]);
    expect(notifDispatcher.dispatchRoleNotifications).toHaveBeenCalled();

    // 7. Manager requests rework -> status transitions to REWORK_REQUIRED
    vi.spyOn(resolutionService, 'rejectResolution').mockImplementation(async ({ reason }) => {
      jobState.jobStatus = 'REWORK_REQUIRED';
      jobState.reworkInstructions = reason;
      jobState.reworkCount = 1;
      sessionState.sessionStatus = 'paused';
      return incidentState;
    });
    const reworkRes = await requestJobRework(
      managerActor,
      JOB_ID,
      'Please level edge joint and submit clearer daylight after-photo',
    );
    expect(reworkRes.job?.jobStatus).toBe('REWORK_REQUIRED');

    // 8. Worker starts rework (REWORK_REQUIRED -> IN_PROGRESS) and resubmits completion
    vi.spyOn(WorkSession, 'findOne').mockReturnValue({
      sort: vi.fn().mockResolvedValue(sessionState),
    } as any);
    vi.spyOn(workSessionService, 'resumeWorkSession').mockResolvedValue(sessionState);
    const restarted = await startWorkerJob(workerActor, JOB_ID, { notes: 'Rework started' });
    expect(restarted.job.jobStatus).toBe('IN_PROGRESS');

    const resubmitted = await submitWorkerCompletion(workerActor, JOB_ID, {
      workSummary: 'Reworked joint flush with road surface and verified compaction',
      evidenceIds: [EVIDENCE_AFTER_ID],
    });
    expect(resubmitted.job.jobStatus).toBe('COMPLETION_SUBMITTED');

    // 9. Manager approves completion -> Job APPROVED & Incident RESOLVED + ResolutionDocument
    vi.spyOn(Assignment, 'findOneAndUpdate').mockImplementation(async () => {
      jobState.jobStatus = 'APPROVED';
      jobState.status = 'completed';
      jobState.completionSubmission.reviewStatus = 'APPROVED';
      return jobState;
    });
    vi.spyOn(resolutionService, 'approveResolution').mockImplementation(async () => {
      incidentState.status = 'resolved';
      incidentState.reportStatus = 'RESOLVED';
      return {
        incident: incidentState,
        job: jobState,
        resolutionDocument: { _id: 'res-doc-1', documentNumber: 'RES-2026-001' },
        reportUrl: '/reports/INC-2026-E2E1.pdf',
      } as any;
    });

    const approval = await approveJobCompletion(managerActor, JOB_ID, 'Edges flush and cured cleanly');
    expect(approval.job?.jobStatus).toBe('APPROVED');
    expect(approval.incident.status).toBe('resolved');
    expect(approval.reportUrl).toBe('/reports/INC-2026-E2E1.pdf');
    expect(approval.resolutionDocument).toBeDefined();
  });

  it('prevents concurrent double-assignment and concurrent double-approval', async () => {
    stubCommonServices();
    vi.spyOn(Incident, 'findById').mockResolvedValue({
      _id: new Types.ObjectId(INCIDENT_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      departmentId: new Types.ObjectId(DEPT_ID),
      status: 'verified',
      reportStatus: 'VERIFIED',
    } as any);
    vi.spyOn(User, 'findById').mockResolvedValue({
      _id: new Types.ObjectId(WORKER_ID),
      role: 'field_worker',
      isActive: true,
      accountStatus: 'active',
      organizationId: new Types.ObjectId(ORG_ID),
      departmentId: new Types.ObjectId(DEPT_ID),
    } as any);
    vi.spyOn(Assignment, 'countDocuments').mockResolvedValue(0 as any);
    vi.spyOn(WorkerAvailability, 'findOne').mockReturnValue({
      lean: vi.fn().mockResolvedValue({ status: 'available' }),
    } as any);
    vi.spyOn(Assignment, 'findOne').mockReturnValue({
      sort: vi.fn().mockResolvedValue(null),
      then: (resolve: any) => Promise.resolve(null).then(resolve),
    } as any);
    // Simulate concurrent claim losing race
    vi.spyOn(Incident, 'findOneAndUpdate').mockResolvedValue(null as any);

    await expect(
      assignJob(managerActor, INCIDENT_ID, { workerId: WORKER_ID }),
    ).rejects.toThrow(/already assigned concurrently/i);

    vi.spyOn(Assignment, 'findById').mockResolvedValue({
      _id: new Types.ObjectId(JOB_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      assignedTo: new Types.ObjectId(WORKER_ID),
      jobStatus: 'COMPLETION_SUBMITTED',
      assignmentVersion: 2,
      completionSubmission: { submittedBy: new Types.ObjectId(WORKER_ID) },
    } as any);
    vi.spyOn(Assignment, 'findOneAndUpdate').mockResolvedValue(null as any);

    await expect(approveJobCompletion(managerActor, JOB_ID, 'Approve')).rejects.toThrow(
      /already processed concurrently/i,
    );
  });

  it('supports decline return-to-queue, cancelJob, reopenJob, unassigned exclusion, and overdue listing', async () => {
    stubCommonServices();

    const jobDoc: any = {
      _id: new Types.ObjectId(JOB_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      incidentId: new Types.ObjectId(INCIDENT_ID),
      assignedTo: new Types.ObjectId(WORKER_ID),
      assignedBy: new Types.ObjectId(MANAGER_ID),
      jobStatus: 'ASSIGNED',
      status: 'assigned',
      timeline: [],
      assignmentHistory: [],
      save: vi.fn().mockImplementation(async () => jobDoc),
    };

    vi.spyOn(Assignment, 'findById').mockResolvedValue(jobDoc);
    vi.spyOn(Incident, 'findByIdAndUpdate').mockResolvedValue({} as any);
    vi.spyOn(WorkerAvailability, 'updateOne').mockResolvedValue({} as any);

    const declined = await declineWorkerJob(workerActor, JOB_ID, 'Specialized crane crew required');
    expect(declined.jobStatus).toBe('DECLINED');
    expect(Incident.findByIdAndUpdate).toHaveBeenCalledWith(
      jobDoc.incidentId,
      expect.objectContaining({
        $set: expect.objectContaining({ reportStatus: 'VERIFIED' }),
        $unset: { assignedTo: 1 },
      }),
    );

    // Cancel active job
    jobDoc.jobStatus = 'IN_PROGRESS';
    const cancelled = await cancelJob(managerActor, JOB_ID, 'Duplicate emergency superceded work order');
    expect(cancelled.jobStatus).toBe('CANCELLED');

    // Reopen resolved report
    const resolvedIncident: any = {
      _id: new Types.ObjectId(INCIDENT_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      status: 'resolved',
      reportStatus: 'RESOLVED',
      timeline: [],
      save: vi.fn().mockImplementation(async () => resolvedIncident),
    };
    vi.spyOn(Assignment, 'findById').mockResolvedValue(null as any);
    vi.spyOn(Incident, 'findById').mockResolvedValue(resolvedIncident);

    const reopened = await reopenJob(managerActor, INCIDENT_ID, 'Surface settled again after rain');
    expect(reopened.status).toBe('reopened');
    expect(reopened.reportStatus).toBe('REOPENED');

    // Unassigned query excludes open-assignment incidents & overdue filters past SLA
    const assignmentFindSpy = vi.spyOn(Assignment, 'find');
    assignmentFindSpy.mockReturnValueOnce({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ incidentId: new Types.ObjectId(INCIDENT_ID) }]),
    } as any);
    assignmentFindSpy.mockReturnValueOnce({
      populate: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    } as any);

    const incFindSpy = vi.spyOn(Incident, 'find').mockReturnValue({
      populate: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    } as any);
    await listUnassignedJobs(managerActor);
    expect(incFindSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: expect.objectContaining({ $nin: expect.any(Array) }),
      }),
    );

    await listOverdueJobs(managerActor);
    expect(assignmentFindSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slaDeadline: expect.objectContaining({ $lt: expect.any(Date) }),
      }),
    );
  });

  it('blocks unauthorized direct status overrides on legacy endpoints across roles', async () => {
    const makeRes = () => {
      const res: any = { statusCode: 200, body: null };
      res.status = vi.fn((code: number) => {
        res.statusCode = code;
        return res;
      });
      res.json = vi.fn((payload: any) => {
        res.body = payload;
        return res;
      });
      return res;
    };

    // 1. Worker or Manager cannot bypass completion workflow using PATCH /operations/assignments/:id/status { status: 'completed' }
    vi.spyOn(Assignment, 'findById').mockResolvedValue({
      _id: new Types.ObjectId(JOB_ID),
      organizationId: new Types.ObjectId(ORG_ID),
      assignedTo: new Types.ObjectId(WORKER_ID),
      jobStatus: 'IN_PROGRESS',
    } as any);

    const resWorker = makeRes();
    await updateAssignmentStatus(
      { params: { id: JOB_ID }, body: { status: 'completed' }, user: workerActor } as any,
      resWorker,
      vi.fn(),
    );
    expect(resWorker.statusCode).toBe(403);

    const resMgrShortcut = makeRes();
    await updateAssignmentStatus(
      { params: { id: JOB_ID }, body: { status: 'verification' }, user: workerActor } as any,
      resMgrShortcut,
      vi.fn(),
    );
    expect(resMgrShortcut.statusCode).toBe(409);

    // 2. Worker cannot mark incident resolved directly, and manager cannot resolve unapproved incident
    const resCitOrWorker = makeRes();
    await updateIncidentStatusController(
      { params: { id: INCIDENT_ID }, body: { status: 'resolved' }, user: workerActor } as any,
      resCitOrWorker,
      vi.fn(),
    );
    expect(resCitOrWorker.statusCode).toBe(403);

    vi.spyOn(Assignment, 'findOne').mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue({ _id: JOB_ID, jobStatus: 'IN_PROGRESS' }),
    } as any);
    const resMgrUnapproved = makeRes();
    await updateIncidentStatusController(
      { params: { id: INCIDENT_ID }, body: { status: 'resolved' }, user: managerActor } as any,
      resMgrUnapproved,
      vi.fn(),
    );
    expect(resMgrUnapproved.statusCode).toBe(409);

    // 3. Security Auditor has read-only job/audit scope with zero operational mutation permissions
    expect(hasPermission('security_auditor', PERMISSIONS.JOBS_READ_DEPARTMENT)).toBe(true);
    expect(hasPermission('security_auditor', PERMISSIONS.AUDIT_READ)).toBe(true);
    expect(hasPermission('security_auditor', PERMISSIONS.JOBS_ASSIGN)).toBe(false);
    expect(hasPermission('security_auditor', PERMISSIONS.JOBS_REVIEW_COMPLETION)).toBe(false);
    expect(hasPermission('security_auditor', PERMISSIONS.INCIDENT_RESOLVE)).toBe(false);
    expect(ROLE_PERMISSIONS.citizen).not.toContain(PERMISSIONS.JOBS_ASSIGN);
  });
});
