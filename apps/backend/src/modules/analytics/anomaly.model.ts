// ============================================================
// Civic Operational & Security Anomaly Model (anomalies)
// Separates OPERATIONAL vs SECURITY investigation workflows
// Requires authorized human review (never auto-accuses users)
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export type AnomalyDomain = 'OPERATIONAL' | 'SECURITY';
export type AnomalySeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface IAnomalyRecord extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  domain: AnomalyDomain;
  anomalyType: string;
  severity: AnomalySeverity;
  confidence: number;
  explanation: string;
  recommendedReview: string;
  relatedRecordIds: string[];
  reviewStatus: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_BENIGN' | 'ESCALATED';
  reviewedBy?: Types.ObjectId;
  reviewNotes?: string;
  reviewedAt?: Date;
  requiresHumanReview: boolean;
  detectedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const anomalySchema = new Schema<IAnomalyRecord>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    domain: { type: String, enum: ['OPERATIONAL', 'SECURITY'], required: true, index: true },
    anomalyType: { type: String, required: true, index: true },
    severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
    confidence: { type: Number, default: 0.7, min: 0, max: 1 },
    explanation: { type: String, required: true },
    recommendedReview: { type: String, required: true },
    relatedRecordIds: [{ type: String }],
    reviewStatus: {
      type: String,
      enum: ['OPEN', 'UNDER_REVIEW', 'RESOLVED_BENIGN', 'ESCALATED'],
      default: 'OPEN',
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewNotes: { type: String },
    reviewedAt: { type: Date },
    requiresHumanReview: { type: Boolean, default: true },
    detectedAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: true,
    collection: 'anomalies',
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

anomalySchema.index({ organizationId: 1, domain: 1, detectedAt: -1 });

export const AnomalyRecord: Model<IAnomalyRecord> = mongoose.model<IAnomalyRecord>(
  'AnomalyRecord',
  anomalySchema
);
