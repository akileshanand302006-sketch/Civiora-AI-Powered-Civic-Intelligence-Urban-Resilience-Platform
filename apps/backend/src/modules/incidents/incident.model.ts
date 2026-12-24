// ============================================================
// Incident Mongoose Model
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import {
  ALL_INCIDENT_CATEGORIES,
  ALL_INCIDENT_STATUSES,
  ALL_INCIDENT_PRIORITIES,
  INCIDENT_STATUSES,
  INCIDENT_PRIORITIES,
  mapAiCategoryToCanonical,
  mapLegacyIncidentToReportStatus,
  type IncidentCategory,
  type IncidentStatus,
  type IncidentPriority,
  type ReportStatus,
} from '@civicpulse/shared';

export interface IIncident extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  incidentNumber: string;
  category: IncidentCategory;
  subcategory?: string;
  title: string;
  description: string;
  status: IncidentStatus;
  reportStatus: ReportStatus;
  priority: IncidentPriority;
  isEmergency: boolean;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
    address: string;
    precisionLevel: 'exact' | 'approximate' | 'zone';
    publicCoordinates: [number, number];
  };
  locationMetadata?: {
    source: 'device' | 'cached' | 'ip' | 'manual';
    accuracyMeters?: number;
    capturedAt?: Date;
    confirmedAt: Date;
    manuallyAdjusted: boolean;
    confirmedByCitizen: boolean;
    deviceLocation?: {
      type: 'Point';
      coordinates: [number, number];
    };
  };
  risk: {
    score: number;
    level: 'low' | 'medium' | 'high' | 'critical';
    factors: Array<{
      factor: string;
      weight: number;
      explanation: string;
    }>;
    calculatedAt: Date;
  };
  ai: {
    category?: string;
    confidence?: number;
    severity?: string;
    detectedObjects: string[];
    boundingBoxes?: Array<{
      x: number;
      y: number;
      w: number;
      h: number;
      label: string;
    }>;
    nlpExtraction?: {
      category: string;
      issue: string;
      severity: string;
      impact: string;
      potentialRisk: string;
    };
    processedAt?: Date;
    modelVersion?: string;
  };
  cluster: {
    masterIncidentId?: Types.ObjectId;
    isMaster: boolean;
    linkedReports: Types.ObjectId[];
    totalReports: number;
  };
  sla: {
    policyId?: Types.ObjectId;
    deadline?: Date;
    breached: boolean;
    escalationLevel: number;
  };
  departmentId?: Types.ObjectId;
  assignedTo?: Types.ObjectId;
  reportedBy: Types.ObjectId;
  communityVerification: {
    yesCount: number;
    noCount: number;
    unsureCount: number;
    verificationScore: number;
  };
  evidence: Types.ObjectId[];
  resolutionEvidence: Types.ObjectId[];
  resolution?: {
    resolvedAt: Date;
    resolvedBy: Types.ObjectId;
    resolutionNotes: string;
    aiResolutionConfidence?: number;
    verifiedByHuman: boolean;
  };
  resolutionDocumentId?: Types.ObjectId;
  workSessionId?: Types.ObjectId;
  metadata: {
    source: 'web' | 'mobile' | 'api';
    deviceInfo?: Record<string, unknown>;
    reportingMode: 'standard' | 'emergency' | 'voice' | 'quick';
  };
  timeline: Array<{
    action: string;
    performedBy: Types.ObjectId;
    timestamp: Date;
    details?: Record<string, unknown>;
  }>;
  tags: string[];
  canonicalIssueClass?: string;
  infrastructureAssetId?: Types.ObjectId;
  duplicateAnalysis?: {
    matchStatus: 'POSSIBLE_DUPLICATE' | 'LIKELY_DUPLICATE' | 'RELATED_INCIDENT' | 'NO_MATCH';
    topCandidateId?: Types.ObjectId;
    topScore?: number;
    checkedAt?: Date;
    resolvedByAction?: 'new' | 'linked' | 'unlinked';
  };
  aiVerification?: {
    verificationStatus:
      | 'LIKELY_RESOLVED'
      | 'LIKELY_UNRESOLVED'
      | 'INSUFFICIENT_EVIDENCE'
      | 'MANUAL_REVIEW_REQUIRED';
    confidence?: number;
    explanation?: string;
    jobId?: Types.ObjectId;
    checkedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const incidentSchema = new Schema<IIncident>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    incidentNumber: {
      type: String,
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: ALL_INCIDENT_CATEGORIES,
      required: true,
      index: true,
    },
    subcategory: { type: String },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    status: {
      type: String,
      enum: ALL_INCIDENT_STATUSES,
      default: INCIDENT_STATUSES.REPORTED,
      index: true,
    },
    reportStatus: {
      type: String,
      enum: ['REPORTED', 'UNDER_REVIEW', 'VERIFIED', 'RESOLVED', 'REJECTED', 'REOPENED'],
      default: 'REPORTED',
      index: true,
    },
    priority: {
      type: String,
      enum: ALL_INCIDENT_PRIORITIES,
      default: INCIDENT_PRIORITIES.MEDIUM,
      index: true,
    },
    isEmergency: { type: Boolean, default: false, index: true },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
        required: true,
      },
      coordinates: {
        type: [Number], // [lng, lat]
        required: true,
      },
      address: { type: String, required: true },
      precisionLevel: {
        type: String,
        enum: ['exact', 'approximate', 'zone'],
        default: 'exact',
      },
      publicCoordinates: {
        type: [Number],
        required: true,
      },
    },
    locationMetadata: {
      source: {
        type: String,
        enum: ['device', 'cached', 'ip', 'manual'],
        default: 'manual',
      },
      accuracyMeters: { type: Number, min: 0 },
      capturedAt: { type: Date },
      confirmedAt: { type: Date },
      manuallyAdjusted: { type: Boolean, default: false },
      confirmedByCitizen: { type: Boolean, default: true },
      deviceLocation: {
        type: { type: String, enum: ['Point'] },
        coordinates: { type: [Number] },
      },
    },
    risk: {
      score: { type: Number, default: 0, min: 0, max: 100 },
      level: {
        type: String,
        enum: ['low', 'medium', 'high', 'critical'],
        default: 'low',
        index: true,
      },
      factors: [
        {
          factor: { type: String },
          weight: { type: Number },
          explanation: { type: String },
        },
      ],
      calculatedAt: { type: Date, default: Date.now },
    },
    ai: {
      category: { type: String },
      confidence: { type: Number },
      severity: { type: String },
      detectedObjects: [{ type: String }],
      boundingBoxes: [
        {
          x: { type: Number },
          y: { type: Number },
          w: { type: Number },
          h: { type: Number },
          label: { type: String },
        },
      ],
      nlpExtraction: {
        category: { type: String },
        issue: { type: String },
        severity: { type: String },
        impact: { type: String },
        potentialRisk: { type: String },
      },
      processedAt: { type: Date },
      modelVersion: { type: String },
    },
    cluster: {
      masterIncidentId: { type: Schema.Types.ObjectId, ref: 'Incident' },
      isMaster: { type: Boolean, default: true },
      linkedReports: [{ type: Schema.Types.ObjectId, ref: 'Incident' }],
      totalReports: { type: Number, default: 1 },
    },
    sla: {
      policyId: { type: Schema.Types.ObjectId, ref: 'SLAPolicy' },
      deadline: { type: Date },
      breached: { type: Boolean, default: false, index: true },
      escalationLevel: { type: Number, default: 0 },
    },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    reportedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    communityVerification: {
      yesCount: { type: Number, default: 0 },
      noCount: { type: Number, default: 0 },
      unsureCount: { type: Number, default: 0 },
      verificationScore: { type: Number, default: 0 },
    },
    evidence: [{ type: Schema.Types.ObjectId, ref: 'Evidence' }],
    resolutionEvidence: [{ type: Schema.Types.ObjectId, ref: 'Evidence' }],
    resolution: {
      resolvedAt: { type: Date },
      resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      resolutionNotes: { type: String },
      aiResolutionConfidence: { type: Number },
      verifiedByHuman: { type: Boolean, default: true },
    },
    resolutionDocumentId: { type: Schema.Types.ObjectId, ref: 'ResolutionDocument' },
    workSessionId: { type: Schema.Types.ObjectId, ref: 'WorkSession' },
    metadata: {
      source: {
        type: String,
        enum: ['web', 'mobile', 'api'],
        default: 'web',
      },
      deviceInfo: { type: Schema.Types.Mixed },
      reportingMode: {
        type: String,
        enum: ['standard', 'emergency', 'voice', 'quick'],
        default: 'standard',
      },
    },
    timeline: [
      {
        action: { type: String, required: true },
        performedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        timestamp: { type: Date, default: Date.now },
        details: { type: Schema.Types.Mixed },
      },
    ],
    tags: [{ type: String, trim: true }],
    canonicalIssueClass: { type: String, trim: true, index: true },
    infrastructureAssetId: {
      type: Schema.Types.ObjectId,
      ref: 'InfrastructureAsset',
      index: true,
    },
    duplicateAnalysis: {
      matchStatus: {
        type: String,
        enum: ['POSSIBLE_DUPLICATE', 'LIKELY_DUPLICATE', 'RELATED_INCIDENT', 'NO_MATCH'],
      },
      topCandidateId: { type: Schema.Types.ObjectId, ref: 'Incident' },
      topScore: { type: Number },
      checkedAt: { type: Date },
      resolvedByAction: { type: String, enum: ['new', 'linked', 'unlinked'] },
    },
    aiVerification: {
      verificationStatus: {
        type: String,
        enum: [
          'LIKELY_RESOLVED',
          'LIKELY_UNRESOLVED',
          'INSUFFICIENT_EVIDENCE',
          'MANUAL_REVIEW_REQUIRED',
        ],
      },
      confidence: { type: Number },
      explanation: { type: String },
      jobId: { type: Schema.Types.ObjectId, ref: 'AIAnalysisJob' },
      checkedAt: { type: Date },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        const idStr = (ret._id as { toString(): string }).toString();
        ret.id = idStr;
        ret._id = idStr;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Canonicalize category and keep 3-state reportStatus synchronized before validation
incidentSchema.pre('validate', function (next) {
  if (this.category) {
    this.category = mapAiCategoryToCanonical(this.category as any);
  }
  if (this.isModified('status') || !this.reportStatus) {
    this.reportStatus = mapLegacyIncidentToReportStatus(this.status);
  }
  next();
});

// Indexes
incidentSchema.index({ organizationId: 1, incidentNumber: 1 }, { unique: true });
incidentSchema.index({ organizationId: 1, status: 1, priority: 1 });
incidentSchema.index({ organizationId: 1, category: 1 });
incidentSchema.index({ organizationId: 1, createdAt: -1 });
incidentSchema.index({ 'location.coordinates': '2dsphere' });
incidentSchema.index({ 'location.publicCoordinates': '2dsphere' });

export const Incident: Model<IIncident> = mongoose.model<IIncident>('Incident', incidentSchema);
