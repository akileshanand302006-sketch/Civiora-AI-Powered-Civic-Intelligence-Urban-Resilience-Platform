// ============================================================
// AI Prediction Metadata Mongoose Model (Immutable Original Predictions)
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export type PredictionConfidenceTier = 'high' | 'medium' | 'low' | 'unavailable';
export type PredictionReviewStatus =
  | 'pending'
  | 'ai_review_pending'
  | 'confirmed'
  | 'corrected'
  | 'manual_review_required';

export interface IAIPredictionBox {
  classId: number;
  className: string;
  backendCategory: string;
  confidence: number;
  bbox: [number, number, number, number];
  bboxNormalized: [number, number, number, number];
}

export interface IAISegmentationMask {
  classId: number;
  className: string;
  confidence: number;
  polygon: number[][];
  coveragePct: number;
}

export interface IReviewHistoryEntry {
  action: 'predicted' | 'confirmed' | 'corrected' | 'ai_fallback' | 'admin_reviewed';
  previousCategory?: string | null;
  newCategory?: string | null;
  source: 'system' | 'citizen' | 'moderator' | 'officer' | 'admin';
  actorId?: Types.ObjectId;
  notes?: string;
  timestamp: Date;
}

export interface IAIPredictionMetadata extends Document {
  _id: Types.ObjectId;
  reportId?: Types.ObjectId;
  organizationId?: Types.ObjectId;
  submittedBy?: Types.ObjectId;
  modelVersion: string;
  predictions: IAIPredictionBox[];
  segmentationMasks: IAISegmentationMask[];
  suggestedCategory: string;
  suggestedBackendCategory: string;
  confidence: number;
  confidenceTier: PredictionConfidenceTier;
  reviewStatus: PredictionReviewStatus;
  userConfirmedCategory: string | null;
  sourceImageRef: {
    storageKey: string;
    provider: 'local_private' | 'cloudinary';
    sha256: string;
    mimeType: string;
    fileSize: number;
    dimensions?: { width: number; height: number };
  };
  inferenceTimeMs: number;
  reviewHistory: IReviewHistoryEntry[];
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const predictionBoxSchema = new Schema<IAIPredictionBox>(
  {
    classId: { type: Number, required: true },
    className: { type: String, required: true },
    backendCategory: { type: String, required: true },
    confidence: { type: Number, required: true, min: 0, max: 1 },
    bbox: { type: [Number], required: true },
    bboxNormalized: { type: [Number], required: true },
  },
  { _id: false }
);

const segmentationMaskSchema = new Schema<IAISegmentationMask>(
  {
    classId: { type: Number, required: true },
    className: { type: String, required: true },
    confidence: { type: Number, required: true, min: 0, max: 1 },
    polygon: { type: [[Number]], default: [] },
    coveragePct: { type: Number, default: 0 },
  },
  { _id: false }
);

const reviewHistorySchema = new Schema<IReviewHistoryEntry>(
  {
    action: {
      type: String,
      enum: ['predicted', 'confirmed', 'corrected', 'ai_fallback', 'admin_reviewed'],
      required: true,
    },
    previousCategory: { type: String, default: null },
    newCategory: { type: String, default: null },
    source: {
      type: String,
      enum: ['system', 'citizen', 'moderator', 'officer', 'admin'],
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const aiPredictionMetadataSchema = new Schema<IAIPredictionMetadata>(
  {
    reportId: { type: Schema.Types.ObjectId, ref: 'Incident', index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    modelVersion: { type: String, required: true },
    predictions: { type: [predictionBoxSchema], default: [] },
    segmentationMasks: { type: [segmentationMaskSchema], default: [] },
    suggestedCategory: { type: String, required: true, default: 'unknown' },
    suggestedBackendCategory: { type: String, required: true, default: 'other' },
    confidence: { type: Number, required: true, min: 0, max: 1, default: 0 },
    confidenceTier: {
      type: String,
      enum: ['high', 'medium', 'low', 'unavailable'],
      required: true,
      default: 'unavailable',
    },
    reviewStatus: {
      type: String,
      enum: ['pending', 'ai_review_pending', 'confirmed', 'corrected', 'manual_review_required'],
      required: true,
      default: 'pending',
      index: true,
    },
    userConfirmedCategory: { type: String, default: null },
    sourceImageRef: {
      storageKey: { type: String, required: true },
      provider: { type: String, enum: ['local_private', 'cloudinary'], required: true },
      sha256: { type: String, required: true, index: true },
      mimeType: { type: String, required: true },
      fileSize: { type: Number, required: true },
      dimensions: {
        width: { type: Number },
        height: { type: Number },
      },
    },
    inferenceTimeMs: { type: Number, default: 0 },
    reviewHistory: { type: [reviewHistorySchema], default: [] },
    errorMessage: { type: String, default: null },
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

aiPredictionMetadataSchema.index({ organizationId: 1, reviewStatus: 1, createdAt: -1 });
aiPredictionMetadataSchema.index({ reportId: 1, createdAt: -1 });

export const AIPredictionMetadata: Model<IAIPredictionMetadata> = mongoose.model<IAIPredictionMetadata>(
  'AIPredictionMetadata',
  aiPredictionMetadataSchema
);
