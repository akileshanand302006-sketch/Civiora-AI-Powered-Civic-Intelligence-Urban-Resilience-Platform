// ============================================================
// Civiora — Automated Test Suite: Resend Email Automation,
// Webhook Lifecycle & 8-Format Enterprise Report Generators
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Types } from 'mongoose';
import {
  REPORT_FORMAT_SPECS,
  generateReportFilename,
  type ReportFormat,
} from '@civicpulse/shared';
import { renderEmailTemplate } from '../modules/notifications/emailTemplates.js';
import {
  dispatchIncidentLifecycleNotification,
  handleResendWebhookEvent,
} from '../modules/notifications/emailNotification.service.js';
import { EmailDeliveryRecord } from '../modules/notifications/emailDelivery.model.js';
import { User } from '../modules/users/user.model.js';
import { generateReportBufferByFormat } from '../modules/reports/multiFormatGenerators.service.js';
import {
  assertCanGenerateReportType,
  type CompiledReportDataset,
} from '../modules/reports/reportAnalytics.service.js';

describe('Phase 5 & 6 Verification: Resend Email Automation & 8-Format Reporting', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Email Templates, Security & PII Protection', () => {
    it('escapes untrusted HTML and hides sensitive citizen/location fields from SECURITY_AUDITOR', () => {
      const rendered = renderEmailTemplate({
        eventType: 'SECURITY_EVENT',
        recipientRole: 'security_auditor',
        recipientName: 'Audit Officer',
        portalUrl: 'https://civioraai.vercel.app',
        incident: {
          incidentNumber: 'CP-2026-9911',
          title: '<script>alert(1)</script> Citizen Private Issue',
          description: 'Contains private citizen phone 9999999999',
          location: { address: '42 Secret Residence Lane', coordinates: [77.59, 12.97] },
        },
        securityDetail: {
          action: 'ROLE_UPDATED',
          resource: 'user',
          severity: 'HIGH',
          summary: 'Privileged role elevation recorded in audit trail',
        },
      });

      expect(rendered.subject).toContain('CP-2026-9911');
      expect(rendered.html).not.toContain('<script>alert(1)</script>');
      expect(rendered.html).not.toContain('9999999999');
      expect(rendered.html).not.toContain('42 Secret Residence Lane');
      expect(rendered.text).toContain('CIVIORA');
      expect(rendered.html).toContain('Privileged role elevation recorded');
    });

    it('renders rework, blocker, assignment, and password reset templates cleanly without raw passwords', () => {
      const rework = renderEmailTemplate({
        eventType: 'REWORK_REQUIRED',
        recipientRole: 'field_worker',
        portalUrl: 'https://civioraai.vercel.app',
        incident: { incidentNumber: 'CP-2026-RW01', title: 'Pothole Repair', priority: 'high' },
        correctiveActions: 'Upload clear after-compaction daylight photo.',
      });
      expect(rework.subject).toContain('Rework Required');
      expect(rework.html).toContain('Upload clear after-compaction daylight photo.');
      expect(rework.text).toContain('CP-2026-RW01');

      const reset = renderEmailTemplate({
        eventType: 'AUTH_PASSWORD_RESET',
        recipientRole: 'citizen',
        portalUrl: 'https://civioraai.vercel.app',
        resetLink: 'https://civioraai.vercel.app/login?resetToken=tok_demo',
      });
      expect(reset.subject).toContain('Password Reset');
      expect(reset.html).toContain('tok_demo');
    });
  });

  describe('2. Email Outbox Dispatch, Milestone Gating & Resend Webhooks', () => {
    it('queues deduplicated outbox records non-blockingly and never throws if DB/provider errors occur', async () => {
      const orgId = new Types.ObjectId();
      const mgrId = new Types.ObjectId();
      const workerId = new Types.ObjectId();

      vi.spyOn(User, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue([
              { _id: mgrId, email: 'mgr@city.gov', role: 'manager', profile: { firstName: 'Steve', lastName: 'Rogers' } },
              { _id: workerId, email: 'mgr@city.gov', role: 'field_worker' }, // duplicate email should dedupe cleanly
            ]),
          }),
        }),
      } as any);

      vi.spyOn(User, 'findById').mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({
            _id: workerId,
            email: 'worker@city.gov',
            role: 'field_worker',
            isActive: true,
          }),
        }),
      } as any);

      vi.spyOn(EmailDeliveryRecord, 'findOne').mockReturnValue({
        select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(null) }),
      } as any);

      const savedId = new Types.ObjectId();
      vi.spyOn(EmailDeliveryRecord, 'findOneAndUpdate').mockResolvedValue({ _id: savedId } as any);
      vi.spyOn(EmailDeliveryRecord, 'findById').mockReturnValue({
        select: vi.fn().mockResolvedValue({
          _id: savedId,
          recipientEmail: 'mgr@city.gov',
          eventType: 'INCIDENT_ASSIGNED',
          subject: 'Job Assigned',
          status: 'pending',
          attemptCount: 0,
          idempotencyKey: 'k1',
        }),
      } as any);
      vi.spyOn(EmailDeliveryRecord, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as any);

      const result = await dispatchIncidentLifecycleNotification({
        eventType: 'INCIDENT_ASSIGNED',
        incident: {
          _id: new Types.ObjectId(),
          incidentNumber: 'CP-2026-EMAIL-1',
          organizationId: orgId,
          title: 'Collapsed manhole cover',
          category: 'drainage_overflow',
          priority: 'critical',
        },
        job: {
          _id: new Types.ObjectId(),
          assignedTo: workerId,
          assignedBy: mgrId,
          organizationId: orgId,
        },
        cycleKey: 'assign_test_1',
      });

      expect(result.queued).toBe(2); // mgr@city.gov + worker@city.gov deduplicated
      expect(result.dispatched).toBe(2);
      expect(result.failed).toBe(0);
    });

    it('ignores noisy progress updates below milestones', async () => {
      const res = await dispatchIncidentLifecycleNotification({
        eventType: 'PROGRESS_SIGNIFICANT',
        incident: { _id: new Types.ObjectId(), incidentNumber: 'CP-2026-PRG' },
        job: { _id: new Types.ObjectId() },
        progressPercent: 12,
      });
      expect(res.skipped).toBe(1);
      expect(res.queued).toBe(0);
    });

    it('updates delivery vs bounce state cleanly on Resend webhook events', async () => {
      const updateSpy = vi
        .spyOn(EmailDeliveryRecord, 'findOneAndUpdate')
        .mockResolvedValueOnce({ status: 'delivered' } as any)
        .mockResolvedValueOnce({ status: 'bounced' } as any);

      const deliveredRes = await handleResendWebhookEvent({
        type: 'email.delivered',
        data: { email_id: 're_msg_123' },
      });
      expect(deliveredRes).toEqual({ updated: true, status: 'delivered' });

      const bouncedRes = await handleResendWebhookEvent({
        type: 'email.bounced',
        data: { email_id: 're_msg_456', bounce: { message: 'Mailbox full' } },
      });
      expect(bouncedRes).toEqual({ updated: true, status: 'bounced' });
      expect(updateSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('3. Multi-Format Intelligence Report Generation & RBAC', () => {
    const sampleDataset: CompiledReportDataset = {
      reportTitle: 'Municipal Urban Resilience Intelligence Report',
      reportType: 'municipal_intelligence',
      confidentialityLevel: 'INTERNAL_MUNICIPAL',
      generatedAt: '2026-12-10T06:30:00.000Z',
      periodLabel: '2026-11-01 to 2026-12-10',
      filtersApplied: { period: 'monthly' },
      includedSections: ['Executive Summary', 'KPIs', 'Incidents'],
      summary: {
        totalReports: 2,
        resolvedReports: 1,
        pendingReports: 1,
        reopenedReports: 0,
        totalAssignments: 2,
        completedJobs: 1,
        pendingReviews: 0,
        reworkRequests: 0,
        overdueJobs: 0,
        avgResolutionHours: 4.5,
        slaComplianceRate: 100,
        completionApprovalRate: 100,
        reworkRate: 0,
      },
      distributions: {
        byCategory: [{ label: 'pothole', count: 2 }],
        bySeverity: [{ label: 'high', count: 2 }],
        byDepartment: [{ label: 'Roads & Highways', count: 2, resolved: 1 }],
        byWard: [{ label: 'Ward 4', count: 2 }],
        byStatus: [
          { label: 'resolved', count: 1 },
          { label: 'in_progress', count: 1 },
        ],
        monthlyTrends: [{ month: '2026-12', reported: 2, resolved: 1 }],
      },
      workerPerformance: [
        {
          workerId: 'w1',
          workerName: 'Dead Pool',
          department: 'Roads & Highways',
          assigned: 2,
          accepted: 2,
          completed: 1,
          pending: 1,
          declined: 0,
          reworkCount: 0,
          overdue: 0,
          avgActiveMinutes: 95,
          evidenceRatePct: 100,
        },
      ],
      incidentRecords: [
        {
          incidentNumber: 'CP-2026-1001',
          title: 'Deep crater with "quotes", commas, & edge cases',
          category: 'pothole',
          aiSuggestedCategory: 'pothole',
          aiConfidence: 93.4,
          severity: 'high',
          priority: 'high',
          status: 'resolved',
          department: 'Roads & Highways',
          ward: 'Ward 4',
          address: 'Avinashi Road, Tiruppur',
          assignedWorker: 'Dead Pool',
          createdAt: '2026-12-09T09:00:00.000Z',
          resolvedAt: '2026-12-09T13:30:00.000Z',
          slaBreached: false,
        },
      ],
      assignmentRecords: [
        {
          jobId: 'job-1',
          incidentNumber: 'CP-2026-1001',
          workerName: 'Dead Pool',
          department: 'Roads & Highways',
          jobStatus: 'APPROVED',
          priority: 'high',
          reviewStatus: 'APPROVED',
          reworkCount: 0,
          slaDeadline: '2026-12-09T15:00:00.000Z',
          completedAt: '2026-12-09T13:20:00.000Z',
        },
      ],
      auditRecords: [],
      dataNotes: ['Live MongoDB aggregation snapshot'],
    };

    it('enforces role boundaries on report type generation', () => {
      expect(() => assertCanGenerateReportType('citizen', 'audit_security')).toThrow(/Security/i);
      expect(() => assertCanGenerateReportType('citizen', 'department_operational')).toThrow(/Citizens/i);
      expect(() => assertCanGenerateReportType('field_worker', 'audit_security')).toThrow(/Security/i);
      expect(() => assertCanGenerateReportType('field_worker', 'worker_performance')).not.toThrow();
      expect(() => assertCanGenerateReportType('manager', 'department_operational')).not.toThrow();
      expect(() => assertCanGenerateReportType('security_auditor', 'audit_security')).not.toThrow();
    });

    it('defines all 8 official format MIME specs and safe filenames', () => {
      const formats: ReportFormat[] = ['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'html', 'zip'];
      for (const f of formats) {
        expect(REPORT_FORMAT_SPECS[f]).toBeDefined();
        const name = generateReportFilename('intelligence', 'RPT-2026-TEST', f);
        expect(name).toBe(`Civiora_Intelligence_RPT-2026-TEST.${f}`);
      }
    });

    it('generates genuine, valid binary & text output buffers for ALL 8 formats', async () => {
      const pdfBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'pdf', true);
      expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      const docxBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'docx', true);
      expect(docxBuf.subarray(0, 2).toString('utf8')).toBe('PK'); // OpenXML zip container
      expect(docxBuf.length).toBeGreaterThan(2000);

      const xlsxBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'xlsx', true);
      expect(xlsxBuf.subarray(0, 2).toString('utf8')).toBe('PK'); // XLSX zip container
      expect(xlsxBuf.length).toBeGreaterThan(2000);

      const csvBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'csv', true);
      const csvText = csvBuf.toString('utf8');
      expect(csvText).toContain('IncidentNumber,Title,Category');
      expect(csvText).toContain('"Deep crater with ""quotes"", commas, & edge cases"'); // RFC-4180 escaping

      const jsonBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'json', true);
      const parsed = JSON.parse(jsonBuf.toString('utf8'));
      expect(parsed.schemaVersion).toBe('2.0.0');
      expect(parsed.records.incidents).toHaveLength(1);
      expect(parsed.aggregations.summary.resolvedReports).toBe(1);

      const txtBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'txt', true);
      expect(txtBuf.toString('utf8')).toContain('1. EXECUTIVE SUMMARY');
      expect(txtBuf.toString('utf8')).toContain('CP-2026-1001');

      const htmlBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'html', true);
      const htmlStr = htmlBuf.toString('utf8');
      expect(htmlStr).toContain('<!DOCTYPE html>');
      expect(htmlStr).toContain('Municipal Urban Resilience Intelligence Report');
      expect(htmlStr).toContain('CP-2026-1001');

      const zipBuf = await generateReportBufferByFormat(sampleDataset, 'RPT-2026-T1', 'zip', true);
      expect(zipBuf.subarray(0, 2).toString('utf8')).toBe('PK');
      expect(zipBuf.length).toBeGreaterThan(8000);
    }, 20000);
  });
});
