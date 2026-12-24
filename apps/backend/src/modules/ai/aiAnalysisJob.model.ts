// ============================================================
// AI Analysis & Verification Job Mongoose Model (ai_analysis_jobs)
// Tracks detection jobs and advisory resolution verification jobs in MongoDB Atlas
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export type AIJobType = 'DETECTION' | 'RESOLUTION_VERIFICATION';
export type AIJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface IAIAnalysisJob extends Document {
  _id: Types.ObjectId;
  organizationId?: Types.ObjectId;
  requestedBy?: Types.ObjectId;
  reportId?: Types.ObjectId;
  assignmentId?: Types.ObjectId;
  jobType: AIJobType;
  status: AIJobStatus;
  predictionId?: Types.ObjectId;
  sourceImageRef?: {
    storageKey: string;
    sha256?: string;
    mimeType?: string;
    fileSize?: number;
  };
  beforeImageRef?: string;
  afterImageRef?: string;
  detectionResult?: {
    modelVersion: string;
    primaryCategory: string;
    canonicalIssueClass: string | null;
    recommendedSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    confidence: number | null;
    confidenceTier: 'high' | 'medium' | 'low' | 'unavailable';
    reviewRequired: boolean;
    detections: Array<{
      rawLabel: string;
      canonicalCategory: string;
      canonicalIssueClass: string | null;
      confidence: number;
      bboxNormalized: [number, number, number, number];
    }>;
  };
  verificationResult?: {
    verificationStatus:
      | 'LIKELY_RESOLVED'
      | 'LIKELY_UNRESOLVED'
      | 'INSUFFICIENT_EVIDENCE'
      | 'MANUAL_REVIEW_REQUIRED';
    confidence: number;
    advisoryOnly: boolean;
    autoApproved: boolean;
    explanation: string;
    notes: string[];
    metrics: Record<string, unknown>;
  };
  latencyMs?: number;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const aiAnalysisJobSchema = new Schema<IAIAnalysisJob>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    reportId: { type: Schema.Types.ObjectId, ref: 'Incident', index: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment', index: true },
    jobType: {
      type: String,
      enum: ['DETECTION', 'RESOLUTION_VERIFICATION'],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED'],
      default: 'QUEUED',
      index: true,
    },
    predictionId: { type: Schema.Types.ObjectId, ref: 'AIPredictionMetadata' },
    sourceImageRef: {
      storageKey: String,
      sha256: String,
      mimeType: String,
      fileSize: Number,
    },
    beforeImageRef: String,
    afterImageRef: String,
    detectionResult: { type: Schema.Types.Mixed },
    verificationResult: { type: Schema.Types.Mixed },
    latencyMs: { type: Number },
    errorMessage: { type: String },
  },
  {
    timestamps: true,
    collection: 'ai_analysis_jobs',
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id.toString();
        ret.jobId = ret.id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

aiAnalysisJobSchema.index({ organizationId: 1, jobType: 1, createdAt: -1 });
aiAnalysisJobSchema.index({ reportId: 1, jobType: 1, createdAt: -1 });
aiAnalysisJobSchema.index({ assignmentId: 1, jobType: 1, createdAt: -1 });

export const AIAnalysisJob: Model<IAIAnalysisJob> = mongoose.model<IAIAnalysisJob>(
  'AIAnalysisJob',
  aiAnalysisJobSchema
);
