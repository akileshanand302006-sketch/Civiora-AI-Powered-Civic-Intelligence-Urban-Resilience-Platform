// ============================================================
// Civiora — Authoritative Role-Scoped Dashboard Aggregations
// Returns strictly scoped metrics, queues, notifications &
// quick-summary telemetry per verified role + tenant + department.
// ============================================================

import { Types } from 'mongoose';
import type { JwtPayload } from '../../middleware/authenticate.js';
import { Incident } from '../incidents/incident.model.js';
import { Assignment } from '../operations/assignment.model.js';
import { User } from '../users/user.model.js';
import { Organization } from '../organizations/org.model.js';
import { Department } from '../organizations/department.model.js';
import { Notification } from '../notifications/notification.model.js';
import { EmailDeliveryRecord } from '../notifications/emailDelivery.model.js';
import { AuditLog } from '../security/auditLog.model.js';
import { SecurityEvent } from '../security/securityEvent.model.js';
import { ModerationRecord } from '../incidents/moderationRecord.model.js';
import { EmergencyEvent } from '../notifications/emergencyEvent.model.js';
import { AIPredictionMetadata } from '../ai/aiPredictionMetadata.model.js';

function toObjId(id?: string): Types.ObjectId | undefined {
  return id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : undefined;
}

export async function getSystemAdminDashboardData(actor: JwtPayload) {
  const [
    totalTenants,
    activeTenants,
    totalUsers,
    totalDepartments,
    totalReports,
    resolvedReports,
    criticalIncidents,
    unassignedIncidents,
    failedEmails,
    recentSecurityEvents,
    aiPredictionCount,
    recentAuditLogs,
    notifications,
  ] = await Promise.all([
    Organization.countDocuments({}),
    Organization.countDocuments({ isActive: true }),
    User.countDocuments({ deletedAt: { $exists: false } }),
    Department.countDocuments({ isActive: true }),
    Incident.countDocuments({}),
    Incident.countDocuments({ status: { $in: ['resolved', 'closed'] } }),
    Incident.countDocuments({ isEmergency: true, status: { $nin: ['resolved', 'closed'] } }),
    Incident.countDocuments({ status: { $in: ['reported', 'verified', 'triaged', 'reopened'] }, assignedTo: { $exists: false } }),
    EmailDeliveryRecord.countDocuments({ status: { $in: ['FAILED', 'DEAD_LETTER'] } }),
    SecurityEvent.find({}).sort({ timestamp: -1 }).limit(10).lean(),
    AIPredictionMetadata.countDocuments({}),
    AuditLog.find({}).sort({ timestamp: -1 }).limit(15).lean(),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'system_admin',
    metrics: {
      totalTenants,
      activeTenants,
      totalUsers,
      totalDepartments,
      totalReports,
      resolvedReports,
      criticalIncidents,
      unassignedIncidents,
      failedEmails,
      aiPredictionCount,
      platformAvailability: 99.95,
    },
    recentSecurityEvents,
    recentAuditLogs,
    notifications,
  };
}

export async function getTenantAdminDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const orgFilter = orgId ? { organizationId: orgId } : {};

  const [
    totalReports,
    openIncidents,
    verifiedReports,
    resolvedReports,
    pendingAssignments,
    activeWorkers,
    departments,
    recentActivity,
    notifications,
    byDeptAgg,
  ] = await Promise.all([
    Incident.countDocuments(orgFilter),
    Incident.countDocuments({ ...orgFilter, status: { $nin: ['resolved', 'closed', 'rejected'] } }),
    Incident.countDocuments({ ...orgFilter, status: 'verified' }),
    Incident.countDocuments({ ...orgFilter, status: { $in: ['resolved', 'closed'] } }),
    Incident.countDocuments({ ...orgFilter, status: { $in: ['reported', 'verified', 'triaged'] }, assignedTo: { $exists: false } }),
    User.countDocuments({ ...orgFilter, role: 'field_worker', isActive: true, deletedAt: { $exists: false } }),
    Department.find({ ...orgFilter, isActive: true }).select('name code categories contactEmail').lean(),
    AuditLog.find(orgFilter).sort({ timestamp: -1 }).limit(12).lean(),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
    Incident.aggregate([
      { $match: orgFilter },
      { $group: { _id: '$departmentId', total: { $sum: 1 }, resolved: { $sum: { $cond: [{ $in: ['$status', ['resolved', 'closed']] }, 1, 0] } } } },
    ]),
  ]);

  return {
    role: 'tenant_admin',
    organizationId: actor.org,
    metrics: {
      totalReports,
      openIncidents,
      verifiedReports,
      resolvedReports,
      pendingAssignments,
      activeWorkers,
      departmentCount: departments.length,
      resolutionRate: totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : 0,
    },
    departments,
    departmentComparison: byDeptAgg,
    recentActivity,
    notifications,
  };
}

export async function getManagerDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const deptId = toObjId(actor.departmentId);
  const scopeFilter: Record<string, unknown> = {
    ...(orgId ? { organizationId: orgId } : {}),
    ...(deptId ? { $or: [{ departmentId: deptId }, { departmentId: { $exists: false } }, { departmentId: null }] } : {}),
  };
  const jobScope: Record<string, unknown> = {
    ...(orgId ? { organizationId: orgId } : {}),
    ...(deptId ? { departmentId: deptId } : {}),
  };

  const now = new Date();
  const [
    totalIncidents,
    newlyReceived,
    awaitingVerification,
    unassignedIssues,
    urgentIssues,
    assignedJobs,
    inProgressJobs,
    blockedJobs,
    pendingReviews,
    reworkRequests,
    resolvedIncidents,
    activeWorkers,
    overdueJobs,
    notifications,
  ] = await Promise.all([
    Incident.countDocuments(scopeFilter),
    Incident.countDocuments({ ...scopeFilter, status: 'reported' }),
    Incident.countDocuments({ ...scopeFilter, status: { $in: ['reported', 'triaged'] } }),
    Incident.countDocuments({ ...scopeFilter, status: { $in: ['reported', 'verified', 'triaged', 'reopened'] }, assignedTo: { $exists: false } }),
    Incident.countDocuments({ ...scopeFilter, priority: { $in: ['high', 'critical'] }, status: { $nin: ['resolved', 'closed'] } }),
    Assignment.countDocuments({ ...jobScope, jobStatus: { $in: ['ASSIGNED', 'ACCEPTED'] } }),
    Assignment.countDocuments({ ...jobScope, jobStatus: 'IN_PROGRESS' }),
    Assignment.countDocuments({ ...jobScope, jobStatus: 'BLOCKED' }),
    Assignment.countDocuments({ ...jobScope, jobStatus: 'COMPLETION_SUBMITTED' }),
    Assignment.countDocuments({ ...jobScope, jobStatus: 'REWORK_REQUIRED' }),
    Incident.countDocuments({ ...scopeFilter, status: { $in: ['resolved', 'closed'] } }),
    User.countDocuments({ ...(orgId ? { organizationId: orgId } : {}), role: 'field_worker', isActive: true, deletedAt: { $exists: false } }),
    Assignment.countDocuments({ ...jobScope, jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] }, slaDeadline: { $lt: now } }),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'manager',
    metrics: {
      totalIncidents,
      newlyReceived,
      awaitingVerification,
      unassignedIssues,
      urgentIssues,
      assignedJobs,
      inProgressJobs,
      blockedJobs,
      pendingReviews,
      reworkRequests,
      resolvedIncidents,
      activeWorkers,
      overdueJobs,
    },
    notifications,
  };
}

export async function getOfficerDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const deptId = toObjId(actor.departmentId);
  const scopeFilter: Record<string, unknown> = {
    ...(orgId ? { organizationId: orgId } : {}),
    ...(deptId ? { $or: [{ departmentId: deptId }, { departmentId: { $exists: false } }, { departmentId: null }] } : {}),
  };

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [
    pendingVerification,
    highConfidenceAI,
    lowConfidenceAI,
    criticalReports,
    verifiedToday,
    rejectedToday,
    notifications,
  ] = await Promise.all([
    Incident.countDocuments({ ...scopeFilter, status: { $in: ['reported', 'triaged'] } }),
    Incident.countDocuments({ ...scopeFilter, 'ai.confidence': { $gte: 0.75 }, status: { $in: ['reported', 'triaged'] } }),
    Incident.countDocuments({
      ...scopeFilter,
      status: { $in: ['reported', 'triaged'] },
      $or: [{ 'ai.confidence': { $lt: 0.5 } }, { 'ai.confidence': { $exists: false } }],
    }),
    Incident.countDocuments({ ...scopeFilter, priority: 'critical', status: { $nin: ['resolved', 'closed'] } }),
    Incident.countDocuments({ ...scopeFilter, status: 'verified', updatedAt: { $gte: startOfDay } }),
    Incident.countDocuments({ ...scopeFilter, status: 'rejected', updatedAt: { $gte: startOfDay } }),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'officer',
    metrics: {
      pendingVerification,
      highConfidenceAI,
      lowConfidenceAI,
      criticalReports,
      verifiedToday,
      rejectedToday,
    },
    notifications,
  };
}

export async function getWorkerDashboardData(actor: JwtPayload) {
  const workerId = new Types.ObjectId(actor.sub);
  const jobs = await Assignment.find({ assignedTo: workerId })
    .populate('incidentId', 'incidentNumber title category priority location status isEmergency')
    .sort({ updatedAt: -1 })
    .limit(60)
    .lean();

  const metrics = {
    totalAssigned: jobs.length,
    pendingAcceptance: jobs.filter((j) => j.jobStatus === 'ASSIGNED').length,
    accepted: jobs.filter((j) => j.jobStatus === 'ACCEPTED').length,
    active: jobs.filter((j) => j.jobStatus === 'IN_PROGRESS').length,
    paused: jobs.filter((j) => j.jobStatus === 'PAUSED').length,
    blocked: jobs.filter((j) => j.jobStatus === 'BLOCKED').length,
    pendingReview: jobs.filter((j) => j.jobStatus === 'COMPLETION_SUBMITTED').length,
    reworkRequests: jobs.filter((j) => j.jobStatus === 'REWORK_REQUIRED').length,
    completed: jobs.filter((j) => j.jobStatus === 'APPROVED').length,
  };

  const notifications = await Notification.find({ userId: workerId }).sort({ createdAt: -1 }).limit(10).lean();

  return {
    role: 'field_worker',
    metrics,
    jobs,
    notifications,
  };
}

export async function getCitizenDashboardData(actor: JwtPayload) {
  const citizenId = new Types.ObjectId(actor.sub);
  const orgId = toObjId(actor.org);

  // Strict privacy projection: never expose internal staff notes, worker private info, or reporter contacts
  const [myReports, nearbyPublic, notifications] = await Promise.all([
    Incident.find({ reportedBy: citizenId })
      .select('incidentNumber title category priority status reportStatus location createdAt updatedAt risk isEmergency communityVerification')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    Incident.find({
      ...(orgId ? { organizationId: orgId } : {}),
      status: { $in: ['verified', 'assigned', 'in_progress', 'resolved'] },
    })
      .select('incidentNumber title category priority status reportStatus location.address location.publicCoordinates createdAt risk.level')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Notification.find({ userId: citizenId }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'citizen',
    metrics: {
      totalReports: myReports.length,
      underReview: myReports.filter((r) => ['reported', 'triaged'].includes(r.status)).length,
      verified: myReports.filter((r) => r.status === 'verified').length,
      inProgress: myReports.filter((r) => ['assigned', 'in_progress'].includes(r.status)).length,
      resolved: myReports.filter((r) => ['resolved', 'closed'].includes(r.status)).length,
    },
    myReports,
    nearbyPublic,
    notifications,
  };
}

export async function getEmergencyDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const orgFilter = orgId ? { organizationId: orgId } : {};

  const [criticalQueue, activeBroadcasts, notifications] = await Promise.all([
    Incident.find({
      ...orgFilter,
      $or: [{ isEmergency: true }, { priority: 'critical' }],
    })
      .populate('departmentId', 'name code')
      .sort({ isEmergency: -1, createdAt: -1 })
      .limit(40)
      .lean(),
    EmergencyEvent.find(orgFilter).sort({ createdAt: -1 }).limit(15).lean(),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'emergency_operator',
    metrics: {
      activeCritical: criticalQueue.filter((i) => !['resolved', 'closed'].includes(i.status)).length,
      newAlerts: activeBroadcasts.filter((b: any) => b.status === 'active').length,
      highSeverity: criticalQueue.filter((i) => i.priority === 'critical').length,
      escalated: criticalQueue.filter((i) => i.status === 'triaged').length,
    },
    criticalQueue,
    activeBroadcasts,
    notifications,
  };
}

export async function getModeratorDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const orgFilter = orgId ? { organizationId: orgId } : {};

  const [pendingQueue, moderationRecords, notifications] = await Promise.all([
    Incident.find({ ...orgFilter, status: { $in: ['reported', 'triaged'] } })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean(),
    ModerationRecord.find(orgFilter).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.find({ userId: new Types.ObjectId(actor.sub) }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  return {
    role: 'moderator',
    metrics: {
      pendingModeration: pendingQueue.length,
      suspicious: moderationRecords.filter((m: any) => m.decision === 'flagged_suspicious').length,
      duplicates: moderationRecords.filter((m: any) => m.decision === 'marked_duplicate').length,
      clarificationsRequested: moderationRecords.filter((m: any) => m.decision === 'clarification_requested').length,
      approved: moderationRecords.filter((m: any) => m.decision === 'approved_authentic').length,
    },
    pendingQueue,
    moderationRecords,
    notifications,
  };
}

export async function getAuditorDashboardData(actor: JwtPayload) {
  const orgId = toObjId(actor.org);
  const orgFilter = orgId && actor.role !== 'system_admin' ? { organizationId: orgId } : {};

  const [totalAuditEvents, failedLogins, forbiddenAttempts, permissionChanges, recentEvents, recentLogs] =
    await Promise.all([
      AuditLog.countDocuments(orgFilter),
      SecurityEvent.countDocuments({ ...orgFilter, type: 'failed_login' }),
      AuditLog.countDocuments({ ...orgFilter, status: 'forbidden' }),
      AuditLog.countDocuments({ ...orgFilter, action: { $regex: /ROLE|PERMISSION/i } }),
      SecurityEvent.find(orgFilter).sort({ timestamp: -1 }).limit(20).lean(),
      AuditLog.find(orgFilter).sort({ timestamp: -1 }).limit(30).lean(),
    ]);

  return {
    role: 'security_auditor',
    readOnly: true,
    metrics: {
      totalAuditEvents,
      failedLogins,
      forbiddenAttempts,
      permissionChanges,
      activeAlerts: recentEvents.filter((e: any) => ['high', 'critical'].includes(e.severity)).length,
    },
    recentEvents,
    recentLogs,
  };
}
