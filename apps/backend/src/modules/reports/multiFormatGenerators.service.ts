// ============================================================
// Civiora — Enterprise Multi-Format Report Generator Engine
// Genuine file output for: PDF, DOCX, XLSX, CSV, JSON, TXT, HTML, ZIP
// ============================================================

import PDFDocument from 'pdfkit';
import {
  Document as DocxDocument,
  Packer,
  Paragraph,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  TextRun,
  WidthType,
  BorderStyle,
} from 'docx';
import ExcelJS from 'exceljs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const archiverMod = require('archiver') as any;
import type { ReportFormat } from '@civicpulse/shared';
import type { CompiledReportDataset } from './reportAnalytics.service.js';
import { escapeHtml } from '../notifications/emailTemplates.js';

function escapeCsvCell(val: unknown): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function generateEnterprisePdf(
  dataset: CompiledReportDataset,
  reportId: string,
  includeCharts = true,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 42,
        bufferPages: true,
        info: {
          Title: `${dataset.reportTitle} (${reportId})`,
          Author: 'Civiora AI-Powered Civic Intelligence Platform',
          Subject: dataset.reportTitle,
          CreationDate: new Date(),
        },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width;
      const contentW = pageW - 84;
      const navy = '#091747';
      const blue = '#1746A2';
      const cyan = '#18D5F5';
      const slate = '#475569';
      const darkText = '#0F172A';

      // 1. Enterprise Midnight Navy Header Banner
      doc.rect(0, 0, pageW, 130).fill(navy);
      doc.rect(0, 126, pageW, 4).fill(cyan);
      doc
        .fillColor(cyan)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('CIVIORA  •  AI-POWERED CIVIC INTELLIGENCE & URBAN RESILIENCE', 42, 26);
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(20)
        .text(dataset.reportTitle, 42, 46, { width: contentW });
      doc
        .fillColor('#C7D6F5')
        .font('Helvetica')
        .fontSize(9)
        .text(
          `Report ID: ${reportId}   |   Period: ${dataset.periodLabel}   |   Classification: ${dataset.confidentialityLevel}`,
          42,
          96,
        );

      doc.y = 148;

      // 2. Executive KPI Cards Grid
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(12).text('1. Executive Performance Summary', 42, doc.y);
      doc.moveDown(0.5);

      const kpis = [
        { label: 'Total Incidents', value: String(dataset.summary.totalReports) },
        { label: 'Resolved', value: String(dataset.summary.resolvedReports) },
        { label: 'SLA Compliance', value: `${dataset.summary.slaComplianceRate}%` },
        { label: 'Avg Resolution', value: `${dataset.summary.avgResolutionHours} hrs` },
        { label: 'Active / Pending Jobs', value: String(dataset.summary.totalAssignments - dataset.summary.completedJobs) },
        { label: 'Approval Rate', value: `${dataset.summary.completionApprovalRate}%` },
      ];

      const cardW = (contentW - 16) / 3;
      const cardH = 48;
      const gridTop = doc.y;
      kpis.forEach((k, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = 42 + col * (cardW + 8);
        const cy = gridTop + row * (cardH + 8);
        doc.rect(cx, cy, cardW, cardH).fillAndStroke('#F1F5F9', '#CBD5E1');
        doc.fillColor(slate).font('Helvetica').fontSize(8).text(k.label.toUpperCase(), cx + 10, cy + 8, { width: cardW - 20 });
        doc.fillColor(blue).font('Helvetica-Bold').fontSize(15).text(k.value, cx + 10, cy + 22, { width: cardW - 20 });
      });

      doc.y = gridTop + cardH * 2 + 24;

      // 3. Vector Bar Chart from Actual Category Counts
      if (includeCharts) {
        doc.fillColor(navy).font('Helvetica-Bold').fontSize(12).text('2. Category Distribution Analytics', 42, doc.y);
        doc.moveDown(0.4);
        if (dataset.distributions.byCategory.length === 0) {
          doc.fillColor(slate).font('Helvetica-Oblique').fontSize(9).text('No matching incident records in selected filter window.');
          doc.moveDown(0.6);
        } else {
          const maxCount = Math.max(1, ...dataset.distributions.byCategory.map((c) => c.count));
          for (const cat of dataset.distributions.byCategory.slice(0, 8)) {
            const barY = doc.y;
            const barMaxW = contentW - 180;
            const fillW = Math.max(4, Math.round((cat.count / maxCount) * barMaxW));
            doc.fillColor(darkText).font('Helvetica').fontSize(8.5).text(cat.label, 42, barY + 2, { width: 130 });
            doc.rect(176, barY, barMaxW, 12).fill('#E2E8F0');
            doc.rect(176, barY, fillW, 12).fill(blue);
            doc.fillColor(darkText).font('Helvetica-Bold').fontSize(8.5).text(String(cat.count), 182 + barMaxW, barY + 2);
            doc.y = barY + 18;
          }
          doc.moveDown(0.6);
        }
      }

      // 4. Department & Worker Summary Table
      if (doc.y > 650) doc.addPage();
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(12).text('3. Department Operations Breakdown', 42, doc.y);
      doc.moveDown(0.4);
      if (dataset.distributions.byDepartment.length === 0) {
        doc.fillColor(slate).font('Helvetica-Oblique').fontSize(9).text('No department statistics available.');
      } else {
        for (const dept of dataset.distributions.byDepartment.slice(0, 12)) {
          if (doc.y > 740) doc.addPage();
          doc
            .fillColor(darkText)
            .font('Helvetica-Bold')
            .fontSize(9)
            .text(`• ${dept.label}:`, 48, doc.y, { continued: true })
            .font('Helvetica')
            .fillColor(slate)
            .text(` ${dept.count} total reports, ${dept.resolved} resolved`);
        }
      }

      doc.moveDown(0.8);
      if (doc.y > 650) doc.addPage();
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(12).text('4. Detailed Incident & Operational Records', 42, doc.y);
      doc.moveDown(0.4);

      if (dataset.incidentRecords.length === 0) {
        doc.fillColor(slate).font('Helvetica-Oblique').fontSize(9).text('No incident records matched the active filters.');
      } else {
        for (const rec of dataset.incidentRecords.slice(0, 40)) {
          if (doc.y > 730) doc.addPage();
          const rowY = doc.y;
          doc.rect(42, rowY, contentW, 28).fillAndStroke('#F8FAFC', '#E2E8F0');
          doc
            .fillColor(blue)
            .font('Helvetica-Bold')
            .fontSize(8.5)
            .text(`${rec.incidentNumber}  •  ${rec.status.toUpperCase()}  •  ${rec.priority.toUpperCase()}`, 48, rowY + 4, {
              width: contentW - 16,
            });
          doc
            .fillColor(darkText)
            .font('Helvetica')
            .fontSize(8)
            .text(`${rec.title.slice(0, 68)} | Dept: ${rec.department} | Ward: ${rec.ward}`, 48, rowY + 15, {
              width: contentW - 16,
            });
          doc.y = rowY + 32;
        }
      }

      // 5. Methodology & Audit Notes
      if (doc.y > 700) doc.addPage();
      doc.moveDown(0.6);
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(11).text('5. Methodology & Data Source Integrity', 42, doc.y);
      doc.moveDown(0.3);
      for (const note of dataset.dataNotes) {
        doc.fillColor(slate).font('Helvetica').fontSize(8).text(`- ${note}`, { width: contentW });
      }

      // Add footers + page numbers cleanly across all buffered pages
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i);
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(7.5)
          .text(
            `Civiora Municipal Intelligence • ${reportId} • Generated ${dataset.generatedAt} • Page ${i + 1} of ${range.count}`,
            42,
            doc.page.height - 28,
            { width: contentW, align: 'center' },
          );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export async function generateEnterpriseDocx(
  dataset: CompiledReportDataset,
  reportId: string,
): Promise<Buffer> {
  const tableBorder = {
    top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
  };

  const kpiRows = [
    new TableRow({
      children: ['Metric', 'Observed Value'].map(
        (text) =>
          new TableCell({
            borders: tableBorder,
            shading: { fill: '091747' },
            children: [
              new Paragraph({
                children: [new TextRun({ text, bold: true, color: 'FFFFFF', size: 20 })],
              }),
            ],
          }),
      ),
    }),
    ...[
      ['Report ID', reportId],
      ['Reporting Period', dataset.periodLabel],
      ['Total Civic Reports', String(dataset.summary.totalReports)],
      ['Resolved Reports', String(dataset.summary.resolvedReports)],
      ['Pending Reports', String(dataset.summary.pendingReports)],
      ['Average Resolution Time', `${dataset.summary.avgResolutionHours} hours`],
      ['SLA Compliance Rate', `${dataset.summary.slaComplianceRate}%`],
      ['Completion Approval Rate', `${dataset.summary.completionApprovalRate}%`],
      ['Rework Rate', `${dataset.summary.reworkRate}%`],
    ].map(
      ([label, value]) =>
        new TableRow({
          children: [label, value].map(
            (text) =>
              new TableCell({
                borders: tableBorder,
                children: [new Paragraph({ children: [new TextRun({ text, size: 20 })] })],
              }),
          ),
        }),
    ),
  ];

  const incRows = [
    new TableRow({
      children: ['Incident #', 'Title', 'Category', 'Severity', 'Status', 'Department'].map(
        (h) =>
          new TableCell({
            borders: tableBorder,
            shading: { fill: '0D2C8E' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 18 })],
              }),
            ],
          }),
      ),
    }),
    ...dataset.incidentRecords.slice(0, 120).map(
      (r) =>
        new TableRow({
          children: [r.incidentNumber, r.title.slice(0, 48), r.category, r.severity, r.status, r.department].map(
            (cell) =>
              new TableCell({
                borders: tableBorder,
                children: [new Paragraph({ children: [new TextRun({ text: String(cell || ''), size: 18 })] })],
              }),
          ),
        }),
    ),
  ];

  const docxDoc = new DocxDocument({
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            children: [new TextRun({ text: `CIVIORA — ${dataset.reportTitle}`, bold: true, color: '091747' })],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `Report ID: ${reportId} | Period: ${dataset.periodLabel} | Generated: ${dataset.generatedAt} | Classification: ${dataset.confidentialityLevel}`,
                color: '475569',
                size: 20,
              }),
            ],
          }),
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('1. Executive KPI Summary')] }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: kpiRows }),
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('2. Incident Records Appendix')] }),
          ...(dataset.incidentRecords.length > 0
            ? [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: incRows })]
            : [new Paragraph('No incident records matched the active filters.')]),
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('3. Data Source & Methodology')] }),
          ...dataset.dataNotes.map((n) => new Paragraph({ text: `• ${n}` })),
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(docxDoc));
}

export async function generateEnterpriseXlsx(
  dataset: CompiledReportDataset,
  reportId: string,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Civiora Intelligence Engine';
  wb.created = new Date();

  const styleHeader = (row: ExcelJS.Row) => {
    row.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF091747' } };
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
    row.height = 24;
  };

  // Sheet 1: Executive Summary
  const execSheet = wb.addWorksheet('Executive Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
  execSheet.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 26 },
    { header: 'Notes', key: 'notes', width: 48 },
  ];
  styleHeader(execSheet.getRow(1));
  execSheet.addRows([
    { metric: 'Report ID', value: reportId, notes: dataset.reportTitle },
    { metric: 'Reporting Period', value: dataset.periodLabel, notes: `Classification: ${dataset.confidentialityLevel}` },
    { metric: 'Total Incidents (Formula)', value: { formula: `MAX(0, COUNTA('Incident Records'!A:A)-1)` }, notes: 'Live row count from Incident Records sheet' },
    { metric: 'Resolved Incidents', value: dataset.summary.resolvedReports, notes: 'Verified resolved or closed' },
    { metric: 'Pending Incidents', value: dataset.summary.pendingReports, notes: 'Open active triage & work orders' },
    { metric: 'Reopened Incidents', value: dataset.summary.reopenedReports, notes: 'Escalated after prior close' },
    { metric: 'SLA Compliance (%)', value: dataset.summary.slaComplianceRate, notes: 'Percentage within SLA target' },
    { metric: 'Average Resolution (Hours)', value: dataset.summary.avgResolutionHours, notes: 'Measured across resolved reports' },
    { metric: 'Completion Approval Rate (%)', value: dataset.summary.completionApprovalRate, notes: 'First-pass vs total reviewed' },
    { metric: 'Rework Rate (%)', value: dataset.summary.reworkRate, notes: 'Assignments requiring rework' },
  ]);

  // Sheet 2: Incident Records
  const incSheet = wb.addWorksheet('Incident Records', { views: [{ state: 'frozen', ySplit: 1 }] });
  incSheet.columns = [
    { header: 'Incident #', key: 'incidentNumber', width: 18 },
    { header: 'Title', key: 'title', width: 36 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'AI Suggestion', key: 'aiSuggestedCategory', width: 20 },
    { header: 'AI Conf (%)', key: 'aiConfidence', width: 12 },
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Department', key: 'department', width: 22 },
    { header: 'Ward', key: 'ward', width: 18 },
    { header: 'Assigned Worker', key: 'assignedWorker', width: 22 },
    { header: 'Created At', key: 'createdAt', width: 24 },
  ];
  styleHeader(incSheet.getRow(1));
  incSheet.autoFilter = 'A1:L1';
  incSheet.addRows(dataset.incidentRecords);

  // Sheet 3: Assignments
  const jobSheet = wb.addWorksheet('Assignments', { views: [{ state: 'frozen', ySplit: 1 }] });
  jobSheet.columns = [
    { header: 'Job ID', key: 'jobId', width: 26 },
    { header: 'Incident #', key: 'incidentNumber', width: 18 },
    { header: 'Worker', key: 'workerName', width: 24 },
    { header: 'Department', key: 'department', width: 22 },
    { header: 'Job Status', key: 'jobStatus', width: 22 },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Review Status', key: 'reviewStatus', width: 16 },
    { header: 'Rework Count', key: 'reworkCount', width: 14 },
    { header: 'SLA Deadline', key: 'slaDeadline', width: 24 },
  ];
  styleHeader(jobSheet.getRow(1));
  jobSheet.autoFilter = 'A1:I1';
  jobSheet.addRows(dataset.assignmentRecords);

  // Sheet 4: Worker Performance
  const workerSheet = wb.addWorksheet('Worker Performance', { views: [{ state: 'frozen', ySplit: 1 }] });
  workerSheet.columns = [
    { header: 'Worker Name', key: 'workerName', width: 24 },
    { header: 'Department', key: 'department', width: 22 },
    { header: 'Assigned', key: 'assigned', width: 12 },
    { header: 'Accepted', key: 'accepted', width: 12 },
    { header: 'Completed', key: 'completed', width: 12 },
    { header: 'Pending', key: 'pending', width: 12 },
    { header: 'Declined', key: 'declined', width: 12 },
    { header: 'Rework Count', key: 'reworkCount', width: 14 },
    { header: 'Overdue', key: 'overdue', width: 12 },
    { header: 'Avg Active (Min)', key: 'avgActiveMinutes', width: 16 },
    { header: 'Evidence Rate (%)', key: 'evidenceRatePct', width: 18 },
  ];
  styleHeader(workerSheet.getRow(1));
  workerSheet.autoFilter = 'A1:K1';
  workerSheet.addRows(dataset.workerPerformance);

  // Sheet 5: Department Analytics
  const deptSheet = wb.addWorksheet('Department Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
  deptSheet.columns = [
    { header: 'Department', key: 'label', width: 28 },
    { header: 'Total Incidents', key: 'count', width: 18 },
    { header: 'Resolved', key: 'resolved', width: 16 },
  ];
  styleHeader(deptSheet.getRow(1));
  deptSheet.addRows(dataset.distributions.byDepartment);

  // Sheet 6: SLA Analytics
  const slaSheet = wb.addWorksheet('SLA Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
  slaSheet.columns = [
    { header: 'Month', key: 'month', width: 16 },
    { header: 'Reported', key: 'reported', width: 14 },
    { header: 'Resolved', key: 'resolved', width: 14 },
  ];
  styleHeader(slaSheet.getRow(1));
  slaSheet.addRows(dataset.distributions.monthlyTrends);

  // Sheet 7: Data Dictionary
  const dictSheet = wb.addWorksheet('Data Dictionary', { views: [{ state: 'frozen', ySplit: 1 }] });
  dictSheet.columns = [
    { header: 'Field / Concept', key: 'term', width: 28 },
    { header: 'Authoritative Definition', key: 'desc', width: 70 },
  ];
  styleHeader(dictSheet.getRow(1));
  dictSheet.addRows([
    { term: 'avgActiveMinutes', desc: 'Elapsed repair duration excluding paused work session intervals' },
    { term: 'SLA Compliance Rate', desc: 'Percentage of active/resolved reports not breaching target SLA deadline' },
    { term: 'Completion Approval Rate', desc: 'Percentage of completion reviews approved vs sent back for rework' },
  ]);

  const rawBuf = await wb.xlsx.writeBuffer();
  return Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(rawBuf as ArrayBuffer);
}

export function generateEnterpriseCsv(dataset: CompiledReportDataset): string {
  const headers = [
    'IncidentNumber',
    'Title',
    'Category',
    'AISuggestion',
    'AIConfidencePct',
    'Severity',
    'Priority',
    'Status',
    'Department',
    'Ward',
    'Address',
    'AssignedWorker',
    'CreatedAt',
    'ResolvedAt',
    'SLABreached',
  ];
  const lines = [headers.join(',')];
  for (const r of dataset.incidentRecords) {
    lines.push(
      [
        r.incidentNumber,
        r.title,
        r.category,
        r.aiSuggestedCategory,
        r.aiConfidence ?? '',
        r.severity,
        r.priority,
        r.status,
        r.department,
        r.ward,
        r.address,
        r.assignedWorker,
        r.createdAt,
        r.resolvedAt,
        r.slaBreached,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export function generateEnterpriseJson(dataset: CompiledReportDataset, reportId: string): string {
  return JSON.stringify(
    {
      schemaVersion: '2.0.0',
      reportId,
      reportTitle: dataset.reportTitle,
      reportType: dataset.reportType,
      confidentialityLevel: dataset.confidentialityLevel,
      generatedAt: dataset.generatedAt,
      periodLabel: dataset.periodLabel,
      filters: dataset.filtersApplied,
      aggregations: {
        summary: dataset.summary,
        distributions: dataset.distributions,
        workerPerformance: dataset.workerPerformance,
      },
      records: {
        incidents: dataset.incidentRecords,
        assignments: dataset.assignmentRecords,
        auditEvents: dataset.auditRecords,
      },
      dataNotes: dataset.dataNotes,
    },
    null,
    2,
  );
}

export function generateEnterpriseTxt(dataset: CompiledReportDataset, reportId: string): string {
  const bar = '='.repeat(76);
  const sub = '-'.repeat(76);
  const lines = [
    bar,
    `CIVIORA MUNICIPAL INTELLIGENCE — ${dataset.reportTitle.toUpperCase()}`,
    `Report ID: ${reportId}   |   Period: ${dataset.periodLabel}`,
    `Generated: ${dataset.generatedAt}   |   Classification: ${dataset.confidentialityLevel}`,
    bar,
    '',
    '1. EXECUTIVE SUMMARY',
    sub,
    `Total Reports       : ${dataset.summary.totalReports}`,
    `Resolved Reports    : ${dataset.summary.resolvedReports}`,
    `Pending Reports     : ${dataset.summary.pendingReports}`,
    `Reopened Reports    : ${dataset.summary.reopenedReports}`,
    `Total Assignments   : ${dataset.summary.totalAssignments}`,
    `Completed Jobs      : ${dataset.summary.completedJobs}`,
    `Pending Reviews     : ${dataset.summary.pendingReviews}`,
    `Overdue Jobs        : ${dataset.summary.overdueJobs}`,
    `Avg Resolution      : ${dataset.summary.avgResolutionHours} hours`,
    `SLA Compliance      : ${dataset.summary.slaComplianceRate}%`,
    `Approval Rate       : ${dataset.summary.completionApprovalRate}%`,
    '',
    '2. INCIDENT RECORDS (' + dataset.incidentRecords.length + ')',
    sub,
    ...dataset.incidentRecords.slice(0, 100).map(
      (r) => `[${r.incidentNumber}] ${r.status.toUpperCase()} (${r.priority}) | ${r.category} | ${r.department} — ${r.title}`,
    ),
    '',
    '3. WORKER CONTEXTUAL PERFORMANCE (' + dataset.workerPerformance.length + ')',
    sub,
    ...dataset.workerPerformance.map(
      (w) =>
        `${w.workerName} (${w.department}): assigned=${w.assigned}, completed=${w.completed}, pending=${w.pending}, avgActiveMin=${w.avgActiveMinutes}, evidenceRate=${w.evidenceRatePct}%`,
    ),
    '',
    bar,
    'END OF REPORT',
    bar,
  ];
  return lines.join('\n');
}

export function generateEnterpriseHtml(dataset: CompiledReportDataset, reportId: string): string {
  const maxCat = Math.max(1, ...dataset.distributions.byCategory.map((c) => c.count));
  const categoryBars = dataset.distributions.byCategory
    .slice(0, 8)
    .map(
      (c) => `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
        <div style="width:180px;font-size:13px;color:#1e293b;">${escapeHtml(c.label)}</div>
        <div style="flex:1;background:#e2e8f0;height:14px;border-radius:999px;overflow:hidden;">
          <div style="width:${Math.max(4, Math.round((c.count / maxCat) * 100))}%;height:100%;background:linear-gradient(90deg,#1746A2,#18D5F5);"></div>
        </div>
        <div style="width:48px;text-align:right;font-weight:700;color:#091747;">${c.count}</div>
      </div>`,
    )
    .join('');

  const incidentRows = dataset.incidentRecords
    .slice(0, 150)
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.incidentNumber)}</strong></td>
        <td>${escapeHtml(r.title)}</td>
        <td>${escapeHtml(r.category)}</td>
        <td>${escapeHtml(r.severity)}</td>
        <td>${escapeHtml(r.status)}</td>
        <td>${escapeHtml(r.department)}</td>
        <td>${escapeHtml(r.assignedWorker)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(dataset.reportTitle)} — ${escapeHtml(reportId)}</title>
  <style>
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f8fafc; color:#0f172a; margin:0; padding:0; }
    .hero { background:linear-gradient(135deg,#091747,#0D2C8E); color:#fff; padding:36px 40px; border-bottom:4px solid #18D5F5; }
    .container { max-width:1100px; margin:24px auto; padding:0 24px 48px; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:14px; margin:20px 0 28px; }
    .kpi { background:#fff; border:1px solid #cbd5e1; border-radius:12px; padding:16px; }
    .kpi .lbl { font-size:11px; text-transform:uppercase; color:#64748b; letter-spacing:0.6px; }
    .kpi .val { font-size:24px; font-weight:700; color:#1746A2; margin-top:4px; }
    table { width:100%; border-collapse:collapse; background:#fff; border:1px solid #cbd5e1; font-size:13px; }
    th { background:#091747; color:#fff; text-align:left; padding:10px 12px; }
    td { padding:9px 12px; border-bottom:1px solid #e2e8f0; }
    @media print { body { background:#fff; } .hero { -webkit-print-color-adjust:exact; print-color-adjust:exact; } }
  </style>
</head>
<body>
  <header class="hero">
    <div style="font-size:11px;letter-spacing:2px;color:#18D5F5;font-weight:700;">CIVIORA • AIOS INTELLIGENCE CENTRE</div>
    <h1 style="margin:6px 0 8px;">${escapeHtml(dataset.reportTitle)}</h1>
    <div style="font-size:13px;color:#cbd5e1;">Report ID: <strong>${escapeHtml(reportId)}</strong> • Period: ${escapeHtml(dataset.periodLabel)} • Classification: ${escapeHtml(dataset.confidentialityLevel)}</div>
  </header>
  <main class="container">
    <section class="kpi-grid">
      <div class="kpi"><div class="lbl">Total Reports</div><div class="val">${dataset.summary.totalReports}</div></div>
      <div class="kpi"><div class="lbl">Resolved Reports</div><div class="val">${dataset.summary.resolvedReports}</div></div>
      <div class="kpi"><div class="lbl">SLA Compliance</div><div class="val">${dataset.summary.slaComplianceRate}%</div></div>
      <div class="kpi"><div class="lbl">Avg Resolution</div><div class="val">${dataset.summary.avgResolutionHours} hrs</div></div>
      <div class="kpi"><div class="lbl">Approval Rate</div><div class="val">${dataset.summary.completionApprovalRate}%</div></div>
      <div class="kpi"><div class="lbl">Overdue Jobs</div><div class="val">${dataset.summary.overdueJobs}</div></div>
    </section>
    <h2>Category Distribution</h2>
    <div style="background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:18px;margin-bottom:28px;">
      ${categoryBars || '<p>No incident records matched filters.</p>'}
    </div>
    <h2>Incident Records (${dataset.incidentRecords.length})</h2>
    <table>
      <thead><tr><th>Incident #</th><th>Title</th><th>Category</th><th>Severity</th><th>Status</th><th>Department</th><th>Worker</th></tr></thead>
      <tbody>${incidentRows || '<tr><td colspan="7">No records matched selected filters.</td></tr>'}</tbody>
    </table>
  </main>
</body>
</html>`;
}

export async function generateEnterpriseZip(
  dataset: CompiledReportDataset,
  reportId: string,
  includeCharts = true,
): Promise<Buffer> {
  const [pdfBuf, docxBuf, xlsxBuf] = await Promise.all([
    generateEnterprisePdf(dataset, reportId, includeCharts),
    generateEnterpriseDocx(dataset, reportId),
    generateEnterpriseXlsx(dataset, reportId),
  ]);
  const csvStr = generateEnterpriseCsv(dataset);
  const jsonStr = generateEnterpriseJson(dataset, reportId);
  const txtStr = generateEnterpriseTxt(dataset, reportId);
  const htmlStr = generateEnterpriseHtml(dataset, reportId);

  return new Promise((resolve, reject) => {
    const archive =
      typeof archiverMod === 'function'
        ? archiverMod('zip', { zlib: { level: 9 } })
        : archiverMod.ZipArchive
        ? new archiverMod.ZipArchive({ zlib: { level: 9 } })
        : archiverMod.create('zip', { zlib: { level: 9 } });
    const chunks: Buffer[] = [];
    archive.on('data', (d: Buffer) => chunks.push(d));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);

    const safeId = reportId.replace(/[^a-zA-Z0-9_-]/g, '_');
    archive.append(pdfBuf, { name: `${safeId}/Civiora_Intelligence_${safeId}.pdf` });
    archive.append(docxBuf, { name: `${safeId}/Civiora_Intelligence_${safeId}.docx` });
    archive.append(xlsxBuf, { name: `${safeId}/Civiora_Intelligence_${safeId}.xlsx` });
    archive.append(Buffer.from(csvStr, 'utf-8'), { name: `${safeId}/Civiora_Intelligence_${safeId}.csv` });
    archive.append(Buffer.from(jsonStr, 'utf-8'), { name: `${safeId}/Civiora_Intelligence_${safeId}.json` });
    archive.append(Buffer.from(htmlStr, 'utf-8'), { name: `${safeId}/Civiora_Intelligence_${safeId}.html` });
    archive.append(Buffer.from(txtStr, 'utf-8'), { name: `${safeId}/README_${safeId}.txt` });

    void archive.finalize();
  });
}

export async function generateReportBufferByFormat(
  dataset: CompiledReportDataset,
  reportId: string,
  format: ReportFormat,
  includeCharts = true,
): Promise<Buffer> {
  switch (format) {
    case 'pdf':
      return generateEnterprisePdf(dataset, reportId, includeCharts);
    case 'docx':
      return generateEnterpriseDocx(dataset, reportId);
    case 'xlsx':
      return generateEnterpriseXlsx(dataset, reportId);
    case 'csv':
      return Buffer.from(generateEnterpriseCsv(dataset), 'utf-8');
    case 'json':
      return Buffer.from(generateEnterpriseJson(dataset, reportId), 'utf-8');
    case 'txt':
      return Buffer.from(generateEnterpriseTxt(dataset, reportId), 'utf-8');
    case 'html':
      return Buffer.from(generateEnterpriseHtml(dataset, reportId), 'utf-8');
    case 'zip':
      return generateEnterpriseZip(dataset, reportId, includeCharts);
  }
}
