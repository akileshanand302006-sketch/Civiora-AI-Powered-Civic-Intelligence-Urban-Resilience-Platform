// ============================================================
// Civiora — Role-Aware Enterprise HTML & Plain-Text Email Templates
// Royal Sapphire & Deep Midnight Navy Visual System • Zero Token Exposure
// ============================================================

import { INCIDENT_CATEGORY_LABELS, type IncidentCategory } from '@civicpulse/shared';
import type { EmailEventType } from './emailDelivery.model.js';

export function escapeHtml(str?: unknown): string {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export interface EmailTemplateContext {
  eventType: EmailEventType;
  recipientRole: string;
  recipientName?: string;
  portalUrl: string;
  incident?: {
    _id?: unknown;
    id?: string;
    incidentNumber?: string;
    title?: string;
    description?: string;
    category?: string;
    priority?: string;
    isEmergency?: boolean;
    status?: string;
    location?: { address?: string; coordinates?: [number, number]; ward?: string };
    createdAt?: Date | string;
    dueDate?: Date | string;
  };
  job?: {
    _id?: unknown;
    id?: string;
    priority?: string;
    slaDeadline?: Date | string;
    notes?: string;
    jobStatus?: string;
    declineReason?: string;
    blockedReason?: string;
    reworkInstructions?: string;
  };
  actorName?: string;
  notes?: string;
  correctiveActions?: string;
  progressPercent?: number;
  resetLink?: string;
  securityDetail?: {
    action?: string;
    resource?: string;
    severity?: string;
    summary?: string;
  };
  hasAttachment?: boolean;
  attachmentFilename?: string;
}

interface EventTheme {
  badge: string;
  bannerTitle: string;
  accentColor: string;
  subjectPrefix: string;
  ctaLabel: string;
  ctaPath: string;
  roleGuidance: Record<string, string>;
  defaultNotice: string;
}

const EVENT_THEMES: Record<EmailEventType, EventTheme> = {
  INCIDENT_REPORTED: {
    badge: 'NEW CITIZEN REPORT',
    bannerTitle: 'New Civic Hazard Logged',
    accentColor: '#3B82F6',
    subjectPrefix: 'New Hazard Report',
    ctaLabel: 'Review Incident in Command Portal',
    ctaPath: '/dashboard?section=incoming-reports',
    roleGuidance: {
      department_manager: 'A new civic report routed to your department is ready for review and worker assignment.',
      manager: 'A new civic report routed to your department is ready for review and worker assignment.',
      moderator: 'Please verify hazard authenticity and duplicate status in the moderation queue.',
      tenant_admin: 'Tenant operations update: a new civic report has entered dispatch triage.',
      citizen: 'Thank you for submitting your civic report. Our municipal team has received your submission.',
    },
    defaultNotice: 'A new citizen civic report has been registered and logged in Civiora.',
  },
  REPORT_VERIFIED: {
    badge: 'VERIFICATION UPDATE',
    bannerTitle: 'Civic Report Verification Status Updated',
    accentColor: '#18D5F5',
    subjectPrefix: 'Verification Update',
    ctaLabel: 'View Report Status',
    ctaPath: '/dashboard',
    roleGuidance: {
      citizen: 'Your civic report has been reviewed by municipal authorities. Sign in to view live progress.',
      manager: 'Report verification is complete and ready for field job allocation.',
      moderator: 'Verification decision has been recorded cleanly in the audit ledger.',
    },
    defaultNotice: 'The verification status of this civic report has been updated.',
  },
  INCIDENT_ASSIGNED: {
    badge: 'WORK ORDER ASSIGNED',
    bannerTitle: 'Field Operations Assignment Dispatched',
    accentColor: '#2878FF',
    subjectPrefix: 'Job Assignment',
    ctaLabel: 'Open Field Worker Portal',
    ctaPath: '/dashboard?section=assigned-jobs',
    roleGuidance: {
      field_worker: 'You have been assigned a municipal repair job. Sign in to accept and review instructions & GPS location.',
      assigned_worker: 'You have been assigned a municipal repair job. Sign in to accept and review instructions & GPS location.',
      manager: 'Worker assignment persisted and scheduled against SLA deadlines.',
      officer: 'Field work order assigned and active under department coordination.',
    },
    defaultNotice: 'A municipal field work order has been assigned for remediation.',
  },
  JOB_ACCEPTED: {
    badge: 'ASSIGNMENT ACCEPTED',
    bannerTitle: 'Field Worker Accepted Work Order',
    accentColor: '#21D98B',
    subjectPrefix: 'Job Accepted',
    ctaLabel: 'Track Job Progress',
    ctaPath: '/dashboard?section=active-jobs',
    roleGuidance: {
      manager: 'The assigned field worker accepted this work order and will begin execution shortly.',
      officer: 'Assigned technician confirmed availability and accepted the job.',
    },
    defaultNotice: 'The assigned field worker accepted the work order.',
  },
  JOB_DECLINED: {
    badge: 'REASSIGNMENT NEEDED',
    bannerTitle: 'Field Worker Declined Assignment',
    accentColor: '#FFB547',
    subjectPrefix: 'Assignment Declined',
    ctaLabel: 'Reassign in Manager Queue',
    ctaPath: '/dashboard?section=unassigned-issues',
    roleGuidance: {
      manager: 'The worker declined this assignment. The job has been returned cleanly to your unassigned queue.',
      officer: 'Assignment returned to triage following worker decline reason.',
    },
    defaultNotice: 'A field worker declined an assignment; manager reassignment is required.',
  },
  WORK_STARTED: {
    badge: 'WORK IN PROGRESS',
    bannerTitle: 'Field Repair Session Started',
    accentColor: '#18D5F5',
    subjectPrefix: 'Work Started',
    ctaLabel: 'Monitor Active Job',
    ctaPath: '/dashboard?section=active-jobs',
    roleGuidance: {
      manager: 'Field worker has clocked in and started an active repair work session on site.',
      officer: 'On-site field work session is actively underway.',
    },
    defaultNotice: 'A certified field worker has started on-site remediation work.',
  },
  PROGRESS_SIGNIFICANT: {
    badge: 'MILESTONE UPDATE',
    bannerTitle: 'Significant Field Progress Logged',
    accentColor: '#3B82F6',
    subjectPrefix: 'Progress Milestone',
    ctaLabel: 'Inspect Progress Notes',
    ctaPath: '/dashboard?section=active-jobs',
    roleGuidance: {
      manager: 'A major progress milestone update was recorded by the field worker.',
    },
    defaultNotice: 'Significant progress has been documented on the active work order.',
  },
  WORK_PAUSED: {
    badge: 'WORK PAUSED',
    bannerTitle: 'Field Work Session Paused',
    accentColor: '#FFB547',
    subjectPrefix: 'Work Paused',
    ctaLabel: 'Review Pause Reason',
    ctaPath: '/dashboard?section=active-jobs',
    roleGuidance: {
      manager: 'The field worker paused the active session. SLA exclusion and pause reason have been logged.',
      officer: 'Active field session is temporarily paused.',
    },
    defaultNotice: 'Active field repair work was paused with a recorded reason.',
  },
  JOB_BLOCKED: {
    badge: 'BLOCKER ESCALATION',
    bannerTitle: 'Field Work Blocked — Action Needed',
    accentColor: '#FF536B',
    subjectPrefix: 'JOB BLOCKED',
    ctaLabel: 'Resolve Blocker in Command',
    ctaPath: '/dashboard?section=active-jobs',
    roleGuidance: {
      manager: 'The field worker reported a site blocker preventing completion. Immediate coordination may be required.',
      emergency_operator: 'Urgent blocker reported on a critical incident requiring immediate escalation support.',
      officer: 'Field execution is blocked; review required assistance.',
    },
    defaultNotice: 'Field work has been marked BLOCKED and requires departmental assistance.',
  },
  WORK_COMPLETED: {
    badge: 'AWAITING APPROVAL',
    bannerTitle: 'Completion Submitted for Review',
    accentColor: '#8057FF',
    subjectPrefix: 'Completion Submitted',
    ctaLabel: 'Open Completion Review Centre',
    ctaPath: '/dashboard?section=completion-approvals',
    roleGuidance: {
      manager: 'Field work is complete and photographic evidence is ready for independent approval or rework review.',
      officer: 'Worker submitted completion evidence; verification inspection awaits review.',
    },
    defaultNotice: 'Field work completion and evidence have been submitted for authorized verification.',
  },
  RESOLUTION_APPROVED: {
    badge: 'OFFICIALLY RESOLVED',
    bannerTitle: 'Civic Hazard Verified & Resolved',
    accentColor: '#21D98B',
    subjectPrefix: 'RESOLVED',
    ctaLabel: 'Download Resolution Dossier',
    ctaPath: '/dashboard',
    roleGuidance: {
      citizen: 'Good news! Your reported civic issue has been repaired, independently verified, and marked resolved.',
      field_worker: 'Your completion submission was approved by department command. Thank you for restoring civic safety!',
      manager: 'Final resolution recorded, audited, and parent report marked RESOLVED.',
      tenant_admin: 'Municipal incident officially resolved with verified resolution dossier.',
    },
    defaultNotice: 'The repair work passed verification and the civic incident is officially resolved.',
  },
  REWORK_REQUIRED: {
    badge: 'REWORK REQUESTED',
    bannerTitle: 'Corrective Action Required',
    accentColor: '#FFB547',
    subjectPrefix: 'Rework Required',
    ctaLabel: 'View Rework Instructions',
    ctaPath: '/dashboard?section=assigned-jobs',
    roleGuidance: {
      field_worker: 'Manager requested corrective follow-up before approving completion. Review instructions and resubmit evidence.',
      manager: 'Rework request logged while preserving original submission evidence.',
    },
    defaultNotice: 'The completion review requested corrective rework before final approval.',
  },
  SLA_OVERDUE: {
    badge: 'SLA ESCALATION',
    bannerTitle: 'Deadline Breached / Overdue Work Order',
    accentColor: '#FF536B',
    subjectPrefix: 'SLA OVERDUE ALERT',
    ctaLabel: 'Inspect Overdue Queue',
    ctaPath: '/dashboard?section=overdue-jobs',
    roleGuidance: {
      manager: 'An incident or active work order in your department has exceeded its target SLA deadline.',
      tenant_admin: 'SLA breach alert escalated for municipal oversight.',
      emergency_operator: 'High-priority emergency SLA threshold exceeded — immediate attention needed.',
    },
    defaultNotice: 'An operational work order has exceeded its SLA deadline.',
  },
  SECURITY_EVENT: {
    badge: 'SECURITY & GOVERNANCE',
    bannerTitle: 'Administrative / Audit Event Logged',
    accentColor: '#A78BFA',
    subjectPrefix: 'Security & Audit Notice',
    ctaLabel: 'Open Audit Log Viewer',
    ctaPath: '/dashboard',
    roleGuidance: {
      security_auditor: 'A governance or security event has been appended to the immutable audit trail (citizen PII redacted).',
      system_admin: 'System administration & governance event notification.',
      tenant_admin: 'Tenant governance audit alert.',
    },
    defaultNotice: 'An administrative or security compliance event occurred in Civiora.',
  },
  AUTH_PASSWORD_RESET: {
    badge: 'ACCOUNT SECURITY',
    bannerTitle: 'Password Reset Verification',
    accentColor: '#2878FF',
    subjectPrefix: 'Password Reset Instructions',
    ctaLabel: 'Reset Account Password',
    ctaPath: '/login',
    roleGuidance: {},
    defaultNotice: 'Use the secure link below to reset your Civiora password. Never share this link with anyone.',
  },
};

export function renderEmailTemplate(ctx: EmailTemplateContext): {
  subject: string;
  templateName: string;
  html: string;
  text: string;
} {
  const theme = EVENT_THEMES[ctx.eventType] || EVENT_THEMES.INCIDENT_REPORTED;
  const inc = ctx.incident;
  const refCode = inc?.incidentNumber || (ctx.job?.id ? `JOB-${String(ctx.job.id).slice(-6).toUpperCase()}` : 'PLATFORM');
  const catLabel =
    (inc?.category && INCIDENT_CATEGORY_LABELS[inc.category as IncidentCategory]) ||
    inc?.category ||
    'Civic Operations';

  const roleKey = (ctx.recipientRole || '').toLowerCase();
  const roleNotice = theme.roleGuidance[roleKey] || theme.defaultNotice;
  const isSecurityAuditor = roleKey === 'security_auditor';
  const isCitizen = roleKey === 'citizen';

  const basePortal = ctx.portalUrl.replace(/\/+$/, '');
  const actionHref =
    ctx.eventType === 'AUTH_PASSWORD_RESET' && ctx.resetLink
      ? ctx.resetLink
      : `${basePortal}${theme.ctaPath}`;

  const coords =
    !isSecurityAuditor && inc?.location?.coordinates?.length === 2
      ? `${inc.location.coordinates[1].toFixed(5)}, ${inc.location.coordinates[0].toFixed(5)}`
      : undefined;

  const subject =
    ctx.eventType === 'AUTH_PASSWORD_RESET'
      ? `[CIVIORA] ${theme.subjectPrefix}`
      : `[CIVIORA] ${theme.subjectPrefix}: #${refCode}${inc?.title && !isSecurityAuditor ? ` — ${inc.title.slice(0, 64)}` : ''}`;

  const priority = (ctx.job?.priority || inc?.priority || 'medium').toUpperCase();
  const priorityColor =
    priority === 'CRITICAL' ? '#FF536B' : priority === 'HIGH' ? '#FFB547' : priority === 'MEDIUM' ? '#3B82F6' : '#21D98B';

  const detailRows: Array<{ label: string; value: string; color?: string }> = [];

  if (ctx.eventType === 'SECURITY_EVENT' && ctx.securityDetail) {
    detailRows.push(
      { label: 'Event Action', value: ctx.securityDetail.action || 'AUDIT_EVENT' },
      { label: 'Resource Scope', value: ctx.securityDetail.resource || 'Platform' },
      { label: 'Classification', value: ctx.securityDetail.severity || 'INFO' },
    );
  } else if (ctx.eventType !== 'AUTH_PASSWORD_RESET' && inc) {
    detailRows.push({ label: 'Reference ID', value: `#${refCode}`, color: '#18D5F5' });
    if (ctx.job?._id || ctx.job?.id) {
      detailRows.push({ label: 'Work Order ID', value: String(ctx.job._id || ctx.job.id) });
    }
    detailRows.push({ label: 'Category', value: catLabel });
    detailRows.push({
      label: 'Priority',
      value: `${priority}${inc.isEmergency ? ' (EMERGENCY)' : ''}`,
      color: priorityColor,
    });
    if (!isSecurityAuditor && inc.title) {
      detailRows.push({ label: 'Issue Title', value: inc.title });
    }
    if (!isSecurityAuditor && inc.location?.address) {
      detailRows.push({ label: 'Location', value: inc.location.address });
    }
    if (coords && !isCitizen) {
      detailRows.push({ label: 'GPS Coordinates', value: coords });
    }
    if (ctx.job?.slaDeadline) {
      detailRows.push({
        label: 'Target Deadline',
        value: new Date(ctx.job.slaDeadline).toUTCString(),
      });
    }
    if (typeof ctx.progressPercent === 'number') {
      detailRows.push({ label: 'Reported Progress', value: `${ctx.progressPercent}%`, color: '#18D5F5' });
    }
  }

  detailRows.push({ label: 'Recorded Time (UTC)', value: new Date().toUTCString() });
  if (ctx.actorName && !isCitizen) {
    detailRows.push({ label: 'Action By', value: ctx.actorName });
  }

  const rowsHtml = detailRows
    .map(
      (r) => `
      <tr>
        <td style="padding: 8px 0; color: #7DB2FF; width: 38%; font-size: 12px; border-bottom: 1px solid rgba(125,178,255,0.12);">${escapeHtml(r.label)}</td>
        <td style="padding: 8px 0; color: ${r.color || '#E6F0FF'}; font-weight: 600; font-size: 13px; border-bottom: 1px solid rgba(125,178,255,0.12);">${escapeHtml(r.value)}</td>
      </tr>`,
    )
    .join('');

  const operationalBoxContent = [
    ctx.notes ? `<div><strong>Notes:</strong> ${escapeHtml(ctx.notes)}</div>` : '',
    ctx.job?.notes && !isCitizen ? `<div style="margin-top:6px;"><strong>Manager Instructions:</strong> ${escapeHtml(ctx.job.notes)}</div>` : '',
    ctx.job?.declineReason ? `<div style="margin-top:6px;"><strong>Decline Reason:</strong> ${escapeHtml(ctx.job.declineReason)}</div>` : '',
    ctx.job?.blockedReason ? `<div style="margin-top:6px;"><strong>Blocker:</strong> ${escapeHtml(ctx.job.blockedReason)}</div>` : '',
    ctx.correctiveActions ? `<div style="margin-top:6px;"><strong>Corrective Actions:</strong> ${escapeHtml(ctx.correctiveActions)}</div>` : '',
    ctx.securityDetail?.summary ? `<div>${escapeHtml(ctx.securityDetail.summary)}</div>` : '',
  ]
    .filter(Boolean)
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#050711;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#E6F0FF;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#050711;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:linear-gradient(180deg,#091747 0%,#0B1328 100%);border:1px solid rgba(125,178,255,0.22);border-radius:16px;overflow:hidden;box-shadow:0 24px 48px rgba(0,0,0,0.65);">
          <tr>
            <td style="padding:26px 28px;background:linear-gradient(135deg,#091747 0%,#0D2C8E 65%,#1746A2 100%);border-bottom:2px solid ${theme.accentColor};">
              <table width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:11px;letter-spacing:2px;font-weight:700;text-transform:uppercase;color:${theme.accentColor};margin-bottom:6px;">
                      CIVIORA • AIOS URBAN RESILIENCE
                    </div>
                    <h1 style="margin:0;font-size:20px;font-weight:700;color:#FFFFFF;line-height:1.25;">
                      ${escapeHtml(theme.bannerTitle)}
                    </h1>
                  </td>
                  <td align="right" style="vertical-align:top;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(5,7,17,0.45);border:1px solid ${theme.accentColor};color:#E6F0FF;font-size:10px;font-weight:700;letter-spacing:0.6px;">
                      ${escapeHtml(theme.badge)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;">
              ${ctx.recipientName ? `<p style="margin:0 0 10px;font-size:14px;color:#E6F0FF;">Hello <strong>${escapeHtml(ctx.recipientName)}</strong>,</p>` : ''}
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#C7D6F5;">
                ${escapeHtml(roleNotice)}
              </p>
              <div style="background:rgba(5,7,17,0.55);border:1px solid rgba(125,178,255,0.16);border-radius:12px;padding:14px 18px;margin-bottom:18px;">
                <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
                  ${rowsHtml}
                </table>
              </div>
              ${
                !isSecurityAuditor && !isCitizen && inc?.description
                  ? `<div style="margin-bottom:16px;padding:12px 14px;border-left:3px solid ${theme.accentColor};background:rgba(23,70,162,0.22);border-radius:6px;font-size:13px;line-height:1.5;color:#DCE8FF;">
                      <div style="font-size:11px;text-transform:uppercase;color:#7DB2FF;font-weight:700;margin-bottom:4px;">Incident Summary</div>
                      ${escapeHtml(inc.description)}
                    </div>`
                  : ''
              }
              ${
                operationalBoxContent
                  ? `<div style="margin-bottom:18px;padding:12px 14px;border-left:3px solid #18D5F5;background:rgba(24,213,245,0.08);border-radius:6px;font-size:13px;line-height:1.5;color:#E6F0FF;">
                      ${operationalBoxContent}
                    </div>`
                  : ''
              }
              <div style="text-align:center;margin:24px 0 12px;">
                <a href="${escapeHtml(actionHref)}" style="display:inline-block;padding:12px 28px;border-radius:10px;background:linear-gradient(135deg,#2878FF 0%,#1746A2 100%);color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border:1px solid rgba(125,178,255,0.45);">
                  ${escapeHtml(theme.ctaLabel)} &rarr;
                </a>
              </div>
              <p style="margin:8px 0 0;font-size:11px;text-align:center;color:#7DB2FF;">
                Authentication is required to view protected case files and evidence.
              </p>
              ${
                ctx.hasAttachment && ctx.attachmentFilename
                  ? `<p style="margin:12px 0 0;font-size:12px;text-align:center;color:#9FC9FF;">Attached Document: <strong>${escapeHtml(ctx.attachmentFilename)}</strong></p>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:rgba(5,7,17,0.7);border-top:1px solid rgba(125,178,255,0.14);font-size:11px;color:#6F7D96;text-align:center;">
              Civiora Municipal Operations &bull; Encrypted Role Notification &bull; Reference #${escapeHtml(refCode)}
              <br />
              Manage notification preferences in your <a href="${escapeHtml(basePortal)}/dashboard" style="color:#7DB2FF;text-decoration:underline;">Civiora profile settings</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `CIVIORA — ${theme.bannerTitle}`,
    `Reference: #${refCode}`,
    roleNotice,
    '',
    ...detailRows.map((r) => `${r.label}: ${r.value}`),
    ...(ctx.notes ? ['', `Notes: ${ctx.notes}`] : []),
    ...(ctx.correctiveActions ? [`Corrective Actions: ${ctx.correctiveActions}`] : []),
    '',
    `Access Portal (Sign-in Required): ${actionHref}`,
  ];

  return {
    subject,
    templateName: `civiora_${ctx.eventType.toLowerCase()}`,
    html,
    text: textLines.join('\n'),
  };
}
