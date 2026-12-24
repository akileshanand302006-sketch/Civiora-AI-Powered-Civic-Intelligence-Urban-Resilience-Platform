// ============================================================
// Civiora Intelligence — Action-Specific Human Approval Model
// Short-lived tokens bound to userId + organizationId + tool + resource
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';
import type { Role } from '@civicpulse/shared';

export interface IAgentApproval extends Document {
  _id: Types.ObjectId;
  approvalId: string;
  conversationId: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  departmentId?: Types.ObjectId;
  role: Role;
  toolName: string;
  resourceType: string;
  resourceId: string;
  actionTitle: string;
  explanation: string;
  currentState: string;
  proposedState: string;
  impactSummary: string;
  recipients: string[];
  args: Record<string, unknown>;
  status: 'pending' | 'approved' | 'cancelled' | 'expired' | 'executed' | 'failed';
  expiresAt: Date;
  decidedAt?: Date;
  executedAt?: Date;
  result?: unknown;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const agentApprovalSchema = new Schema<IAgentApproval>(
  {
    approvalId: { type: String, required: true, unique: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, ref: 'AgentConversation', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
    role: { type: String, required: true },
    toolName: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, required: true },
    actionTitle: { type: String, required: true },
    explanation: { type: String, required: true },
    currentState: { type: String, required: true },
    proposedState: { type: String, required: true },
    impactSummary: { type: String, required: true },
    recipients: { type: [String], default: [] },
    args: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'approved', 'cancelled', 'expired', 'executed', 'failed'],
      default: 'pending',
      index: true,
    },
    expiresAt: { type: Date, required: true, index: true },
    decidedAt: { type: Date },
    executedAt: { type: Date },
    result: { type: Schema.Types.Mixed },
    error: { type: String },
  },
  { timestamps: true },
);

agentApprovalSchema.index({ userId: 1, organizationId: 1, status: 1, expiresAt: 1 });

export const AgentApproval: Model<IAgentApproval> =
  (mongoose.models.AgentApproval as Model<IAgentApproval>) ||
  mongoose.model<IAgentApproval>('AgentApproval', agentApprovalSchema);
