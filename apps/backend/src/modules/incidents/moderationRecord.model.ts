// ============================================================
// Civiora — Moderation Record Mongoose Model
// Tracks spam/duplicate/content moderation decisions & clarifications
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export type ModerationDecision =
  | 'pending'
  | 'approved_authentic'
  | 'marked_duplicate'
  | 'flagged_suspicious'
  | 'removed_inappropriate'
  | 'clarification_requested'
  | 'escalated';

export interface IModerationRecord extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  incidentId: Types.ObjectId;
  moderatorId?: Types.ObjectId;
  decision: ModerationDecision;
  reason?: string;
  duplicateOfIncidentId?: Types.ObjectId;
  clarificationMessage?: string;
  flagType?: 'duplicate' | 'spam' | 'inappropriate_media' | 'suspicious_activity' | 'low_quality';
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const moderationRecordSchema = new Schema<IModerationRecord>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    incidentId: { type: Schema.Types.ObjectId, ref: 'Incident', required: true, index: true },
    moderatorId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    decision: {
      type: String,
      enum: [
        'pending',
        'approved_authentic',
        'marked_duplicate',
        'flagged_suspicious',
        'removed_inappropriate',
        'clarification_requested',
        'escalated',
      ],
      default: 'pending',
      index: true,
    },
    reason: { type: String, maxlength: 1000 },
    duplicateOfIncidentId: { type: Schema.Types.ObjectId, ref: 'Incident' },
    clarificationMessage: { type: String, maxlength: 1000 },
    flagType: {
      type: String,
      enum: ['duplicate', 'spam', 'inappropriate_media', 'suspicious_activity', 'low_quality'],
    },
    reviewedAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id?.toString();
        ret._id = ret.id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

moderationRecordSchema.index({ organizationId: 1, decision: 1, createdAt: -1 });

export const ModerationRecord: Model<IModerationRecord> = mongoose.model<IModerationRecord>(
  'ModerationRecord',
  moderationRecordSchema,
);
