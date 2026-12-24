// ============================================================
// Smart Worker Assignment & Dispatch Recommendation Routes
// Explainable scoring breakdown + workload summary + manual/assisted dispatch
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { PERMISSIONS } from '@civicpulse/shared';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  requireAnyPermission,
  requirePermission,
  requireRole,
  requireTenantAccess,
} from '../../middleware/authorize.js';
import {
  assignJob,
  listEligibleWorkersForIncident,
  reassignJob,
} from './jobLifecycle.service.js';
import { User } from '../users/user.model.js';
import { Assignment } from './assignment.model.js';
import { WorkerAvailability } from './workerAvailability.model.js';
import { AIAnalysisJob } from '../ai/aiAnalysisJob.model.js';

const router = Router();

router.use(authenticate, checkSessionRevocation, requireActiveAccount, requireTenantAccess);

function buildWorkerExplanation(w: Awaited<ReturnType<typeof listEligibleWorkersForIncident>>[number]): string[] {
  const reasons: string[] = [];
  if (!w.eligible && w.ineligibilityReason) {
    reasons.push(`Not eligible: ${w.ineligibilityReason}`);
    return reasons;
  }
  if (w.scoreBreakdown) {
    if (w.scoreBreakdown.skill >= 25) reasons.push('Direct skill match for hazard class');
    if (w.scoreBreakdown.availability >= 20) reasons.push('Currently available on active shift');
    if (w.scoreBreakdown.workload >= 15) {
      reasons.push(`Low active workload (${w.activeJobs}/${w.maxConcurrentJobs} jobs)`);
    } else {
      reasons.push(`Moderate workload (${w.activeJobs}/${w.maxConcurrentJobs} jobs)`);
    }
    if (w.distanceKm !== undefined) {
      reasons.push(`Estimated ${w.distanceKm} km from incident site`);
    }
    if (w.scoreBreakdown.serviceArea >= 12) reasons.push('Assigned service area matches zone');
  }
  return reasons;
}

/**
 * GET /api/dispatch/recommendations/:reportId
 * Returns explainable ranked worker candidates for an incident report.
 */
router.get(
  '/recommendations/:reportId',
  requireRole('manager', 'officer', 'emergency_operator', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reportId = String(req.params.reportId || '');
      if (!Types.ObjectId.isValid(reportId)) {
        res.status(400).json({ success: false, error: { message: 'Invalid reportId' } });
        return;
      }
      const workers = await listEligibleWorkersForIncident(req.user!, {
        incidentId: reportId,
        departmentId: req.query.departmentId as string | undefined,
      });

      const ranked = workers.map((w, idx) => ({
        ...w,
        rank: idx + 1,
        explanation: buildWorkerExplanation(w),
      }));

      res.json({
        success: true,
        data: {
          reportId,
          totalCandidates: ranked.length,
          eligibleCount: ranked.filter((w) => w.eligible).length,
          recommendedWorker: ranked.find((w) => w.eligible) || null,
          candidates: ranked,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/dispatch/assign
 * Assigns a report/job to an eligible worker via centralized jobLifecycle service.
 */
router.post(
  '/assign',
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { reportId, incidentId, workerId, departmentId, priority, dueAt, reason } = req.body || {};
      const targetReportId = String(reportId || incidentId || '');
      if (!targetReportId || !workerId) {
        res.status(400).json({
          success: false,
          error: { message: 'reportId and workerId are required' },
        });
        return;
      }
      const result = await assignJob(req.user!, targetReportId, {
        workerId: String(workerId),
        departmentId,
        priority,
        dueAt,
        reason,
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/dispatch/reassign
 * Reassigns an existing job with mandatory audit reason.
 */
router.post(
  '/reassign',
  requireRole('manager', 'tenant_admin', 'system_admin'),
  requirePermission(PERMISSIONS.JOBS_ASSIGN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { jobId, assignmentId, workerId, reason, priority, dueAt } = req.body || {};
      const targetJobId = String(jobId || assignmentId || '');
      if (!targetJobId || !workerId || !reason) {
        res.status(400).json({
          success: false,
          error: { message: 'jobId, workerId, and reason are required' },
        });
        return;
      }
      const result = await reassignJob(req.user!, targetJobId, {
        workerId: String(workerId),
        reason: String(reason),
        priority,
        dueAt,
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/dispatch/workload-summary
 * Returns real workload balance across department/organization field workers.
 */
router.get(
  '/workload-summary',
  requireAnyPermission(PERMISSIONS.JOBS_READ_DEPARTMENT, PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.ASSIGNMENT_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.user!;
      const orgFilter: Record<string, any> =
        actor.role === 'system_admin' ? {} : { organizationId: new Types.ObjectId(actor.org) };
      if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
        orgFilter.departmentId = new Types.ObjectId(actor.departmentId);
      }

      const workers = await User.find({
        ...orgFilter,
        role: 'field_worker',
        isActive: true,
        deletedAt: { $exists: false },
      })
        .select('email profile departmentId skills serviceAreas availabilityStatus maxConcurrentJobs')
        .populate('departmentId', 'name code')
        .lean();

      const workerIds = workers.map((w) => w._id);
      const [activeCounts, avails] = await Promise.all([
        Assignment.aggregate([
          {
            $match: {
              assignedTo: { $in: workerIds },
              jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED', 'REWORK_REQUIRED'] },
            },
          },
          { $group: { _id: '$assignedTo', count: { $sum: 1 } } },
        ]),
        WorkerAvailability.find({ userId: { $in: workerIds } }).lean(),
      ]);

      const countMap = new Map(activeCounts.map((c: any) => [String(c._id), c.count as number]));
      const availMap = new Map(avails.map((a: any) => [String(a.userId), a]));

      const summary = workers.map((w: any) => {
        const activeJobs = countMap.get(String(w._id)) || 0;
        const maxConcurrentJobs = Number(w.maxConcurrentJobs || 5);
        const avail = availMap.get(String(w._id));
        return {
          workerId: String(w._id),
          name: w.profile ? `${w.profile.firstName} ${w.profile.lastName}`.trim() : w.email,
          email: w.email,
          department: w.departmentId?.name || 'Municipal Field Ops',
          availabilityStatus: avail?.status || w.availabilityStatus || 'available',
          activeJobs,
          maxConcurrentJobs,
          utilizationPct: Math.min(100, Math.round((activeJobs / Math.max(1, maxConcurrentJobs)) * 100)),
          skills: w.skills || [],
          hasLiveLocation: Boolean(avail?.currentLocation?.coordinates?.length === 2),
        };
      });

      res.json({
        success: true,
        data: {
          totalWorkers: summary.length,
          availableWorkers: summary.filter((s) => s.availabilityStatus === 'available').length,
          totalActiveJobs: summary.reduce((acc, s) => acc + s.activeJobs, 0),
          workers: summary,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/dispatch/jobs/:jobId/verification
 * Retrieves latest AI-assisted completion verification advisory result for a job/assignment.
 */
router.get(
  '/jobs/:jobId/verification',
  requireRole('manager', 'officer', 'tenant_admin', 'system_admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const jobId = String(req.params.jobId || '');
      if (!Types.ObjectId.isValid(jobId)) {
        res.status(400).json({ success: false, error: { message: 'Invalid jobId' } });
        return;
      }
      const assignment = await Assignment.findById(jobId).lean();
      if (!assignment) {
        res.status(404).json({ success: false, error: { message: 'Assignment job not found' } });
        return;
      }
      if (req.user!.role !== 'system_admin' && String(assignment.organizationId) !== String(req.user!.org)) {
        res.status(403).json({ success: false, error: { message: 'Cross-tenant verification access denied' } });
        return;
      }
      const latestVerification = await AIAnalysisJob.findOne({
        $or: [{ assignmentId: assignment._id }, { reportId: assignment.incidentId }],
        jobType: 'RESOLUTION_VERIFICATION',
      })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        success: true,
        data: {
          jobId,
          reportId: String(assignment.incidentId),
          verification: latestVerification?.verificationResult || null,
          analysisJob: latestVerification || null,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
