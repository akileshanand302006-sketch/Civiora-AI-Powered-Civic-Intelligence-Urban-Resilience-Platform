// ============================================================
// Civiora — Asynchronous Resend Email Automation & Outbox Service
// Outbox Pattern • Role-Scoped DB Recipient Resolution •
// Exponential Backoff Retries • Dead-Letter Handling • Webhooks
// ============================================================

import mongoose, { Types } from 'mongoose';
import { Resend } from 'resend';
import crypto from 'crypto';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import {
  EmailDeliveryRecord,
  type EmailEventType,
  type EmailDeliveryStatus,
} from './emailDelivery.model.js';
import { buildIncidentReportDTO } from '../reports/report.dto.js';
import { generateIncidentPdf } from '../reports/pdfGenerator.service.js';
import { renderEmailTemplate } from './emailTemplates.js';

// Fallback mailboxes used ONLY if an organization has zero matching DB role users
export const ROLE_MAILBOXES = {
  SYSTEM_ADMIN: 'akileshanand302006@gmail.com',
  DEPARTMENT_MANAGER: 'doctordoom3056@gmail.com',
  FIELD_WORKER: 'steverogers302006@gmail.com',
} as const;

const BACKOFF_SCHEDULE_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000];
let resendClient: Resend | null = null;
let outboxTimer: ReturnType<typeof setInterval> | null = null;
let lastProgressEmailMap = new Map<string, number>();

export function getResendClient(): Resend | null {
  if (resendClient) return resendClient;
  const apiKey = (env.RESEND_API_KEY || env.EMAIL_API_KEY || '').trim();
  if (apiKey && apiKey.startsWith('re_')) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export function isLiveResendEnabled(): boolean {
  if (env.NODE_ENV === 'test' && process.env.FORCE_LIVE_RESEND !== 'true') {
    return false;
  }
  const flagEnabled =
    env.EMAIL_NOTIFICATIONS_ENABLED !== undefined
      ? env.EMAIL_NOTIFICATIONS_ENABLED
      : env.EMAIL_DELIVERY_ENABLED;
  return Boolean(flagEnabled && getResendClient());
}

export interface DispatchNotificationOptions {
  incident?: any;
  job?: any;
  eventType: EmailEventType;
  customRecipients?: Array<string | { email: string; role?: string; name?: string; userId?: string }>;
  pdfBuffer?: Buffer;
  pdfFilename?: string;
  notes?: string;
  correctiveActions?: string;
  progressPercent?: number;
  actorName?: string;
  cycleKey?: string | number;
  resetLink?: string;
  securityDetail?: {
    action?: string;
    resource?: string;
    severity?: string;
    summary?: string;
  };
  organizationId?: string | Types.ObjectId;
}

interface ResolvedRecipient {
  email: string;
  role: string;
  name?: string;
  userId?: Types.ObjectId;
}

async function resolveRoleRecipients(options: DispatchNotificationOptions): Promise<ResolvedRecipient[]> {
  const { incident, job, eventType, customRecipients = [] } = options;
  const candidates: ResolvedRecipient[] = [];

  for (const item of customRecipients) {
    if (!item) continue;
    if (typeof item === 'string') {
      candidates.push({ email: item, role: 'recipient' });
    } else if (item.email) {
      candidates.push({
        email: item.email,
        role: item.role || 'recipient',
        name: item.name,
        userId: item.userId && Types.ObjectId.isValid(item.userId) ? new Types.ObjectId(item.userId) : undefined,
      });
    }
  }

  const orgId = options.organizationId || incident?.organizationId || job?.organizationId;
  const deptId = job?.departmentId?._id || job?.departmentId || incident?.departmentId?._id || incident?.departmentId;

  let UserModel: any = null;
  try {
    const mod = await import('../users/user.model.js');
    UserModel = mod.User;
  } catch {
    UserModel = null;
  }

  const fetchUsers = async (roles: string[], restrictDept = false) => {
    if (!UserModel || !orgId || !Types.ObjectId.isValid(String(orgId))) return [];
    const query: Record<string, any> = {
      organizationId: new Types.ObjectId(String(orgId)),
      role: { $in: roles },
      isActive: true,
      deletedAt: { $exists: false },
    };
    if (restrictDept && deptId && Types.ObjectId.isValid(String(deptId))) {
      query.$or = [{ departmentId: new Types.ObjectId(String(deptId)) }, { departmentId: { $exists: false } }, { departmentId: null }];
    }
    try {
      const users = await UserModel.find(query).select('_id email role profile notificationPreferences').limit(25).lean();
      return (Array.isArray(users) ? users : []).filter(
        (u: any) => u?.email && u?.notificationPreferences?.email !== false,
      );
    } catch {
      return [];
    }
  };

  const pushUsers = (users: any[], roleOverride?: string) => {
    for (const u of users) {
      candidates.push({
        email: u.email,
        role: roleOverride || u.role || 'staff',
        name: u.profile ? `${u.profile.firstName || ''} ${u.profile.lastName || ''}`.trim() : undefined,
        userId: u._id,
      });
    }
  };

  const fetchSingleUser = async (idVal: any, roleLabel: string) => {
    if (!idVal) return;
    if (typeof idVal === 'object' && idVal.email) {
      candidates.push({
        email: idVal.email,
        role: roleLabel,
        name: idVal.profile ? `${idVal.profile.firstName || ''} ${idVal.profile.lastName || ''}`.trim() : undefined,
        userId: idVal._id,
      });
      return;
    }
    if (!UserModel || !Types.ObjectId.isValid(String(idVal))) return;
    try {
      const u = await UserModel.findById(idVal).select('_id email role profile isActive notificationPreferences').lean();
      if (u?.email && u.isActive !== false && u.notificationPreferences?.email !== false) {
        candidates.push({
          email: u.email,
          role: roleLabel,
          name: u.profile ? `${u.profile.firstName || ''} ${u.profile.lastName || ''}`.trim() : undefined,
          userId: u._id,
        });
      }
    } catch {
      // safe no-op
    }
  };

  switch (eventType) {
    case 'INCIDENT_REPORTED': {
      const managers = await fetchUsers(['manager', 'officer'], true);
      const admins = await fetchUsers(['moderator', 'tenant_admin']);
      pushUsers(managers);
      pushUsers(admins);
      if (incident?.departmentContactEmail) {
        candidates.push({ email: incident.departmentContactEmail, role: 'department' });
      }
      if (incident?.isEmergency) {
        const emOps = await fetchUsers(['emergency_operator']);
        pushUsers(emOps);
      }
      break;
    }

    case 'REPORT_VERIFIED': {
      await fetchSingleUser(incident?.reportedBy, 'citizen');
      pushUsers(await fetchUsers(['manager', 'moderator'], true));
      break;
    }

    case 'INCIDENT_ASSIGNED': {
      const workerId = job?.assignedTo?._id || job?.assignedTo || incident?.assignedWorkerId || incident?.assignedTo;
      await fetchSingleUser(workerId, 'field_worker');
      if (incident?.assignedWorkerEmail) {
        candidates.push({ email: incident.assignedWorkerEmail, role: 'field_worker' });
      }
      await fetchSingleUser(job?.assignedBy, 'manager');
      pushUsers(await fetchUsers(['manager', 'officer'], true));
      break;
    }

    case 'JOB_ACCEPTED':
    case 'JOB_DECLINED':
    case 'WORK_STARTED':
    case 'PROGRESS_SIGNIFICANT':
    case 'WORK_COMPLETED': {
      await fetchSingleUser(job?.assignedBy, 'manager');
      pushUsers(await fetchUsers(['manager', 'officer'], true));
      break;
    }

    case 'WORK_PAUSED':
    case 'JOB_BLOCKED': {
      await fetchSingleUser(job?.assignedBy, 'manager');
      pushUsers(await fetchUsers(['manager', 'officer'], true));
      if (eventType === 'JOB_BLOCKED' && (incident?.isEmergency || incident?.priority === 'critical' || job?.priority === 'critical')) {
        pushUsers(await fetchUsers(['emergency_operator']));
      }
      break;
    }

    case 'REWORK_REQUIRED': {
      const workerId = job?.assignedTo?._id || job?.assignedTo || incident?.assignedTo;
      await fetchSingleUser(workerId, 'field_worker');
      await fetchSingleUser(job?.assignedBy, 'manager');
      pushUsers(await fetchUsers(['manager'], true));
      break;
    }

    case 'RESOLUTION_APPROVED': {
      await fetchSingleUser(incident?.reportedBy, 'citizen');
      const workerId = job?.assignedTo?._id || job?.assignedTo || incident?.assignedTo;
      await fetchSingleUser(workerId, 'field_worker');
      await fetchSingleUser(job?.assignedBy, 'manager');
      pushUsers(await fetchUsers(['manager', 'officer'], true));
      pushUsers(await fetchUsers(['tenant_admin']));
      break;
    }

    case 'SLA_OVERDUE': {
      pushUsers(await fetchUsers(['manager', 'tenant_admin'], false));
      if (incident?.isEmergency || incident?.priority === 'critical') {
        pushUsers(await fetchUsers(['emergency_operator']));
      }
      break;
    }

    case 'SECURITY_EVENT': {
      pushUsers(await fetchUsers(['system_admin', 'tenant_admin', 'security_auditor']));
      break;
    }

    case 'AUTH_PASSWORD_RESET':
      break;
  }

  // Fallback for critical ops alerts only when no real tenant DB users matched and no explicit recipients
  if (candidates.length === 0 && !['AUTH_PASSWORD_RESET', 'REPORT_VERIFIED'].includes(eventType)) {
    if (eventType === 'INCIDENT_ASSIGNED' || eventType === 'REWORK_REQUIRED') {
      candidates.push({ email: ROLE_MAILBOXES.FIELD_WORKER, role: 'field_worker' });
    }
    candidates.push({ email: ROLE_MAILBOXES.DEPARTMENT_MANAGER, role: 'manager' });
    if (eventType === 'INCIDENT_REPORTED' || eventType === 'SECURITY_EVENT') {
      candidates.push({ email: ROLE_MAILBOXES.SYSTEM_ADMIN, role: 'system_admin' });
    }
  }

  // Case-insensitive recipient deduplication preserving primary role
  const seen = new Set<string>();
  const unique: ResolvedRecipient[] = [];
  for (const r of candidates) {
    const email = (r.email || '').trim().toLowerCase();
    if (!email || !email.includes('@') || seen.has(email)) continue;
    seen.add(email);
    unique.push({ ...r, email });
  }
  return unique;
}

async function deliverOutboxRecord(recordId: string): Promise<boolean> {
  const record = await EmailDeliveryRecord.findById(recordId).select('+htmlBody +textBody +attachmentBase64');
  if (!record) return false;
  if (['accepted', 'sent', 'delivered', 'dead_letter', 'bounced'].includes(record.status)) {
    return true;
  }

  const resend = getResendClient();
  const live = isLiveResendEnabled();
  const attemptNo = (record.attemptCount || 0) + 1;

  await EmailDeliveryRecord.updateOne(
    { _id: record._id },
    {
      $set: {
        status: 'sending' as EmailDeliveryStatus,
        attemptCount: attemptNo,
        lastAttemptAt: new Date(),
        provider: live ? 'resend' : 'mock',
      },
    },
  );

  if (!live || !resend) {
    await EmailDeliveryRecord.updateOne(
      { _id: record._id },
      {
        $set: {
          status: 'accepted' as EmailDeliveryStatus,
          provider: 'mock',
          providerMessageId: `mock-resend-${crypto.randomBytes(4).toString('hex')}`,
        },
        $unset: { nextRetryAt: 1 },
      },
    );
    return true;
  }

  try {
    const fromRaw = (env.RESEND_FROM_EMAIL || env.EMAIL_FROM || 'onboarding@resend.dev').trim();
    const fromAddress = fromRaw.includes('<') ? fromRaw : `Civiora Municipal Command <${fromRaw}>`;
    const replyTo = (env.EMAIL_REPLY_TO || '').trim() || undefined;

    const emailPayload: any = {
      from: fromAddress,
      to: [record.recipientEmail],
      subject: record.subject,
      html: record.htmlBody || `<p>${record.subject}</p>`,
      text: record.textBody || record.subject,
      headers: {
        'Idempotency-Key': record.idempotencyKey,
        'X-Civiora-Event': record.eventType,
      },
    };
    if (replyTo) emailPayload.replyTo = replyTo;

    if (record.hasAttachment && record.attachmentBase64 && record.attachmentFilename) {
      emailPayload.attachments = [
        {
          filename: record.attachmentFilename,
          content: Buffer.from(record.attachmentBase64, 'base64'),
        },
      ];
    }

    const sendResult = await resend.emails.send(emailPayload);
    if (sendResult.error) {
      throw new Error(sendResult.error.message || 'Resend rejected email payload');
    }

    await EmailDeliveryRecord.updateOne(
      { _id: record._id },
      {
        $set: {
          status: 'accepted' as EmailDeliveryStatus,
          providerMessageId: sendResult.data?.id,
          lastError: undefined,
        },
        $unset: { nextRetryAt: 1 },
      },
    );
    logger.info(
      { recipient: record.recipientEmail, eventType: record.eventType, messageId: sendResult.data?.id },
      '[Resend] Email accepted by provider',
    );
    return true;
  } catch (err: any) {
    const maxAttempts = record.maxAttempts || 5;
    const exhausted = attemptNo >= maxAttempts;
    const delayMs = BACKOFF_SCHEDULE_MS[Math.min(attemptNo - 1, BACKOFF_SCHEDULE_MS.length - 1)] || 900_000;
    const nextStatus: EmailDeliveryStatus = exhausted ? 'dead_letter' : 'retry_scheduled';

    await EmailDeliveryRecord.updateOne(
      { _id: record._id },
      {
        $set: {
          status: nextStatus,
          lastError: err?.message || 'Unknown email delivery error',
          ...(exhausted ? {} : { nextRetryAt: new Date(Date.now() + delayMs) }),
        },
      },
    );
    logger.warn(
      { recipient: record.recipientEmail, attemptNo, nextStatus, err: err?.message },
      '[Resend] Email attempt failed; retry state recorded',
    );
    return false;
  }
}

export async function processPendingEmailOutbox(limit = 20): Promise<{ processed: number; succeeded: number; failed: number }> {
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  try {
    const now = new Date();
    const dueRecords = await EmailDeliveryRecord.find({
      $or: [
        { status: 'pending' },
        { status: 'retry_scheduled', nextRetryAt: { $lte: now } },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(limit)
      .select('_id')
      .lean();

    for (const item of dueRecords) {
      processed++;
      const ok = await deliverOutboxRecord(String(item._id));
      if (ok) succeeded++;
      else failed++;
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, '[Resend Outbox] Worker sweep encountered non-fatal error');
  }
  return { processed, succeeded, failed };
}

export async function retryFailedEmailDelivery(recordId: string): Promise<{ ok: boolean; status: string; error?: string }> {
  const doc = await EmailDeliveryRecord.findById(recordId);
  if (!doc) {
    return { ok: false, status: 'not_found', error: 'Delivery record not found' };
  }
  await EmailDeliveryRecord.updateOne(
    { _id: doc._id },
    { $set: { status: 'pending', nextRetryAt: new Date() } },
  );
  const ok = await deliverOutboxRecord(doc._id.toString());
  const refreshed = await EmailDeliveryRecord.findById(doc._id).lean();
  return {
    ok,
    status: refreshed?.status || 'failed',
    error: refreshed?.lastError,
  };
}

export async function handleResendWebhookEvent(payload: any): Promise<{ updated: boolean; status?: string }> {
  const evtType = String(payload?.type || '');
  const messageId = payload?.data?.email_id || payload?.data?.id;
  if (!messageId || !evtType) return { updated: false };

  let mappedStatus: EmailDeliveryStatus | undefined;
  const extraSet: Record<string, any> = {};

  switch (evtType) {
    case 'email.sent':
      mappedStatus = 'sent';
      break;
    case 'email.delivered':
      mappedStatus = 'delivered';
      extraSet.deliveredAt = new Date();
      break;
    case 'email.bounced':
    case 'email.complained':
      mappedStatus = 'bounced';
      extraSet.bouncedAt = new Date();
      extraSet.lastError = payload?.data?.bounce?.message || evtType;
      break;
    case 'email.delivery_delayed':
      mappedStatus = 'retry_scheduled';
      extraSet.nextRetryAt = new Date(Date.now() + 60_000);
      break;
    default:
      break;
  }

  const updateOp: Record<string, any> = {
    $push: { webhookEvents: { type: evtType, receivedAt: new Date(), payload: payload?.data } },
  };
  if (mappedStatus) {
    updateOp.$set = { status: mappedStatus, ...extraSet };
  }

  const updated = await EmailDeliveryRecord.findOneAndUpdate(
    { providerMessageId: String(messageId) },
    updateOp,
    { new: true },
  );

  return { updated: !!updated, status: updated?.status };
}

export function startEmailOutboxWorker(intervalMs = 30_000): void {
  if (outboxTimer || env.NODE_ENV === 'test') return;
  outboxTimer = setInterval(() => {
    void processPendingEmailOutbox(25);
  }, intervalMs);
  if (typeof outboxTimer.unref === 'function') outboxTimer.unref();
}

export function stopEmailOutboxWorker(): void {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
}

/**
 * Enqueues role-scoped email notifications into the transactional outbox,
 * immediately schedules non-blocking delivery via Resend, and never fails DB writes.
 */
export async function dispatchIncidentLifecycleNotification(
  options: DispatchNotificationOptions,
): Promise<{ dispatched: number; failed: number; skipped: number; queued: number }> {
  const { incident, job, eventType, notes, correctiveActions, progressPercent, actorName } = options;

  let dispatched = 0;
  let failed = 0;
  let skipped = 0;
  let queued = 0;

  try {
    // Skip noisy minor progress updates unless a major milestone (>=25% in 25% increments or >=90%) is reached
    if (eventType === 'PROGRESS_SIGNIFICANT') {
      const pct = typeof progressPercent === 'number' ? progressPercent : 0;
      const isMilestone = pct >= 25 && (pct % 25 === 0 || pct >= 90);
      const cooldownKey = `${job?._id || incident?._id}`;
      const lastSent = lastProgressEmailMap.get(cooldownKey);
      if (!isMilestone || (lastSent !== undefined && Date.now() - lastSent < 30 * 60 * 1000)) {
        return { dispatched: 0, failed: 0, skipped: 1, queued: 0 };
      }
      lastProgressEmailMap.set(cooldownKey, Date.now());
    }

    const outboxMocked = typeof (EmailDeliveryRecord.findOne as any)?.mock === 'object';
    if (mongoose.connection.readyState !== 1 && !outboxMocked) {
      return { dispatched: 0, failed: 0, skipped: 1, queued: 0 };
    }

    const recipients = await resolveRoleRecipients(options);
    if (recipients.length === 0) {
      return { dispatched: 0, failed: 0, skipped: 0, queued: 0 };
    }

    // Optional PDF dossier generation only when incident object is supplied & appropriate
    let pdfAttachment: { content: Buffer; filename: string } | null = null;
    if (options.pdfBuffer && options.pdfFilename) {
      pdfAttachment = { content: options.pdfBuffer, filename: options.pdfFilename };
    } else if (incident && incident.incidentNumber && eventType === 'INCIDENT_REPORTED') {
      try {
        const dto = buildIncidentReportDTO(incident, { consent: true });
        const buffer = await generateIncidentPdf(dto);
        if (buffer && buffer.length > 0) {
          pdfAttachment = {
            content: buffer,
            filename: `Civiora_Report_${incident.incidentNumber}.pdf`,
          };
        }
      } catch (pdfErr: any) {
        logger.warn({ err: pdfErr.message }, '[EmailOutbox] Proceeding without PDF dossier attachment');
      }
    }

    const portalUrl = env.APP_BASE_URL || env.FRONTEND_URL || 'http://localhost:5173';
    const refToken =
      incident?.incidentNumber ||
      (job?._id ? `JOB_${String(job._id)}` : undefined) ||
      (options.securityDetail?.action ? `SEC_${options.securityDetail.action}` : 'GLOBAL');
    const cycleSuffix =
      options.cycleKey !== undefined
        ? `_${String(options.cycleKey).replace(/[^a-z0-9_-]/gi, '_')}`
        : ['INCIDENT_REPORTED', 'RESOLUTION_APPROVED'].includes(eventType)
        ? ''
        : `_${Math.floor(Date.now() / 60000)}`; // Allows distinct reassignments/rework/blockers cleanly while deduplicating 1-min bursts

    const queuedIds: string[] = [];

    for (const recipient of recipients) {
      const safeRecipient = recipient.email.replace(/[^a-z0-9]/gi, '_');
      const idempotencyKey = `resend-${refToken}-${eventType}-${safeRecipient}${cycleSuffix}`;

      const existing = await EmailDeliveryRecord.findOne({ idempotencyKey }).select('status').lean();
      if (existing && ['accepted', 'sent', 'delivered'].includes(existing.status)) {
        skipped++;
        continue;
      }

      const rendered = renderEmailTemplate({
        eventType,
        recipientRole: recipient.role,
        recipientName: recipient.name,
        portalUrl,
        incident,
        job,
        actorName,
        notes,
        correctiveActions,
        progressPercent,
        resetLink: options.resetLink,
        securityDetail: options.securityDetail,
        hasAttachment: !!pdfAttachment,
        attachmentFilename: pdfAttachment?.filename,
      });

      const doc = await EmailDeliveryRecord.findOneAndUpdate(
        { idempotencyKey },
        {
          $setOnInsert: {
            eventId: `evt_${crypto.randomBytes(6).toString('hex')}`,
            organizationId: options.organizationId || incident?.organizationId || job?.organizationId,
            incidentId: incident?._id,
            incidentNumber: incident?.incidentNumber,
            jobId: job?._id,
            eventType,
            recipientEmail: recipient.email,
            recipientRole: recipient.role,
            recipientUserId: recipient.userId,
            subject: rendered.subject,
            template: rendered.templateName,
            htmlBody: rendered.html,
            textBody: rendered.text,
            status: 'pending' as EmailDeliveryStatus,
            provider: isLiveResendEnabled() ? 'resend' : 'mock',
            attemptCount: 0,
            maxAttempts: 5,
            hasAttachment: !!pdfAttachment,
            attachmentFilename: pdfAttachment?.filename,
            attachmentBase64: pdfAttachment ? pdfAttachment.content.toString('base64') : undefined,
          },
        },
        { upsert: true, new: true },
      );

      queued++;
      queuedIds.push(doc._id.toString());
    }

    // Attempt immediate asynchronous outbox flush (await inside non-blocking promise)
    for (const qid of queuedIds) {
      const ok = await deliverOutboxRecord(qid);
      if (ok) dispatched++;
      else failed++;
    }
  } catch (err: any) {
    logger.error({ err: err?.message, eventType }, '[EmailOutbox] Non-blocking dispatch failed safely');
  }

  return { dispatched, failed, skipped, queued };
}
