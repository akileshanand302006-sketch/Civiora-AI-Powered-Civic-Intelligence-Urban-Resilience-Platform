// ============================================================
// Civic Hotspot Snapshot Mongoose Model (hotspot_snapshots)
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import { HOTSPOT_CLASSIFICATIONS, type HotspotClassification } from '@civicpulse/shared';

export interface IHotspotSnapshot extends Document {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  hotspotKey: string;
  classification: HotspotClassification;
  centroid: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
    approximateArea: string;
  };
  radiusMeters: number;
  windowDays: number;
  totalIncidents: number;
  unresolvedIncidents: number;
  resolvedIncidents: number;
  criticalCount: number;
  slaBreachedCount: number;
  densityScore: number; // 0-100
  dominantCategory: string;
  categoryCounts: Record<string, number>;
  incidentIds: Types.ObjectId[];
  firstIncidentAt?: Date;
  lastIncidentAt?: Date;
  computedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const hotspotSnapshotSchema = new Schema<IHotspotSnapshot>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    hotspotKey: { type: String, required: true, index: true },
    classification: {
      type: String,
      enum: HOTSPOT_CLASSIFICATIONS,
      required: true,
      index: true,
    },
    centroid: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], required: true },
      approximateArea: { type: String, default: '' },
    },
    radiusMeters: { type: Number, default: 350 },
    windowDays: { type: Number, default: 30 },
    totalIncidents: { type: Number, default: 0 },
    unresolvedIncidents: { type: Number, default: 0 },
    resolvedIncidents: { type: Number, default: 0 },
    criticalCount: { type: Number, default: 0 },
    slaBreachedCount: { type: Number, default: 0 },
    densityScore: { type: Number, default: 0, min: 0, max: 100 },
    dominantCategory: { type: String, default: 'other' },
    categoryCounts: { type: Schema.Types.Mixed, default: {} },
    incidentIds: [{ type: Schema.Types.ObjectId, ref: 'Incident' }],
    firstIncidentAt: Date,
    lastIncidentAt: Date,
    computedAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: true,
    collection: 'hotspot_snapshots',
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id.toString();
        ret.hotspotId = ret.id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

hotspotSnapshotSchema.index({ 'centroid.coordinates': '2dsphere' });
hotspotSnapshotSchema.index({ organizationId: 1, hotspotKey: 1 }, { unique: true });

export const HotspotSnapshot: Model<IHotspotSnapshot> = mongoose.model<IHotspotSnapshot>(
  'HotspotSnapshot',
  hotspotSnapshotSchema
);
