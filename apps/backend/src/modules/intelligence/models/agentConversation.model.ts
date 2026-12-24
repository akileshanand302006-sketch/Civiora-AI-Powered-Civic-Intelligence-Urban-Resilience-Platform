// ============================================================
// Civiora Intelligence — Persisted Conversation Model
// Strictly scoped to authenticated userId + organizationId
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import type { Role } from '@civicpulse/shared';

export interface IAgentConversation extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  departmentId?: Types.ObjectId;
  role: Role;
  title: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    createdAt: Date;
    toolSteps?: Array<Record<string, unknown>>;
    uiCards?: Array<Record<string, unknown>>;
    sources?: Array<Record<string, unknown>>;
    attachments?: Array<Record<string, unknown>>;
    state?: string;
  }>;
  lastContext?: Record<string, unknown>;
  lastActivityAt: Date;
  isArchived: boolean;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const agentMessageSchema = new Schema(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant', 'system'], required: true },
    content: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    toolSteps: { type: [Schema.Types.Mixed], default: undefined },
    uiCards: { type: [Schema.Types.Mixed], default: undefined },
    sources: { type: [Schema.Types.Mixed], default: undefined },
    attachments: { type: [Schema.Types.Mixed], default: undefined },
    state: { type: String },
  },
  { _id: false },
);

const agentConversationSchema = new Schema<IAgentConversation>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
    role: { type: String, required: true, index: true },
    title: { type: String, default: 'Civiora Command Session', maxlength: 160 },
    messages: { type: [agentMessageSchema], default: [] },
    lastContext: { type: Schema.Types.Mixed },
    lastActivityAt: { type: Date, default: Date.now, index: true },
    isArchived: { type: Boolean, default: false },
    deletedAt: { type: Date },
  },
  { timestamps: true },
);

agentConversationSchema.index({ userId: 1, organizationId: 1, lastActivityAt: -1 });

export const AgentConversation: Model<IAgentConversation> =
  (mongoose.models.AgentConversation as Model<IAgentConversation>) ||
  mongoose.model<IAgentConversation>('AgentConversation', agentConversationSchema);
