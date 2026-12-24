// ============================================================
// Civiora AI Controller
// Endpoints for Image Detection, Prediction Metadata, Feedback Queue & Similarity
// ============================================================

import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { aiService } from './ai.service.js';
import { AIPredictionMetadata } from './aiPredictionMetadata.model.js';
import { logger } from '../../utils/logger.js';

const feedbackBodySchema = z.object({
  predictionId: z.string().optional(),
  reportId: z.string().optional(),
  confirmedCategory: z.string().min(1).max(100),
  source: z.enum(['citizen', 'moderator', 'officer', 'admin']).optional(),
  notes: z.string().max(1000).optional(),
});

const reviewQueueBodySchema = z.object({
  decision: z.enum(['approved_for_training', 'rejected']),
  datasetSplitLock: z.enum(['train_candidate', 'excluded_from_eval']).optional(),
  reviewNotes: z.string().max(1000).optional(),
});

export class AIController {
  async getModelsStatus(_req: Request, res: Response): Promise<void> {
    try {
      const data = await aiService.getModelsMetadata();
      res.status(200).json({ success: true, data });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`Error fetching AI models status: ${msg}`);
      res.status(500).json({
        success: false,
        error: { code: 'AI_METADATA_ERROR', message: msg },
      });
    }
  }

  /**
   * POST /api/v1/ai/analyze-image & POST /api/v1/ai/predict
   * Validates upload, stores image securely, calls FastAPI /predict, persists immutable
   * AIPredictionMetadata, and returns non-blocking fallback if AI is unavailable.
   */
  async analyzeImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          error: { code: 'MISSING_FILE', message: 'No image file was uploaded for analysis.' },
        });
        return;
      }

      const { incidentId, organizationId } = req.body || {};
      const resolvedOrgId = req.user?.org || organizationId;
      const resolvedUserId = req.user?.sub;
      const includeSeg = req.body?.include_segmentation === 'true' || req.query?.include_segmentation === 'true';

      const analysis = await aiService.predictAndPersistImage({
        buffer: req.file.buffer,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        organizationId: resolvedOrgId,
        submittedBy: resolvedUserId,
        reportId: incidentId,
        includeSegmentation: includeSeg,
      });

      res.status(200).json({
        success: true,
        aiAvailable: analysis.aiAvailable ?? false,
        fallback: analysis.fallback ?? false,
        data: analysis.data,
      });
    } catch (err) {
      next(err);
    }
  }

  async submitFeedback(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = feedbackBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: parsed.error.message },
        });
        return;
      }

      const roleSource =
        req.user?.role === 'tenant_admin' || req.user?.role === 'system_admin'
          ? 'admin'
          : req.user?.role === 'officer' || req.user?.role === 'manager'
          ? 'officer'
          : 'citizen';

      const result = await aiService.submitCategoryFeedback({
        predictionId: parsed.data.predictionId,
        reportId: parsed.data.reportId,
        organizationId: req.user?.org,
        actorId: req.user?.sub,
        confirmedCategory: parsed.data.confirmedCategory,
        source: parsed.data.source || roleSource,
        notes: parsed.data.notes,
      });

      res.status(200).json({
        success: true,
        data: {
          predictionMetadata: result.predictionMetadata,
          feedbackSampleId: result.feedbackSample?.id || null,
          wasCorrected: result.wasCorrected,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async getPredictionForReport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reportId = req.params.reportId as string;
      if (!Types.ObjectId.isValid(reportId)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid reportId' } });
        return;
      }
      const query: Record<string, unknown> = { reportId: new Types.ObjectId(reportId) };
      if (req.user?.org && Types.ObjectId.isValid(req.user.org)) {
        query.organizationId = new Types.ObjectId(req.user.org);
      }
      const doc = await AIPredictionMetadata.findOne(query).sort({ createdAt: -1 });
      if (!doc) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Prediction metadata not found' } });
        return;
      }
      res.status(200).json({ success: true, data: doc });
    } catch (err) {
      next(err);
    }
  }

  async listFeedbackQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = req.query.status as 'pending_review' | 'approved_for_training' | 'rejected' | undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const samples = await aiService.listFeedbackQueue(req.user!.org, status, limit);
      res.status(200).json({ success: true, data: samples });
    } catch (err) {
      next(err);
    }
  }

  async reviewFeedbackSample(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = reviewQueueBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: parsed.error.message },
        });
        return;
      }
      const updated = await aiService.reviewFeedbackSample({
        sampleId: req.params.id as string,
        organizationId: req.user!.org,
        reviewerId: req.user!.sub,
        decision: parsed.data.decision,
        datasetSplitLock: parsed.data.datasetSplitLock,
        reviewNotes: parsed.data.reviewNotes,
      });
      res.status(200).json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async findSimilarIncidents(req: Request, res: Response): Promise<void> {
    try {
      const {
        query_category,
        query_coordinates,
        query_embedding,
        candidates,
        geo_radius_meters,
        similarity_threshold,
      } = req.body;

      if (!query_category || !query_coordinates) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_PAYLOAD',
            message: 'query_category and query_coordinates are required.',
          },
        });
        return;
      }

      const result = await aiService.findSimilarIncidents({
        query_category,
        query_coordinates,
        query_embedding,
        candidates: candidates || [],
        geo_radius_meters: geo_radius_meters || 300.0,
        similarity_threshold: similarity_threshold || 0.65,
      });

      res.status(200).json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`AI findSimilarIncidents error: ${msg}`);
      res.status(500).json({
        success: false,
        error: { code: 'DUPLICATE_SEARCH_ERROR', message: msg },
      });
    }
  }

  async createDetectionJob(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          error: { code: 'MISSING_FILE', message: 'Image file is required to create a detection job.' },
        });
        return;
      }
      const { reportId, incidentId, organizationId } = req.body || {};
      const includeSeg = req.body?.include_segmentation === 'true' || req.query?.include_segmentation === 'true';
      const result = await aiService.createDetectionJob({
        buffer: req.file.buffer,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        organizationId: req.user?.org || organizationId,
        submittedBy: req.user?.sub,
        reportId: reportId || incidentId,
        includeSegmentation: includeSeg,
      });

      res.status(201).json({
        success: true,
        aiAvailable: result.analysis.aiAvailable ?? false,
        data: {
          jobId: result.job?.id || result.analysis.data?.predictionId || null,
          job: result.job,
          analysis: result.analysis.data,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async getAnalysisJob(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const job = await aiService.getAnalysisJob({
        jobId: String(req.params.jobId || ''),
        organizationId: req.user?.org,
        role: req.user?.role,
      });
      res.status(200).json({ success: true, data: job });
    } catch (err) {
      next(err);
    }
  }

  async createVerificationJob(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = req.files as { beforeFile?: Express.Multer.File[]; afterFile?: Express.Multer.File[] } | undefined;
      const beforeBuffer = files?.beforeFile?.[0]?.buffer;
      const afterBuffer = files?.afterFile?.[0]?.buffer || req.file?.buffer;
      const { reportId, incidentId, assignmentId, expectedCategory } = req.body || {};

      const result = await aiService.verifyResolutionEvidence({
        organizationId: req.user?.org,
        requestedBy: req.user?.sub,
        reportId: reportId || incidentId,
        assignmentId,
        expectedCategory,
        beforeBuffer,
        afterBuffer,
      });

      res.status(201).json({
        success: true,
        data: {
          jobId: result.job?.id || null,
          job: result.job,
          verification: result.verification,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async confirmReportDetection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reportId = String(req.params.id || req.params.reportId || '');
      const { predictionId, confirmedCategory, notes } = req.body || {};
      const resolvedCategory = confirmedCategory || req.body?.category;
      if (!resolvedCategory) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'confirmedCategory is required' },
        });
        return;
      }

      const roleSource =
        req.user?.role === 'tenant_admin' || req.user?.role === 'system_admin'
          ? 'admin'
          : req.user?.role === 'officer' || req.user?.role === 'manager'
          ? 'officer'
          : req.user?.role === 'moderator'
          ? 'moderator'
          : 'citizen';

      const result = await aiService.submitCategoryFeedback({
        predictionId,
        reportId,
        organizationId: req.user?.org,
        actorId: req.user?.sub,
        confirmedCategory: resolvedCategory,
        source: roleSource,
        notes,
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const aiController = new AIController();
