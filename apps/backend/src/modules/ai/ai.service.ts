// ============================================================
// Civiora AI Backend Service
// Connects Express Backend to Python FastAPI Inference Service
// Validates Responses Server-Side & Persists Immutable Metadata in MongoDB Atlas
// ============================================================

import mongoose, { Types } from 'mongoose';
import fs from 'fs/promises';
import { z } from 'zod';
import { mapAiCategoryToCanonical, normalizeToCanonicalIssueClass } from '@civicpulse/shared';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { AIInference, type IAIInference } from './aiInference.model.js';
import { AIAnalysisJob, type IAIAnalysisJob } from './aiAnalysisJob.model.js';
import {
  AIPredictionMetadata,
  type IAIPredictionMetadata,
  type PredictionConfidenceTier,
  type PredictionReviewStatus,
} from './aiPredictionMetadata.model.js';
import {
  AIFeedbackSample,
  type FeedbackSource,
  type IAIFeedbackSample,
  type TrainingApprovalStatus,
} from './aiFeedbackSample.model.js';
import { Incident } from '../incidents/incident.model.js';
import { Evidence } from '../incidents/evidence.model.js';
import { storeEvidenceImageSecurely, resolvePrivateEvidenceFile } from './imageStorage.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const fastApiPredictionItemSchema = z.object({
  class_id: z.number().int().min(0),
  class_name: z.string().min(1),
  backend_category: z.string().optional(),
  confidence: z.number().min(0).max(1),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  bbox_normalized: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
});

export const fastApiSegMaskSchema = z.object({
  class_id: z.number().int().min(0),
  class_name: z.string().min(1),
  confidence: z.number().min(0).max(1),
  polygon: z.array(z.array(z.number())).default([]),
  coverage_pct: z.number().min(0).max(100).default(0),
});

export const fastApiPredictResponseSchema = z.object({
  success: z.boolean(),
  model_version: z.string().min(1),
  predictions: z.array(fastApiPredictionItemSchema).default([]),
  suggested_category: z.string().default('unknown'),
  backend_category: z.string().optional(),
  confidence: z.number().min(0).max(1).default(0),
  confidence_tier: z.enum(['high', 'medium', 'low']).default('low'),
  review_required: z.boolean().default(true),
  review_action: z
    .enum(['confirm_suggestion', 'request_confirmation', 'manual_review_required'])
    .optional(),
  inference_time_ms: z.number().min(0).default(0),
  image_dimensions: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .optional(),
  image_sha256: z.string().optional(),
  segmentation_masks: z.array(fastApiSegMaskSchema).default([]),
});

export type FastApiPredictResponse = z.infer<typeof fastApiPredictResponseSchema>;

export interface UnifiedAIAnalysisResult {
  success: boolean;
  aiAvailable?: boolean;
  fallback?: boolean;
  data?: {
    predictionId?: string | null;
    saved_prediction_id?: string | null;
    saved_inference_id?: string | null;
    model_version?: string;
    primary_category: string;
    suggested_category: string;
    overall_confidence: number | null;
    confidence_tier?: PredictionConfidenceTier;
    review_status?: PredictionReviewStatus;
    recommended_severity: string;
    severity_score?: number;
    uncertain: boolean;
    human_review_required: boolean;
    review_reasons: string[];
    predictions?: Array<{
      class_id: number;
      class_name: string;
      backend_category: string;
      confidence: number;
      bbox: [number, number, number, number];
      bbox_normalized: [number, number, number, number];
    }>;
    segmentation_masks?: Array<{
      class_id: number;
      class_name: string;
      confidence: number;
      polygon: number[][];
      coverage_pct: number;
    }>;
    inference_time_ms?: number;
    source_image_ref?: {
      storageKey: string;
      sha256: string;
      mimeType: string;
      fileSize: number;
    };
    stages: {
      detector_yolo11: {
        model_version: string;
        dominant_category: string;
        confidence: number;
        detected_count: number;
        detections: Array<{
          raw_label: string;
          canonical_category: string;
          confidence: number;
          box: {
            x_min: number;
            y_min: number;
            x_max: number;
            y_max: number;
            width: number;
            height: number;
          };
        }>;
        latency_ms: number;
      };
      segmentation_damage?: {
        model_version: string;
        segments_count: number;
        total_damage_coverage_pct: number;
        severity_assessment: string;
        segments: Array<{
          segment_id: number;
          label: string;
          confidence: number;
          polygon_points: number[][];
          estimated_coverage_percentage: number;
        }>;
        latency_ms: number;
      };
      ocr_text?: Record<string, unknown>;
      qwen2_5_vl?: Record<string, unknown>;
      clip_embeddings?: Record<string, unknown>;
    };
    total_pipeline_latency_ms?: number;
  };
  error?: string;
}

export class AIService {
  private baseUrl: string;

  constructor() {
    this.baseUrl = env.AI_SERVICE_URL.replace(/\/+$/, '');
  }

  private getInternalHeaders(): Record<string, string> {
    return {
      'X-AI-Service-Key': env.AI_SERVICE_KEY,
    };
  }

  private isDbConnected(): boolean {
    return mongoose.connection.readyState === 1;
  }

  /**
   * Fetch readiness and metadata from Python AI Service (/model/info + legacy /api/v1/ai/models fallback).
   */
  async getModelsMetadata(): Promise<Record<string, unknown>> {
    try {
      const response = await fetch(`${this.baseUrl}/model/info`, {
        method: 'GET',
        headers: { Accept: 'application/json', ...this.getInternalHeaders() },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        throw new Error(`AI Service returned HTTP ${response.status}`);
      }

      return (await response.json()) as Record<string, unknown>;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`AI Service metadata request failed: ${msg}. Returning offline summary.`);
      return {
        online: false,
        model_trained: false,
        runtime_available: false,
        error: msg,
      };
    }
  }

  /**
   * Validate, store securely, call FastAPI /predict, validate AI response with Zod,
   * and persist immutable AIPredictionMetadata in MongoDB Atlas.
   * Never throws on AI service outage: returns non-blocking ai_review_pending fallback.
   */
  async predictAndPersistImage(params: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    organizationId?: string;
    submittedBy?: string;
    reportId?: string;
    includeSegmentation?: boolean;
  }): Promise<UnifiedAIAnalysisResult> {
    const stored = await storeEvidenceImageSecurely(params.buffer, params.mimeType);

    let parsedPrediction: FastApiPredictResponse | null = null;
    let aiFailureReason: string | null = null;

    try {
      const formData = new FormData();
      const blob = new Blob([params.buffer], { type: stored.mimeType });
      formData.append('file', blob, params.filename || 'citizen_upload.jpg');

      const query = params.includeSegmentation ? '?include_segmentation=true' : '';
      const response = await fetch(`${this.baseUrl}/predict${query}`, {
        method: 'POST',
        headers: this.getInternalHeaders(),
        body: formData,
        signal: AbortSignal.timeout(20000),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`FastAPI /predict returned HTTP ${response.status}: ${errText.slice(0, 300)}`);
      }

      const rawJson = await response.json();
      const validated = fastApiPredictResponseSchema.safeParse(rawJson);
      if (!validated.success) {
        throw new Error(`Invalid FastAPI prediction schema: ${validated.error.message}`);
      }
      parsedPrediction = validated.data;
    } catch (err: unknown) {
      aiFailureReason = err instanceof Error ? err.message : String(err);
      logger.warn({ err: aiFailureReason }, 'AI prediction service unavailable; engaging non-blocking ai_review_pending fallback');
    }

    if (parsedPrediction) {
      const canonicalBackendCategory = mapAiCategoryToCanonical(
        parsedPrediction.backend_category || parsedPrediction.suggested_category
      );
      const confidence = parsedPrediction.confidence;
      const tier: PredictionConfidenceTier = parsedPrediction.confidence_tier;
      const reviewStatus: PredictionReviewStatus =
        tier === 'high' ? 'pending' : tier === 'medium' ? 'pending' : 'manual_review_required';

      const normalizedBoxes = parsedPrediction.predictions.map((p) => {
        const dims = parsedPrediction?.image_dimensions;
        const norm =
          p.bbox_normalized ??
          (dims && dims.width > 0 && dims.height > 0
            ? ([
                Number((p.bbox[0] / dims.width).toFixed(4)),
                Number((p.bbox[1] / dims.height).toFixed(4)),
                Number((p.bbox[2] / dims.width).toFixed(4)),
                Number((p.bbox[3] / dims.height).toFixed(4)),
              ] as [number, number, number, number])
            : ([0, 0, 1, 1] as [number, number, number, number]));
        return {
          classId: p.class_id,
          className: p.class_name,
          backendCategory: mapAiCategoryToCanonical(p.backend_category || p.class_name),
          confidence: p.confidence,
          bbox: p.bbox,
          bboxNormalized: norm,
        };
      });

      let savedMeta: IAIPredictionMetadata | null = null;
      if (this.isDbConnected()) {
        savedMeta = await AIPredictionMetadata.create({
          reportId:
            params.reportId && Types.ObjectId.isValid(params.reportId)
              ? new Types.ObjectId(params.reportId)
              : undefined,
          organizationId:
            params.organizationId && Types.ObjectId.isValid(params.organizationId)
              ? new Types.ObjectId(params.organizationId)
              : undefined,
          submittedBy:
            params.submittedBy && Types.ObjectId.isValid(params.submittedBy)
              ? new Types.ObjectId(params.submittedBy)
              : undefined,
          modelVersion: parsedPrediction.model_version,
          predictions: normalizedBoxes,
          segmentationMasks: parsedPrediction.segmentation_masks.map((m) => ({
            classId: m.class_id,
            className: m.class_name,
            confidence: m.confidence,
            polygon: m.polygon,
            coveragePct: m.coverage_pct,
          })),
          suggestedCategory: parsedPrediction.suggested_category,
          suggestedBackendCategory: canonicalBackendCategory,
          confidence,
          confidenceTier: tier,
          reviewStatus,
          userConfirmedCategory: null,
          sourceImageRef: {
            storageKey: stored.storageKey,
            provider: stored.provider,
            sha256: stored.sha256,
            mimeType: stored.mimeType,
            fileSize: stored.fileSize,
            dimensions: parsedPrediction.image_dimensions,
          },
          inferenceTimeMs: parsedPrediction.inference_time_ms,
          reviewHistory: [
            {
              action: 'predicted',
              previousCategory: null,
              newCategory: canonicalBackendCategory,
              source: 'system',
              notes: `Confidence tier: ${tier} (${confidence.toFixed(2)})`,
              timestamp: new Date(),
            },
          ],
        });
      }

      const detectionsLegacy = normalizedBoxes.map((b) => ({
        raw_label: b.className,
        canonical_category: b.backendCategory,
        confidence: b.confidence,
        box: {
          x_min: b.bboxNormalized[0],
          y_min: b.bboxNormalized[1],
          x_max: b.bboxNormalized[2],
          y_max: b.bboxNormalized[3],
          width: Math.max(0, Number((b.bboxNormalized[2] - b.bboxNormalized[0]).toFixed(4))),
          height: Math.max(0, Number((b.bboxNormalized[3] - b.bboxNormalized[1]).toFixed(4))),
        },
      }));

      const totalSegPct = parsedPrediction.segmentation_masks.reduce((acc, m) => acc + m.coverage_pct, 0);
      const isUncertain = tier === 'low' || canonicalBackendCategory === 'other';
      const severity =
        canonicalBackendCategory === 'exposed_electrical_hazard' || canonicalBackendCategory === 'transformer_hazard'
          ? 'critical'
          : tier === 'high'
          ? 'high'
          : tier === 'medium'
          ? 'medium'
          : 'low';

      const predictionId = savedMeta ? savedMeta.id : null;
      return {
        success: true,
        aiAvailable: true,
        fallback: false,
        data: {
          predictionId,
          saved_prediction_id: predictionId,
          saved_inference_id: predictionId,
          model_version: parsedPrediction.model_version,
          primary_category: canonicalBackendCategory,
          suggested_category: parsedPrediction.suggested_category,
          overall_confidence: confidence,
          confidence_tier: tier,
          review_status: reviewStatus,
          recommended_severity: severity,
          severity_score: Math.round(confidence * 100),
          uncertain: isUncertain,
          human_review_required: parsedPrediction.review_required,
          review_reasons: parsedPrediction.review_required
            ? [
                tier === 'medium'
                  ? 'Medium-confidence AI detection; please confirm or correct the category.'
                  : 'Low-confidence or unclassified detection; manual review required.',
              ]
            : ['High-confidence AI detection ready for citizen confirmation.'],
          predictions: normalizedBoxes.map((b) => ({
            class_id: b.classId,
            class_name: b.className,
            backend_category: b.backendCategory,
            confidence: b.confidence,
            bbox: b.bbox,
            bbox_normalized: b.bboxNormalized,
          })),
          segmentation_masks: parsedPrediction.segmentation_masks,
          inference_time_ms: parsedPrediction.inference_time_ms,
          source_image_ref: {
            storageKey: stored.storageKey,
            sha256: stored.sha256,
            mimeType: stored.mimeType,
            fileSize: stored.fileSize,
          },
          stages: {
            detector_yolo11: {
              model_version: parsedPrediction.model_version,
              dominant_category: canonicalBackendCategory,
              confidence,
              detected_count: detectionsLegacy.length,
              detections: detectionsLegacy,
              latency_ms: parsedPrediction.inference_time_ms,
            },
            segmentation_damage: {
              model_version: `${parsedPrediction.model_version}-seg`,
              segments_count: parsedPrediction.segmentation_masks.length,
              total_damage_coverage_pct: Math.min(100, Number(totalSegPct.toFixed(2))),
              severity_assessment: totalSegPct >= 25 ? 'critical' : totalSegPct >= 10 ? 'high' : totalSegPct > 0 ? 'medium' : 'none',
              segments: parsedPrediction.segmentation_masks.map((m, idx) => ({
                segment_id: idx + 1,
                label: m.class_name,
                confidence: m.confidence,
                polygon_points: m.polygon,
                estimated_coverage_percentage: m.coverage_pct,
              })),
              latency_ms: parsedPrediction.inference_time_ms,
            },
          },
          total_pipeline_latency_ms: parsedPrediction.inference_time_ms,
        },
      };
    }

    // Non-blocking AI fallback state: report still allowed with ai_review_pending
    let fallbackMeta: IAIPredictionMetadata | null = null;
    if (this.isDbConnected()) {
      fallbackMeta = await AIPredictionMetadata.create({
        reportId:
          params.reportId && Types.ObjectId.isValid(params.reportId)
            ? new Types.ObjectId(params.reportId)
            : undefined,
        organizationId:
          params.organizationId && Types.ObjectId.isValid(params.organizationId)
            ? new Types.ObjectId(params.organizationId)
            : undefined,
        submittedBy:
          params.submittedBy && Types.ObjectId.isValid(params.submittedBy)
            ? new Types.ObjectId(params.submittedBy)
            : undefined,
        modelVersion: 'ai-unavailable',
        predictions: [],
        segmentationMasks: [],
        suggestedCategory: 'unknown',
        suggestedBackendCategory: 'other',
        confidence: 0,
        confidenceTier: 'unavailable',
        reviewStatus: 'ai_review_pending',
        userConfirmedCategory: null,
        sourceImageRef: {
          storageKey: stored.storageKey,
          provider: stored.provider,
          sha256: stored.sha256,
          mimeType: stored.mimeType,
          fileSize: stored.fileSize,
        },
        inferenceTimeMs: 0,
        errorMessage: aiFailureReason,
        reviewHistory: [
          {
            action: 'ai_fallback',
            previousCategory: null,
            newCategory: 'other',
            source: 'system',
            notes: aiFailureReason || 'AI service unavailable',
            timestamp: new Date(),
          },
        ],
      });
    }

    const fallbackId = fallbackMeta ? fallbackMeta.id : null;
    return {
      success: true,
      aiAvailable: false,
      fallback: true,
      error: aiFailureReason || 'AI service unavailable',
      data: {
        predictionId: fallbackId,
        saved_prediction_id: fallbackId,
        saved_inference_id: fallbackId,
        model_version: 'ai-review-pending',
        primary_category: 'other',
        suggested_category: 'unknown',
        overall_confidence: null,
        confidence_tier: 'unavailable',
        review_status: 'ai_review_pending',
        recommended_severity: 'medium',
        uncertain: true,
        human_review_required: true,
        review_reasons: [
          'AI detection service unavailable or model not yet trained; please select the issue category manually.',
        ],
        predictions: [],
        segmentation_masks: [],
        inference_time_ms: 0,
        source_image_ref: {
          storageKey: stored.storageKey,
          sha256: stored.sha256,
          mimeType: stored.mimeType,
          fileSize: stored.fileSize,
        },
        stages: {
          detector_yolo11: {
            model_version: 'ai-review-pending',
            dominant_category: 'other',
            confidence: 0,
            detected_count: 0,
            detections: [],
            latency_ms: 0,
          },
        },
        total_pipeline_latency_ms: 0,
      },
    };
  }

  /**
   * Backward-compatible wrapper used by existing routes.
   */
  async analyzeImageBuffer(
    buffer: Buffer,
    filename: string,
    mimeType: string = 'image/jpeg'
  ): Promise<UnifiedAIAnalysisResult> {
    return this.predictAndPersistImage({ buffer, filename, mimeType });
  }

  /**
   * Record citizen/moderator/official category confirmation or correction without overwriting original AI predictions.
   */
  async submitCategoryFeedback(params: {
    predictionId?: string;
    reportId?: string;
    organizationId?: string;
    actorId?: string;
    confirmedCategory: string;
    source: FeedbackSource;
    notes?: string;
  }): Promise<{
    predictionMetadata: IAIPredictionMetadata | null;
    feedbackSample: IAIFeedbackSample | null;
    wasCorrected: boolean;
  }> {
    const canonicalConfirmed = mapAiCategoryToCanonical(params.confirmedCategory);

    let meta: IAIPredictionMetadata | null = null;
    if (params.predictionId && Types.ObjectId.isValid(params.predictionId)) {
      meta = await AIPredictionMetadata.findById(params.predictionId);
    } else if (params.reportId && Types.ObjectId.isValid(params.reportId)) {
      meta = await AIPredictionMetadata.findOne({ reportId: new Types.ObjectId(params.reportId) }).sort({
        createdAt: -1,
      });
    }

    if (!meta) {
      throw new NotFoundError('AI prediction metadata record');
    }

    if (
      params.organizationId &&
      meta.organizationId &&
      meta.organizationId.toString() !== params.organizationId
    ) {
      throw new NotFoundError('AI prediction metadata record');
    }

    const wasCorrected =
      meta.suggestedBackendCategory !== canonicalConfirmed ||
      meta.confidenceTier === 'low' ||
      meta.confidenceTier === 'unavailable';

    const nextStatus: PredictionReviewStatus =
      meta.confidenceTier === 'unavailable'
        ? 'ai_review_pending'
        : canonicalConfirmed === meta.suggestedBackendCategory
        ? 'confirmed'
        : 'corrected';

    // Update ONLY user confirmation & reviewHistory; NEVER overwrite original predictions/suggestedCategory/confidence
    meta.userConfirmedCategory = canonicalConfirmed;
    meta.reviewStatus = nextStatus;
    meta.reviewHistory.push({
      action: canonicalConfirmed === meta.suggestedBackendCategory ? 'confirmed' : 'corrected',
      previousCategory: meta.suggestedBackendCategory,
      newCategory: canonicalConfirmed,
      source: params.source,
      actorId: params.actorId && Types.ObjectId.isValid(params.actorId) ? new Types.ObjectId(params.actorId) : undefined,
      notes: params.notes,
      timestamp: new Date(),
    });
    await meta.save();

    let feedbackSample: IAIFeedbackSample | null = null;
    if (canonicalConfirmed !== meta.suggestedBackendCategory) {
      const samplePayload = {
        predictionMetadataId: meta._id,
        reportId:
          meta.reportId ||
          (params.reportId && Types.ObjectId.isValid(params.reportId) ? new Types.ObjectId(params.reportId) : undefined),
        organizationId:
          meta.organizationId ||
          (params.organizationId && Types.ObjectId.isValid(params.organizationId)
            ? new Types.ObjectId(params.organizationId)
            : undefined),
        sourceImageRef: {
          storageKey: meta.sourceImageRef.storageKey,
          sha256: meta.sourceImageRef.sha256,
          mimeType: meta.sourceImageRef.mimeType,
        },
        modelVersion: meta.modelVersion,
        originalPredictions: meta.predictions,
        originalSuggestedCategory: meta.suggestedCategory,
        originalConfidence: meta.confidence,
        correctedCategory: canonicalConfirmed,
        correctionSource: params.source,
        correctedBy:
          params.actorId && Types.ObjectId.isValid(params.actorId) ? new Types.ObjectId(params.actorId) : undefined,
        notes: params.notes,
        trainingApprovalStatus: 'pending_review' as TrainingApprovalStatus,
      };

      const existingPending = await AIFeedbackSample.findOne({
        predictionMetadataId: meta._id,
        correctionSource: params.source,
        trainingApprovalStatus: 'pending_review',
      });

      if (existingPending) {
        existingPending.correctedCategory = canonicalConfirmed;
        existingPending.reportId = samplePayload.reportId;
        existingPending.notes = params.notes ?? existingPending.notes;
        await existingPending.save();
        feedbackSample = existingPending;
      } else {
        feedbackSample = await AIFeedbackSample.create(samplePayload);
      }

      // Best-effort non-blocking forward to FastAPI /feedback review log
      Promise.resolve(
        fetch(`${this.baseUrl}/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...this.getInternalHeaders() },
          body: JSON.stringify({
            report_id: (meta.reportId || meta._id).toString(),
            image_sha256: meta.sourceImageRef.sha256,
            source_image_ref: meta.sourceImageRef.storageKey,
            model_version: meta.modelVersion,
            original_predictions: meta.predictions,
            suggested_category: meta.suggestedCategory,
            corrected_category: canonicalConfirmed,
            correction_source: params.source,
            notes: params.notes,
          }),
          signal: AbortSignal.timeout(4000),
        })
      ).catch(() => undefined);
    }

    return { predictionMetadata: meta, feedbackSample, wasCorrected };
  }

  async listFeedbackQueue(
    organizationId: string,
    status?: TrainingApprovalStatus,
    limit: number = 50
  ): Promise<IAIFeedbackSample[]> {
    const query: Record<string, unknown> = {};
    if (Types.ObjectId.isValid(organizationId)) {
      query.organizationId = new Types.ObjectId(organizationId);
    }
    if (status) {
      query.trainingApprovalStatus = status;
    }
    return AIFeedbackSample.find(query).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, limit)));
  }

  async reviewFeedbackSample(params: {
    sampleId: string;
    organizationId: string;
    reviewerId: string;
    decision: 'approved_for_training' | 'rejected';
    datasetSplitLock?: 'train_candidate' | 'excluded_from_eval';
    reviewNotes?: string;
  }): Promise<IAIFeedbackSample> {
    if (!Types.ObjectId.isValid(params.sampleId)) {
      throw new BadRequestError('Invalid feedback sample ID');
    }
    const sample = await AIFeedbackSample.findById(params.sampleId);
    if (!sample) {
      throw new NotFoundError('AI feedback sample');
    }
    if (sample.organizationId && sample.organizationId.toString() !== params.organizationId) {
      throw new NotFoundError('AI feedback sample');
    }

    sample.trainingApprovalStatus = params.decision;
    sample.datasetSplitLock =
      params.decision === 'approved_for_training' ? params.datasetSplitLock || 'train_candidate' : 'excluded_from_eval';
    sample.reviewedBy = new Types.ObjectId(params.reviewerId);
    sample.reviewedAt = new Date();
    sample.reviewNotes = params.reviewNotes;
    await sample.save();
    return sample;
  }

  /**
   * Legacy AIInference persistence helper preserved for backward compatibility.
   */
  async saveInferenceToDatabase(
    incidentId: string | mongoose.Types.ObjectId,
    organizationId: string | mongoose.Types.ObjectId,
    analysis: UnifiedAIAnalysisResult['data'],
    evidenceId?: string | mongoose.Types.ObjectId
  ): Promise<IAIInference | null> {
    if (!analysis) return null;

    try {
      const bboxes = (analysis.stages.detector_yolo11?.detections || []).map((d) => ({
        x: d.box.x_min,
        y: d.box.y_min,
        w: d.box.width,
        h: d.box.height,
        label: d.canonical_category,
        confidence: d.confidence,
      }));

      const detectedObjs = (analysis.stages.detector_yolo11?.detections || []).map(
        (d) => d.canonical_category
      );

      const inferenceDoc = await AIInference.create({
        incidentId: new mongoose.Types.ObjectId(incidentId.toString()),
        organizationId: new mongoose.Types.ObjectId(organizationId.toString()),
        evidenceId: evidenceId ? new mongoose.Types.ObjectId(evidenceId.toString()) : undefined,
        modelName: 'Civiora-YOLO26n-Detector',
        modelVersion: analysis.model_version || 'civiora-yolo26n-v1',
        detectedCategory: analysis.primary_category || 'other',
        confidence: analysis.overall_confidence ?? 0.0,
        detectedObjects: detectedObjs,
        boundingBoxes: bboxes,
        processingDurationMs: analysis.total_pipeline_latency_ms || 0,
        metadata: {
          confidence_tier: analysis.confidence_tier,
          review_status: analysis.review_status,
          human_review_required: analysis.human_review_required,
          review_reasons: analysis.review_reasons,
        },
      });

      return inferenceDoc;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`Failed to persist AI inference to MongoDB Atlas: ${msg}`);
      return null;
    }
  }

  /**
   * Rank candidate incidents using CLIP embeddings and geospatial distance.
   */
  async findSimilarIncidents(payload: {
    query_category: string;
    query_coordinates: [number, number];
    query_embedding?: number[];
    candidates: Array<Record<string, unknown>>;
    geo_radius_meters?: number;
    similarity_threshold?: number;
  }): Promise<Record<string, unknown>> {
    try {
      const response = await fetch(`${this.baseUrl}/api/v1/ai/find-similar-incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.getInternalHeaders() },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        throw new Error(`AI Service returned ${response.status}`);
      }

      return (await response.json()) as Record<string, unknown>;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Candidate duplicate search failed: ${msg}`);
      return { success: false, error: msg };
    }
  }

  /**
   * Stage 1: Create and persist an AI detection job in ai_analysis_jobs.
   */
  async createDetectionJob(params: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    organizationId?: string;
    submittedBy?: string;
    reportId?: string;
    includeSegmentation?: boolean;
  }): Promise<{ job: IAIAnalysisJob | null; analysis: UnifiedAIAnalysisResult }> {
    const analysis = await this.predictAndPersistImage(params);
    const data = analysis.data;
    const rawSeverity = String(data?.recommended_severity || 'medium').toUpperCase();
    const recommendedSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' =
      rawSeverity === 'CRITICAL' || rawSeverity === 'HIGH' || rawSeverity === 'LOW'
        ? rawSeverity
        : 'MEDIUM';

    let job: IAIAnalysisJob | null = null;
    if (this.isDbConnected()) {
      job = await AIAnalysisJob.create({
        organizationId:
          params.organizationId && Types.ObjectId.isValid(params.organizationId)
            ? new Types.ObjectId(params.organizationId)
            : undefined,
        requestedBy:
          params.submittedBy && Types.ObjectId.isValid(params.submittedBy)
            ? new Types.ObjectId(params.submittedBy)
            : undefined,
        reportId:
          params.reportId && Types.ObjectId.isValid(params.reportId)
            ? new Types.ObjectId(params.reportId)
            : undefined,
        jobType: 'DETECTION',
        status: analysis.aiAvailable ? 'COMPLETED' : 'COMPLETED',
        predictionId:
          data?.predictionId && Types.ObjectId.isValid(data.predictionId)
            ? new Types.ObjectId(data.predictionId)
            : undefined,
        sourceImageRef: data?.source_image_ref,
        detectionResult: {
          modelVersion: data?.model_version || 'ai-review-pending',
          primaryCategory: data?.primary_category || 'other',
          canonicalIssueClass: normalizeToCanonicalIssueClass(
            data?.suggested_category || data?.primary_category
          ),
          recommendedSeverity,
          confidence: data?.overall_confidence ?? null,
          confidenceTier: data?.confidence_tier || 'unavailable',
          reviewRequired: Boolean(data?.human_review_required),
          detections: (data?.predictions || []).map((p) => ({
            rawLabel: p.class_name,
            canonicalCategory: p.backend_category || mapAiCategoryToCanonical(p.class_name),
            canonicalIssueClass: normalizeToCanonicalIssueClass(p.class_name),
            confidence: p.confidence,
            bboxNormalized: p.bbox_normalized || [0, 0, 1, 1],
          })),
        },
        latencyMs: data?.inference_time_ms ?? 0,
        errorMessage: analysis.error,
      });
    }

    return { job, analysis };
  }

  async getAnalysisJob(params: {
    jobId: string;
    organizationId?: string;
    role?: string;
  }): Promise<IAIAnalysisJob> {
    if (!Types.ObjectId.isValid(params.jobId)) {
      throw new BadRequestError('Invalid analysis jobId');
    }
    const job = await AIAnalysisJob.findById(params.jobId);
    if (!job) {
      throw new NotFoundError('AI analysis job');
    }
    if (
      params.role !== 'system_admin' &&
      job.organizationId &&
      params.organizationId &&
      String(job.organizationId) !== String(params.organizationId)
    ) {
      throw new ForbiddenError('Cross-tenant AI analysis job access is prohibited');
    }
    return job;
  }

  /**
   * Stage 1: Advisory AI-assisted resolution verification comparing before/after evidence.
   * Never auto-approves completions; human review remains authoritative.
   */
  async verifyResolutionEvidence(params: {
    organizationId?: string;
    requestedBy?: string;
    reportId?: string;
    assignmentId?: string;
    expectedCategory?: string;
    beforeBuffer?: Buffer;
    afterBuffer?: Buffer;
  }): Promise<{ job: IAIAnalysisJob | null; verification: Record<string, unknown> }> {
    let resolvedBefore = params.beforeBuffer;
    let resolvedAfter = params.afterBuffer;
    let categoryHint = params.expectedCategory;

    let incidentDoc: any = null;
    if (params.reportId && Types.ObjectId.isValid(params.reportId) && this.isDbConnected()) {
      incidentDoc = await Incident.findById(params.reportId);
      if (incidentDoc) {
        if (!categoryHint) categoryHint = incidentDoc.category;
        const loadBufferFromEvidence = async (evIds: Types.ObjectId[] | undefined): Promise<Buffer | undefined> => {
          if (!evIds?.length) return undefined;
          const ev = await Evidence.findById(evIds[0]).lean();
          const key = (ev as any)?.storageKey || (ev as any)?.url;
          if (typeof key === 'string' && key.startsWith('private_evidence/')) {
            const p = resolvePrivateEvidenceFile(key);
            if (p) return fs.readFile(p).catch(() => undefined);
          }
          return undefined;
        };
        if (!resolvedBefore) {
          resolvedBefore = await loadBufferFromEvidence(incidentDoc.evidence);
        }
        if (!resolvedAfter) {
          resolvedAfter = await loadBufferFromEvidence(incidentDoc.resolutionEvidence);
        }
      }
    }

    let verificationPayload: {
      verificationStatus:
        | 'LIKELY_RESOLVED'
        | 'LIKELY_UNRESOLVED'
        | 'INSUFFICIENT_EVIDENCE'
        | 'MANUAL_REVIEW_REQUIRED';
      confidence: number;
      advisoryOnly: boolean;
      autoApproved: boolean;
      explanation: string;
      notes: string[];
      metrics: Record<string, unknown>;
    } = {
      verificationStatus: resolvedAfter ? 'MANUAL_REVIEW_REQUIRED' : 'INSUFFICIENT_EVIDENCE',
      confidence: resolvedAfter ? 0.3 : 0,
      advisoryOnly: true,
      autoApproved: false,
      explanation: resolvedAfter
        ? 'AI verification service unavailable; supervisor manual inspection required.'
        : 'Completion evidence image unavailable for automated visual verification.',
      notes: [],
      metrics: {},
    };

    let latencyMs = 0;

    if (resolvedAfter) {
      try {
        const form = new FormData();
        form.append('after_file', new Blob([resolvedAfter], { type: 'image/jpeg' }), 'after.jpg');
        if (resolvedBefore) {
          form.append('before_file', new Blob([resolvedBefore], { type: 'image/jpeg' }), 'before.jpg');
        }
        if (categoryHint) {
          form.append('expected_category', categoryHint);
        }
        const resp = await fetch(`${this.baseUrl}/api/v1/vision/verify-resolution`, {
          method: 'POST',
          headers: this.getInternalHeaders(),
          body: form,
          signal: AbortSignal.timeout(15000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as { data?: Record<string, any> };
          if (json?.data) {
            const d = json.data;
            verificationPayload = {
              verificationStatus: d.verification_status || 'MANUAL_REVIEW_REQUIRED',
              confidence: Number(d.confidence ?? 0.5),
              advisoryOnly: true,
              autoApproved: false,
              explanation: String(d.explanation || ''),
              notes: Array.isArray(d.notes) ? d.notes.map(String) : [],
              metrics: (d.metrics as Record<string, unknown>) || {},
            };
            latencyMs = Number(d.latency_ms ?? 0);
          }
        }
      } catch (err) {
        logger.warn({ err }, 'AI verification call failed; keeping manual review fallback');
      }
    }

    let job: IAIAnalysisJob | null = null;
    if (this.isDbConnected()) {
      job = await AIAnalysisJob.create({
        organizationId:
          params.organizationId && Types.ObjectId.isValid(params.organizationId)
            ? new Types.ObjectId(params.organizationId)
            : incidentDoc?.organizationId,
        requestedBy:
          params.requestedBy && Types.ObjectId.isValid(params.requestedBy)
            ? new Types.ObjectId(params.requestedBy)
            : undefined,
        reportId: incidentDoc?._id,
        assignmentId:
          params.assignmentId && Types.ObjectId.isValid(params.assignmentId)
            ? new Types.ObjectId(params.assignmentId)
            : undefined,
        jobType: 'RESOLUTION_VERIFICATION',
        status: 'COMPLETED',
        verificationResult: verificationPayload,
        latencyMs,
      });

      if (incidentDoc) {
        incidentDoc.aiVerification = {
          verificationStatus: verificationPayload.verificationStatus,
          confidence: verificationPayload.confidence,
          explanation: verificationPayload.explanation,
          jobId: job._id,
          checkedAt: new Date(),
        };
        await incidentDoc.save();
      }
    }

    return {
      job,
      verification: verificationPayload,
    };
  }
}

export const aiService = new AIService();
