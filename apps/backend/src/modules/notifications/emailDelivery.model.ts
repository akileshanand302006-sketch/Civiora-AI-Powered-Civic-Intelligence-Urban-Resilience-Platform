// ============================================================
// Civiora — Durable Email Outbox & Delivery Record Model
// Transactional outbox for role-based notifications, Resend message IDs,
// exponential backoff retries, dead-letter handling, and webhook tracking
// ============================================================

import mongoose, { type Document, Schema, type Types } from 'mongoose';

export type EmailDeliveryStatus =
  | 'pending'
  | 'processing'
  | 'sending'
  | 'sent'
  | 'accepted'
  | 'delivered'
  | 'bounced'
  | 'failed'
  | 'retry_scheduled'
  | 'dead_letter';

export type EmailEventType =
  | 'INCIDENT_REPORTED'
  | 'REPORT_VERIFIED'
  | 'INCIDENT_ASSIGNED'
  | 'JOB_ACCEPTED'
  | 'JOB_DECLINED'
  | 'WORK_STARTED'
  | 'PROGRESS_SIGNIFICANT'
  | 'WORK_PAUSED'
  | 'JOB_BLOCKED'
  | 'WORK_COMPLETED'
  | 'RESOLUTION_APPROVED'
  | 'REWORK_REQUIRED'
  | 'SLA_OVERDUE'
  | 'SECURITY_EVENT'
  | 'AUTH_PASSWORD_RESET';

export const ALL_EMAIL_EVENT_TYPES: EmailEventType[] = [
  'INCIDENT_REPORTED',
  'REPORT_VERIFIED',
  'INCIDENT_ASSIGNED',
  'JOB_ACCEPTED',
  'JOB_DECLINED',
  'WORK_STARTED',
  'PROGRESS_SIGNIFICANT',
  'WORK_PAUSED',
  'JOB_BLOCKED',
  'WORK_COMPLETED',
  'RESOLUTION_APPROVED',
  'REWORK_REQUIRED',
  'SLA_OVERDUE',
  'SECURITY_EVENT',
  'AUTH_PASSWORD_RESET',
];

export interface IEmailDeliveryRecord extends Document {
  _id: Types.ObjectId;
  eventId: string;
  organizationId?: Types.ObjectId;
  incidentId?: Types.ObjectId;
  incidentNumber?: string;
  jobId?: Types.ObjectId;
  eventType: EmailEventType;
  recipientEmail: string;
  recipientRole?: string;
  recipientUserId?: Types.ObjectId;
  subject: string;
  template: string;
  htmlBody?: string;
  textBody?: string;
  idempotencyKey: string;
  status: EmailDeliveryStatus;
  provider: 'resend' | 'mock';
  providerMessageId?: string;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt?: Date;
  lastAttemptAt?: Date;
  deliveredAt?: Date;
  bouncedAt?: Date;
  lastError?: string;
  hasAttachment: boolean;
  attachmentFilename?: string;
  attachmentBase64?: string;
  metadata?: Record<string, unknown>;
  webhookEvents?: Array<{
    type: string;
    receivedAt: Date;
    payload?: Record<string, unknown>;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const emailDeliveryRecordSchema = new Schema<IEmailDeliveryRecord>(
  {
    eventId: {
      type: String,
      required: true,
      index: true,
      default: () => `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      index: true,
    },
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      index: true,
    },
    incidentNumber: {
      type: String,
      index: true,
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Assignment',
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      enum: ALL_EMAIL_EVENT_TYPES,
      index: true,
    },
    recipientEmail: {
      type: String,
      required: true,
      index: true,
    },
    recipientRole: {
      type: String,
    },
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    subject: {
      type: String,
      required: true,
    },
    template: {
      type: String,
      required: true,
    },
    htmlBody: {
      type: String,
      select: false,
    },
    textBody: {
      type: String,
      select: false,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: [
        'pending',
        'processing',
        'sending',
        'sent',
        'accepted',
        'delivered',
        'bounced',
        'failed',
        'retry_scheduled',
        'dead_letter',
      ],
      default: 'pending',
      index: true,
    },
    provider: {
      type: String,
      enum: ['resend', 'mock'],
      default: 'resend',
    },
    providerMessageId: {
      type: String,
      index: true,
    },
    attemptCount: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    nextRetryAt: {
      type: Date,
      index: true,
    },
    lastAttemptAt: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },
    bouncedAt: {
      type: Date,
    },
    lastError: {
      type: String,
    },
    hasAttachment: {
      type: Boolean,
      default: false,
    },
    attachmentFilename: {
      type: String,
    },
    attachmentBase64: {
      type: String,
      select: false,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
    webhookEvents: [
      {
        type: { type: String },
        receivedAt: { type: Date, default: Date.now },
        payload: { type: Schema.Types.Mixed },
      },
    ],
  },
  {
    timestamps: true,
  },
);

emailDeliveryRecordSchema.index({ incidentId: 1, eventType: 1, recipientEmail: 1 });
emailDeliveryRecordSchema.index({ status: 1, nextRetryAt: 1 });
emailDeliveryRecordSchema.index({ organizationId: 1, createdAt: -1 });

export const EmailDeliveryRecord = mongoose.model<IEmailDeliveryRecord>(
  'EmailDeliveryRecord',
  emailDeliveryRecordSchema,
);
