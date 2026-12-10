// ============================================================
// Civiora — Idempotent Operational Jobs & Queue Migration
// Preserves all existing user accounts and citizen reports.
// Normalizes duplicate departments, routes missing departmentId,
// reconciles orphaned legacy assignments, and recomputes worker
// activeWorkOrderCount cleanly.
// ============================================================

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { Department } from '../modules/organizations/department.model.js';
import { User } from '../modules/users/user.model.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { WorkSession } from '../modules/operations/workSession.model.js';
import { WorkerAvailability } from '../modules/operations/workerAvailability.model.js';
import {
  mapLegacyIncidentToReportStatus,
  type Role,
} from '@civicpulse/shared';
import { logger } from '../utils/logger.js';

const ACTIVE_JOB_STATUSES = [
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'PAUSED',
  'BLOCKED',
  'COMPLETION_SUBMITTED',
  'REWORK_REQUIRED',
];

const CANONICAL_DEPT_CATEGORY_MAP: Record<string, string[]> = {
  ROAD: ['pothole', 'road_damage', 'damaged_sidewalk'],
  WATER: ['flooding', 'drainage_blockage', 'water_leakage'],
  ELEC: [
    'broken_streetlight',
    'exposed_electrical_hazard',
    'transformer_spark',
    'transformer_hazard',
    'power_outage',
  ],
  SANIT: ['garbage_accumulation', 'illegal_dumping'],
  EMERG: [
    'fallen_tree',
    'traffic_hazard',
    'damaged_traffic_signal',
    'structural_damage',
    'road_collapse',
  ],
};

const DUPLICATE_CODE_TO_CANONICAL: Record<string, string> = {
  ROADS: 'ROAD',
  SANITATION: 'SANIT',
  ELECTRICAL: 'ELEC',
  EMERGENCY: 'EMERG',
};

const PRESERVED_EMAILS = new Set([
  'akileshanand302006@gmail.com',
  'steverogers302006@gmail.com',
  '2403717672621004@cit.edu.in',
]);

async function resolveCanonicalDepartmentsByOrg(): Promise<
  Map<string, { byCode: Map<string, any>; remapId: Map<string, any> }>
> {
  const departments = await Department.find({}).sort({ createdAt: 1 });
  const orgGroups = new Map<string, any[]>();

  for (const dept of departments) {
    const orgKey = dept.organizationId.toString();
    const arr = orgGroups.get(orgKey) || [];
    arr.push(dept);
    orgGroups.set(orgKey, arr);
  }

  const result = new Map<string, { byCode: Map<string, any>; remapId: Map<string, any> }>();

  for (const [orgKey, orgDepts] of orgGroups.entries()) {
    const byCode = new Map<string, any>();
    const remapId = new Map<string, any>();

    // First register primary canonical departments
    for (const dept of orgDepts) {
      const code = (dept.code || '').toUpperCase();
      if (CANONICAL_DEPT_CATEGORY_MAP[code] && !byCode.has(code)) {
        byCode.set(code, dept);
        await Department.updateOne(
          { _id: dept._id },
          {
            $set: {
              categories: CANONICAL_DEPT_CATEGORY_MAP[code],
              isActive: true,
            },
          },
        );
      }
    }

    // Check duplicate codes (e.g. ROADS -> ROAD)
    for (const dept of orgDepts) {
      const code = (dept.code || '').toUpperCase();
      const canonicalCode = DUPLICATE_CODE_TO_CANONICAL[code];
      if (!canonicalCode) continue;

      const canonicalDept = byCode.get(canonicalCode);
      if (!canonicalDept) continue;

      remapId.set(dept._id.toString(), canonicalDept);

      const assignedUsersCount = await User.countDocuments({
        departmentId: dept._id,
        isActive: true,
      });

      if (assignedUsersCount === 0 && dept.isActive) {
        await Department.updateOne({ _id: dept._id }, { $set: { isActive: false } });
      }
    }

    result.set(orgKey, { byCode, remapId });
  }

  return result;
}

export async function runOperationalJobsMigration(): Promise<{
  incidentsUpdated: number;
  orphanedAssignmentsCancelled: number;
  sessionsClosed: number;
  workersSynced: number;
}> {
  await connectDatabase();

  const preservedUsers = await User.find({
    email: { $in: Array.from(PRESERVED_EMAILS) },
  }).select('_id email role organizationId departmentId');
  logger.info(
    { preservedCount: preservedUsers.length, emails: preservedUsers.map((u) => u.email) },
    'Verified preserved real accounts untouched',
  );

  const orgDeptMap = await resolveCanonicalDepartmentsByOrg();

  // Ensure canonical ROAD manager link if unset
  for (const u of preservedUsers) {
    if (u.role === 'manager' && u.departmentId) {
      await Department.updateOne(
        { _id: u.departmentId, $or: [{ managerId: { $exists: false } }, { managerId: null }] },
        { $set: { managerId: u._id } },
      );
    }
  }

  // 1. Backfill missing reportStatus & departmentId on existing incidents
  const incidents = await Incident.find({}).select(
    '_id organizationId departmentId category status reportStatus assignedTo',
  );
  let incidentsUpdated = 0;

  for (const inc of incidents) {
    const orgInfo = orgDeptMap.get(inc.organizationId.toString());
    if (!orgInfo) continue;

    const updates: Record<string, unknown> = {};
    if (!inc.reportStatus) {
      updates.reportStatus = mapLegacyIncidentToReportStatus(inc.status);
    }

    const currentDeptIdStr = inc.departmentId?.toString();
    const remapped = currentDeptIdStr ? orgInfo.remapId.get(currentDeptIdStr) : null;

    if (remapped) {
      updates.departmentId = remapped._id;
    } else if (!inc.departmentId) {
      const cat = (inc.category || '').toLowerCase();
      let targetDept: any = null;
      for (const [code, categories] of Object.entries(CANONICAL_DEPT_CATEGORY_MAP)) {
        if (categories.includes(cat)) {
          targetDept = orgInfo.byCode.get(code) || null;
          if (targetDept) break;
        }
      }
      if (!targetDept) {
        targetDept = orgInfo.byCode.get('ROAD') || Array.from(orgInfo.byCode.values())[0] || null;
      }
      if (targetDept) {
        updates.departmentId = targetDept._id;
      }
    }

    if (Object.keys(updates).length > 0) {
      await Incident.updateOne({ _id: inc._id }, { $set: updates });
      incidentsUpdated += 1;
    }
  }

  // 2. Reconcile orphaned assignments (assignedTo user deleted / missing)
  const existingUsers = await User.find({}).select('_id');
  const existingUserIds = new Set(existingUsers.map((u) => u._id.toString()));

  const assignments = await Assignment.find({});
  let orphanedAssignmentsCancelled = 0;
  let sessionsClosed = 0;

  for (const job of assignments) {
    const inc = await Incident.findById(job.incidentId).select('_id departmentId status reportStatus assignedTo');
    if (inc && inc.departmentId && (!job.departmentId || job.departmentId.toString() !== inc.departmentId.toString())) {
      await Assignment.updateOne({ _id: job._id }, { $set: { departmentId: inc.departmentId } });
    }

    const workerExists = job.assignedTo && existingUserIds.has(job.assignedTo.toString());
    const isCompleted = job.jobStatus === 'APPROVED' || job.status === 'completed';

    if (!workerExists && !isCompleted && job.jobStatus !== 'CANCELLED') {
      await Assignment.updateOne(
        { _id: job._id },
        {
          $set: {
            jobStatus: 'CANCELLED',
            status: 'reassigned',
          },
          $push: {
            timeline: {
              status: 'CANCELLED',
              timestamp: new Date(),
              notes: 'Returned to department queue after legacy worker cleanup',
            },
            assignmentHistory: {
              previousWorkerId: job.assignedTo,
              assignedBy: job.assignedBy,
              action: 'cancelled',
              reason: 'Returned to department queue after legacy worker cleanup',
              timestamp: new Date(),
            },
          },
        },
      );
      orphanedAssignmentsCancelled += 1;

      const closedSessions = await WorkSession.updateMany(
        { assignmentId: job._id, status: { $in: ['active', 'paused'] } },
        { $set: { status: 'closed', endTime: new Date() } },
      );
      sessionsClosed += closedSessions.modifiedCount || 0;

      if (inc && inc.status !== 'resolved' && inc.reportStatus !== 'RESOLVED') {
        await Incident.updateOne(
          { _id: inc._id },
          {
            $set: {
              status: 'verified',
              reportStatus: 'VERIFIED',
            },
            $unset: { assignedTo: 1 },
          },
        );
      }
    }
  }

  // Also ensure any incident still pointing to a missing assignedTo user is cleanly freed
  const allIncidentsWithAssignee = await Incident.find({ assignedTo: { $exists: true, $ne: null } }).select(
    '_id assignedTo status reportStatus',
  );
  for (const inc of allIncidentsWithAssignee) {
    if (!existingUserIds.has(inc.assignedTo!.toString()) && inc.status !== 'resolved' && inc.reportStatus !== 'RESOLVED') {
      await Incident.updateOne(
        { _id: inc._id },
        {
          $set: { status: 'verified', reportStatus: 'VERIFIED' },
          $unset: { assignedTo: 1 },
        },
      );
    }
  }

  // 3. Recompute real WorkerAvailability activeWorkOrderCount for all field workers
  const fieldWorkers = await User.find({ role: 'field_worker', isActive: true }).select(
    '_id organizationId departmentId',
  );
  let workersSynced = 0;

  for (const worker of fieldWorkers) {
    const activeCount = await Assignment.countDocuments({
      assignedTo: worker._id,
      jobStatus: { $in: ACTIVE_JOB_STATUSES },
    });

    await WorkerAvailability.findOneAndUpdate(
      { userId: worker._id },
      {
        $set: {
          organizationId: worker.organizationId,
          departmentId: worker.departmentId,
          activeWorkOrderCount: activeCount,
          lastHeartbeat: new Date(),
        },
        $setOnInsert: {
          status: 'available',
          maxConcurrentOrders: 3,
        },
      },
      { upsert: true, new: true },
    );
    workersSynced += 1;
  }

  const summary = {
    incidentsUpdated,
    orphanedAssignmentsCancelled,
    sessionsClosed,
    workersSynced,
  };
  logger.info(summary, 'Operational jobs migration completed cleanly');
  return summary;
}

const isEntrypoint = process.argv[1]?.replace(/\\/g, '/').endsWith('migrateOperationalJobs.ts');
if (isEntrypoint) {
  const verifyOnly = process.argv.includes('--verify');
  if (verifyOnly) {
    (async () => {
      await connectDatabase();
      const { listUnassignedJobs, listEligibleWorkersForIncident } = await import(
        '../modules/operations/jobLifecycle.service.js'
      );
      const mgr = await User.findOne({ email: 'steverogers302006@gmail.com' });
      const worker = await User.findOne({ email: '2403717672621004@cit.edu.in' });
      if (!mgr || !worker) {
        throw new Error('Expected preserved manager/worker accounts missing');
      }
      const actor = {
        sub: String(mgr._id),
        org: String(mgr.organizationId),
        role: mgr.role as Role,
        departmentId: mgr.departmentId ? String(mgr.departmentId) : undefined,
        email: mgr.email,
        sessionId: 'verify-script',
        iat: 0,
        exp: 0,
      };
      const unassigned = await listUnassignedJobs(actor);
      const eligible = unassigned[0]
        ? await listEligibleWorkersForIncident(actor, { incidentId: String(unassigned[0]._id) })
        : await listEligibleWorkersForIncident(actor, {});
      console.log(
        'LIVE_VERIFY_SUMMARY:',
        JSON.stringify({
          managerEmail: mgr.email,
          managerRole: mgr.role,
          workerEmail: worker.email,
          workerRole: worker.role,
          unassignedCount: unassigned.length,
          firstUnassignedIncident: unassigned[0]?.incidentNumber || null,
          eligibleWorkers: eligible.map((w) => ({
            email: w.email,
            eligible: w.eligible,
            activeJobs: w.activeJobs,
            reason: w.ineligibilityReason || null,
          })),
        }),
      );
      await disconnectDatabase();
      process.exit(0);
    })().catch(async (err) => {
      console.error('Verify failed:', err);
      await disconnectDatabase();
      process.exit(1);
    });
  } else {
    runOperationalJobsMigration()
      .then(async (summary) => {
        console.log('MIGRATION_SUMMARY:', JSON.stringify(summary));
        await disconnectDatabase();
        process.exit(0);
      })
      .catch(async (err) => {
        console.error('Migration failed:', err);
        await disconnectDatabase();
        process.exit(1);
      });
  }
}
