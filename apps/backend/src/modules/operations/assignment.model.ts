// ============================================================
// Field Assignment / Work Order Mongoose Model
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import type { JobStatus } from '@civicpulse/shared';

export type AssignmentStatus =
  | 'assigned'
  | 'accepted'
  | 'en_route'
  | 'on_site'
  | 'in_progress'
  | 'evidence_submitted'
  | 'verification'
  | 'completed'
  | 'rejected'
  | 'reassigned';

export interface IAssignment extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  incidentId: Types.ObjectId;
  assignedTo: Types.ObjectId;
  assignedBy: Types.ObjectId;
  departmentId?: Types.ObjectId;
  status: AssignmentStatus;
  jobStatus: JobStatus;
  assignmentVersion: number;
  priority: 'low' | 'medium' | 'high' | 'critical';
  notes: string;
  declineReason?: string;
  blockedReason?: string;
  reworkInstructions?: string;
  reworkCount: number;
  slaDeadline?: Date;
  slaBreached: boolean;
  workerLocation?: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
    updatedAt: Date;
  };
  timeline: Array<{
    status: string;
    timestamp: Date;
    location?: { type: 'Point'; coordinates: [number, number] };
    notes?: string;
    performedBy?: Types.ObjectId;
  }>;
  assignmentHistory: Array<{
    previousWorkerId?: Types.ObjectId;
    newWorkerId?: Types.ObjectId;
    assignedBy: Types.ObjectId;
    action: 'assigned' | 'reassigned' | 'accepted' | 'declined' | 'cancelled';
    reason?: string;
    timestamp: Date;
  }>;
  progressUpdates: Array<{
    notes: string;
    workPerformed?: string;
    materialsUsed?: string[];
    equipmentUsed?: string[];
    obstacles?: string;
    assistanceRequested?: boolean;
    percentComplete?: number;
    evidenceUrls?: string[];
    performedBy: Types.ObjectId;
    timestamp: Date;
  }>;
  blockers?: Array<{
    category: string;
    description: string;
    requiredAssistance?: string;
    imageUrl?: string;
    reportedBy: Types.ObjectId;
    reportedAt: Date;
    resolved?: boolean;
    resolvedAt?: Date;
    resolvedBy?: Types.ObjectId;
  }>;
  reworkHistory?: Array<{
    workSummary: string;
    workPerformed?: string;
    materialsUsed?: string[];
    beforePhotos?: string[];
    afterPhotos?: string[];
    evidenceIds?: Types.ObjectId[];
    remarks?: string;
    submittedAt: Date;
    submittedBy: Types.ObjectId;
    reviewerId: Types.ObjectId;
    reworkReason: string;
    correctiveActions?: string;
    reviewedAt: Date;
  }>;
  completionSubmission?: {
    workSummary: string;
    workPerformed?: string;
    materialsUsed?: string[];
    equipmentUsed?: string[];
    beforePhotos?: string[];
    afterPhotos?: string[];
    evidenceIds?: Types.ObjectId[];
    remarks?: string;
    submittedAt: Date;
    submittedBy: Types.ObjectId;
    reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
    reviewerId?: Types.ObjectId;
    reviewRemarks?: string;
    reviewedAt?: Date;
  };
  resolutionEvidence: Types.ObjectId[];
  resolutionProofHash?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const assignmentSchema = new Schema<IAssignment>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: true,
      index: true,
    },
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      index: true,
    },
    status: {
      type: String,
      enum: [
        'assigned',
        'accepted',
        'en_route',
        'on_site',
        'in_progress',
        'evidence_submitted',
        'verification',
        'completed',
        'rejected',
        'reassigned',
      ],
      default: 'assigned',
      index: true,
    },
    jobStatus: {
      type: String,
      enum: [
        'UNASSIGNED',
        'ASSIGNED',
        'ACCEPTED',
        'DECLINED',
        'IN_PROGRESS',
        'PAUSED',
        'BLOCKED',
        'COMPLETION_SUBMITTED',
        'REWORK_REQUIRED',
        'APPROVED',
        'CANCELLED',
      ],
      default: 'ASSIGNED',
      index: true,
    },
    assignmentVersion: { type: Number, default: 1 },
    declineReason: String,
    blockedReason: String,
    reworkInstructions: String,
    reworkCount: { type: Number, default: 0 },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
      index: true,
    },
    notes: { type: String, default: '' },
    slaDeadline: { type: Date, index: true },
    slaBreached: { type: Boolean, default: false, index: true },
    workerLocation: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number] },
      updatedAt: { type: Date, default: Date.now },
    },
    timeline: [
      {
        status: { type: String, required: true },
        timestamp: { type: Date, default: Date.now },
        location: {
          type: { type: String, enum: ['Point'], default: 'Point' },
          coordinates: { type: [Number] },
        },
        notes: String,
        performedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    assignmentHistory: [
      {
        previousWorkerId: { type: Schema.Types.ObjectId, ref: 'User' },
        newWorkerId: { type: Schema.Types.ObjectId, ref: 'User' },
        assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        action: {
          type: String,
          enum: ['assigned', 'reassigned', 'accepted', 'declined', 'cancelled'],
          required: true,
        },
        reason: String,
        timestamp: { type: Date, default: Date.now },
      },
    ],
    progressUpdates: [
      {
        notes: { type: String, required: true },
        workPerformed: String,
        materialsUsed: [String],
        equipmentUsed: [String],
        obstacles: String,
        assistanceRequested: { type: Boolean, default: false },
        percentComplete: { type: Number, min: 0, max: 100 },
        evidenceUrls: [String],
        performedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    blockers: [
      {
        category: { type: String, required: true },
        description: { type: String, required: true },
        requiredAssistance: String,
        imageUrl: String,
        reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        reportedAt: { type: Date, default: Date.now },
        resolved: { type: Boolean, default: false },
        resolvedAt: Date,
        resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    reworkHistory: [
      {
        workSummary: String,
        workPerformed: String,
        materialsUsed: [String],
        beforePhotos: [String],
        afterPhotos: [String],
        evidenceIds: [{ type: Schema.Types.ObjectId, ref: 'Evidence' }],
        remarks: String,
        submittedAt: Date,
        submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        reviewerId: { type: Schema.Types.ObjectId, ref: 'User' },
        reworkReason: String,
        correctiveActions: String,
        reviewedAt: Date,
      },
    ],
    completionSubmission: {
      workSummary: String,
      workPerformed: String,
      materialsUsed: [String],
      equipmentUsed: [String],
      beforePhotos: [String],
      afterPhotos: [String],
      evidenceIds: [{ type: Schema.Types.ObjectId, ref: 'Evidence' }],
      remarks: String,
      submittedAt: Date,
      submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      reviewStatus: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'] },
      reviewerId: { type: Schema.Types.ObjectId, ref: 'User' },
      reviewRemarks: String,
      reviewedAt: Date,
    },
    resolutionEvidence: [{ type: Schema.Types.ObjectId, ref: 'Evidence' }],
    resolutionProofHash: String,
    completedAt: Date,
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

assignmentSchema.index({ organizationId: 1, assignedTo: 1, status: 1 });
assignmentSchema.index({ 'workerLocation.coordinates': '2dsphere' }, { sparse: true });

export const Assignment: Model<IAssignment> = mongoose.model<IAssignment>(
  'Assignment',
  assignmentSchema
);
