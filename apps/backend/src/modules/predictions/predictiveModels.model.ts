// ============================================================
// Predictive Civic Risk & Preventive Maintenance Models
// Collections: predictive_risk_forecasts, preventive_maintenance_queue
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export interface IPredictiveRiskForecast extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  areaName: string;
  category: string;
  forecastWindowDays: number;
  riskBand: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
  predictedIncidentCount: number | null;
  confidence: number;
  modelVersion: string;
  contributingIndicators: string[];
  dataFreshness: Date;
  isPrediction: boolean;
  disclaimer: string;
  createdAt: Date;
  updatedAt: Date;
}

const predictiveRiskSchema = new Schema<IPredictiveRiskForecast>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    areaName: { type: String, required: true, trim: true },
    category: { type: String, required: true, index: true },
    forecastWindowDays: { type: Number, default: 14 },
    riskBand: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'INSUFFICIENT_DATA'],
      required: true,
    },
    predictedIncidentCount: { type: Number, default: null },
    confidence: { type: Number, default: 0, min: 0, max: 1 },
    modelVersion: { type: String, default: 'civiora-baseline-forecast-v1' },
    contributingIndicators: [{ type: String }],
    dataFreshness: { type: Date, default: Date.now },
    isPrediction: { type: Boolean, default: true },
    disclaimer: {
      type: String,
      default: 'Statistical forecast based on historical recurrence; not a confirmed incident.',
    },
  },
  {
    timestamps: true,
    collection: 'predictive_risk_forecasts',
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

predictiveRiskSchema.index({ organizationId: 1, category: 1, createdAt: -1 });

export const PredictiveRiskForecast: Model<IPredictiveRiskForecast> =
  mongoose.model<IPredictiveRiskForecast>('PredictiveRiskForecast', predictiveRiskSchema);

export interface IPreventiveMaintenanceItem extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  assetId?: Types.ObjectId;
  departmentId?: Types.ObjectId;
  title: string;
  category: string;
  riskBand: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  rationale: string;
  recommendedAction: string;
  status: 'SUGGESTED' | 'APPROVED' | 'DEFERRED' | 'DISMISSED' | 'CONVERTED_TO_REPORT';
  decisionBy?: Types.ObjectId;
  decisionReason?: string;
  decidedAt?: Date;
  convertedIncidentId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const preventiveMaintenanceSchema = new Schema<IPreventiveMaintenanceItem>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'InfrastructureAsset', index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true },
    riskBand: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
    rationale: { type: String, required: true },
    recommendedAction: { type: String, required: true },
    status: {
      type: String,
      enum: ['SUGGESTED', 'APPROVED', 'DEFERRED', 'DISMISSED', 'CONVERTED_TO_REPORT'],
      default: 'SUGGESTED',
      index: true,
    },
    decisionBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decisionReason: { type: String },
    decidedAt: { type: Date },
    convertedIncidentId: { type: Schema.Types.ObjectId, ref: 'Incident' },
  },
  {
    timestamps: true,
    collection: 'preventive_maintenance_queue',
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

preventiveMaintenanceSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

export const PreventiveMaintenanceItem: Model<IPreventiveMaintenanceItem> =
  mongoose.model<IPreventiveMaintenanceItem>('PreventiveMaintenanceItem', preventiveMaintenanceSchema);
