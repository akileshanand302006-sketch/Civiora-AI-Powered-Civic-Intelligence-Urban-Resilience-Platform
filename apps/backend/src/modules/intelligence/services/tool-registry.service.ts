// ============================================================
// Civiora Intelligence — Modular Zod-Validated Tool Registry
// Strictly binds every tool to RBAC roles, permissions, tenant/dept
// scope, risk level, human-approval gates, and audit logging.
// ============================================================

import { z } from 'zod';
import { Types } from 'mongoose';
import crypto from 'crypto';
import {
  ALL_ROLES,
  PERMISSIONS,
  REPORT_FORMAT_SPECS,
  ROLES,
  generateReportFilename,
  type AgentRiskLevel,
  type AgentSourceReference,
  type AgentToolCategory,
  type AgentToolDescriptor,
  type GenerativeUICard,
  type IntelligenceReportType,
  type ReportFormat,
  type Role,
} from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { Incident } from '../../incidents/incident.model.js';
import { Assignment } from '../../operations/assignment.model.js';
import { AuditLog } from '../../security/auditLog.model.js';
import { SecurityEvent } from '../../security/securityEvent.model.js';
import { Notification } from '../../notifications/notification.model.js';
import { EmailDeliveryRecord } from '../../notifications/emailDelivery.model.js';
import { GeneratedReport } from '../../reports/generatedReport.model.js';
import * as incidentService from '../../incidents/incident.service.js';
import * as lifecycle from '../../operations/jobLifecycle.service.js';
import { compileReportDataset } from '../../reports/reportAnalytics.service.js';
import { generateReportBufferByFormat } from '../../reports/multiFormatGenerators.service.js';
import { dispatchRoleNotifications } from '../../notifications/notificationDispatcher.service.js';
import { retryFailedEmailDelivery } from '../../notifications/emailNotification.service.js';
import { recordAuditLog } from '../../security/audit.service.js';
import { ForbiddenError, NotFoundError, UnprocessableError } from '../../../utils/errors.js';
import {
  assertActorCanRunTool,
  getCanonicalActorRole,
  isToolPermittedForActor,
  sanitizeToolOutput,
} from './permission.service.js';

export interface ToolExecutionContext {
  actor: JwtPayload;
  conversationId?: string;
  approvedBypass?: boolean;
}

export interface ToolExecutionOutcome {
  data: unknown;
  summary: string;
  uiCards?: GenerativeUICard[];
  sources?: AgentSourceReference[];
}

export interface AgentToolDefinition<TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  category: AgentToolCategory;
  riskLevel: AgentRiskLevel;
  requiresApproval: boolean;
  requiredPermissions: string[];
  allowedRoles: Role[];
  schema: TSchema;
  describeApproval?: (
    ctx: ToolExecutionContext,
    args: z.infer<TSchema>,
  ) => Promise<{
    resourceType: string;
    resourceId: string;
    actionTitle: string;
    explanation: string;
    currentState: string;
    proposedState: string;
    impactSummary: string;
    recipients?: string[];
  }>;
  handler: (ctx: ToolExecutionContext, args: z.infer<TSchema>) => Promise<ToolExecutionOutcome>;
}

const ALL_STAFF_ROLES: Role[] = [
  ROLES.SYSTEM_ADMIN,
  ROLES.TENANT_ADMIN,
  ROLES.MANAGER,
  ROLES.OFFICER,
  ROLES.EMERGENCY_OPERATOR,
  ROLES.MODERATOR,
];

function serializeIncidentCardItem(inc: any) {
  return {
    id: String(inc._id || inc.id),
    incidentNumber: String(inc.incidentNumber || ''),
    title: String(inc.title || 'Untitled Incident'),
    category: String(inc.category || 'other'),
    severity: String(inc.risk?.level || inc.priority || 'medium'),
    priority: String(inc.priority || 'medium'),
    status: String(inc.status || 'reported'),
    reportStatus: inc.reportStatus ? String(inc.reportStatus) : undefined,
    address: String(inc.location?.address || 'Address unavailable'),
    createdAt: inc.createdAt ? new Date(inc.createdAt).toISOString() : new Date().toISOString(),
    aiConfidence: typeof inc.ai?.confidence === 'number' ? inc.ai.confidence : null,
    isEmergency: Boolean(inc.isEmergency),
    coordinates: Array.isArray(inc.location?.coordinates) && inc.location.coordinates.length === 2
      ? ([Number(inc.location.coordinates[0]), Number(inc.location.coordinates[1])] as [number, number])
      : undefined,
  };
}

async function resolveIncidentByIdOrNumber(idOrNum: string, actor: JwtPayload) {
  const role = getCanonicalActorRole(actor);
  const query: Record<string, unknown> = Types.ObjectId.isValid(idOrNum)
    ? { _id: new Types.ObjectId(idOrNum) }
    : { incidentNumber: idOrNum.trim().toUpperCase() };

  const inc = await Incident.findOne(query).lean();
  if (!inc) throw new NotFoundError('Incident', idOrNum);
  if (role !== 'system_admin' && String(inc.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Access denied: incident belongs to another tenant');
  }
  if (role === 'citizen' && String(inc.reportedBy) !== String(actor.sub)) {
    throw new ForbiddenError('Citizens can only inspect their own submitted reports');
  }
  if ((role === 'manager' || role === 'officer') && actor.departmentId && inc.departmentId && String(inc.departmentId) !== String(actor.departmentId)) {
    throw new ForbiddenError('Access denied: incident is outside your department scope');
  }
  return inc;
}

const TOOLS: AgentToolDefinition<any>[] = [
  // ── A. REPORT TOOLS ──────────────────────────────────────────────────────────
  {
    name: 'searchReports',
    description:
      'Search real municipal civic reports/incidents scoped strictly to the caller role, tenant, department, or citizen ownership.',
    category: 'reports',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [
      PERMISSIONS.REPORTS_READ_OWN,
      PERMISSIONS.REPORTS_READ_DEPARTMENT,
      PERMISSIONS.REPORTS_READ_TENANT,
    ],
    allowedRoles: ALL_ROLES,
    schema: z.object({
      category: z.string().optional(),
      status: z.string().optional(),
      priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
      emergencyOnly: z.boolean().optional(),
      search: z.string().max(120).optional(),
      limit: z.number().int().min(1).max(25).optional(),
    }),
    handler: async ({ actor }, args) => {
      const role = getCanonicalActorRole(actor);
      const match: Record<string, unknown> = {};
      if (role !== 'system_admin' && Types.ObjectId.isValid(actor.org)) {
        match.organizationId = new Types.ObjectId(actor.org);
      }
      if (role === 'citizen') {
        match.reportedBy = new Types.ObjectId(actor.sub);
      } else if (role === 'field_worker') {
        match.assignedTo = new Types.ObjectId(actor.sub);
      } else if ((role === 'manager' || role === 'officer') && actor.departmentId && Types.ObjectId.isValid(actor.departmentId)) {
        match.$or = [
          { departmentId: new Types.ObjectId(actor.departmentId) },
          { departmentId: { $exists: false } },
          { departmentId: null },
        ];
      }

      if (args.category) match.category = new RegExp(args.category.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      if (args.status) {
        if (args.status === 'unresolved' || args.status === 'open') {
          match.status = { $nin: ['resolved', 'closed', 'rejected'] };
        } else {
          match.status = args.status;
        }
      }
      if (args.priority) match.priority = args.priority;
      if (args.emergencyOnly) match.isEmergency = true;
      if (args.search) {
        const rx = new RegExp(args.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        match.$and = [
          ...(Array.isArray(match.$and) ? (match.$and as any[]) : []),
          { $or: [{ title: rx }, { description: rx }, { incidentNumber: rx }, { 'location.address': rx }] },
        ];
      }

      const docs = await Incident.find(match)
        .sort({ isEmergency: -1, createdAt: -1 })
        .limit(args.limit ?? 10)
        .lean();

      const items = docs.map(serializeIncidentCardItem);
      return {
        data: { count: items.length, incidents: items },
        summary: `Found ${items.length} matching civic report(s) in your authorized scope.`,
        uiCards: [
          {
            type: 'incident_list',
            title: args.emergencyOnly ? 'Critical Emergency Incidents' : 'Matching Civic Reports',
            subtitle: `Role-scoped query • ${items.length} record(s)`,
            incidents: items,
          },
        ],
        sources: items.slice(0, 5).map((it) => ({
          id: it.id,
          type: 'incident',
          label: `${it.incidentNumber} — ${it.title}`,
          route: `/live-map?incident=${it.id}`,
        })),
      };
    },
  },
  {
    name: 'getReportDetails',
    description: 'Fetch complete authorized details and timeline summary of a specific incident by ID or incident number.',
    category: 'reports',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [
      PERMISSIONS.REPORTS_READ_OWN,
      PERMISSIONS.REPORTS_READ_DEPARTMENT,
      PERMISSIONS.REPORTS_READ_TENANT,
    ],
    allowedRoles: ALL_ROLES,
    schema: z.object({ incidentId: z.string().min(3) }),
    handler: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const item = serializeIncidentCardItem(inc);
      const assignment = await Assignment.findOne({ incidentId: inc._id })
        .sort({ createdAt: -1 })
        .populate('assignedTo', 'profile email')
        .lean();

      return {
        data: {
          incident: item,
          description: inc.description,
          assignedWorker: assignment?.assignedTo ? (assignment.assignedTo as any).email : null,
          jobStatus: assignment?.jobStatus || null,
        },
        summary: `Loaded ${item.incidentNumber} (${item.category}, ${item.priority} priority, status: ${item.status}).`,
        uiCards: [
          {
            type: 'incident_list',
            title: `Incident Dossier • ${item.incidentNumber}`,
            subtitle: assignment ? `Job Status: ${assignment.jobStatus}` : 'Unassigned',
            incidents: [item],
          },
        ],
        sources: [{ id: item.id, type: 'incident', label: `${item.incidentNumber} — ${item.title}` }],
      };
    },
  },
  {
    name: 'createCivicReport',
    description: 'Submit a new civic hazard report into MongoDB on behalf of the authenticated user.',
    category: 'reports',
    riskLevel: 'reversible',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.REPORTS_CREATE, PERMISSIONS.INCIDENT_CREATE],
    allowedRoles: [
      ROLES.CITIZEN,
      ROLES.FIELD_WORKER,
      ROLES.OFFICER,
      ROLES.MANAGER,
      ROLES.EMERGENCY_OPERATOR,
      ROLES.TENANT_ADMIN,
      ROLES.SYSTEM_ADMIN,
    ],
    schema: z.object({
      category: z.enum([
        'pothole',
        'garbage',
        'water_leak',
        'streetlight',
        'drainage',
        'road_damage',
        'electrical_hazard',
        'traffic_signal',
        'encroachment',
        'other',
      ]),
      title: z.string().min(5).max(150),
      description: z.string().min(8).max(2000),
      address: z.string().min(4).max(300),
      coordinates: z.tuple([z.number(), z.number()]).optional(),
      priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
      isEmergency: z.boolean().default(false),
    }),
    describeApproval: async (_ctx, args) => ({
      resourceType: 'incident',
      resourceId: 'new_report',
      actionTitle: `Submit Civic Report: ${args.title}`,
      explanation: `Creates a new '${args.category}' incident report at "${args.address}" with ${args.priority} priority.`,
      currentState: 'Draft (not persisted)',
      proposedState: 'REPORTED in municipal queue',
      impactSummary: 'Triggers AI risk scoring and notifies the responsible municipal department.',
    }),
    handler: async ({ actor }, args) => {
      const coords: [number, number] = args.coordinates || [77.0279, 11.0289];
      const created = await incidentService.createIncident(actor.sub, actor.org, {
        category: args.category,
        title: args.title,
        description: args.description,
        priority: args.priority,
        isEmergency: args.isEmergency,
        location: {
          coordinates: coords,
          address: args.address,
        },
        locationMetadata: {
          source: args.coordinates ? 'device' : 'manual',
          confirmedByCitizen: true,
        },
      });
      const item = serializeIncidentCardItem(created);
      return {
        data: item,
        summary: `Report ${item.incidentNumber} submitted and routed to municipal intake.`,
        uiCards: [
          {
            type: 'incident_list',
            title: 'Newly Submitted Civic Report',
            incidents: [item],
          },
        ],
        sources: [{ id: item.id, type: 'incident', label: item.incidentNumber }],
      };
    },
  },
  {
    name: 'verifyReport',
    description: 'Officially verify a civic incident report and optionally adjust its severity/priority.',
    category: 'reports',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.REPORTS_VERIFY, PERMISSIONS.INCIDENT_TRIAGE],
    allowedRoles: ALL_STAFF_ROLES,
    schema: z.object({
      incidentId: z.string().min(3),
      notes: z.string().max(400).optional(),
    }),
    describeApproval: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      return {
        resourceType: 'incident',
        resourceId: String(inc._id),
        actionTitle: `Verify Incident ${inc.incidentNumber}`,
        explanation: args.notes || `Officially verify report "${inc.title}" as valid for dispatch.`,
        currentState: String(inc.status).toUpperCase(),
        proposedState: 'VERIFIED',
        impactSummary: 'Marks the incident verified and notifies the citizen reporter.',
      };
    },
    handler: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const updated = await incidentService.updateIncidentStatus(
        String(inc._id),
        String(inc.organizationId),
        actor.sub,
        'verified',
        args.notes || 'Officially verified via Civiora Intelligence',
      );
      return {
        data: serializeIncidentCardItem(updated),
        summary: `Incident ${inc.incidentNumber} officially verified.`,
        uiCards: [
          {
            type: 'incident_list',
            title: 'Verified Incident',
            incidents: [serializeIncidentCardItem(updated)],
          },
        ],
      };
    },
  },
  {
    name: 'rejectReport',
    description: 'Reject an invalid, spam, or duplicate civic report with a mandatory reason.',
    category: 'reports',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.REPORTS_MODERATE, PERMISSIONS.INCIDENT_REJECT],
    allowedRoles: [ROLES.MODERATOR, ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      incidentId: z.string().min(3),
      reason: z.string().min(5).max(500),
    }),
    describeApproval: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      return {
        resourceType: 'incident',
        resourceId: String(inc._id),
        actionTitle: `Reject Report ${inc.incidentNumber}`,
        explanation: `Reject "${inc.title}" with reason: ${args.reason}`,
        currentState: String(inc.status).toUpperCase(),
        proposedState: 'REJECTED',
        impactSummary: 'Closes report as rejected and notifies the reporter.',
      };
    },
    handler: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const updated = await incidentService.updateIncidentStatus(
        String(inc._id),
        String(inc.organizationId),
        actor.sub,
        'rejected',
        args.reason,
      );
      return {
        data: serializeIncidentCardItem(updated),
        summary: `Incident ${inc.incidentNumber} marked rejected.`,
      };
    },
  },
  {
    name: 'reopenReport',
    description: 'Reopen a resolved or closed report when an issue recurs or needs further work.',
    category: 'reports',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_REOPEN, PERMISSIONS.REPORTS_READ_OWN],
    allowedRoles: [ROLES.CITIZEN, ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      incidentId: z.string().min(3),
      reason: z.string().min(5).max(400),
    }),
    describeApproval: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      return {
        resourceType: 'incident',
        resourceId: String(inc._id),
        actionTitle: `Reopen Report ${inc.incidentNumber}`,
        explanation: `Reopen "${inc.title}": ${args.reason}`,
        currentState: String(inc.status).toUpperCase(),
        proposedState: 'REOPENED',
        impactSummary: 'Re-queues the issue for municipal manager dispatch.',
      };
    },
    handler: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const res = await lifecycle.reopenJob(actor, String(inc._id), args.reason);
      return {
        data: res,
        summary: `Incident ${inc.incidentNumber} reopened for municipal review.`,
      };
    },
  },
  {
    name: 'findDuplicateReports',
    description: 'Detect potential duplicate civic incidents within similar category and geographic proximity.',
    category: 'reports',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.REPORTS_MODERATE, PERMISSIONS.REPORTS_VERIFY, PERMISSIONS.REPORTS_READ_TENANT],
    allowedRoles: ALL_STAFF_ROLES,
    schema: z.object({
      category: z.string().optional(),
      limit: z.number().int().min(2).max(20).optional(),
    }),
    handler: async ({ actor }, args) => {
      const query: Record<string, unknown> = {
        status: { $nin: ['resolved', 'closed', 'rejected'] },
      };
      if (getCanonicalActorRole(actor) !== 'system_admin') {
        query.organizationId = new Types.ObjectId(actor.org);
      }
      if (args.category) query.category = args.category;
      const recent = await Incident.find(query).sort({ createdAt: -1 }).limit(35).lean();
      const duplicates: any[] = [];
      const seen = new Map<string, any>();
      for (const inc of recent) {
        const key = `${inc.category}:${String(inc.location?.address || '').slice(0, 22).toLowerCase()}`;
        if (seen.has(key)) {
          duplicates.push(serializeIncidentCardItem(seen.get(key)));
          duplicates.push(serializeIncidentCardItem(inc));
        } else {
          seen.set(key, inc);
        }
      }
      const uniqueList = Array.from(new Map(duplicates.map((d) => [d.id, d])).values()).slice(0, args.limit ?? 10);
      return {
        data: { duplicateCandidates: uniqueList },
        summary:
          uniqueList.length > 0
            ? `Identified ${uniqueList.length} potential overlapping/duplicate report(s).`
            : 'No obvious duplicate incident clusters detected in active open reports.',
        uiCards: uniqueList.length
          ? [{ type: 'incident_list', title: 'Potential Duplicate Reports', incidents: uniqueList }]
          : undefined,
      };
    },
  },

  // ── B. ASSIGNMENT TOOLS ──────────────────────────────────────────────────────
  {
    name: 'getUnassignedIssues',
    description: 'List unassigned civic reports awaiting field worker dispatch in the manager/admin scope.',
    category: 'assignments',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.JOBS_READ_DEPARTMENT],
    allowedRoles: [ROLES.MANAGER, ROLES.OFFICER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({ limit: z.number().int().min(1).max(25).optional() }),
    handler: async ({ actor }, args) => {
      const docs = await lifecycle.listUnassignedJobs(actor);
      const items = docs.slice(0, args.limit ?? 10).map(serializeIncidentCardItem);
      return {
        data: { count: docs.length, incidents: items },
        summary: `There are ${docs.length} unassigned issue(s) ready for worker dispatch.`,
        uiCards: [
          {
            type: 'incident_list',
            title: 'Unassigned Civic Issues Queue',
            subtitle: `${docs.length} total unassigned`,
            incidents: items,
          },
        ],
      };
    },
  },
  {
    name: 'getEligibleWorkers',
    description:
      'Evaluate and rank eligible field workers for an incident based on department, skills, availability, active workload, and service area.',
    category: 'assignments',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_ASSIGN, PERMISSIONS.USERS_READ],
    allowedRoles: [ROLES.MANAGER, ROLES.OFFICER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      incidentId: z.string().optional(),
      departmentId: z.string().optional(),
    }),
    handler: async ({ actor }, args) => {
      let resolvedIncidentId = args.incidentId;
      let incDoc: any = null;
      if (resolvedIncidentId && !Types.ObjectId.isValid(resolvedIncidentId)) {
        incDoc = await resolveIncidentByIdOrNumber(resolvedIncidentId, actor);
        resolvedIncidentId = String(incDoc._id);
      } else if (resolvedIncidentId) {
        incDoc = await resolveIncidentByIdOrNumber(resolvedIncidentId, actor);
      }
      const workers = (
        await lifecycle.listEligibleWorkersForIncident(actor, {
          incidentId: resolvedIncidentId,
          departmentId: args.departmentId,
        })
      ).map((w) => ({
        ...w,
        departmentName: w.departmentName || 'Municipal Field Ops',
      }));
      return {
        data: { count: workers.length, workers },
        summary:
          workers.length > 0
            ? `Evaluated ${workers.length} field worker(s). Top match: ${workers[0]!.name} (score ${workers[0]!.recommendationScore}, eligible=${workers[0]!.eligible}).`
            : 'No field workers found in your department/tenant scope.',
        uiCards: [
          {
            type: 'worker_comparison',
            title: incDoc ? `Worker Fit Analysis • ${incDoc.incidentNumber}` : 'Eligible Field Workers',
            incidentId: incDoc ? String(incDoc._id) : undefined,
            incidentNumber: incDoc?.incidentNumber,
            incidentTitle: incDoc?.title,
            workers,
          },
        ],
      };
    },
  },
  {
    name: 'getDepartmentQueue',
    description: 'Fetch active, overdue, or all operational jobs in the manager or officer scope.',
    category: 'assignments',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_READ_DEPARTMENT],
    allowedRoles: [ROLES.MANAGER, ROLES.OFFICER, ROLES.EMERGENCY_OPERATOR, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      sla: z.enum(['all', 'overdue', 'on_track']).optional(),
      jobStatus: z.string().optional(),
      limit: z.number().int().min(1).max(25).optional(),
    }),
    handler: async ({ actor }, args) => {
      const jobs = args.sla === 'overdue'
        ? await lifecycle.listOverdueJobs(actor)
        : await lifecycle.listManagerJobs(actor, { sla: args.sla, jobStatus: args.jobStatus });
      const slice = jobs.slice(0, args.limit ?? 10);
      const incidentItems = slice
        .filter((j: any) => j.incidentId)
        .map((j: any) => ({
          ...serializeIncidentCardItem(j.incidentId),
          status: j.jobStatus || j.incidentId.status,
        }));
      return {
        data: { total: jobs.length, jobs: slice },
        summary: `Retrieved ${jobs.length} department operational job(s).`,
        uiCards: incidentItems.length
          ? [{ type: 'incident_list', title: args.sla === 'overdue' ? 'Overdue Department Jobs' : 'Department Job Queue', incidents: incidentItems }]
          : undefined,
      };
    },
  },
  {
    name: 'assignIssueToWorker',
    description: 'Assign an unassigned civic incident to an eligible field worker. Requires human confirmation before execution.',
    category: 'assignments',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_ASSIGN],
    allowedRoles: [ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      incidentId: z.string().min(3),
      workerId: z.string().min(3),
      priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
      reason: z.string().max(300).optional(),
    }),
    describeApproval: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const candidates = await lifecycle.listEligibleWorkersForIncident(actor, { incidentId: String(inc._id) });
      const target = candidates.find((w) => w.id === args.workerId || w.email.toLowerCase() === args.workerId.toLowerCase());
      if (!target) throw new NotFoundError('Eligible Field Worker', args.workerId);
      if (!target.eligible) {
        throw new UnprocessableError(`Worker ${target.name} is ineligible: ${target.ineligibilityReason}`);
      }
      return {
        resourceType: 'incident',
        resourceId: String(inc._id),
        actionTitle: `Assign ${inc.incidentNumber} to ${target.name}`,
        explanation: args.reason || `Dispatch "${inc.title}" to eligible worker ${target.name} (${target.activeJobs}/${target.maxConcurrentJobs} active jobs).`,
        currentState: 'UNASSIGNED',
        proposedState: `ASSIGNED -> ${target.name}`,
        impactSummary: 'Creates a tracked job assignment and emails the worker & department coordinator.',
        recipients: [target.email],
      };
    },
    handler: async ({ actor }, args) => {
      const inc = await resolveIncidentByIdOrNumber(args.incidentId, actor);
      const candidates = await lifecycle.listEligibleWorkersForIncident(actor, { incidentId: String(inc._id) });
      const target = candidates.find((w) => w.id === args.workerId || w.email.toLowerCase() === args.workerId.toLowerCase());
      if (!target) throw new NotFoundError('Field Worker', args.workerId);

      const assignment = await lifecycle.assignJob(actor, String(inc._id), {
        workerId: target.id,
        priority: args.priority,
        reason: args.reason || 'Assigned via Civiora Intelligence approval workflow',
      });
      return {
        data: assignment,
        summary: `Assigned ${inc.incidentNumber} to ${target.name}. Email & push notifications queued.`,
        sources: [{ id: String(assignment._id), type: 'assignment', label: `Job -> ${target.name}` }],
      };
    },
  },
  {
    name: 'reassignIssue',
    description: 'Reassign an existing operational job to another eligible worker with a mandatory reason.',
    category: 'assignments',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_REASSIGN],
    allowedRoles: [ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      jobId: z.string().min(3),
      workerId: z.string().min(3),
      reason: z.string().min(5).max(300),
    }),
    describeApproval: async ({ actor }, args) => {
      const job = await Assignment.findById(args.jobId).populate('incidentId assignedTo', 'incidentNumber title email').lean();
      if (!job) throw new NotFoundError('Assignment', args.jobId);
      if (getCanonicalActorRole(actor) !== 'system_admin' && String(job.organizationId) !== String(actor.org)) {
        throw new ForbiddenError('Cross-tenant access denied');
      }
      return {
        resourceType: 'assignment',
        resourceId: String(job._id),
        actionTitle: `Reassign Job ${(job.incidentId as any)?.incidentNumber || args.jobId}`,
        explanation: args.reason,
        currentState: `Assigned to ${(job.assignedTo as any)?.email || 'current worker'}`,
        proposedState: `Reassign to worker ${args.workerId}`,
        impactSummary: 'Transfers active ownership and logs audit trail.',
      };
    },
    handler: async ({ actor }, args) => {
      const res = await lifecycle.reassignJob(actor, args.jobId, {
        workerId: args.workerId,
        reason: args.reason,
      });
      return {
        data: res,
        summary: `Job ${args.jobId} reassigned successfully.`,
      };
    },
  },

  // ── C. FIELD WORKER TOOLS ────────────────────────────────────────────────────
  {
    name: 'getMyAssignments',
    description: 'Retrieve only the authenticated field worker’s own assigned, accepted, active, paused, or rework jobs.',
    category: 'workers',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_READ_ASSIGNED],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobStatus: z.string().optional() }),
    handler: async ({ actor }, args) => {
      const jobs = await lifecycle.listWorkerJobs(actor, args.jobStatus);
      const items = jobs
        .filter((j: any) => j.incidentId)
        .map((j: any) => ({
          ...serializeIncidentCardItem(j.incidentId),
          id: String(j._id),
          status: j.jobStatus,
        }));
      return {
        data: { count: jobs.length, jobs },
        summary: `You have ${jobs.length} personal assignment(s)${args.jobStatus ? ` matching '${args.jobStatus}'` : ''}.`,
        uiCards: items.length
          ? [{ type: 'incident_list', title: 'My Field Assignments', subtitle: `${jobs.length} job(s) scoped to your account`, incidents: items }]
          : undefined,
      };
    },
  },
  {
    name: 'acceptAssignment',
    description: 'Accept an ASSIGNED job belonging to the authenticated field worker.',
    category: 'workers',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_ACCEPT],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobId: z.string().min(3) }),
    handler: async ({ actor }, args) => {
      const job = await lifecycle.acceptWorkerJob(actor, args.jobId);
      return { data: job, summary: `Assignment ${args.jobId} accepted and ready to start.` };
    },
  },
  {
    name: 'declineAssignment',
    description: 'Decline an assigned job with a valid reason so the manager can dispatch another worker.',
    category: 'workers',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_DECLINE],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobId: z.string().min(3), reason: z.string().min(5).max(300) }),
    describeApproval: async (_ctx, args) => ({
      resourceType: 'assignment',
      resourceId: args.jobId,
      actionTitle: 'Decline Assigned Job',
      explanation: args.reason,
      currentState: 'ASSIGNED',
      proposedState: 'DECLINED',
      impactSummary: 'Returns job to department manager unassigned queue.',
    }),
    handler: async ({ actor }, args) => {
      const job = await lifecycle.declineWorkerJob(actor, args.jobId, args.reason);
      return { data: job, summary: `Job ${args.jobId} declined and manager notified.` };
    },
  },
  {
    name: 'startWorkSession',
    description: 'Start a timestamped work session for an accepted field worker job.',
    category: 'workers',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_START],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobId: z.string().min(3), notes: z.string().max(300).optional() }),
    handler: async ({ actor }, args) => {
      const res = await lifecycle.startWorkerJob(actor, args.jobId, args.notes);
      return { data: res, summary: `Started active work session on job ${args.jobId}.` };
    },
  },
  {
    name: 'pauseWorkSession',
    description: 'Pause an active work session with a reason.',
    category: 'workers',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_PAUSE],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobId: z.string().min(3), reason: z.string().min(3).max(300) }),
    handler: async ({ actor }, args) => {
      const res = await lifecycle.pauseWorkerJob(actor, args.jobId, args.reason);
      return { data: res, summary: `Work session paused on job ${args.jobId}.` };
    },
  },
  {
    name: 'resumeWorkSession',
    description: 'Resume a paused or blocked field work session.',
    category: 'workers',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_RESUME],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({ jobId: z.string().min(3) }),
    handler: async ({ actor }, args) => {
      const res = await lifecycle.resumeWorkerJob(actor, args.jobId);
      return { data: res, summary: `Resumed work session on job ${args.jobId}.` };
    },
  },
  {
    name: 'recordWorkProgress',
    description: 'Record a timestamped work progress update and completion percentage for an assigned job.',
    category: 'workers',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_UPDATE_PROGRESS],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({
      jobId: z.string().min(3),
      notes: z.string().min(3).max(500),
      percentComplete: z.number().min(0).max(100).optional(),
      materialsUsed: z.array(z.string()).optional(),
    }),
    handler: async ({ actor }, args) => {
      const res = await lifecycle.addWorkerProgress(actor, args.jobId, {
        notes: args.notes,
        percentComplete: args.percentComplete,
        materialsUsed: args.materialsUsed,
      });
      return {
        data: res,
        summary: `Recorded progress${args.percentComplete !== undefined ? ` (${args.percentComplete}%)` : ''} for job ${args.jobId}.`,
      };
    },
  },
  {
    name: 'submitWorkCompletion',
    description: 'Submit completed field work with summary notes for independent manager verification.',
    category: 'workers',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_SUBMIT_COMPLETION],
    allowedRoles: [ROLES.FIELD_WORKER],
    schema: z.object({
      jobId: z.string().min(3),
      workSummary: z.string().min(5).max(800),
      materialsUsed: z.array(z.string()).optional(),
      remarks: z.string().max(400).optional(),
    }),
    describeApproval: async (_ctx, args) => ({
      resourceType: 'assignment',
      resourceId: args.jobId,
      actionTitle: 'Submit Work Completion for Verification',
      explanation: args.workSummary,
      currentState: 'IN_PROGRESS',
      proposedState: 'COMPLETION_SUBMITTED',
      impactSummary: 'Queues completion submission for independent manager approval.',
    }),
    handler: async ({ actor }, args) => {
      const res = await lifecycle.submitWorkerCompletion(actor, args.jobId, {
        workSummary: args.workSummary,
        materialsUsed: args.materialsUsed,
        remarks: args.remarks,
      });
      return {
        data: res,
        summary: `Completion submitted for job ${args.jobId}. Awaiting independent manager review.`,
      };
    },
  },

  // ── D. COMPLETION REVIEW TOOLS ───────────────────────────────────────────────
  {
    name: 'getPendingCompletionReviews',
    description: 'Retrieve pending completion submissions and rework queues awaiting department manager/officer review.',
    category: 'completion',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION, PERMISSIONS.JOBS_READ_DEPARTMENT],
    allowedRoles: [ROLES.MANAGER, ROLES.OFFICER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
    handler: async ({ actor }, args) => {
      const reviews = await lifecycle.listCompletionReviews(actor);
      const cards = reviews.slice(0, args.limit ?? 8).map((r: any) => ({
        jobId: String(r._id),
        incidentId: String(r.incidentId?._id || r.incidentId || ''),
        incidentNumber: String(r.incidentId?.incidentNumber || ''),
        incidentTitle: String(r.incidentId?.title || 'Field Job'),
        workerName: r.assignedTo?.profile
          ? `${r.assignedTo.profile.firstName || ''} ${r.assignedTo.profile.lastName || ''}`.trim()
          : r.assignedTo?.email || 'Field Worker',
        workerEmail: r.assignedTo?.email,
        submittedAt: new Date(r.completionSubmission?.submittedAt || r.updatedAt).toISOString(),
        workSummary: r.completionSubmission?.workSummary || 'Completion submitted',
        completionNotes: r.completionSubmission?.remarks,
        materialsUsed: r.completionSubmission?.materialsUsed || [],
        reviewStatus: r.jobStatus,
        afterEvidenceIds: (r.completionSubmission?.evidenceIds || []).map((id: any) => String(id)),
      }));
      return {
        data: { count: reviews.length, reviews: cards },
        summary: `Found ${reviews.length} completion review record(s) in your department queue.`,
        uiCards: [
          {
            type: 'completion_review',
            title: 'Pending Completion Submissions',
            reviews: cards,
          },
        ],
      };
    },
  },
  {
    name: 'approveCompletion',
    description: 'Officially approve a field worker completion submission and mark the incident resolved.',
    category: 'completion',
    riskLevel: 'critical',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION],
    allowedRoles: [ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      jobId: z.string().min(3),
      remarks: z.string().max(400).optional(),
    }),
    describeApproval: async ({ actor }, args) => {
      const detail = await lifecycle.getJobCompletionDetail(actor, args.jobId);
      const job: any = detail.job;
      if (String(job.assignedTo?._id || job.assignedTo) === String(actor.sub)) {
        throw new ForbiddenError('Separation of duties: cannot approve your own completion');
      }
      return {
        resourceType: 'assignment',
        resourceId: String(job._id),
        actionTitle: `Approve Completion for ${job.incidentId?.incidentNumber || args.jobId}`,
        explanation: args.remarks || 'Approve field repair evidence and officially resolve the civic incident.',
        currentState: String(job.jobStatus),
        proposedState: 'APPROVED / ISSUE RESOLVED',
        impactSummary: 'Generates official resolution state and sends verified notification to citizen & worker.',
      };
    },
    handler: async ({ actor }, args) => {
      const result = await lifecycle.approveJobCompletion(actor, args.jobId, args.remarks);
      return {
        data: result,
        summary: `Completion approved for job ${args.jobId}. Incident officially resolved and citizen notified.`,
      };
    },
  },
  {
    name: 'requestRework',
    description: 'Reject a completion submission with corrective instructions and return it to REWORK_REQUIRED.',
    category: 'completion',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.JOBS_REVIEW_COMPLETION],
    allowedRoles: [ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      jobId: z.string().min(3),
      instructions: z.string().min(5).max(500),
    }),
    describeApproval: async ({ actor }, args) => {
      const detail = await lifecycle.getJobCompletionDetail(actor, args.jobId);
      const job: any = detail.job;
      return {
        resourceType: 'assignment',
        resourceId: String(job._id),
        actionTitle: `Request Rework on ${job.incidentId?.incidentNumber || args.jobId}`,
        explanation: args.instructions,
        currentState: String(job.jobStatus),
        proposedState: 'REWORK_REQUIRED',
        impactSummary: 'Notifies assigned worker with mandatory corrective instructions.',
      };
    },
    handler: async ({ actor }, args) => {
      const result = await lifecycle.requestJobRework(actor, args.jobId, args.instructions);
      return {
        data: result,
        summary: `Rework requested on job ${args.jobId}. Field worker notified.`,
      };
    },
  },

  // ── E. ANALYTICS TOOLS ───────────────────────────────────────────────────────
  {
    name: 'getDashboardMetrics',
    description: 'Compute real MongoDB operational KPIs, resolution rate, SLA compliance, and category breakdowns.',
    category: 'analytics',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.ANALYTICS_READ, PERMISSIONS.REPORTS_READ_OWN, PERMISSIONS.JOBS_READ_ASSIGNED],
    allowedRoles: ALL_ROLES,
    schema: z.object({ period: z.enum(['daily', 'weekly', 'monthly', 'quarterly']).default('monthly') }),
    handler: async ({ actor }, args) => {
      const role = getCanonicalActorRole(actor);
      const reportType: IntelligenceReportType =
        role === 'citizen'
          ? 'citizen_report'
          : role === 'field_worker'
          ? 'worker_performance'
          : role === 'security_auditor'
          ? 'audit_security'
          : 'municipal_intelligence';

      const dataset = await compileReportDataset(actor, reportType, { period: args.period });
      return {
        data: dataset.summary,
        summary: `Compiled live ${args.period} metrics: ${dataset.summary.totalReports} reports (${dataset.summary.resolvedReports} resolved, ${dataset.summary.slaComplianceRate}% SLA compliance).`,
        uiCards: [
          {
            type: 'analytics_kpis',
            title: `${dataset.reportTitle} • Live KPIs`,
            timeRange: dataset.periodLabel,
            kpis: [
              { label: 'Total Reports', value: dataset.summary.totalReports, tone: 'primary' },
              { label: 'Resolved', value: dataset.summary.resolvedReports, tone: 'success' },
              { label: 'SLA Compliance', value: `${dataset.summary.slaComplianceRate}%`, tone: 'cyan' },
              { label: 'Overdue Jobs', value: dataset.summary.overdueJobs, tone: dataset.summary.overdueJobs > 0 ? 'danger' : 'success' },
            ],
            series: dataset.distributions.byCategory.slice(0, 6).map((c) => ({
              label: c.label,
              value: c.count,
            })),
          },
        ],
      };
    },
  },
  {
    name: 'getHighRiskZones',
    description: 'Locate active high-priority / emergency incidents with geographic coordinates for live map inspection.',
    category: 'analytics',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [
      PERMISSIONS.ANALYTICS_READ,
      PERMISSIONS.EMERGENCY_MANAGE,
      PERMISSIONS.REPORTS_READ_DEPARTMENT,
      PERMISSIONS.REPORTS_READ_OWN,
    ],
    allowedRoles: ALL_ROLES,
    schema: z.object({ emergencyOnly: z.boolean().optional() }),
    handler: async ({ actor }, args) => {
      const role = getCanonicalActorRole(actor);
      const match: Record<string, unknown> = {
        status: { $nin: ['resolved', 'closed', 'rejected'] },
      };
      if (role !== 'system_admin' && Types.ObjectId.isValid(actor.org)) {
        match.organizationId = new Types.ObjectId(actor.org);
      }
      if (role === 'citizen') match.reportedBy = new Types.ObjectId(actor.sub);
      if (args.emergencyOnly) match.isEmergency = true;
      else match.priority = { $in: ['high', 'critical'] };

      const docs = await Incident.find(match).sort({ isEmergency: -1, createdAt: -1 }).limit(12).lean();
      const markers = docs
        .filter((d: any) => Array.isArray(d.location?.coordinates) && d.location.coordinates.length === 2)
        .map((d: any) => ({
          id: String(d._id),
          incidentNumber: d.incidentNumber,
          title: d.title,
          category: d.category,
          priority: d.priority,
          status: d.status,
          coordinates: [Number(d.location.coordinates[0]), Number(d.location.coordinates[1])] as [number, number],
          address: d.location.address || '',
        }));

      return {
        data: { count: markers.length, markers },
        summary: `Located ${markers.length} active high-risk geospatial incident marker(s).`,
        uiCards: [
          {
            type: 'map_incidents',
            title: args.emergencyOnly ? 'Active Emergency Radar' : 'High-Risk Municipal Zones',
            center: markers[0]?.coordinates,
            markers,
            filterRoute: args.emergencyOnly ? '/live-map?filter=emergency' : '/live-map',
          },
        ],
      };
    },
  },

  // ── F. NOTIFICATION TOOLS ────────────────────────────────────────────────────
  {
    name: 'getNotifications',
    description: 'Fetch in-app notifications for the current authenticated user.',
    category: 'notifications',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ],
    allowedRoles: ALL_ROLES,
    schema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
    handler: async ({ actor }, args) => {
      const items = await Notification.find({ userId: new Types.ObjectId(actor.sub) })
        .sort({ createdAt: -1 })
        .limit(args.limit ?? 10)
        .lean();

      return {
        data: { count: items.length, notifications: items },
        summary: `Loaded ${items.length} recent notification(s).`,
        uiCards: [
          {
            type: 'notification_list',
            title: 'Your Notifications',
            notifications: items.map((n: any) => ({
              id: String(n._id),
              type: n.type,
              title: n.title,
              message: n.message,
              createdAt: new Date(n.createdAt).toISOString(),
              isRead: Boolean(n.isRead),
            })),
          },
        ],
      };
    },
  },
  {
    name: 'getEmailDeliveryStatus',
    description: 'Inspect Resend email outbox delivery records, failures, and retries in your organization.',
    category: 'notifications',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.NOTIFICATIONS_READ, PERMISSIONS.AUDIT_READ],
    allowedRoles: [ROLES.MANAGER, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN, ROLES.SECURITY_AUDITOR],
    schema: z.object({ status: z.string().optional(), limit: z.number().int().min(1).max(20).optional() }),
    handler: async ({ actor }, args) => {
      const query: Record<string, unknown> = {};
      if (getCanonicalActorRole(actor) !== 'system_admin' && Types.ObjectId.isValid(actor.org)) {
        query.organizationId = new Types.ObjectId(actor.org);
      }
      if (args.status) query.status = args.status;
      const rows = await EmailDeliveryRecord.find(query).sort({ createdAt: -1 }).limit(args.limit ?? 12).lean();
      return {
        data: { count: rows.length, deliveries: rows },
        summary: `Retrieved ${rows.length} Resend email outbox record(s).`,
        uiCards: [
          {
            type: 'notification_list',
            title: 'Resend Email Outbox Status',
            notifications: rows.map((r: any) => ({
              id: String(r._id),
              type: r.eventType,
              title: r.subject || r.eventType,
              recipient: r.recipientEmail,
              status: r.status,
              createdAt: new Date(r.createdAt).toISOString(),
              canRetry: ['FAILED', 'DEAD_LETTER', 'RETRY_SCHEDULED'].includes(String(r.status)),
            })),
          },
        ],
      };
    },
  },
  {
    name: 'retryFailedNotification',
    description: 'Retry a failed Resend email outbox delivery record (admin only).',
    category: 'notifications',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.USERS_MANAGE, PERMISSIONS.TENANTS_MANAGE],
    allowedRoles: [ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({ deliveryId: z.string().min(3) }),
    describeApproval: async (_ctx, args) => ({
      resourceType: 'email_delivery',
      resourceId: args.deliveryId,
      actionTitle: 'Retry Failed Email Delivery',
      explanation: `Re-dispatch email outbox record ${args.deliveryId} through Resend.`,
      currentState: 'FAILED / RETRY_SCHEDULED',
      proposedState: 'SENT',
      impactSummary: 'Dispatches one outbound operational email.',
    }),
    handler: async (_ctx, args) => {
      const res = await retryFailedEmailDelivery(args.deliveryId);
      return { data: res, summary: `Email delivery retry completed (${res.status}).` };
    },
  },
  {
    name: 'sendAuthorisedNotification',
    description: 'Send an official role-scoped in-app broadcast or operational alert to authorized users in your organization.',
    category: 'notifications',
    riskLevel: 'sensitive',
    requiresApproval: true,
    requiredPermissions: [PERMISSIONS.EMERGENCY_MANAGE, PERMISSIONS.JOBS_ASSIGN],
    allowedRoles: [ROLES.MANAGER, ROLES.EMERGENCY_OPERATOR, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      recipientUserIds: z.array(z.string()).min(1).max(50),
      title: z.string().min(3).max(120),
      body: z.string().min(5).max(500),
      priority: z.enum(['low', 'medium', 'high', 'critical']).default('high'),
    }),
    describeApproval: async (_ctx, args) => ({
      resourceType: 'notification_broadcast',
      resourceId: `${args.recipientUserIds.length}_recipients`,
      actionTitle: `Send Official Alert: ${args.title}`,
      explanation: args.body,
      currentState: 'Draft alert',
      proposedState: `DISPATCH TO ${args.recipientUserIds.length} RECIPIENT(S)`,
      impactSummary: `Delivers priority '${args.priority}' alert to specified organization members.`,
      recipients: args.recipientUserIds,
    }),
    handler: async ({ actor }, args) => {
      await dispatchRoleNotifications({
        organizationId: actor.org,
        recipientIds: args.recipientUserIds,
        type: 'ai_operations_alert',
        title: args.title,
        body: args.body,
        priority: args.priority,
      });
      return {
        data: { sent: args.recipientUserIds.length },
        summary: `Dispatched official alert "${args.title}" to ${args.recipientUserIds.length} recipient(s).`,
      };
    },
  },

  // ── G. REPORT GENERATION & MULTI-FORMAT EXPORTS ──────────────────────────────
  {
    name: 'generateOperationalReport',
    description:
      'Compile live MongoDB data into a downloadable enterprise report in PDF, DOCX, XLSX, CSV, JSON, TXT, HTML, or ZIP.',
    category: 'exports',
    riskLevel: 'reversible',
    requiresApproval: false,
    requiredPermissions: [
      PERMISSIONS.REPORTS_EXPORT,
      PERMISSIONS.REPORTS_READ_OWN,
      PERMISSIONS.JOBS_READ_ASSIGNED,
    ],
    allowedRoles: ALL_ROLES,
    schema: z.object({
      reportType: z
        .enum([
          'citizen_report',
          'department_operational',
          'worker_performance',
          'municipal_intelligence',
          'incident_resolution',
          'ai_analysis',
          'audit_security',
        ])
        .optional(),
      format: z.enum(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip']).default('pdf'),
      period: z.enum(['daily', 'weekly', 'monthly', 'quarterly']).default('monthly'),
    }),
    handler: async ({ actor }, args) => {
      const role = getCanonicalActorRole(actor);
      let reportType: IntelligenceReportType = args.reportType || (
        role === 'citizen'
          ? 'citizen_report'
          : role === 'field_worker'
          ? 'worker_performance'
          : role === 'manager' || role === 'officer'
          ? 'department_operational'
          : role === 'security_auditor'
          ? 'audit_security'
          : 'municipal_intelligence'
      );

      // Guard strictly against privilege escalation via reportType argument
      if (role === 'citizen') reportType = 'citizen_report';
      if (role === 'field_worker' && !['worker_performance', 'incident_resolution'].includes(reportType)) {
        reportType = 'worker_performance';
      }

      const format = args.format as ReportFormat;
      const dataset = await compileReportDataset(actor, reportType, { period: args.period });
      const reportId = `RPT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const filename = generateReportFilename('intelligence', reportId, format);
      const spec = REPORT_FORMAT_SPECS[format];

      const doc = await GeneratedReport.create({
        reportId,
        reportType,
        title: dataset.reportTitle,
        organizationId: new Types.ObjectId(actor.org),
        departmentId: actor.departmentId && Types.ObjectId.isValid(actor.departmentId)
          ? new Types.ObjectId(actor.departmentId)
          : undefined,
        generatedBy: new Types.ObjectId(actor.sub),
        generatedByName: actor.email,
        generatedByRole: role,
        format,
        mimeType: spec.mimeType,
        filename,
        status: 'PROCESSING',
        filters: dataset.filtersApplied,
        recordCount: dataset.incidentRecords.length,
        includedSections: dataset.includedSections,
        confidentialityLevel: dataset.confidentialityLevel,
        includeCharts: true,
        includeEvidence: false,
      });

      const buffer = await generateReportBufferByFormat(dataset, reportId, format, true);
      doc.status = 'COMPLETED';
      doc.fileSizeBytes = buffer.length;
      doc.contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
      doc.fileBase64 = buffer.toString('base64');
      await doc.save();

      await recordAuditLog({
        organizationId: doc.organizationId,
        userId: actor.sub,
        actorRole: role,
        action: 'AI_AGENT_REPORT_GENERATED',
        resource: 'generated_report',
        resourceId: reportId,
        after: { reportType, format, recordCount: doc.recordCount },
      }).catch(() => undefined);

      const downloadUrl = `/api/reports/${reportId}/download/${format}`;
      return {
        data: { reportId, filename, format, downloadUrl, summary: dataset.summary },
        summary: `Generated ${dataset.reportTitle} (${format.toUpperCase()}, ${dataset.incidentRecords.length} records). Ready to download.`,
        uiCards: [
          {
            type: 'report_preview',
            reportId,
            title: dataset.reportTitle,
            reportType,
            periodLabel: dataset.periodLabel,
            generatedAt: dataset.generatedAt,
            format,
            availableFormats: ['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip'],
            includedSections: dataset.includedSections,
            summary: {
              totalReports: dataset.summary.totalReports,
              resolvedReports: dataset.summary.resolvedReports,
              overdueJobs: dataset.summary.overdueJobs,
              slaComplianceRate: dataset.summary.slaComplianceRate,
            },
            downloadUrl,
          },
        ],
        sources: [{ id: reportId, type: 'report', label: `${filename} (${reportId})` }],
      };
    },
  },

  // ── H. NAVIGATION & AUDIT TOOLS ──────────────────────────────────────────────
  {
    name: 'navigateToPage',
    description: 'Provide a structured navigation action card directing the user UI to an authorized Civiora page or dashboard tab.',
    category: 'navigation',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [],
    allowedRoles: ALL_ROLES,
    schema: z.object({
      route: z.enum(['/', '/live-map', '/report', '/contact', '/dashboard', '/intelligence']),
      tabSection: z.string().optional(),
      description: z.string().max(200).optional(),
    }),
    handler: async (_ctx, args) => ({
      data: args,
      summary: `Navigation prepared for ${args.route}${args.tabSection ? ` (${args.tabSection})` : ''}.`,
      uiCards: [
        {
          type: 'navigation_action',
          title: `Open ${args.route}`,
          description: args.description || 'Navigate directly inside Civiora workspace',
          route: args.route,
          tabSection: args.tabSection,
        },
      ],
    }),
  },
  {
    name: 'searchAuditLogs',
    description: 'Read-only search of append-only security audit logs and threat events (auditors & admins only).',
    category: 'analytics',
    riskLevel: 'read',
    requiresApproval: false,
    requiredPermissions: [PERMISSIONS.AUDIT_READ, PERMISSIONS.AUDIT_VIEW],
    allowedRoles: [ROLES.SECURITY_AUDITOR, ROLES.TENANT_ADMIN, ROLES.SYSTEM_ADMIN],
    schema: z.object({
      action: z.string().optional(),
      limit: z.number().int().min(1).max(30).optional(),
    }),
    handler: async ({ actor }, args) => {
      const match: Record<string, unknown> = {};
      if (getCanonicalActorRole(actor) !== 'system_admin' && Types.ObjectId.isValid(actor.org)) {
        match.organizationId = new Types.ObjectId(actor.org);
      }
      if (args.action) {
        match.action = new RegExp(args.action.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      }
      const [logs, secEventsCount] = await Promise.all([
        AuditLog.find(match).sort({ timestamp: -1 }).limit(args.limit ?? 12).lean(),
        SecurityEvent.countDocuments(
          getCanonicalActorRole(actor) !== 'system_admin' && Types.ObjectId.isValid(actor.org)
            ? { organizationId: new Types.ObjectId(actor.org) }
            : {},
        ),
      ]);
      return {
        data: { count: logs.length, securityEventsCount: secEventsCount, logs },
        summary: `Retrieved ${logs.length} immutable audit log entries (${secEventsCount} recorded security event(s) in scope).`,
        sources: logs.slice(0, 5).map((l: any) => ({
          id: String(l._id),
          type: 'audit' as const,
          label: `${l.action} (${l.actorRole || 'actor'})`,
        })),
      };
    },
  },
];

const TOOL_MAP = new Map<string, AgentToolDefinition<any>>(TOOLS.map((t) => [t.name, t]));

export function listPermittedTools(actor: JwtPayload): AgentToolDescriptor[] {
  return TOOLS.filter((t) => isToolPermittedForActor(actor, t)).map((t) => ({
    name: t.name,
    description: t.description,
    category: t.category,
    riskLevel: t.riskLevel,
    requiresApproval: t.requiresApproval,
    requiredPermissions: t.requiredPermissions,
    allowedRoles: t.allowedRoles,
  }));
}

export function getPermittedToolDefinitions(actor: JwtPayload): AgentToolDefinition<any>[] {
  return TOOLS.filter((t) => isToolPermittedForActor(actor, t));
}

export function getToolByName(name: string): AgentToolDefinition<any> | undefined {
  return TOOL_MAP.get(name);
}

export async function executeToolSafely(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext,
): Promise<{ ok: true; outcome: ToolExecutionOutcome } | { ok: false; error: string }> {
  const tool = TOOL_MAP.get(toolName);
  if (!tool) {
    return { ok: false, error: `Unknown tool '${toolName}'` };
  }
  assertActorCanRunTool(ctx.actor, tool);

  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid tool arguments for ${toolName}: ${parsed.error.issues.map((i: z.ZodIssue) => i.message).join('; ')}`,
    };
  }

  try {
    const result = await Promise.race<ToolExecutionOutcome>([
      tool.handler(ctx, parsed.data),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Tool '${toolName}' timed out after 15s`)), 15_000),
      ),
    ]);

    await recordAuditLog({
      organizationId: ctx.actor.org,
      userId: ctx.actor.sub,
      actorRole: getCanonicalActorRole(ctx.actor),
      action: `AI_TOOL_${toolName.toUpperCase()}`,
      resource: 'ai_agent_tool',
      resourceId: ctx.conversationId,
      after: sanitizeToolOutput({ toolName, args: parsed.data, approvedBypass: Boolean(ctx.approvedBypass) }),
    }).catch(() => undefined);

    return { ok: true, outcome: sanitizeToolOutput(result) };
  } catch (err: any) {
    return { ok: false, error: err?.message || `Failed to execute ${toolName}` };
  }
}
