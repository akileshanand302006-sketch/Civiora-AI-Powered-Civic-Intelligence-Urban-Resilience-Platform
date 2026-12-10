// ============================================================
// Civiora — Append-Only Audit & Security Event Service
// ============================================================

import { Types } from 'mongoose';
import { AuditLog } from './auditLog.model.js';
import { SecurityEvent, type SecurityEventType } from './securityEvent.model.js';
import { redactSensitiveFields } from '../../utils/regex.js';
import { logger } from '../../utils/logger.js';

export interface RecordAuditParams {
  organizationId?: string | Types.ObjectId;
  userId?: string | Types.ObjectId;
  actorRole?: string;
  action: string;
  resource: string;
  resourceId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  reason?: string;
  ip?: string;
  userAgent?: string;
  requestId?: string;
  status?: 'success' | 'failure' | 'forbidden';
}

export async function recordAuditLog(params: RecordAuditParams): Promise<void> {
  try {
    if (!params.organizationId || !params.userId) return;
    await AuditLog.create({
      organizationId: new Types.ObjectId(String(params.organizationId)),
      userId: new Types.ObjectId(String(params.userId)),
      actorRole: params.actorRole,
      action: params.action,
      resource: params.resource,
      resourceId: params.resourceId,
      before: params.before ? redactSensitiveFields(params.before) : undefined,
      after: params.after ? redactSensitiveFields(params.after) : undefined,
      reason: params.reason,
      ip: params.ip || '0.0.0.0',
      userAgent: params.userAgent,
      requestId: params.requestId || 'system',
      status: params.status || 'success',
      timestamp: new Date(),
    });
  } catch (err) {
    logger.warn({ err, action: params.action }, 'Failed to write append-only AuditLog entry');
  }
}

export interface RecordSecurityEventParams {
  organizationId?: string | Types.ObjectId;
  type: SecurityEventType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  userId?: string | Types.ObjectId;
  ip?: string;
  details?: Record<string, unknown>;
}

export async function recordSecurityEvent(params: RecordSecurityEventParams): Promise<void> {
  try {
    await SecurityEvent.create({
      organizationId: params.organizationId ? new Types.ObjectId(String(params.organizationId)) : undefined,
      type: params.type,
      severity: params.severity,
      userId: params.userId ? new Types.ObjectId(String(params.userId)) : undefined,
      ip: params.ip || '0.0.0.0',
      details: params.details ? redactSensitiveFields(params.details) : {},
      timestamp: new Date(),
    });
  } catch (err) {
    logger.warn({ err, type: params.type }, 'Failed to write SecurityEvent entry');
  }
}
