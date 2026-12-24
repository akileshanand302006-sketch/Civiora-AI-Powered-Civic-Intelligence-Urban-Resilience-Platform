// ============================================================
// Infrastructure Health Passport Inspection & Maintenance Models
// Collections: asset_inspections, asset_maintenance_history
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export interface IAssetInspection extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  assetId: Types.ObjectId;
  inspectorId: Types.ObjectId;
  conditionScore: number; // 0-100
  structuralIntegrity: 'GOOD' | 'FAIR' | 'POOR' | 'CRITICAL';
  findings: string;
  recommendations?: string;
  defectsObserved: string[];
  inspectedAt: Date;
  nextDueAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const assetInspectionSchema = new Schema<IAssetInspection>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'InfrastructureAsset', required: true, index: true },
    inspectorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    conditionScore: { type: Number, required: true, min: 0, max: 100 },
    structuralIntegrity: {
      type: String,
      enum: ['GOOD', 'FAIR', 'POOR', 'CRITICAL'],
      default: 'GOOD',
    },
    findings: { type: String, required: true, maxlength: 2000 },
    recommendations: { type: String, maxlength: 2000 },
    defectsObserved: [{ type: String, trim: true }],
    inspectedAt: { type: Date, default: Date.now, index: true },
    nextDueAt: { type: Date },
  },
  {
    timestamps: true,
    collection: 'asset_inspections',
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

assetInspectionSchema.index({ organizationId: 1, assetId: 1, inspectedAt: -1 });

export const AssetInspection: Model<IAssetInspection> = mongoose.model<IAssetInspection>(
  'AssetInspection',
  assetInspectionSchema
);

export interface IAssetMaintenanceHistory extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  assetId: Types.ObjectId;
  linkedIncidentId?: Types.ObjectId;
  linkedAssignmentId?: Types.ObjectId;
  performedBy: Types.ObjectId;
  maintenanceType: 'PREVENTIVE' | 'CORRECTIVE' | 'EMERGENCY_REPAIR' | 'REPLACEMENT';
  summary: string;
  conditionBefore?: number;
  conditionAfter?: number;
  costInr?: number;
  maintainedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const assetMaintenanceHistorySchema = new Schema<IAssetMaintenanceHistory>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'InfrastructureAsset', required: true, index: true },
    linkedIncidentId: { type: Schema.Types.ObjectId, ref: 'Incident' },
    linkedAssignmentId: { type: Schema.Types.ObjectId, ref: 'Assignment' },
    performedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    maintenanceType: {
      type: String,
      enum: ['PREVENTIVE', 'CORRECTIVE', 'EMERGENCY_REPAIR', 'REPLACEMENT'],
      default: 'CORRECTIVE',
    },
    summary: { type: String, required: true, maxlength: 2000 },
    conditionBefore: { type: Number, min: 0, max: 100 },
    conditionAfter: { type: Number, min: 0, max: 100 },
    costInr: { type: Number, min: 0 },
    maintainedAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: true,
    collection: 'asset_maintenance_history',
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

assetMaintenanceHistorySchema.index({ organizationId: 1, assetId: 1, maintainedAt: -1 });

export const AssetMaintenanceHistory: Model<IAssetMaintenanceHistory> =
  mongoose.model<IAssetMaintenanceHistory>(
    'AssetMaintenanceHistory',
    assetMaintenanceHistorySchema
  );
