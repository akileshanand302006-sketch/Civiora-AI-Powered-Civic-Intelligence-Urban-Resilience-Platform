// ============================================================
// Civiora AI Integration Tests (Validation, Fallback, Mongo Schemas & RBAC)
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { mapAiCategoryToCanonical } from '@civicpulse/shared';
import {
  validateImageBuffer,
  detectImageMagicBytes,
} from '../modules/ai/imageStorage.service.js';
import * as imageStorage from '../modules/ai/imageStorage.service.js';
import {
  aiService,
  fastApiPredictResponseSchema,
} from '../modules/ai/ai.service.js';
import { AIPredictionMetadata } from '../modules/ai/aiPredictionMetadata.model.js';
import { AIFeedbackSample } from '../modules/ai/aiFeedbackSample.model.js';
import { Incident } from '../modules/incidents/incident.model.js';
import { createIncident } from '../modules/incidents/incident.service.js';

describe('Civiora AI Backend Integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates real image magic bytes and rejects disguised text uploads', () => {
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const fakeJpeg = Buffer.from('#!/bin/sh\necho not an image', 'utf-8');

    expect(detectImageMagicBytes(validJpeg)).toBe('jpeg');
    expect(detectImageMagicBytes(validPng)).toBe('png');
    expect(validateImageBuffer(validJpeg, 'image/jpeg')).toBe('jpeg');
    expect(() => validateImageBuffer(fakeJpeg, 'image/jpeg')).toThrow(/Invalid image binary header/);
    expect(() => validateImageBuffer(validJpeg, 'application/pdf')).toThrow(/Invalid MIME type/);
  });

  it('maps all 12 YOLO26n civic classes cleanly to canonical backend IncidentCategory', () => {
    expect(mapAiCategoryToCanonical('pothole')).toBe('pothole');
    expect(mapAiCategoryToCanonical('longitudinal_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('transverse_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('alligator_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('garbage_pile')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('plastic_bottle')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('overflowing_bin')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('exposed_electrical_wire')).toBe('exposed_electrical_hazard');
    expect(mapAiCategoryToCanonical('damaged_electrical_pole')).toBe('exposed_electrical_hazard');
    expect(mapAiCategoryToCanonical('damaged_transformer')).toBe('transformer_hazard');
    expect(mapAiCategoryToCanonical('waterlogging')).toBe('flooding');
    expect(mapAiCategoryToCanonical('drainage_damage')).toBe('drainage_blockage');
    expect(mapAiCategoryToCanonical('unknown')).toBe('other');
  });

  it('strictly validates FastAPI prediction payloads with Zod', () => {
    const validPayload = {
      success: true,
      model_version: 'civiora-yolo26n-v1',
      predictions: [
        {
          class_id: 0,
          class_name: 'pothole',
          confidence: 0.91,
          bbox: [100, 120, 340, 300],
        },
      ],
      suggested_category: 'pothole',
      confidence: 0.91,
      confidence_tier: 'high',
      review_required: false,
      inference_time_ms: 19.5,
      image_dimensions: { width: 640, height: 640 },
    };

    const parsed = fastApiPredictResponseSchema.safeParse(validPayload);
    expect(parsed.success).toBe(true);

    const invalidPayload = { ...validPayload, confidence: 1.8 }; // Out of [0,1] bounds
    expect(fastApiPredictResponseSchema.safeParse(invalidPayload).success).toBe(false);
  });

  it('falls back non-blockingly to ai_review_pending when AI service is unavailable or 503', async () => {
    vi.spyOn(imageStorage, 'storeEvidenceImageSecurely').mockResolvedValue({
      storageKey: 'private_evidence/mock_test.jpg',
      provider: 'local_private',
      sha256: 'deadbeef',
      mimeType: 'image/jpeg',
      fileSize: 12,
      detectedFormat: 'jpeg',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => JSON.stringify({ detail: { code: 'MODEL_UNAVAILABLE' } }),
      })
    );

    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const res = await aiService.predictAndPersistImage({
      buffer: validJpeg,
      filename: 'citizen.jpg',
      mimeType: 'image/jpeg',
    });

    expect(res.success).toBe(true);
    expect(res.aiAvailable).toBe(false);
    expect(res.fallback).toBe(true);
    expect(res.data?.review_status).toBe('ai_review_pending');
    expect(res.data?.overall_confidence).toBeNull();
    expect(res.data?.predictions).toEqual([]);
  });

  it('defines immutable prediction metadata and feedback approval Mongoose schemas', () => {
    const meta = new AIPredictionMetadata({
      modelVersion: 'civiora-yolo26n-v1',
      predictions: [
        {
          classId: 0,
          className: 'pothole',
          backendCategory: 'pothole',
          confidence: 0.91,
          bbox: [100, 120, 340, 300],
          bboxNormalized: [0.15, 0.18, 0.53, 0.47],
        },
      ],
      suggestedCategory: 'pothole',
      suggestedBackendCategory: 'pothole',
      confidence: 0.91,
      confidenceTier: 'high',
      reviewStatus: 'pending',
      userConfirmedCategory: null,
      sourceImageRef: {
        storageKey: 'private_evidence/sample.jpg',
        provider: 'local_private',
        sha256: 'abc123',
        mimeType: 'image/jpeg',
        fileSize: 1024,
      },
      inferenceTimeMs: 14.2,
    });
    expect(meta.validateSync()).toBeUndefined();
    expect(meta.userConfirmedCategory).toBeNull();

    const fb = new AIFeedbackSample({
      predictionMetadataId: meta._id,
      sourceImageRef: {
        storageKey: 'private_evidence/sample.jpg',
        sha256: 'abc123',
        mimeType: 'image/jpeg',
      },
      modelVersion: 'civiora-yolo26n-v1',
      originalPredictions: meta.predictions,
      originalSuggestedCategory: 'pothole',
      originalConfidence: 0.91,
      correctedCategory: 'road_damage',
      correctionSource: 'citizen',
    });
    expect(fb.validateSync()).toBeUndefined();
    expect(fb.trainingApprovalStatus).toBe('pending_review');
  });

  it('ignores client-supplied ai confidence and category on createIncident when no server prediction exists', async () => {
    let savedIncidentDoc: any = null;
    vi.spyOn(Incident.prototype, 'save').mockImplementation(async function (this: any) {
      savedIncidentDoc = this;
      return this;
    });
    vi.spyOn(AIPredictionMetadata, 'create').mockResolvedValue({} as any);

    const created = await createIncident(
      '670cd1a89f1092a3b4c5d6e8',
      '670cd1a89f1092a3b4c5d6e7',
      {
        category: 'garbage_accumulation',
        title: 'Overflowing trash near market gate',
        description: 'Large garbage accumulation observed on street corner.',
        location: { coordinates: [80.27, 13.08], address: 'Chennai Sector 4' },
        ai: {
          category: 'pothole',
          confidence: 0.99,
          modelVersion: 'spoofed-client-v99',
        },
        severityScore: 99,
      }
    );

    expect(savedIncidentDoc).not.toBeNull();
    expect(created.category).toBe('garbage_accumulation');
    expect(created.ai.category).toBe('other');
    expect(created.ai.confidence).toBe(0);
    expect(created.ai.modelVersion).toBe('ai-review-pending');
  });

  it('updates pending feedback sample idempotently instead of duplicating queue entries', async () => {
    const fakeMeta: any = {
      id: '670cd1a89f1092a3b4c5d699',
      _id: '670cd1a89f1092a3b4c5d699',
      reportId: undefined,
      organizationId: undefined,
      modelVersion: 'civiora-yolo26n-v1',
      predictions: [],
      suggestedCategory: 'pothole',
      suggestedBackendCategory: 'pothole',
      confidence: 0.62,
      confidenceTier: 'medium',
      reviewStatus: 'pending',
      userConfirmedCategory: null,
      sourceImageRef: {
        storageKey: 'private_evidence/sample.jpg',
        sha256: 'abc123',
        mimeType: 'image/jpeg',
      },
      reviewHistory: [],
      save: vi.fn().mockResolvedValue(true),
    };
    const existingSample: any = {
      id: '670cd1a89f1092a3b4c5d700',
      predictionMetadataId: fakeMeta._id,
      correctedCategory: 'road_damage',
      trainingApprovalStatus: 'pending_review',
      save: vi.fn().mockResolvedValue(true),
    };

    vi.spyOn(AIPredictionMetadata, 'findById').mockResolvedValue(fakeMeta);
    vi.spyOn(AIFeedbackSample, 'findOne').mockResolvedValue(existingSample);
    const createSpy = vi.spyOn(AIFeedbackSample, 'create');

    const res = await aiService.submitCategoryFeedback({
      predictionId: fakeMeta.id,
      confirmedCategory: 'drainage_damage',
      source: 'citizen',
    });

    expect(createSpy).not.toHaveBeenCalled();
    expect(existingSample.correctedCategory).toBe('drainage_blockage');
    expect(existingSample.save).toHaveBeenCalled();
    expect(res.wasCorrected).toBe(true);
    expect(res.feedbackSample?.id).toBe('670cd1a89f1092a3b4c5d700');
  });
});
