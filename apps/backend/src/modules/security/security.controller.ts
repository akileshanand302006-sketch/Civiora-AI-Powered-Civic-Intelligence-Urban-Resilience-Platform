// ============================================================
// Security & Audit Controller
// ============================================================

import type { Request, Response, NextFunction } from 'express';
import { AuditLog } from './auditLog.model.js';
import { SecurityEvent } from './securityEvent.model.js';
import { recordAuditLog } from './audit.service.js';

export async function getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user;
    const orgId = user?.org || req.organizationId;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 200);
    const filter: Record<string, any> = {};
    if (orgId && user?.role !== 'system_admin') filter.organizationId = orgId;
    else if (typeof req.query.organizationId === 'string' && req.query.organizationId) filter.organizationId = req.query.organizationId;

    if (typeof req.query.action === 'string' && req.query.action) filter.action = req.query.action;
    if (typeof req.query.resource === 'string' && req.query.resource) filter.resource = req.query.resource;
    if (typeof req.query.actorId === 'string' && req.query.actorId) filter.userId = req.query.actorId;
    if (typeof req.query.role === 'string' && req.query.role) filter.actorRole = req.query.role;
    if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;
    if (req.query.from || req.query.to) {
      filter.timestamp = {};
      if (typeof req.query.from === 'string' && req.query.from) filter.timestamp.$gte = new Date(req.query.from);
      if (typeof req.query.to === 'string' && req.query.to) filter.timestamp.$lte = new Date(req.query.to);
    }

    const logs = await AuditLog.find(filter)
      .populate('userId', 'profile email role')
      .sort({ timestamp: -1 })
      .limit(limit);

    res.json({ success: true, data: logs });
  } catch (err) {
    next(err);
  }
}

export async function getSecurityEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user;
    const orgId = user?.org || req.organizationId;
    const filter: Record<string, any> = {};
    if (orgId && user?.role !== 'system_admin') filter.organizationId = orgId;
    if (typeof req.query.type === 'string' && req.query.type) filter.type = req.query.type;
    if (typeof req.query.severity === 'string' && req.query.severity) filter.severity = req.query.severity;

    const events = await SecurityEvent.find(filter).sort({ timestamp: -1 }).limit(100);
    res.json({ success: true, data: events });
  } catch (err) {
    next(err);
  }
}

export async function getSecuritySummary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user;
    const orgId = user?.org || req.organizationId;

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const filter: Record<string, any> = {};
    if (orgId && user?.role !== 'system_admin') filter.organizationId = orgId;

    const [
      totalEvents24h,
      criticalEvents24h,
      failedLogins24h,
      forbiddenAccess24h,
      roleChanges7d,
      recentEvents,
    ] = await Promise.all([
      SecurityEvent.countDocuments({ ...filter, timestamp: { $gte: oneDayAgo } }),
      SecurityEvent.countDocuments({ ...filter, severity: 'critical', timestamp: { $gte: oneDayAgo } }),
      SecurityEvent.countDocuments({ ...filter, type: { $in: ['failed_login', 'brute_force'] }, timestamp: { $gte: oneDayAgo } }),
      SecurityEvent.countDocuments({ ...filter, type: 'unauthorized_access', timestamp: { $gte: oneDayAgo } }),
      AuditLog.countDocuments({
        ...filter,
        action: { $in: ['ROLE_CHANGED', 'PERMISSION_CHANGED'] },
        timestamp: { $gte: new Date(Date.now() - 7 * 86400 * 1000) },
      }),
      SecurityEvent.find(filter).sort({ timestamp: -1 }).limit(15),
    ]);

    res.json({
      success: true,
      data: {
        totalEvents24h,
        criticalEvents24h,
        failedLogins24h,
        forbiddenAccess24h,
        roleChanges7d,
        recentEvents,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function exportAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const filter: Record<string, any> = {};
    if (user.role !== 'system_admin') filter.organizationId = user.org;

    const logs = await AuditLog.find(filter)
      .populate('userId', 'profile email role')
      .sort({ timestamp: -1 })
      .limit(500)
      .lean();

    await recordAuditLog({
      organizationId: user.org,
      userId: user.sub,
      actorRole: user.role,
      action: 'AUDIT_LOG_EXPORTED',
      resource: 'audit_log',
      after: { exportedCount: logs.length, format: req.query.format === 'csv' ? 'csv' : 'json' },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.requestId,
    });

    if (req.query.format === 'csv') {
      const header = 'timestamp,action,resource,resourceId,actorRole,status,ip,reason';
      const rows = logs.map((l: any) =>
        [
          new Date(l.timestamp).toISOString(),
          l.action,
          l.resource,
          l.resourceId || '',
          l.actorRole || '',
          l.status,
          l.ip,
          JSON.stringify(l.reason || ''),
        ].join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="civiora-audit-export.csv"');
      res.send([header, ...rows].join('\n'));
      return;
    }

    res.json({ success: true, data: { exportedAt: new Date().toISOString(), count: logs.length, logs } });
  } catch (err) {
    next(err);
  }
}
