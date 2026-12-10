// ============================================================
// Civiora — Persistent Generated Report Model
// Durable MongoDB metadata & Atlas binary storage (survives ephemeral hosts)
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import type { IntelligenceReportType, ReportFormat } from '@civicpulse/shared';

export type GeneratedReportStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'EXPIRED';

export interface IGeneratedReport extends Document {
  _id: Types.ObjectId;
  reportId: string;
  reportType: IntelligenceReportType;
  title: string;
  organizationId: Types.ObjectId;
  departmentId?: Types.ObjectId;
  generatedBy: Types.ObjectId;
  generatedByName: string;
  generatedByRole: string;
  format: ReportFormat;
  mimeType: string;
  filename: string;
  status: GeneratedReportStatus;
  filters: Record<string, unknown>;
  recordCount: number;
  includedSections: string[];
  confidentialityLevel: 'PUBLIC_SAFE' | 'INTERNAL_MUNICIPAL' | 'RESTRICTED_AUDIT';
  fileSizeBytes: number;
  contentHash?: string;
  fileBase64?: string;
  includeCharts: boolean;
  includeEvidence: boolean;
  errorMessage?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const generatedReportSchema = new Schema<IGeneratedReport>(
  {
    reportId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    reportType: {
      type: String,
      required: true,
      enum: [
        'citizen_report',
        'department_operational',
        'worker_performance',
        'municipal_intelligence',
        'incident_resolution',
        'ai_analysis',
        'audit_security',
      ],
      index: true,
    },
    title: { type: String, required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      index: true,
    },
    generatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    generatedByName: { type: String, required: true },
    generatedByRole: { type: String, required: true },
    format: {
      type: String,
      required: true,
      enum: ['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip'],
    },
    mimeType: { type: String, required: true },
    filename: { type: String, required: true },
    status: {
      type: String,
      enum: ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED'],
      default: 'QUEUED',
      index: true,
    },
    filters: { type: Schema.Types.Mixed, default: {} },
    recordCount: { type: Number, default: 0 },
    includedSections: { type: [String], default: [] },
    confidentialityLevel: {
      type: String,
      enum: ['PUBLIC_SAFE', 'INTERNAL_MUNICIPAL', 'RESTRICTED_AUDIT'],
      default: 'INTERNAL_MUNICIPAL',
    },
    fileSizeBytes: { type: Number, default: 0 },
    contentHash: String,
    fileBase64: { type: String, select: false },
    includeCharts: { type: Boolean, default: true },
    includeEvidence: { type: Boolean, default: false },
    errorMessage: String,
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = (ret._id as { toString(): string }).toString();
        delete ret._id;
        delete ret.__v;
        delete ret.fileBase64;
        return ret;
      },
    },
  },
);

generatedReportSchema.index({ organizationId: 1, createdAt: -1 });
generatedReportSchema.index({ generatedBy: 1, createdAt: -1 });

export const GeneratedReport: Model<IGeneratedReport> = mongoose.model<IGeneratedReport>(
  'GeneratedReport',
  generatedReportSchema,
);
