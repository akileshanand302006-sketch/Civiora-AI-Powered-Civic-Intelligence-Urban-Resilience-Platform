// ============================================================
// Civiora Intelligence — MongoDB Checkpoint Persistence
// Stores LangGraph thread execution snapshots in MongoDB Atlas
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export interface IAgentCheckpoint extends Document {
  _id: Types.ObjectId;
  threadId: string;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  checkpointId: string;
  parentCheckpointId?: string;
  state: Record<string, unknown>;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const agentCheckpointSchema = new Schema<IAgentCheckpoint>(
  {
    threadId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    checkpointId: { type: String, required: true },
    parentCheckpointId: { type: String },
    state: { type: Schema.Types.Mixed, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

agentCheckpointSchema.index({ threadId: 1, checkpointId: -1 });

export const AgentCheckpoint: Model<IAgentCheckpoint> =
  (mongoose.models.AgentCheckpoint as Model<IAgentCheckpoint>) ||
  mongoose.model<IAgentCheckpoint>('AgentCheckpoint', agentCheckpointSchema);
