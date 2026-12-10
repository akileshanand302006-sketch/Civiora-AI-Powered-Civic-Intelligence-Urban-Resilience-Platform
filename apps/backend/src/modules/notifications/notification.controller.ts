// ============================================================
// Notification Controller
// ============================================================

import type { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { Notification } from './notification.model.js';
import { EmergencyEvent } from './emergencyEvent.model.js';
import { EmailDeliveryRecord } from './emailDelivery.model.js';
import {
  handleResendWebhookEvent,
  processPendingEmailOutbox,
  retryFailedEmailDelivery,
  isLiveResendEnabled,
} from './emailNotification.service.js';
import { escapeRegex } from '../../utils/regex.js';

export async function getNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 40, 100);
    const userId = new Types.ObjectId(user.sub);
    const filter: Record<string, any> = { userId };
    if (user.org && Types.ObjectId.isValid(user.org)) {
      filter.organizationId = new Types.ObjectId(user.org);
    }

    const notifications = await Notification.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit);

    const unreadCount = await Notification.countDocuments({
      ...filter,
      isRead: false,
    });

    res.json({
      success: true,
      data: {
        notifications,
        unreadCount,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function markAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const { id } = req.params;
    const userId = new Types.ObjectId(user.sub);

    if (id === 'all') {
      const filter: Record<string, any> = { userId, isRead: false };
      if (user.org && Types.ObjectId.isValid(user.org)) {
        filter.organizationId = new Types.ObjectId(user.org);
      }
      await Notification.updateMany(filter, { $set: { isRead: true, readAt: new Date() } });
      res.json({ success: true, message: 'All notifications marked as read' });
      return;
    }

    const notification = await Notification.findOneAndUpdate(
      { _id: id, userId },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true },
    );

    res.json({ success: true, data: notification });
  } catch (err) {
    next(err);
  }
}

export async function markAllAsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const filter: Record<string, any> = { userId: new Types.ObjectId(user.sub), isRead: false };
    if (user.org && Types.ObjectId.isValid(user.org)) {
      filter.organizationId = new Types.ObjectId(user.org);
    }
    const result = await Notification.updateMany(filter, { $set: { isRead: true, readAt: new Date() } });
    res.json({ success: true, data: { updated: result.modifiedCount }, message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
}

export async function getEmergencyBroadcasts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user;
    const filter: Record<string, any> = { isActive: true };
    if (user?.org && user.role !== 'system_admin') {
      filter.organizationId = new Types.ObjectId(user.org);
    }

    const broadcasts = await EmergencyEvent.find(filter).sort({ createdAt: -1 }).limit(10);
    res.json({ success: true, data: broadcasts });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/notifications/operations
 * Tenant-scoped (or global for SYSTEM_ADMIN) email outbox + dispatch metrics & audit log
 */
export async function getNotificationOperations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user!;
    const { DispatchRecord } = await import('../reports/dispatch.model.js');
    const statusFilter = req.query.status as string;
    const search = req.query.search as string;

    const dispatchQuery: Record<string, any> = {};
    const outboxQuery: Record<string, any> = {};
    const orgScopedFilter: Record<string, any> = {};

    if (user.role !== 'system_admin' && user.org && Types.ObjectId.isValid(user.org)) {
      const orgObj = new Types.ObjectId(user.org);
      orgScopedFilter.organizationId = orgObj;
      outboxQuery.$or = [{ organizationId: orgObj }, { organizationId: { $exists: false } }];
    }

    if (statusFilter && statusFilter !== 'all') {
      dispatchQuery.status = statusFilter;
      outboxQuery.status = statusFilter;
    }
    if (search) {
      const escaped = escapeRegex(search.trim());
      dispatchQuery.$or = [
        { incidentNumber: { $regex: escaped, $options: 'i' } },
        { recipientEmail: { $regex: escaped, $options: 'i' } },
        { reporterName: { $regex: escaped, $options: 'i' } },
      ];
      outboxQuery.$and = [
        ...(outboxQuery.$or ? [{ $or: outboxQuery.$or }] : []),
        {
          $or: [
            { incidentNumber: { $regex: escaped, $options: 'i' } },
            { recipientEmail: { $regex: escaped, $options: 'i' } },
            { eventType: { $regex: escaped, $options: 'i' } },
            { subject: { $regex: escaped, $options: 'i' } },
          ],
        },
      ];
      delete outboxQuery.$or;
    }

    const [
      outboxDeliveries,
      dispatches,
      outboxTotal,
      outboxAccepted,
      outboxDelivered,
      outboxRetry,
      outboxFailed,
      dispatchTotal,
      dispatchSent,
      dispatchFailed,
      inAppCount,
    ] = await Promise.all([
      EmailDeliveryRecord.find(outboxQuery).sort({ createdAt: -1 }).limit(100).lean(),
      DispatchRecord.find(dispatchQuery).sort({ createdAt: -1 }).limit(50).lean(),
      EmailDeliveryRecord.countDocuments(orgScopedFilter.organizationId ? { organizationId: orgScopedFilter.organizationId } : {}),
      EmailDeliveryRecord.countDocuments({ ...(orgScopedFilter.organizationId ? { organizationId: orgScopedFilter.organizationId } : {}), status: { $in: ['accepted', 'sent'] } }),
      EmailDeliveryRecord.countDocuments({ ...(orgScopedFilter.organizationId ? { organizationId: orgScopedFilter.organizationId } : {}), status: 'delivered' }),
      EmailDeliveryRecord.countDocuments({ ...(orgScopedFilter.organizationId ? { organizationId: orgScopedFilter.organizationId } : {}), status: { $in: ['pending', 'sending', 'processing', 'retry_scheduled'] } }),
      EmailDeliveryRecord.countDocuments({ ...(orgScopedFilter.organizationId ? { organizationId: orgScopedFilter.organizationId } : {}), status: { $in: ['failed', 'bounced', 'dead_letter'] } }),
      DispatchRecord.countDocuments({}),
      DispatchRecord.countDocuments({ status: 'sent' }),
      DispatchRecord.countDocuments({ status: 'failed' }),
      Notification.countDocuments(orgScopedFilter),
    ]);

    const totalEmail = outboxTotal + dispatchTotal;
    const acceptedTotal = outboxAccepted + dispatchSent;
    const deliveredTotal = outboxDelivered + dispatchSent;
    const failedTotal = outboxFailed + dispatchFailed;

    const combinedDeliveries = [
      ...outboxDeliveries.map((d: any) => ({
        ...d,
        id: String(d._id),
        source: 'outbox',
      })),
      ...dispatches.map((d: any) => ({
        ...d,
        id: String(d._id),
        eventType: 'MUNICIPAL_DISPATCH',
        template: 'municipal_dispatch_pdf',
        source: 'dispatch',
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 120);

    const stats = {
      total: totalEmail + inAppCount,
      emailDispatches: totalEmail,
      inAppAlerts: inAppCount,
      accepted: acceptedTotal,
      delivered: deliveredTotal,
      failed: failedTotal,
      pending: outboxRetry + Math.max(0, dispatchTotal - (dispatchSent + dispatchFailed)),
      liveResendEnabled: isLiveResendEnabled(),
      successRate: totalEmail > 0 ? Math.round(((acceptedTotal + outboxDelivered) / totalEmail) * 100) : 100,
    };

    res.json({
      success: true,
      data: {
        stats,
        deliveries: combinedDeliveries,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/notifications/deliveries/:id/retry
 * Safe, idempotent retry of failed outbox email or dispatch deliveries
 */
export async function retryNotificationDelivery(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params.id as string;

    // 1. Check EmailDeliveryRecord outbox first
    const outboxDoc = await EmailDeliveryRecord.findById(id).lean();
    if (outboxDoc) {
      const result = await retryFailedEmailDelivery(id);
      res.json({
        success: result.ok,
        data: {
          recordId: id,
          status: result.status,
          error: result.error,
          message: result.ok ? 'Email outbox delivery retried successfully' : 'Retry attempted and logged',
        },
        requestId: req.requestId,
      });
      return;
    }

    // 2. Fall back to legacy DispatchRecord
    const { DispatchRecord } = await import('../reports/dispatch.model.js');
    const { dispatchIncidentReport } = await import('../reports/dispatch.service.js');
    const { Incident } = await import('../incidents/incident.model.js');
    const { buildIncidentReportDTO } = await import('../reports/report.dto.js');

    const record = await DispatchRecord.findById(id);
    if (!record) {
      res.status(404).json({ success: false, error: { message: 'Delivery record not found' } });
      return;
    }

    const incident = await Incident.findById(record.incidentId);
    if (!incident) {
      res.status(404).json({ success: false, error: { message: 'Incident associated with delivery not found' } });
      return;
    }

    const idempotencyKey = `retry-${record._id}-${Date.now()}`;
    const dto = buildIncidentReportDTO(incident, {
      name: record.reporterName,
      email: record.reporterEmail,
      phone: record.reporterPhone,
      additionalMessage: record.additionalMessage,
      consent: true,
    });

    const result = await dispatchIncidentReport(dto, idempotencyKey);

    record.status = result.status as any;
    if (result.providerMessageId) record.providerMessageId = result.providerMessageId;
    if (result.error) record.errorMessage = result.error;
    record.completedAt = new Date();
    await record.save();

    res.json({
      success: result.success,
      data: {
        recordId: record._id,
        status: record.status,
        providerMessageId: record.providerMessageId,
        message: result.message,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

export async function flushOutboxNow(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await processPendingEmailOutbox(50);
    res.json({
      success: true,
      data: result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/v1/notifications/webhooks/resend
 * Tracks actual Resend delivery, bounce, complaint, and delay events separately from API acceptance
 */
export async function resendWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await handleResendWebhookEvent(req.body);
    res.status(200).json({ received: true, ...result });
  } catch (err) {
    next(err);
  }
}
