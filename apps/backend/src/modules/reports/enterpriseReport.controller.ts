// ============================================================
// Civiora — Enterprise Report Generation Centre Controller
// Multi-format generation, preview, persistent MongoDB storage,
// role-scoped history, status polling, and secure downloads
// ============================================================

import type { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import crypto from 'crypto';
import {
  REPORT_FORMAT_SPECS,
  generateReportFilename,
  type IntelligenceReportType,
  type ReportFormat,
} from '@civicpulse/shared';
import { GeneratedReport } from './generatedReport.model.js';
import { compileReportDataset, type ReportFilterInput } from './reportAnalytics.service.js';
import { generateReportBufferByFormat } from './multiFormatGenerators.service.js';
import { recordAuditLog } from '../security/audit.service.js';
import type { JwtPayload } from '../../middleware/authenticate.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

const ALLOWED_FORMATS = new Set<ReportFormat>(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip']);
const ALLOWED_REPORT_TYPES = new Set<IntelligenceReportType>([
  'citizen_report',
  'department_operational',
  'worker_performance',
  'municipal_intelligence',
  'incident_resolution',
  'ai_analysis',
  'audit_security',
]);

function normalizeFormat(raw?: string): ReportFormat {
  const f = (raw || 'pdf').toLowerCase().trim();
  const normalized = (f === 'text' ? 'txt' : f) as ReportFormat;
  if (!ALLOWED_FORMATS.has(normalized)) {
    throw new BadRequestError(
      `Unsupported report format '${raw}'. Allowed formats: ${Array.from(ALLOWED_FORMATS).join(', ')}`,
    );
  }
  return normalized;
}

function normalizeReportType(raw?: string): IntelligenceReportType {
  const t = (raw || 'municipal_intelligence').toLowerCase().trim() as IntelligenceReportType;
  if (!ALLOWED_REPORT_TYPES.has(t)) {
    throw new BadRequestError(
      `Unsupported report type '${raw}'. Allowed: ${Array.from(ALLOWED_REPORT_TYPES).join(', ')}`,
    );
  }
  return t;
}

/**
 * GET /api/reports/analytics
 * Real MongoDB dashboard statistics scoped to the authenticated user's role & tenant
 */
export async function getReportDashboardAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const fallbackType: IntelligenceReportType =
      actor.role === 'citizen'
        ? 'citizen_report'
        : actor.role === 'field_worker'
        ? 'worker_performance'
        : actor.role === 'security_auditor'
        ? 'audit_security'
        : 'municipal_intelligence';

    const filters: ReportFilterInput = {
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
      period: req.query.period as any,
      departmentId: req.query.departmentId as string | undefined,
      category: req.query.category as string | undefined,
      severity: req.query.severity as string | undefined,
      reportStatus: req.query.reportStatus as string | undefined,
    };

    const dataset = await compileReportDataset(actor, fallbackType, filters);
    res.json({
      success: true,
      data: dataset,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/reports
 * Lists persisted generated reports scoped to role, tenant & ownership
 */
export async function listGeneratedReports(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const query: Record<string, any> = {};

    if (actor.role !== 'system_admin' && actor.org && Types.ObjectId.isValid(actor.org)) {
      query.organizationId = new Types.ObjectId(actor.org);
    }
    if (actor.role === 'citizen' || actor.role === 'field_worker') {
      query.generatedBy = new Types.ObjectId(actor.sub);
    } else if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId && Types.ObjectId.isValid(actor.departmentId)) {
      query.$or = [
        { departmentId: new Types.ObjectId(actor.departmentId) },
        { generatedBy: new Types.ObjectId(actor.sub) },
      ];
    }

    if (typeof req.query.reportType === 'string' && req.query.reportType !== 'all') {
      query.reportType = req.query.reportType;
    }
    if (typeof req.query.format === 'string' && req.query.format !== 'all') {
      query.format = req.query.format;
    }

    const reports = await GeneratedReport.find(query)
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({
      success: true,
      data: reports.map((r: any) => ({ ...r, id: String(r._id) })),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/reports/generate
 * Compiles live MongoDB aggregations & records, generates requested format,
 * stores securely in MongoDB (or returns preview metadata if preview=true)
 */
export async function generateEnterpriseReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const reportType = normalizeReportType(req.body?.reportType);
    const format = normalizeFormat(req.body?.format);
    const includeCharts = req.body?.includeCharts !== false;
    const includeEvidence = Boolean(req.body?.includeEvidence);
    const previewOnly = req.query?.preview === 'true' || req.body?.preview === true;

    const filters: ReportFilterInput = req.body?.filters || {
      startDate: req.body?.startDate,
      endDate: req.body?.endDate,
      period: req.body?.period,
      organizationId: req.body?.organizationId,
      departmentId: req.body?.departmentId,
      ward: req.body?.ward,
      category: req.body?.category,
      severity: req.body?.severity,
      reportStatus: req.body?.reportStatus,
      jobStatus: req.body?.jobStatus,
      completionStatus: req.body?.completionStatus,
      workerId: req.body?.workerId,
      priority: req.body?.priority,
      slaState: req.body?.slaState,
      incidentId: req.body?.incidentId,
    };

    const dataset = await compileReportDataset(actor, reportType, filters);

    if (previewOnly) {
      res.json({
        success: true,
        data: {
          preview: true,
          title: dataset.reportTitle,
          reportType,
          format,
          periodLabel: dataset.periodLabel,
          filters: dataset.filtersApplied,
          recordCount: dataset.incidentRecords.length,
          assignmentCount: dataset.assignmentRecords.length,
          includedSections: dataset.includedSections,
          confidentialityLevel: dataset.confidentialityLevel,
          estimatedSizeBytes: Math.max(4096, dataset.incidentRecords.length * 750),
          summary: dataset.summary,
        },
        requestId: req.requestId,
      });
      return;
    }

    const reportId = `RPT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const filename = generateReportFilename('intelligence', reportId, format);
    const spec = REPORT_FORMAT_SPECS[format];

    const doc = await GeneratedReport.create({
      reportId,
      reportType,
      title: req.body?.title ? String(req.body.title).slice(0, 140) : dataset.reportTitle,
      organizationId:
        actor.role === 'system_admin' && filters.organizationId && Types.ObjectId.isValid(filters.organizationId)
          ? new Types.ObjectId(filters.organizationId)
          : new Types.ObjectId(actor.org),
      departmentId: actor.departmentId && Types.ObjectId.isValid(actor.departmentId) ? new Types.ObjectId(actor.departmentId) : undefined,
      generatedBy: new Types.ObjectId(actor.sub),
      generatedByName: actor.email,
      generatedByRole: actor.role,
      format,
      mimeType: spec.mimeType,
      filename,
      status: 'PROCESSING',
      filters: dataset.filtersApplied,
      recordCount: dataset.incidentRecords.length,
      includedSections: dataset.includedSections,
      confidentialityLevel: dataset.confidentialityLevel,
      includeCharts,
      includeEvidence,
    });

    try {
      const buffer = await generateReportBufferByFormat(dataset, reportId, format, includeCharts);
      const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');

      doc.status = 'COMPLETED';
      doc.fileSizeBytes = buffer.length;
      doc.contentHash = contentHash;
      doc.fileBase64 = buffer.toString('base64');
      await doc.save();

      await recordAuditLog({
        organizationId: doc.organizationId,
        userId: actor.sub,
        actorRole: actor.role,
        action: 'REPORT_GENERATED',
        resource: 'generated_report',
        resourceId: doc.reportId,
        after: { reportType, format, recordCount: doc.recordCount, fileSizeBytes: buffer.length },
      }).catch(() => undefined);

      res.status(201).json({
        success: true,
        data: {
          ...doc.toJSON(),
          downloadUrl: `/api/reports/${doc.reportId}/download/${format}`,
        },
        requestId: req.requestId,
      });
    } catch (genErr: any) {
      doc.status = 'FAILED';
      doc.errorMessage = genErr?.message || 'Report rendering failed';
      await doc.save();
      throw genErr;
    }
  } catch (err) {
    next(err);
  }
}

async function resolveAuthorizedReport(actor: JwtPayload, reportIdParam: string, includeFile = false) {
  const orQuery: any[] = [{ reportId: reportIdParam }];
  if (Types.ObjectId.isValid(reportIdParam)) {
    orQuery.push({ _id: new Types.ObjectId(reportIdParam) });
  }
  const q = GeneratedReport.findOne({ $or: orQuery });
  if (includeFile) q.select('+fileBase64');
  const doc = await q;
  if (!doc) throw new NotFoundError('GeneratedReport', reportIdParam);

  if (actor.role !== 'system_admin' && String(doc.organizationId) !== String(actor.org)) {
    throw new ForbiddenError('Cross-tenant report access denied');
  }
  if ((actor.role === 'citizen' || actor.role === 'field_worker') && String(doc.generatedBy) !== String(actor.sub)) {
    throw new ForbiddenError('You may only access reports you generated');
  }
  if (doc.reportType === 'audit_security' && !['system_admin', 'tenant_admin', 'security_auditor'].includes(actor.role)) {
    throw new ForbiddenError('Security audit reports require administrative or auditor authorization');
  }
  return doc;
}

/**
 * GET /api/reports/:reportId
 * GET /api/reports/:reportId/status
 */
export async function getGeneratedReportMeta(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const doc = await resolveAuthorizedReport(req.user!, req.params.reportId as string, false);
    res.json({
      success: true,
      data: doc.toJSON(),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/reports/:reportId/download/:format
 * Validates format allowlist, checks tenant & role scope, and streams genuine file bytes
 */
export async function downloadGeneratedReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const reportId = req.params.reportId as string;
    const requestedFormat = normalizeFormat(req.params.format as string);
    const doc = await resolveAuthorizedReport(actor, reportId, true);

    if (doc.status === 'EXPIRED' || (doc.expiresAt && doc.expiresAt < new Date())) {
      throw new NotFoundError('GeneratedReport (expired)', doc.reportId);
    }

    let buffer: Buffer;
    let filename = generateReportFilename('intelligence', doc.reportId, requestedFormat);
    const spec = REPORT_FORMAT_SPECS[requestedFormat];

    if (doc.format === requestedFormat && doc.fileBase64 && doc.status === 'COMPLETED') {
      buffer = Buffer.from(doc.fileBase64, 'base64');
      filename = doc.filename || filename;
    } else {
      // On-demand transcode into requested format using stored filters under caller's role scope
      const dataset = await compileReportDataset(actor, doc.reportType, (doc.filters || {}) as ReportFilterInput);
      buffer = await generateReportBufferByFormat(dataset, doc.reportId, requestedFormat, doc.includeCharts);
    }

    res.setHeader('Content-Type', spec.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.end(buffer);
  } catch (err) {
    next(err);
  }
}
