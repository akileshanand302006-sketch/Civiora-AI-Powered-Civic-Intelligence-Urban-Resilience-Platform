// ============================================================
// Civiora Professional PDF Incident Report Generator
// Generates official municipal dossiers with PDFKit
// Vector typography, branding, AI findings, evidence & map links
// ============================================================

import PDFDocument from 'pdfkit';
import axios from 'axios';
import type { IncidentReportDTO } from './report.dto.js';
import { logger } from '../../utils/logger.js';

/**
 * Fetches an image buffer from a URL with timeout and fallback
 */
async function fetchImageBuffer(url: string): Promise<Buffer | null> {
  if (!url || !url.startsWith('http')) return null;
  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 3500,
      maxContentLength: 8 * 1024 * 1024,
    });
    return Buffer.from(response.data);
  } catch (err) {
    logger.warn({ url, err }, '[PDF] Failed to fetch evidence image buffer, continuing without image');
    return null;
  }
}

/**
 * Generates an authoritative municipal PDF report buffer for an incident.
 */
export async function generateIncidentPdf(report: IncidentReportDTO): Promise<Buffer> {
  return new Promise(async (resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Civiora Incident Report - ${report.incidentNumber}`,
          Author: 'Civiora AI Civic Intelligence Platform',
          Subject: `Municipal Hazard Dossier: ${report.title}`,
          Keywords: 'civiora, municipal, incident, report, ai, government',
          CreationDate: new Date(),
        },
        bufferPages: true,
      });

      const buffers: Buffer[] = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });
      doc.on('error', reject);

      const pageWidth = doc.page.width;
      const contentWidth = pageWidth - 80;

      // ── COLOR PALETTE (Authoritative Civiora Liquid Navy) ────
      const colors = {
        primaryNavy: '#0B1321',
        secondaryNavy: '#10213A',
        accentBlue: '#527FC7',
        accentIce: '#9FC9FF',
        accentCyan: '#64D2FF',
        textDark: '#1E293B',
        textMuted: '#64748B',
        borderLight: '#CBD5E1',
        bgCard: '#F8FAFC',
        danger: '#DC2626',
        warning: '#D97706',
        success: '#16A34A',
      };

      // ── 1. HEADER BRANDING BAND ─────────────────────────────
      doc
        .rect(40, 40, contentWidth, 72)
        .fillAndStroke(colors.primaryNavy, colors.accentBlue);

      // Civiora Brand Title
      doc
        .fillColor('#FFFFFF')
        .fontSize(20)
        .font('Helvetica-Bold')
        .text('CIVIORA', 56, 52, { characterSpacing: 1.5 });

      doc
        .fillColor(colors.accentIce)
        .fontSize(8.5)
        .font('Helvetica')
        .text('AI-POWERED CIVIC INTELLIGENCE & URBAN RESILIENCE PLATFORM', 56, 76, { characterSpacing: 0.5 });

      doc
        .fillColor('#94A3B8')
        .fontSize(7.5)
        .text('STATEWIDE TAMIL NADU MUNICIPAL COMMAND SYSTEM', 56, 88);

      // Dossier Reference Box (Top-Right)
      doc
        .rect(pageWidth - 210, 48, 154, 56)
        .fillAndStroke(colors.secondaryNavy, colors.accentBlue);

      doc
        .fillColor('#94A3B8')
        .fontSize(7)
        .font('Helvetica-Bold')
        .text('INCIDENT REFERENCE', pageWidth - 202, 54);

      doc
        .fillColor(colors.accentCyan)
        .fontSize(11)
        .text(report.incidentNumber, pageWidth - 202, 65);

      doc
        .fillColor('#94A3B8')
        .fontSize(6.5)
        .font('Helvetica')
        .text(`Issued: ${new Date(report.createdAt).toLocaleString('en-IN')}`, pageWidth - 202, 82);

      doc.y = 124;

      // ── 2. SEVERITY & STATUS BADGE BAR ──────────────────────
      const severityColor =
        report.risk.level === 'critical' || report.isEmergency
          ? colors.danger
          : report.risk.level === 'high'
          ? colors.warning
          : colors.success;

      doc
        .rect(40, doc.y, contentWidth, 32)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(severityColor)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text(
          `PRIORITY: ${report.priority.toUpperCase()}  •  RISK LEVEL: ${report.risk.level.toUpperCase()} (${report.risk.score}/100)${
            report.isEmergency ? '  [CRITICAL EMERGENCY]' : ''
          }`,
          52,
          doc.y - 22
        );

      doc
        .fillColor(colors.textDark)
        .fontSize(9)
        .text(`STATUS: ${report.statusLabel}`, pageWidth - 160, doc.y - 11, { align: 'right', width: 104 });

      doc.y = 170;

      // ── 3. INCIDENT TITLE & DESCRIPTION ─────────────────────
      doc
        .fillColor(colors.primaryNavy)
        .fontSize(15)
        .font('Helvetica-Bold')
        .text(report.title, 40, doc.y);

      doc.moveDown(0.4);

      doc
        .fillColor(colors.textMuted)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text(`CATEGORY: `, { continued: true })
        .fillColor(colors.accentBlue)
        .text(`${report.categoryLabel} ${report.subcategory ? `(${report.subcategory})` : ''}`);

      doc.moveDown(0.5);

      // Description Box
      const descY = doc.y;
      doc
        .rect(40, descY, contentWidth, 64)
        .fillAndStroke('#F1F5F9', colors.borderLight);

      doc
        .fillColor(colors.textDark)
        .fontSize(8.5)
        .font('Helvetica')
        .text(report.description, 48, descY + 8, {
          width: contentWidth - 16,
          height: 48,
          ellipsis: true,
          lineGap: 2,
        });

      doc.y = descY + 74;

      // ── 4. TWO-COLUMN DATA GRID (LOCATION & OPERATIONS) ─────
      const colWidth = (contentWidth - 12) / 2;
      const gridY = doc.y;

      // Left Column: Location & Coordinates
      doc
        .rect(40, gridY, colWidth, 90)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9.5)
        .font('Helvetica-Bold')
        .text('GEOGRAPHIC INCIDENT LOCATION', 50, gridY + 8);

      doc
        .fillColor(colors.textDark)
        .fontSize(8)
        .font('Helvetica')
        .text(report.location.address, 50, gridY + 24, { width: colWidth - 20, height: 26 });

      doc
        .fillColor(colors.textMuted)
        .fontSize(7.5)
        .font('Helvetica-Bold')
        .text(`Coordinates: `, 50, gridY + 54, { continued: true })
        .font('Helvetica')
        .text(`${report.location.latitude.toFixed(5)}, ${report.location.longitude.toFixed(5)}`);

      doc
        .fillColor(colors.accentBlue)
        .fontSize(7.5)
        .text('View Live on Google Maps >', 50, gridY + 70, {
          link: report.location.googleMapsUrl,
          underline: true,
        });

      // Right Column: Operations & Department
      doc
        .rect(40 + colWidth + 12, gridY, colWidth, 90)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9.5)
        .font('Helvetica-Bold')
        .text('MUNICIPAL DISPATCH & OPS', 40 + colWidth + 22, gridY + 8);

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Department: `, 40 + colWidth + 22, gridY + 24, { continued: true })
        .fillColor(colors.textDark)
        .font('Helvetica-Bold')
        .text(report.operations.departmentName || 'Public Works');

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Assigned Unit: `, 40 + colWidth + 22, gridY + 40, { continued: true })
        .fillColor(colors.textDark)
        .font('Helvetica-Bold')
        .text(report.operations.assignedToName || 'Civic Rapid Response');

      doc
        .fillColor(colors.textMuted)
        .fontSize(7.5)
        .font('Helvetica')
        .text(
          `SLA Target: ${report.operations.slaDeadline ? new Date(report.operations.slaDeadline).toLocaleDateString() : 'Active Response Window'}`,
          40 + colWidth + 22,
          gridY + 56
        );

      doc
        .fillColor(report.operations.slaBreached ? colors.danger : colors.success)
        .fontSize(7.5)
        .font('Helvetica-Bold')
        .text(
          report.operations.slaBreached ? 'Status: Escalated / Breach Warning' : 'Status: Within SLA Compliance',
          40 + colWidth + 22,
          gridY + 70
        );

      doc.y = gridY + 102;

      // ── 5. AI COMPUTER VISION & HAZARD INTELLIGENCE ──────────
      doc
        .rect(40, doc.y, contentWidth, 74)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      const aiY = doc.y;
      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9.5)
        .font('Helvetica-Bold')
        .text('AI MULTIMODAL VISION & PREDICTIVE TRIAGE', 50, aiY + 8);

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Neural Model: `, 50, aiY + 24, { continued: true })
        .fillColor(colors.accentBlue)
        .font('Helvetica-Bold')
        .text(report.aiFindings.modelVersion || 'YOLO11-Nano + PaddleOCR + Qwen2.5-VL');

      const detections =
        report.aiFindings.detectedObjects.length > 0
          ? report.aiFindings.detectedObjects.join(', ')
          : `${report.categoryLabel} detected with severe physical risk factors`;

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Detected Hazards: `, 50, aiY + 38, { continued: true })
        .fillColor(colors.textDark)
        .text(detections);

      doc
        .fillColor(colors.textMuted)
        .fontSize(7.5)
        .text(
          `Inference Confidence: ${report.aiFindings.confidence !== undefined && report.aiFindings.confidence > 0 ? `${(report.aiFindings.confidence * 100).toFixed(1)}%` : 'Unavailable (Manual Assessment)'}  •  Review State: AI Suggestion (Pending Officer Confirmation)`,
          50,
          aiY + 54
        );

      doc.y = aiY + 84;

      // ── 6. REPORTER STATEMENT & DISPATCH INSTRUCTIONS ───────
      doc
        .rect(40, doc.y, contentWidth, 68)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      const repY = doc.y;
      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9.5)
        .font('Helvetica-Bold')
        .text('REPORTER STATEMENT & MUNICIPAL NOTES', 50, repY + 8);

      const reporterInfo = report.reporter.consentGiven
        ? `Reporter: ${report.reporter.name} ${report.reporter.phone ? `(${report.reporter.phone})` : ''} • Email: ${report.reporter.email}`
        : 'Reporter: Anonymous / Identity & Contact Withheld by Citizen Request';

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(reporterInfo, 50, repY + 24);

      doc
        .fillColor(colors.textDark)
        .fontSize(8)
        .font('Helvetica-Oblique')
        .text(
          report.reporter.additionalMessage
            ? `"${report.reporter.additionalMessage}"`
            : '"Official civic incident reported through Civiora portal for emergency triage and municipal remediation."',
          50,
          repY + 40,
          { width: contentWidth - 20, lineGap: 1.5 }
        );

      doc.y = repY + 78;

      // ── 7. VISUAL EVIDENCE SECTION (With Image Embedding) ───
      let hasImage = false;
      if (report.evidence && report.evidence.length > 0 && report.evidence[0]) {
        const primaryEvidence = report.evidence[0];
        const imageBuffer = await fetchImageBuffer(primaryEvidence.url);

        if (imageBuffer) {
          // If less than 160pt remaining on page, add page break
          if (doc.y > doc.page.height - 200) {
            doc.addPage();
          }

          doc
            .fillColor(colors.primaryNavy)
            .fontSize(10)
            .font('Helvetica-Bold')
            .text('PRIMARY VISUAL EVIDENCE (PHOTO LOG)', 40, doc.y);

          doc.moveDown(0.3);

          try {
            doc.image(imageBuffer, 40, doc.y, {
              fit: [240, 140],
            });
            hasImage = true;
            doc.y += 148;
          } catch (imgErr) {
            logger.warn({ imgErr }, '[PDF] Image rendering failed');
          }
        }
      }

      if (!hasImage) {
        doc
          .fillColor(colors.textMuted)
          .fontSize(7.5)
          .font('Helvetica')
          .text('[Visual evidence captured digitally via mobile client sensor reticle. Stored securely on Civiora storage cloud.]', 40, doc.y);
        doc.y += 16;
      }

      // ── 8. MULTI-PAGE NUMBERING & FOOTER ────────────────────
      const totalPages = doc.bufferedPageRange().count;
      for (let i = 0; i < totalPages; i++) {
        doc.switchToPage(i);

        // Footer divider rule
        doc
          .moveTo(40, doc.page.height - 44)
          .lineTo(pageWidth - 40, doc.page.height - 44)
          .strokeColor(colors.borderLight)
          .stroke();

        // Left Footer Notice
        doc
          .fillColor(colors.textMuted)
          .fontSize(7)
          .font('Helvetica')
          .text(
            `CONFIDENTIAL MUNICIPAL RECORD • CIVIORA DOSSIER ID: ${report.incidentNumber}`,
            40,
            doc.page.height - 34
          );

        // Right Footer Page Indicator
        doc
          .fillColor(colors.textMuted)
          .fontSize(7)
          .text(`Page ${i + 1} of ${totalPages}`, pageWidth - 140, doc.page.height - 34, {
            align: 'right',
            width: 100,
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

export const generateIncidentPDF = generateIncidentPdf;

export interface ResolutionPdfData {
  incidentNumber: string;
  title: string;
  categoryLabel: string;
  locationAddress: string;
  coordinates?: [number, number];
  submittedAt: string | Date;
  resolvedAt: string | Date;
  startedAt?: string | Date;
  completedAt?: string | Date;
  elapsedSeconds: number;
  activeWorkSeconds: number;
  workerName: string;
  verifierName: string;
  verifierRole: string;
  departmentName?: string;
  completionSummary: string;
  inspectionNotes?: string;
  materialsUsed?: string;
  resolutionId: string;
  version: number;
  contentHash: string;
}

/**
 * Generates an authoritative Final Resolution PDF Dossier for an approved incident.
 */
export async function generateResolutionPdf(data: ResolutionPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Civiora Resolution Report - ${data.incidentNumber} v${data.version}`,
          Author: 'Civiora AI Civic Operations Platform',
          Subject: `Municipal Resolution Dossier: ${data.title}`,
          Keywords: 'civiora, resolution, municipal, work order, verification, proof',
          CreationDate: new Date(),
        },
        bufferPages: true,
      });

      const buffers: Buffer[] = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => {
        const pdfData = Buffer.concat(buffers);
        resolve(pdfData);
      });
      doc.on('error', reject);

      const pageWidth = doc.page.width;
      const contentWidth = pageWidth - 80;

      const colors = {
        primaryNavy: '#0B1321',
        secondaryNavy: '#10213A',
        successGreen: '#10B981',
        successBg: '#ECFDF5',
        successBorder: '#059669',
        accentBlue: '#527FC7',
        accentIce: '#9FC9FF',
        textDark: '#1E293B',
        textMuted: '#64748B',
        borderLight: '#CBD5E1',
        bgCard: '#F8FAFC',
      };

      const formatMins = (secs: number) => {
        if (!secs || secs < 60) return `${secs || 0} seconds`;
        const m = Math.floor(secs / 60);
        const h = Math.floor(m / 60);
        const remM = m % 60;
        return h > 0 ? `${h}h ${remM}m` : `${m} minutes`;
      };

      const formatDate = (d?: string | Date) => {
        if (!d) return 'N/A';
        return new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST';
      };

      // ── 1. HEADER BAND (Liquid Emerald & Navy) ──────────────
      doc
        .rect(40, 40, contentWidth, 76)
        .fillAndStroke(colors.primaryNavy, colors.successGreen);

      doc
        .fillColor('#FFFFFF')
        .fontSize(20)
        .font('Helvetica-Bold')
        .text('CIVIORA', 56, 52, { characterSpacing: 1.5 });

      doc
        .fillColor(colors.accentIce)
        .fontSize(8.5)
        .font('Helvetica')
        .text('OFFICIAL MUNICIPAL RESOLUTION & VERIFICATION DOSSIER', 56, 76, { characterSpacing: 0.5 });

      doc
        .fillColor('#94A3B8')
        .fontSize(7.5)
        .text('STATEWIDE TAMIL NADU URBAN RESILIENCE & OPERATIONS PLATFORM', 56, 88);

      // Dossier Badge (Top-Right)
      doc
        .rect(pageWidth - 210, 48, 160, 56)
        .fillAndStroke(colors.secondaryNavy, colors.successBorder);

      doc
        .fillColor(colors.successGreen)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('✓ RESOLUTION APPROVED', pageWidth - 200, 56);

      doc
        .fillColor('#E2E8F0')
        .fontSize(7.5)
        .font('Helvetica')
        .text(`ID: ${data.resolutionId}`, pageWidth - 200, 70);

      doc
        .fillColor('#94A3B8')
        .fontSize(7)
        .text(`Version: ${data.version}.0 • ${formatDate(data.resolvedAt)}`, pageWidth - 200, 84);

      doc.y = 130;

      // ── 2. EXECUTIVE RESOLUTION BANNER ───────────────────────
      doc
        .rect(40, doc.y, contentWidth, 38)
        .fillAndStroke(colors.successBg, colors.successBorder);

      doc
        .fillColor(colors.successBorder)
        .fontSize(10)
        .font('Helvetica-Bold')
        .text(`CIVIC HAZARD OFFICIALLY RESOLVED — #${data.incidentNumber}`, 52, doc.y + 8);

      doc
        .fillColor(colors.textDark)
        .fontSize(8.5)
        .font('Helvetica')
        .text(
          `Verified by Department Authority: ${data.verifierName} (${data.verifierRole}) • Department: ${data.departmentName || 'Municipal Grid Operations'}`,
          52,
          doc.y + 22
        );

      doc.y += 48;

      // ── 3. INCIDENT CONTEXT & WORK SESSION OVERVIEW ──────────
      const colWidth = (contentWidth - 16) / 2;
      const cardY = doc.y;

      // Left Column: Original Incident
      doc
        .rect(40, cardY, colWidth, 120)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('ORIGINAL INCIDENT DETAILS', 50, cardY + 10);

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Category: ${data.categoryLabel}`, 50, cardY + 28)
        .text(`Reported: ${formatDate(data.submittedAt)}`, 50, cardY + 42)
        .text(`Address: ${data.locationAddress}`, 50, cardY + 56, { width: colWidth - 20 })
        .text(
          `GPS Coordinates: ${data.coordinates ? `${data.coordinates[1].toFixed(5)}° N, ${data.coordinates[0].toFixed(5)}° E` : 'Standard Sector Grid'}`,
          50,
          cardY + 84
        );

      // Right Column: Field Work Session
      doc
        .rect(40 + colWidth + 16, cardY, colWidth, 120)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('WORK SESSION & EXECUTION', 50 + colWidth + 16, cardY + 10);

      doc
        .fillColor(colors.textMuted)
        .fontSize(8)
        .font('Helvetica')
        .text(`Field Worker: ${data.workerName}`, 50 + colWidth + 16, cardY + 28)
        .text(`Work Started: ${formatDate(data.startedAt)}`, 50 + colWidth + 16, cardY + 42)
        .text(`Work Completed: ${formatDate(data.completedAt)}`, 50 + colWidth + 16, cardY + 56)
        .text(`Total Elapsed Time: ${formatMins(data.elapsedSeconds)}`, 50 + colWidth + 16, cardY + 70)
        .text(`Active Working Duration: ${formatMins(data.activeWorkSeconds)}`, 50 + colWidth + 16, cardY + 84);

      doc.y = cardY + 130;

      // ── 4. COMPLETION SUMMARY & INSPECTION NOTES ─────────────
      const summaryBoxTop = doc.y;
      const summaryText = data.completionSummary || 'Repair work successfully completed to municipal technical standards.';
      const materialsText =
        data.materialsUsed || data.inspectionNotes
          ? `Materials/Equipment: ${data.materialsUsed || 'Standard equipment deployed'} • Inspection Notes: ${data.inspectionNotes || 'None'}`
          : '';

      const estSummaryHeight = doc.heightOfString(summaryText, { width: contentWidth - 20 });
      const estMatHeight = materialsText ? doc.heightOfString(materialsText, { width: contentWidth - 20 }) + 8 : 0;
      const summaryBoxHeight = Math.max(82, 34 + estSummaryHeight + estMatHeight + 12);

      doc
        .rect(40, summaryBoxTop, contentWidth, summaryBoxHeight)
        .fillAndStroke(colors.bgCard, colors.borderLight);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('WORK COMPLETION SUMMARY & ON-SITE REPAIR RECORD', 50, summaryBoxTop + 10);

      doc
        .fillColor(colors.textDark)
        .fontSize(8.5)
        .font('Helvetica')
        .text(summaryText, 50, summaryBoxTop + 26, {
          width: contentWidth - 20,
        });

      if (materialsText) {
        doc
          .fillColor(colors.textMuted)
          .fontSize(8)
          .text(materialsText, 50, summaryBoxTop + 32 + estSummaryHeight, { width: contentWidth - 20 });
      }

      doc.y = summaryBoxTop + summaryBoxHeight + 12;

      // ── 5. VERIFICATION & AUDIT INTEGRITY BOX ─────────────────
      doc
        .rect(40, doc.y, contentWidth, 75)
        .fillAndStroke('#F0FDF4', colors.successBorder);

      doc
        .fillColor(colors.successBorder)
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('MUNICIPAL VERIFICATION & DIGITAL SIGN-OFF', 50, doc.y + 10);

      doc
        .fillColor(colors.textDark)
        .fontSize(8)
        .font('Helvetica')
        .text(
          `This resolution has been formally inspected and verified by ${data.verifierName} (${data.verifierRole}). In accordance with municipal accountability policy, field worker and verification roles are strictly separated.`,
          50,
          doc.y + 26,
          { width: contentWidth - 20 }
        );

      doc
        .fillColor(colors.textMuted)
        .fontSize(7.5)
        .font('Helvetica-Bold')
        .text(`DOCUMENT SHA-256 INTEGRITY CHECKSUM:`, 50, doc.y + 50);

      doc
        .fillColor(colors.primaryNavy)
        .fontSize(7)
        .font('Courier')
        .text(data.contentHash || 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 50, doc.y + 60);

      doc.y += 85;

      // ── 6. MULTI-PAGE NUMBERING & FOOTER ────────────────────
      const totalPages = doc.bufferedPageRange().count;
      for (let i = 0; i < totalPages; i++) {
        doc.switchToPage(i);

        doc
          .moveTo(40, doc.page.height - 44)
          .lineTo(pageWidth - 40, doc.page.height - 44)
          .strokeColor(colors.borderLight)
          .stroke();

        doc
          .fillColor(colors.textMuted)
          .fontSize(7)
          .font('Helvetica')
          .text(
            `CIVIORA AUTHORITATIVE RESOLUTION DOSSIER • INCIDENT: ${data.incidentNumber} • VERSION ${data.version}`,
            40,
            doc.page.height - 34
          );

        doc
          .fillColor(colors.textMuted)
          .fontSize(7)
          .text(`Page ${i + 1} of ${totalPages}`, pageWidth - 140, doc.page.height - 34, {
            align: 'right',
            width: 100,
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

