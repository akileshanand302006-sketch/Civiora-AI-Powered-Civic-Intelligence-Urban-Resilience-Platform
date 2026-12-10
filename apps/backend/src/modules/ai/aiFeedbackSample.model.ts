// ============================================================
// AI Feedback Review Queue Mongoose Model
// Captures human corrections for authorized admin approval before future retraining
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import type { IAIPredictionBox } from './aiPredictionMetadata.model.js';

export type FeedbackSource = 'citizen' | 'moderator' | 'officer' | 'admin';
export type TrainingApprovalStatus = 'pending_review' | 'approved_for_training' | 'rejected';

export interface IAIFeedbackSample extends Document {
  _id: Types.ObjectId;
  predictionMetadataId?: Types.ObjectId;
  reportId?: Types.ObjectId;
  organizationId?: Types.ObjectId;
  sourceImageRef: {
    storageKey: string;
    sha256: string;
    mimeType: string;
  };
  modelVersion: string;
  originalPredictions: IAIPredictionBox[];
  originalSuggestedCategory: string;
  originalConfidence: number;
  correctedCategory: string;
  correctionSource: FeedbackSource;
  correctedBy?: Types.ObjectId;
  notes?: string;
  datasetSplitLock: 'unassigned' | 'train_candidate' | 'excluded_from_eval';
  trainingApprovalStatus: TrainingApprovalStatus;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const aiFeedbackSampleSchema = new Schema<IAIFeedbackSample>(
  {
    predictionMetadataId: { type: Schema.Types.ObjectId, ref: 'AIPredictionMetadata', index: true },
    reportId: { type: Schema.Types.ObjectId, ref: 'Incident', index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    sourceImageRef: {
      storageKey: { type: String, required: true },
      sha256: { type: String, required: true, index: true },
      mimeType: { type: String, required: true },
    },
    modelVersion: { type: String, required: true },
    originalPredictions: { type: Schema.Types.Mixed, default: [] },
    originalSuggestedCategory: { type: String, required: true },
    originalConfidence: { type: Number, required: true, min: 0, max: 1 },
    correctedCategory: { type: String, required: true },
    correctionSource: {
      type: String,
      enum: ['citizen', 'moderator', 'officer', 'admin'],
      required: true,
    },
    correctedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, maxlength: 1000 },
    datasetSplitLock: {
      type: String,
      enum: ['unassigned', 'train_candidate', 'excluded_from_eval'],
      default: 'unassigned',
    },
    trainingApprovalStatus: {
      type: String,
      enum: ['pending_review', 'approved_for_training', 'rejected'],
      default: 'pending_review',
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    reviewNotes: { type: String, maxlength: 1000 },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = (ret._id as { toString(): string }).toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

aiFeedbackSampleSchema.index({ organizationId: 1, trainingApprovalStatus: 1, createdAt: -1 });

export const AIFeedbackSample: Model<IAIFeedbackSample> = mongoose.model<IAIFeedbackSample>(
  'AIFeedbackSample',
  aiFeedbackSampleSchema
);
