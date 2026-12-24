// ============================================================
// Civiora Urban Resilience Index (CURI) Snapshot Model (resilience_snapshots)
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export interface ICURIDimension {
  key:
    | 'infrastructureCondition'
    | 'civicIssueResolution'
    | 'recurringIncidentRisk'
    | 'environmentalResilience'
    | 'maintenanceReadiness';
  label: string;
  weight: number;
  score: number | null;
  dataPoints: number;
  available: boolean;
  explanation: string;
}

export interface IResilienceSnapshot extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  scopeType: 'CITYWIDE' | 'ZONE' | 'DISTRICT';
  scopeId?: string;
  scopeName: string;
  overallScore: number | null;
  band: 'CRITICAL' | 'FRAGILE' | 'MODERATE' | 'RESILIENT' | 'HIGHLY_RESILIENT' | 'INSUFFICIENT_DATA';
  partialData: boolean;
  dimensions: ICURIDimension[];
  missingSignals: string[];
  metricsSummary: Record<string, unknown>;
  recordedBy?: Types.ObjectId;
  capturedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const resilienceSnapshotSchema = new Schema<IResilienceSnapshot>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    scopeType: {
      type: String,
      enum: ['CITYWIDE', 'ZONE', 'DISTRICT'],
      default: 'CITYWIDE',
      index: true,
    },
    scopeId: { type: String, index: true },
    scopeName: { type: String, required: true },
    overallScore: { type: Number, default: null },
    band: {
      type: String,
      enum: ['CRITICAL', 'FRAGILE', 'MODERATE', 'RESILIENT', 'HIGHLY_RESILIENT', 'INSUFFICIENT_DATA'],
      required: true,
    },
    partialData: { type: Boolean, default: false },
    dimensions: { type: Schema.Types.Mixed, default: [] },
    missingSignals: [{ type: String }],
    metricsSummary: { type: Schema.Types.Mixed, default: {} },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    capturedAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: true,
    collection: 'resilience_snapshots',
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

resilienceSnapshotSchema.index({ organizationId: 1, scopeType: 1, scopeId: 1, capturedAt: -1 });

export const ResilienceSnapshot: Model<IResilienceSnapshot> = mongoose.model<IResilienceSnapshot>(
  'ResilienceSnapshot',
  resilienceSnapshotSchema
);
