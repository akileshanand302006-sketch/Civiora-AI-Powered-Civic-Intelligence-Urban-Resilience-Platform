// ============================================================
// Civiora — Idempotent Server-Side Platform Migration
// 1. Backfills reportStatus / jobStatus / accountStatus safely
// 2. Normalizes department categories to canonical taxonomy
// 3. Verifies/provisions role bindings for known test identities
//    WITHOUT creating or revealing default passwords.
// ============================================================

import crypto from 'crypto';
import argon2 from 'argon2';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { initializeDatabaseIndexes } from '../config/initIndexes.js';
import { Organization } from '../modules/organizations/org.model.js';
import { Department } from '../modules/organizations/department.model.js';
import { User } from '../modules/users/user.model.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';
import { AuditLog } from '../modules/security/auditLog.model.js';
import {
  ROLE_PERMISSIONS,
  mapLegacyIncidentToReportStatus,
  type Role,
} from '@civicpulse/shared';
import { logger } from '../utils/logger.js';

const CANONICAL_DEPT_CATEGORY_MAP: Record<string, string[]> = {
  ROAD: ['pothole', 'road_damage', 'damaged_sidewalk'],
  ROADS: ['pothole', 'road_damage', 'damaged_sidewalk'],
  WATER: ['flooding', 'drainage_blockage', 'water_leakage'],
  ELEC: ['broken_streetlight', 'exposed_electrical_hazard', 'transformer_spark', 'transformer_hazard', 'power_outage'],
  ELECTRICAL: ['broken_streetlight', 'exposed_electrical_hazard', 'transformer_spark', 'transformer_hazard', 'power_outage'],
  SANIT: ['garbage_accumulation', 'illegal_dumping'],
  SANITATION: ['garbage_accumulation', 'illegal_dumping'],
  EMERG: ['fallen_tree', 'traffic_hazard', 'damaged_traffic_signal', 'structural_damage', 'road_collapse'],
  EMERGENCY: ['fallen_tree', 'traffic_hazard', 'damaged_traffic_signal', 'structural_damage', 'road_collapse'],
};

const KNOWN_IDENTITIES: Array<{ email: string; firstName: string; lastName: string; role: Role; deptCode?: string }> = [
  { email: 'akileshanand302006@gmail.com', firstName: 'Akilesh', lastName: 'Anand', role: 'system_admin' },
  { email: 'doctordoom3056@gmail.com', firstName: 'Doctor', lastName: 'Doom', role: 'manager', deptCode: 'ROAD' },
  { email: 'steverogers302006@gmail.com', firstName: 'Steve', lastName: 'Rogers', role: 'field_worker', deptCode: 'ROAD' },
];

export async function runPlatformMigration(): Promise<void> {
  await connectDatabase();
  await initializeDatabaseIndexes();

  // 1. Backfill reportStatus on existing incidents without mutating historical data
  const incidentsMissingReportStatus = await Incident.find({
    $or: [{ reportStatus: { $exists: false } }, { reportStatus: null }],
  }).select('_id status');

  for (const inc of incidentsMissingReportStatus) {
    await Incident.updateOne(
      { _id: inc._id },
      { $set: { reportStatus: mapLegacyIncidentToReportStatus(inc.status) } },
    );
  }

  // 2. Backfill jobStatus and assignmentVersion on existing assignments
  const legacyJobMap: Record<string, string> = {
    assigned: 'ASSIGNED',
    accepted: 'ACCEPTED',
    en_route: 'IN_PROGRESS',
    on_site: 'IN_PROGRESS',
    in_progress: 'IN_PROGRESS',
    evidence_submitted: 'COMPLETION_SUBMITTED',
    verification: 'COMPLETION_SUBMITTED',
    completed: 'APPROVED',
    rejected: 'REWORK_REQUIRED',
    reassigned: 'ASSIGNED',
  };
  const assignments = await Assignment.find({
    $or: [{ jobStatus: { $exists: false } }, { assignmentVersion: { $exists: false } }],
  }).select('_id status');

  for (const job of assignments) {
    await Assignment.updateOne(
      { _id: job._id },
      {
        $set: {
          jobStatus: legacyJobMap[job.status] || 'ASSIGNED',
          assignmentVersion: 1,
        },
      },
    );
  }

  // 3. Backfill accountStatus on active users
  await User.updateMany(
    { accountStatus: { $exists: false } },
    { $set: { accountStatus: 'active' } },
  );

  // 4. Normalize department categories
  const depts = await Department.find({});
  for (const dept of depts) {
    const mapped = CANONICAL_DEPT_CATEGORY_MAP[dept.code?.toUpperCase() || ''];
    if (mapped) {
      await Department.updateOne({ _id: dept._id }, { $set: { categories: mapped } });
    }
  }

  // 5. Verify & synchronize known test identities idempotently (no hardcoded default password!)
  const org = await Organization.findOne({ isActive: true }).sort({ createdAt: 1 });
  if (org) {
    const roadDept = await Department.findOne({
      organizationId: org._id,
      code: { $in: ['ROAD', 'ROADS'] },
    });

    for (const identity of KNOWN_IDENTITIES) {
      const existing = await User.findOne({ email: identity.email });
      const effectivePermissions = ROLE_PERMISSIONS[identity.role] || [];
      if (existing) {
        await User.updateOne(
          { _id: existing._id },
          {
            $set: {
              role: identity.role,
              permissions: effectivePermissions,
              isActive: true,
              accountStatus: 'active',
              ...(identity.deptCode && roadDept ? { departmentId: roadDept._id } : {}),
            },
          },
        );
        await AuditLog.create({
          organizationId: existing.organizationId,
          userId: existing._id,
          actorRole: identity.role,
          action: 'MIGRATION_IDENTITY_VERIFIED',
          resource: 'user',
          resourceId: existing._id.toString(),
          after: { role: identity.role, departmentId: roadDept?._id },
          ip: '127.0.0.1',
          requestId: 'migration-script',
          status: 'success',
        });
      } else {
        // Generate an unguessable random credential so no default password ever exists or leaks;
        // admin triggers password reset or supplies BOOTSTRAP_ADMIN_PASSWORD in secure deployment env.
        const initialSecret = process.env.BOOTSTRAP_ACCOUNT_PASSWORD || crypto.randomBytes(24).toString('base64url');
        const passwordHash = await argon2.hash(initialSecret, {
          type: argon2.argon2id,
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 4,
        });
        const created = await User.create({
          organizationId: org._id,
          email: identity.email,
          passwordHash,
          profile: { firstName: identity.firstName, lastName: identity.lastName },
          role: identity.role,
          permissions: effectivePermissions,
          departmentId: identity.deptCode && roadDept ? roadDept._id : undefined,
          skills: identity.role === 'field_worker' ? ['pothole', 'road_damage', 'damaged_sidewalk'] : [],
          availabilityStatus: 'available',
          accountStatus: 'active',
          isActive: true,
          security: {
            mfaEnabled: false,
            emailVerified: true,
            failedLoginAttempts: 0,
            lastPasswordChange: new Date(),
          },
        });
        await AuditLog.create({
          organizationId: org._id,
          userId: created._id,
          actorRole: identity.role,
          action: 'MIGRATION_IDENTITY_PROVISIONED',
          resource: 'user',
          resourceId: created._id.toString(),
          after: { role: identity.role, departmentId: roadDept?._id },
          ip: '127.0.0.1',
          requestId: 'migration-script',
          status: 'success',
        });
      }
    }
  }

  logger.info('✅ Civiora idempotent platform migration completed cleanly');
}

if (process.argv[1]?.includes('migratePlatform')) {
  runPlatformMigration()
    .then(async () => {
      await disconnectDatabase();
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, 'Platform migration failed');
      process.exit(1);
    });
}
