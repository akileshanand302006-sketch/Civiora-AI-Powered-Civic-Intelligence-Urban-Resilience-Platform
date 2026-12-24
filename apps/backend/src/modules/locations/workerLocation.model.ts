// ============================================================
// Field Worker Live Tracking Location Telemetry Model (worker_locations)
// Explicit shift consent, GeoJSON Point storage, and TTL privacy retention
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import { WORKER_TRACKING_STATES, type WorkerTrackingState } from '@civicpulse/shared';

export interface IWorkerLocation extends Document {
  _id: Types.ObjectId;
  workerId: Types.ObjectId;
  organizationId: Types.ObjectId;
  departmentId?: Types.ObjectId;
  activeJobId?: Types.ObjectId;
  trackingState: WorkerTrackingState;
  consentGranted: boolean;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  accuracyMeters?: number;
  speedKmph?: number;
  headingDeg?: number;
  recordedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const workerLocationSchema = new Schema<IWorkerLocation>(
  {
    workerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', index: true },
    activeJobId: { type: Schema.Types.ObjectId, ref: 'Assignment', index: true },
    trackingState: {
      type: String,
      enum: WORKER_TRACKING_STATES,
      default: 'ACTIVE_ON_SHIFT',
      index: true,
    },
    consentGranted: { type: Boolean, required: true, default: false },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point', required: true },
      coordinates: { type: [Number], required: true },
    },
    accuracyMeters: { type: Number, min: 0, max: 10000 },
    speedKmph: { type: Number, min: 0 },
    headingDeg: { type: Number, min: 0, max: 360 },
    recordedAt: { type: Date, default: Date.now, index: true },
    // Automatic 72-hour retention policy to avoid excessive personal GPS retention
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 72 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: true,
    collection: 'worker_locations',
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

workerLocationSchema.index({ 'location.coordinates': '2dsphere' });
workerLocationSchema.index({ organizationId: 1, workerId: 1, recordedAt: -1 });

export const WorkerLocation: Model<IWorkerLocation> = mongoose.model<IWorkerLocation>(
  'WorkerLocation',
  workerLocationSchema
);
