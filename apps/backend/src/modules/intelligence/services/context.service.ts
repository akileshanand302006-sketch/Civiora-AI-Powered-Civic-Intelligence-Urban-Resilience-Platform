// ============================================================
// Civiora Intelligence — Backend Application Context Resolver
// Hydrates verified user, tenant, department, stats & prompt cues
// strictly from MongoDB & req.user (never trusts client claims).
// ============================================================

import { Types } from 'mongoose';
import {
  ROLE_LABELS,
  type AgentAppContextInput,
  type AgentServerContext,
  type Role,
} from '@civicpulse/shared';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { User } from '../../users/user.model.js';
import { Organization } from '../../organizations/org.model.js';
import { Department } from '../../organizations/department.model.js';
import { Incident } from '../../incidents/incident.model.js';
import { Assignment } from '../../operations/assignment.model.js';
import { env } from '../../../config/env.js';
import { getActorPermissions, getCanonicalActorRole } from './permission.service.js';

export function resolveActiveProviderMode(): 'gemini' | 'openai' | 'civiora-deterministic' {
  if (env.AI_AGENT_PROVIDER === 'deterministic') return 'civiora-deterministic';
  if ((env.AI_AGENT_PROVIDER === 'gemini' || env.AI_AGENT_PROVIDER === 'auto') && env.GEMINI_API_KEY?.trim()) {
    return 'gemini';
  }
  if ((env.AI_AGENT_PROVIDER === 'openai' || env.AI_AGENT_PROVIDER === 'auto') && env.OPENAI_API_KEY?.trim()) {
    return 'openai';
  }
  return 'civiora-deterministic';
}

export function isVoiceConfigured(): boolean {
  return Boolean(env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim());
}

export function buildRoleSuggestedPrompts(role: Role): string[] {
  switch (role) {
    case 'system_admin':
      return [
        'Show global platform health & operational KPIs',
        'List high-priority incidents across tenants',
        'Search recent security audit events',
        'Generate a municipal intelligence PDF report',
      ];
    case 'tenant_admin':
      return [
        'Show tenant performance analytics for this month',
        'Check notification & email outbox delivery status',
        'List overdue jobs across departments',
        'Generate a municipal intelligence report',
      ];
    case 'manager':
      return [
        'Show all unassigned issues in my department',
        'Find the best available field worker for the top urgent issue',
        'Show pending completion submissions for review',
        'Generate a department performance report',
      ];
    case 'officer':
      return [
        'Show incoming reports awaiting verification',
        'Check overdue department jobs & escalations',
        'Open completion submissions awaiting review',
        'Show department analytics overview',
      ];
    case 'field_worker':
      return [
        'What jobs are assigned to me right now?',
        'Show my active and paused work sessions',
        'Show my recent completed job history',
        'Generate my worker performance report',
      ];
    case 'emergency_operator':
      return [
        'Show all active critical emergencies',
        'Inspect high-risk incident zones on the map',
        'Show emergency dispatch SLA metrics',
        'Generate an emergency operational report',
      ];
    case 'moderator':
      return [
        'Show reports pending moderation or verification',
        'Find potential duplicate reports in the city',
        'List recently flagged or low-confidence reports',
        'Show citizen report trends',
      ];
    case 'security_auditor':
      return [
        'Search recent audit logs and access events',
        'Summarize authentication & forbidden access attempts',
        'Show role and permission change history',
        'Generate a security audit compliance report',
      ];
    case 'citizen':
    default:
      return [
        'Show my submitted civic reports and status',
        'Show verified issues near my current location',
        'How do I report a road or drainage hazard?',
        'Check updates and notifications on my reports',
      ];
  }
}

export async function buildVerifiedAgentContext(
  actor: JwtPayload,
  clientHints?: AgentAppContextInput,
): Promise<AgentServerContext> {
  const role = getCanonicalActorRole(actor);
  const effectivePermissions = getActorPermissions(actor);

  const userDoc = await User.findById(actor.sub)
    .select('profile email organizationId departmentId')
    .lean()
    .catch(() => null);

  const orgIdStr = userDoc?.organizationId ? String(userDoc.organizationId) : actor.org;
  const deptIdStr = userDoc?.departmentId ? String(userDoc.departmentId) : actor.departmentId;

  const [orgDoc, deptDoc] = await Promise.all([
    Types.ObjectId.isValid(orgIdStr)
      ? Organization.findById(orgIdStr).select('name').lean().catch(() => null)
      : null,
    deptIdStr && Types.ObjectId.isValid(deptIdStr)
      ? Department.findById(deptIdStr).select('name').lean().catch(() => null)
      : null,
  ]);

  const incidentMatch: Record<string, unknown> = {};
  const jobMatch: Record<string, unknown> = {};

  if (role !== 'system_admin' && Types.ObjectId.isValid(orgIdStr)) {
    incidentMatch.organizationId = new Types.ObjectId(orgIdStr);
    jobMatch.organizationId = new Types.ObjectId(orgIdStr);
  }
  if (role === 'citizen') {
    incidentMatch.reportedBy = new Types.ObjectId(actor.sub);
    jobMatch.assignedTo = null; // citizens have no assigned worker jobs
  } else if (role === 'field_worker') {
    jobMatch.assignedTo = new Types.ObjectId(actor.sub);
  } else if ((role === 'manager' || role === 'officer') && deptIdStr && Types.ObjectId.isValid(deptIdStr)) {
    incidentMatch.departmentId = new Types.ObjectId(deptIdStr);
    jobMatch.departmentId = new Types.ObjectId(deptIdStr);
  }

  const now = new Date();
  const [totalReports, resolvedReports, activeJobs, pendingApprovals, overdueJobs, criticalEmergencies] =
    await Promise.all([
      Incident.countDocuments(incidentMatch).catch(() => 0),
      Incident.countDocuments({ ...incidentMatch, status: { $in: ['resolved', 'closed'] } }).catch(() => 0),
      role === 'citizen'
        ? Promise.resolve(0)
        : Assignment.countDocuments({
            ...jobMatch,
            jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'] },
          }).catch(() => 0),
      role === 'citizen'
        ? Promise.resolve(0)
        : Assignment.countDocuments({ ...jobMatch, jobStatus: 'COMPLETION_SUBMITTED' }).catch(() => 0),
      role === 'citizen'
        ? Promise.resolve(0)
        : Assignment.countDocuments({
            ...jobMatch,
            jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED', 'REWORK_REQUIRED'] },
            slaDeadline: { $lt: now },
          }).catch(() => 0),
      Incident.countDocuments({
        ...incidentMatch,
        isEmergency: true,
        status: { $nin: ['resolved', 'closed'] },
      }).catch(() => 0),
    ]);

  const resolutionRate = totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : 0;
  const displayName = userDoc?.profile
    ? `${userDoc.profile.firstName || ''} ${userDoc.profile.lastName || ''}`.trim() || actor.email
    : actor.email;

  return {
    userId: actor.sub,
    email: userDoc?.email || actor.email,
    displayName,
    role,
    roleLabel: ROLE_LABELS[role] || role,
    organizationId: orgIdStr,
    organizationName: orgDoc?.name,
    departmentId: deptIdStr,
    departmentName: deptDoc?.name,
    effectivePermissions,
    currentRoute: clientHints?.currentRoute,
    currentPage: clientHints?.currentPage,
    selectedIncidentId: clientHints?.selectedIncidentId,
    selectedAssignmentId: clientHints?.selectedAssignmentId,
    activeFilters: clientHints?.activeFilters,
    dashboardStats: {
      totalReports,
      activeJobs,
      pendingApprovals,
      overdueJobs,
      criticalEmergencies,
      resolutionRate,
    },
    suggestedPrompts: buildRoleSuggestedPrompts(role),
    providerMode: resolveActiveProviderMode(),
    voiceEnabled: isVoiceConfigured(),
  };
}
