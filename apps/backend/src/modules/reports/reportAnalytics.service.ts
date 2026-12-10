// ============================================================
// Civiora — Role-Scoped Real MongoDB Report Analytics & Dataset Builder
// Aggregates authentic Incident, Assignment, WorkSession, Resolution,
// AI Prediction, Department, Worker & Security Audit records
// ============================================================

import { Types } from 'mongoose';
import type { IntelligenceReportType } from '@civicpulse/shared';
import { Incident } from '../incidents/incident.model.js';
import { Assignment } from '../operations/assignment.model.js';
import { WorkSession } from '../operations/workSession.model.js';
import { AuditLog } from '../security/auditLog.model.js';
import { User } from '../users/user.model.js';
import { Department } from '../organizations/department.model.js';
import type { JwtPayload } from '../../middleware/authenticate.js';
import { BadRequestError, ForbiddenError } from '../../utils/errors.js';

export interface ReportFilterInput {
  startDate?: string;
  endDate?: string;
  period?: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'custom';
  organizationId?: string;
  departmentId?: string;
  ward?: string;
  category?: string;
  severity?: string;
  reportStatus?: string;
  jobStatus?: string;
  completionStatus?: string;
  workerId?: string;
  priority?: string;
  slaState?: 'all' | 'breached' | 'on_track';
  incidentId?: string;
}

export interface CompiledReportDataset {
  reportTitle: string;
  reportType: IntelligenceReportType;
  confidentialityLevel: 'PUBLIC_SAFE' | 'INTERNAL_MUNICIPAL' | 'RESTRICTED_AUDIT';
  generatedAt: string;
  periodLabel: string;
  filtersApplied: Record<string, unknown>;
  includedSections: string[];
  summary: {
    totalReports: number;
    resolvedReports: number;
    pendingReports: number;
    reopenedReports: number;
    totalAssignments: number;
    completedJobs: number;
    pendingReviews: number;
    reworkRequests: number;
    overdueJobs: number;
    avgResolutionHours: number;
    slaComplianceRate: number;
    completionApprovalRate: number;
    reworkRate: number;
  };
  distributions: {
    byCategory: Array<{ label: string; count: number }>;
    bySeverity: Array<{ label: string; count: number }>;
    byDepartment: Array<{ label: string; count: number; resolved: number }>;
    byWard: Array<{ label: string; count: number }>;
    byStatus: Array<{ label: string; count: number }>;
    monthlyTrends: Array<{ month: string; reported: number; resolved: number }>;
  };
  workerPerformance: Array<{
    workerId: string;
    workerName: string;
    department: string;
    assigned: number;
    accepted: number;
    completed: number;
    pending: number;
    declined: number;
    reworkCount: number;
    overdue: number;
    avgActiveMinutes: number;
    evidenceRatePct: number;
  }>;
  incidentRecords: Array<{
    incidentNumber: string;
    title: string;
    category: string;
    aiSuggestedCategory: string;
    aiConfidence: number | null;
    severity: string;
    priority: string;
    status: string;
    department: string;
    ward: string;
    address: string;
    assignedWorker: string;
    createdAt: string;
    resolvedAt: string;
    slaBreached: boolean;
  }>;
  assignmentRecords: Array<{
    jobId: string;
    incidentNumber: string;
    workerName: string;
    department: string;
    jobStatus: string;
    priority: string;
    reviewStatus: string;
    reworkCount: number;
    slaDeadline: string;
    completedAt: string;
  }>;
  auditRecords: Array<{
    timestamp: string;
    action: string;
    actorRole: string;
    resource: string;
    resourceId: string;
    reason: string;
  }>;
  dataNotes: string[];
}

export function assertCanGenerateReportType(role: string, reportType: IntelligenceReportType): void {
  const r = role.toLowerCase();
  if (reportType === 'audit_security') {
    if (!['system_admin', 'tenant_admin', 'security_auditor'].includes(r)) {
      throw new ForbiddenError('Security and audit reports require System Admin, Tenant Admin, or Security Auditor authorization.');
    }
    return;
  }
  if (r === 'citizen' && !['citizen_report', 'incident_resolution'].includes(reportType)) {
    throw new ForbiddenError('Citizens may only generate Citizen Incident or Incident Resolution reports for their own submissions.');
  }
  if (r === 'field_worker' && !['worker_performance', 'citizen_report', 'incident_resolution'].includes(reportType)) {
    throw new ForbiddenError('Field Workers may only generate personal Field Worker Performance or assigned Incident reports.');
  }
  if ((r === 'manager' || r === 'officer') && reportType === 'municipal_intelligence') {
    // Allowed scoped strictly to their department/tenant
    return;
  }
}

export async function compileReportDataset(
  actor: JwtPayload,
  reportType: IntelligenceReportType,
  rawFilters: ReportFilterInput = {},
): Promise<CompiledReportDataset> {
  assertCanGenerateReportType(actor.role, reportType);

  // Enforce strict tenant isolation: non-system_admin can NEVER query another tenant
  const scopedOrgId =
    actor.role === 'system_admin' && rawFilters.organizationId && Types.ObjectId.isValid(rawFilters.organizationId)
      ? rawFilters.organizationId
      : actor.org;

  // Validate date bounds & apply period defaults
  const now = new Date();
  let startDate: Date | undefined = rawFilters.startDate ? new Date(rawFilters.startDate) : undefined;
  let endDate: Date | undefined = rawFilters.endDate ? new Date(rawFilters.endDate) : undefined;
  if (startDate && Number.isNaN(startDate.getTime())) throw new BadRequestError('Invalid startDate format');
  if (endDate && Number.isNaN(endDate.getTime())) throw new BadRequestError('Invalid endDate format');
  if (startDate && endDate && startDate > endDate) {
    throw new BadRequestError('startDate must be earlier than or equal to endDate');
  }

  if (!startDate && rawFilters.period && rawFilters.period !== 'custom') {
    const daysBack =
      rawFilters.period === 'daily'
        ? 1
        : rawFilters.period === 'weekly'
        ? 7
        : rawFilters.period === 'monthly'
        ? 30
        : 90;
    startDate = new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000);
  }

  // Build strict role-scoped incident filter
  const incidentMatch: Record<string, any> = {};
  if (scopedOrgId && Types.ObjectId.isValid(scopedOrgId)) {
    incidentMatch.organizationId = new Types.ObjectId(scopedOrgId);
  }

  if (actor.role === 'citizen') {
    incidentMatch.reportedBy = new Types.ObjectId(actor.sub);
  } else if (actor.role === 'field_worker') {
    incidentMatch.assignedTo = new Types.ObjectId(actor.sub);
  } else if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId && Types.ObjectId.isValid(actor.departmentId)) {
    incidentMatch.$or = [
      { departmentId: new Types.ObjectId(actor.departmentId) },
      { departmentId: { $exists: false } },
      { departmentId: null },
    ];
  } else if (rawFilters.departmentId && Types.ObjectId.isValid(rawFilters.departmentId)) {
    incidentMatch.departmentId = new Types.ObjectId(rawFilters.departmentId);
  }

  if (rawFilters.incidentId && Types.ObjectId.isValid(rawFilters.incidentId)) {
    incidentMatch._id = new Types.ObjectId(rawFilters.incidentId);
  }
  if (rawFilters.category && rawFilters.category !== 'all') incidentMatch.category = rawFilters.category;
  if (rawFilters.priority && rawFilters.priority !== 'all') incidentMatch.priority = rawFilters.priority;
  if (rawFilters.severity && rawFilters.severity !== 'all') incidentMatch['risk.level'] = rawFilters.severity;
  if (rawFilters.reportStatus && rawFilters.reportStatus !== 'all') incidentMatch.status = rawFilters.reportStatus;
  if (rawFilters.slaState === 'breached') incidentMatch['sla.breached'] = true;
  if (rawFilters.slaState === 'on_track') incidentMatch['sla.breached'] = { $ne: true };
  if (rawFilters.ward && rawFilters.ward.trim()) {
    const escapedWard = rawFilters.ward.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    incidentMatch['location.address'] = { $regex: escapedWard, $options: 'i' };
  }
  if (startDate || endDate) {
    incidentMatch.createdAt = {
      ...(startDate ? { $gte: startDate } : {}),
      ...(endDate ? { $lte: endDate } : {}),
    };
  }

  const MAX_RECORDS = 500;
  const incidents = await Incident.find(incidentMatch)
    .populate('departmentId', 'name code')
    .populate('assignedTo', 'profile email')
    .sort({ createdAt: -1 })
    .limit(MAX_RECORDS)
    .lean();

  const incidentIds = incidents.map((i: any) => i._id);
  const assignmentQuery: Record<string, any> =
    incidentIds.length > 0 ? { incidentId: { $in: incidentIds } } : { _id: { $in: [] } };
  if (actor.role === 'field_worker') assignmentQuery.assignedTo = new Types.ObjectId(actor.sub);
  if (rawFilters.workerId && Types.ObjectId.isValid(rawFilters.workerId) && actor.role !== 'citizen' && actor.role !== 'field_worker') {
    assignmentQuery.assignedTo = new Types.ObjectId(rawFilters.workerId);
  }
  if (rawFilters.jobStatus && rawFilters.jobStatus !== 'all') {
    assignmentQuery.jobStatus = rawFilters.jobStatus;
  }

  const [assignments, sessions, departments, workers] = await Promise.all([
    Assignment.find(assignmentQuery)
      .populate('assignedTo', 'profile email departmentId')
      .populate('departmentId', 'name code')
      .populate('incidentId', 'incidentNumber')
      .sort({ updatedAt: -1 })
      .limit(MAX_RECORDS)
      .lean(),
    incidentIds.length > 0
      ? WorkSession.find({ incidentId: { $in: incidentIds } }).lean()
      : Promise.resolve([]),
    scopedOrgId && Types.ObjectId.isValid(scopedOrgId)
      ? Department.find({ organizationId: new Types.ObjectId(scopedOrgId) }).select('name code').lean()
      : Promise.resolve([]),
    scopedOrgId && Types.ObjectId.isValid(scopedOrgId) && actor.role !== 'citizen'
      ? User.find({
          organizationId: new Types.ObjectId(scopedOrgId),
          role: 'field_worker',
          ...(actor.role === 'field_worker' ? { _id: new Types.ObjectId(actor.sub) } : {}),
          deletedAt: { $exists: false },
        })
          .populate('departmentId', 'name')
          .select('profile email departmentId')
          .lean()
      : Promise.resolve([]),
  ]);

  let auditLogs: any[] = [];
  if (['system_admin', 'tenant_admin', 'security_auditor'].includes(actor.role) && reportType === 'audit_security') {
    const auditFilter: Record<string, any> = {};
    if (actor.role !== 'system_admin' && scopedOrgId && Types.ObjectId.isValid(scopedOrgId)) {
      auditFilter.organizationId = new Types.ObjectId(scopedOrgId);
    }
    if (startDate || endDate) {
      auditFilter.timestamp = { ...(startDate ? { $gte: startDate } : {}), ...(endDate ? { $lte: endDate } : {}) };
    }
    auditLogs = await AuditLog.find(auditFilter).sort({ timestamp: -1 }).limit(300).lean();
  }

  // Real aggregations
  const totalReports = incidents.length;
  const resolvedList = incidents.filter((i: any) => ['resolved', 'closed'].includes(i.status));
  const resolvedReports = resolvedList.length;
  const reopenedReports = incidents.filter((i: any) => i.status === 'reopened').length;
  const pendingReports = Math.max(0, totalReports - resolvedReports);

  let resolutionHoursSum = 0;
  let resolutionMeasuredCount = 0;
  for (const inc of resolvedList as any[]) {
    const resolvedAt = inc.resolution?.resolvedAt ? new Date(inc.resolution.resolvedAt).getTime() : 0;
    const createdAt = inc.createdAt ? new Date(inc.createdAt).getTime() : 0;
    if (resolvedAt > createdAt) {
      resolutionHoursSum += (resolvedAt - createdAt) / (1000 * 60 * 60);
      resolutionMeasuredCount++;
    }
  }
  const avgResolutionHours =
    resolutionMeasuredCount > 0 ? Math.round((resolutionHoursSum / resolutionMeasuredCount) * 10) / 10 : 0;

  const totalAssignments = assignments.length;
  const completedJobs = assignments.filter((a: any) => a.jobStatus === 'APPROVED').length;
  const pendingReviews = assignments.filter((a: any) => a.jobStatus === 'COMPLETION_SUBMITTED').length;
  const reworkRequests = assignments.reduce((acc: number, a: any) => acc + (Number(a.reworkCount) || 0), 0);
  const overdueJobs = assignments.filter(
    (a: any) => a.slaDeadline && new Date(a.slaDeadline) < now && !['APPROVED', 'CANCELLED'].includes(a.jobStatus),
  ).length;

  const breachedIncidents = incidents.filter((i: any) => i.sla?.breached).length;
  const slaComplianceRate =
    totalReports > 0 ? Math.max(0, Math.round(((totalReports - breachedIncidents) / totalReports) * 1000) / 10) : 100;

  const totalReviewed = completedJobs + assignments.filter((a: any) => a.reworkCount > 0).length;
  const completionApprovalRate = totalReviewed > 0 ? Math.round((completedJobs / totalReviewed) * 1000) / 10 : 100;
  const reworkRate = totalAssignments > 0 ? Math.round((assignments.filter((a: any) => (a.reworkCount || 0) > 0).length / totalAssignments) * 1000) / 10 : 0;

  // Distributions
  const catCounts = new Map<string, number>();
  const sevCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  const wardCounts = new Map<string, number>();
  const deptStats = new Map<string, { count: number; resolved: number }>();
  const monthMap = new Map<string, { reported: number; resolved: number }>();

  for (const d of departments as any[]) {
    deptStats.set(d.name, { count: 0, resolved: 0 });
  }

  for (const inc of incidents as any[]) {
    catCounts.set(inc.category || 'other', (catCounts.get(inc.category || 'other') || 0) + 1);
    const sev = inc.risk?.level || inc.priority || 'medium';
    sevCounts.set(sev, (sevCounts.get(sev) || 0) + 1);
    statusCounts.set(inc.status || 'reported', (statusCounts.get(inc.status || 'reported') || 0) + 1);

    const addrParts = String(inc.location?.address || 'City Zone')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ward = inc.location?.ward || addrParts[0] || 'Central Ward';
    wardCounts.set(ward, (wardCounts.get(ward) || 0) + 1);

    const deptName = inc.departmentId?.name || 'Unassigned Dept';
    const dRec = deptStats.get(deptName) || { count: 0, resolved: 0 };
    dRec.count += 1;
    if (['resolved', 'closed'].includes(inc.status)) dRec.resolved += 1;
    deptStats.set(deptName, dRec);

    const dt = inc.createdAt ? new Date(inc.createdAt) : now;
    const mKey = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const mRec = monthMap.get(mKey) || { reported: 0, resolved: 0 };
    mRec.reported += 1;
    if (['resolved', 'closed'].includes(inc.status)) mRec.resolved += 1;
    monthMap.set(mKey, mRec);
  }

  // Worker performance map
  const workerPerformance = (workers as any[]).map((w) => {
    const wId = String(w._id);
    const wJobs = assignments.filter((a: any) => String(a.assignedTo?._id || a.assignedTo) === wId);
    const wSessions = sessions.filter((s: any) => String(s.workerId) === wId);
    const completed = wJobs.filter((a: any) => a.jobStatus === 'APPROVED').length;
    const declined = wJobs.filter((a: any) => a.jobStatus === 'DECLINED').length;
    const accepted = wJobs.filter((a: any) => !['ASSIGNED', 'DECLINED', 'UNASSIGNED'].includes(a.jobStatus)).length;
    const pending = wJobs.filter((a: any) => !['APPROVED', 'CANCELLED', 'DECLINED'].includes(a.jobStatus)).length;
    const reworkCount = wJobs.reduce((sum: number, a: any) => sum + (a.reworkCount || 0), 0);
    const overdue = wJobs.filter(
      (a: any) => a.slaDeadline && new Date(a.slaDeadline) < now && !['APPROVED', 'CANCELLED'].includes(a.jobStatus),
    ).length;
    const activeMinsList = wSessions
      .filter((s: any) => typeof s.activeWorkSeconds === 'number' && s.activeWorkSeconds > 0)
      .map((s: any) => s.activeWorkSeconds / 60);
    const avgActiveMinutes =
      activeMinsList.length > 0 ? Math.round(activeMinsList.reduce((a, b) => a + b, 0) / activeMinsList.length) : 0;
    const withEvidence = wJobs.filter(
      (a: any) =>
        (a.resolutionEvidence && a.resolutionEvidence.length > 0) ||
        (a.completionSubmission?.afterPhotos && a.completionSubmission.afterPhotos.length > 0),
    ).length;
    const evidenceRatePct = wJobs.length > 0 ? Math.round((withEvidence / wJobs.length) * 100) : 0;

    return {
      workerId: wId,
      workerName: w.profile ? `${w.profile.firstName || ''} ${w.profile.lastName || ''}`.trim() : w.email,
      department: w.departmentId?.name || 'Field Ops',
      assigned: wJobs.length,
      accepted,
      completed,
      pending,
      declined,
      reworkCount,
      overdue,
      avgActiveMinutes,
      evidenceRatePct,
    };
  });

  const isAuditor = actor.role === 'security_auditor';

  const incidentRecords = incidents.map((i: any) => ({
    incidentNumber: i.incidentNumber,
    title: isAuditor ? '[Redacted Title]' : i.title,
    category: i.category,
    aiSuggestedCategory: i.ai?.category || 'N/A',
    aiConfidence: typeof i.ai?.confidence === 'number' ? Math.round(i.ai.confidence * 1000) / 10 : null,
    severity: i.risk?.level || i.priority || 'medium',
    priority: i.priority || 'medium',
    status: i.status,
    department: i.departmentId?.name || 'Unrouted',
    ward: i.location?.ward || String(i.location?.address || '').split(',')[0]?.trim() || 'Municipal Zone',
    address: isAuditor ? '[Protected Location]' : i.location?.address || 'N/A',
    assignedWorker: i.assignedTo?.profile
      ? `${i.assignedTo.profile.firstName || ''} ${i.assignedTo.profile.lastName || ''}`.trim()
      : i.assignedTo?.email || 'Unassigned',
    createdAt: i.createdAt ? new Date(i.createdAt).toISOString() : '',
    resolvedAt: i.resolution?.resolvedAt ? new Date(i.resolution.resolvedAt).toISOString() : '',
    slaBreached: Boolean(i.sla?.breached),
  }));

  const assignmentRecords = assignments.map((a: any) => ({
    jobId: String(a._id),
    incidentNumber: a.incidentId?.incidentNumber || 'N/A',
    workerName: a.assignedTo?.profile
      ? `${a.assignedTo.profile.firstName || ''} ${a.assignedTo.profile.lastName || ''}`.trim()
      : a.assignedTo?.email || 'Unassigned',
    department: a.departmentId?.name || 'General Ops',
    jobStatus: a.jobStatus || a.status,
    priority: a.priority || 'medium',
    reviewStatus: a.completionSubmission?.reviewStatus || 'NONE',
    reworkCount: a.reworkCount || 0,
    slaDeadline: a.slaDeadline ? new Date(a.slaDeadline).toISOString() : '',
    completedAt: a.completedAt ? new Date(a.completedAt).toISOString() : '',
  }));

  const auditRecords = auditLogs.map((l: any) => ({
    timestamp: l.timestamp ? new Date(l.timestamp).toISOString() : '',
    action: l.action,
    actorRole: l.actorRole || 'system',
    resource: l.resource || 'record',
    resourceId: l.resourceId || '',
    reason: l.reason || '',
  }));

  const TITLE_MAP: Record<IntelligenceReportType, string> = {
    citizen_report: 'Citizen Civic Incident Report',
    department_operational: 'Department Operational Performance Report',
    worker_performance: 'Field Worker Contextual Performance Report',
    municipal_intelligence: 'Municipal Urban Resilience Intelligence Report',
    incident_resolution: 'Verified Incident Resolution Dossier',
    ai_analysis: 'AI Computer Vision & Triage Accuracy Report',
    audit_security: 'Security Governance & Immutable Audit Report',
  };

  const confidentialityLevel =
    reportType === 'audit_security'
      ? 'RESTRICTED_AUDIT'
      : ['citizen_report', 'incident_resolution'].includes(reportType) && actor.role === 'citizen'
      ? 'PUBLIC_SAFE'
      : 'INTERNAL_MUNICIPAL';

  return {
    reportTitle: TITLE_MAP[reportType],
    reportType,
    confidentialityLevel,
    generatedAt: now.toISOString(),
    periodLabel:
      startDate || endDate
        ? `${startDate ? startDate.toISOString().slice(0, 10) : 'Inception'} to ${endDate ? endDate.toISOString().slice(0, 10) : now.toISOString().slice(0, 10)}`
        : 'All Recorded History',
    filtersApplied: rawFilters as Record<string, unknown>,
    includedSections: [
      'Executive Summary',
      'Key Performance Indicators',
      'Incident Distribution',
      'Department & Ward Breakdown',
      'Worker Operations',
      'Assignment & Completion Workflow',
      ...(reportType === 'audit_security' ? ['Security Audit Events'] : []),
      'Methodology & Data Source Notes',
    ],
    summary: {
      totalReports,
      resolvedReports,
      pendingReports,
      reopenedReports,
      totalAssignments,
      completedJobs,
      pendingReviews,
      reworkRequests,
      overdueJobs,
      avgResolutionHours,
      slaComplianceRate,
      completionApprovalRate,
      reworkRate,
    },
    distributions: {
      byCategory: Array.from(catCounts.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      bySeverity: Array.from(sevCounts.entries()).map(([label, count]) => ({ label, count })),
      byDepartment: Array.from(deptStats.entries()).map(([label, v]) => ({ label, count: v.count, resolved: v.resolved })),
      byWard: Array.from(wardCounts.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 15),
      byStatus: Array.from(statusCounts.entries()).map(([label, count]) => ({ label, count })),
      monthlyTrends: Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, v]) => ({ month, reported: v.reported, resolved: v.resolved })),
    },
    workerPerformance,
    incidentRecords,
    assignmentRecords,
    auditRecords,
    dataNotes: [
      'All metrics are aggregated live from verified MongoDB collections (Incident, Assignment, WorkSession, ResolutionDocument).',
      'AI model predictions represent decision-support suggestions unless explicitly marked human-verified.',
      'Field worker metrics present contextual workload, active repair minutes excluding pause intervals, and evidence submission rates.',
    ],
  };
}
