// ============================================================
// Civiora Intelligence — Permission-Scoped Memory & Knowledge
// Stores ONLY non-sensitive operational preferences & policies
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export interface IAgentMemory extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  departmentId?: Types.ObjectId;
  scope: 'user' | 'department' | 'tenant';
  key: string;
  summary: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const agentMemorySchema = new Schema<IAgentMemory>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
    scope: { type: String, enum: ['user', 'department', 'tenant'], default: 'user', index: true },
    key: { type: String, required: true, maxlength: 100 },
    summary: { type: String, required: true, maxlength: 600 },
    tags: { type: [String], default: [] },
  },
  { timestamps: true },
);

agentMemorySchema.index({ organizationId: 1, userId: 1, scope: 1 });

export const AgentMemory: Model<IAgentMemory> =
  (mongoose.models.AgentMemory as Model<IAgentMemory>) ||
  mongoose.model<IAgentMemory>('AgentMemory', agentMemorySchema);
