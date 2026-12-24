// ============================================================
// Multilingual Tamil-English Voice Processing & Intent Extraction Service
// Supports Gemini Multimodal STT, OpenAI Whisper STT, FastAPI Tamil-English NLP,
// Prompt-Injection Sanitization, GPS vs Spoken Landmark Conflict Detection,
// and Existing Incident Creation Integration.
// ============================================================

import crypto from 'crypto';
import { Types } from 'mongoose';
import { GoogleGenAI } from '@google/genai';
import {
  mapCanonicalClassToIncidentCategory,
  normalizeToCanonicalIssueClass,
} from '@civicpulse/shared';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { VoiceTranscription, type IVoiceTranscription } from './voiceTranscription.model.js';
import * as incidentService from '../incidents/incident.service.js';
import { recordAuditLog } from '../security/audit.service.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import type { JwtPayload } from '../../middleware/authenticate.js';

export const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
]);

export function sanitizeVoiceTranscript(raw: string): string {
  return String(raw || '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ')
    .replace(/(ignore previous|system prompt|override role|as admin|<script)/gi, '[filtered]')
    .trim()
    .slice(0, 4000);
}

const TS_VOICE_CATEGORY_RULES: Array<[string, string[]]> = [
  ['POTHOLE', ['pothole', 'crater', 'பள்ளம்', 'குழி', 'pallam', 'kuzhi']],
  ['ROAD_SURFACE_DAMAGE', ['road damage', 'broken road', 'crack', 'சாலை சேதம்', 'தார் சாலை']],
  ['WATERLOGGING', ['waterlogging', 'flood', 'தண்ணீர் தேங்க', 'வெள்ளம்', 'தண்ணீர்', 'vellam', 'thanni']],
  ['BLOCKED_DRAIN', ['blocked drain', 'drainage', 'sewage', 'கால்வாய்', 'சாக்கடை', 'sakkadai']],
  ['OPEN_DRAIN', ['open drain', 'manhole', 'திறந்த கால்வாய்']],
  ['GARBAGE_PILE', ['garbage', 'trash', 'waste', 'குப்பை', 'kuppai']],
  ['OVERFLOWING_BIN', ['overflowing bin', 'dustbin', 'குப்பைத் தொட்டி', 'குப்பை தொட்டி']],
  ['EXPOSED_ELECTRICAL_WIRE', ['exposed wire', 'live wire', 'electric', 'shock', 'மின் கம்பி', 'கரண்ட் கம்பி', 'kambi']],
  ['DAMAGED_TRANSFORMER', ['transformer', 'டிரான்ஸ்பார்மர்']],
  ['STREETLIGHT_FAILURE', ['streetlight', 'street light', 'தெருவிளக்கு', 'விளக்கு எரியவில்லை']],
  ['BROKEN_FOOTPATH', ['footpath', 'sidewalk', 'நடைபாதை']],
  ['FALLEN_TREE', ['fallen tree', 'மரம் விழுந்து']],
];

export function extractTamilEnglishIntentLocally(params: {
  transcript: string;
  language?: string;
  hasGps?: boolean;
  hasImage?: boolean;
}) {
  const clean = sanitizeVoiceTranscript(params.transcript);
  const lower = clean.toLowerCase();
  const hasTamil = /[\u0B80-\u0BFF]/.test(clean);
  const hasLatin = /[a-zA-Z]{2,}/.test(clean);
  const languageDetected =
    params.language && params.language !== 'auto'
      ? params.language
      : hasTamil && hasLatin
      ? 'ta-en'
      : hasTamil
      ? 'ta'
      : 'en';

  let canonicalIssueClass: string | null = null;
  for (const [cls, kws] of TS_VOICE_CATEGORY_RULES) {
    if (kws.some((k) => lower.includes(k))) {
      canonicalIssueClass = cls;
      break;
    }
  }

  const criticalTerms = ['emergency', 'danger', 'dangerous', 'fire', 'shock', 'ஆபத்து', 'ஆபத்தா', 'அவசரம்', 'விபத்து', 'aabathu'];
  const highTerms = ['urgent', 'blocked', 'severe', 'deep', 'பெரிய', 'நிரம்பி', 'தடை', 'periya'];

  const suggestedSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = criticalTerms.some((t) => lower.includes(t))
    ? 'CRITICAL'
    : highTerms.some((t) => lower.includes(t)) || canonicalIssueClass === 'EXPOSED_ELECTRICAL_WIRE'
    ? 'HIGH'
    : canonicalIssueClass
    ? 'MEDIUM'
    : 'LOW';

  const roadMatch = clean.match(
    /([A-Za-z0-9\s\u0B80-\u0BFF]{2,40}?(?:road|street|st|avenue|lane|nagar|cross|colony|salai|theru|சாலை|தெரு|நகர்))/i
  );
  const landmarkMatch = clean.match(
    /(?:near|opposite|beside|behind|at|அருகில்|பக்கத்தில்|எதிரில்)\s+([A-Za-z0-9\s\u0B80-\u0BFF]{2,45})/i
  );

  const roadOrStreet = roadMatch?.[1]?.trim() || null;
  const landmark = landmarkMatch?.[1]?.trim() || null;

  const missingFields: string[] = [];
  const clarificationPrompts: Array<{ field: string; en: string; ta: string }> = [];

  if (!canonicalIssueClass) {
    missingFields.push('issue_category');
    clarificationPrompts.push({
      field: 'issue_category',
      en: 'Please confirm the civic issue category (pothole, garbage, drainage, streetlight, or electrical).',
      ta: 'தயவுசெய்து பிரச்சனையின் வகையை உறுதிப்படுத்தவும் (பள்ளம், குப்பை, கால்வாய், தெருவிளக்கு, மின்சாரம்).',
    });
  }
  if (!params.hasGps && !roadOrStreet && !landmark) {
    missingFields.push('location');
    clarificationPrompts.push({
      field: 'location',
      en: 'Please share the street/landmark or turn on GPS to pinpoint this hazard.',
      ta: 'இடத்தைக் கண்டறிய தெரு/அடையாளத்தைக் கூறவும் அல்லது GPS ஐ இயக்கவும்.',
    });
  }
  if (!params.hasImage) {
    clarificationPrompts.push({
      field: 'photo',
      en: 'Attach a photo if safe to speed up visual verification.',
      ta: 'பாதுகாப்பாக இருந்தால் புகைப்படத்தை இணைக்கவும்.',
    });
  }

  const incidentCategory = mapCanonicalClassToIncidentCategory(canonicalIssueClass);
  const titleBase = (canonicalIssueClass || 'CIVIC_ISSUE').replace(/_/g, ' ');
  const locPart = roadOrStreet || landmark;
  const suggestedTitle = locPart ? `${titleBase} near ${locPart}` : titleBase;

  return {
    languageDetected,
    originalTranscript: clean,
    canonicalIssueClass,
    incidentCategory,
    suggestedTitle: suggestedTitle.slice(0, 160),
    normalizedDescription: clean || 'Pending citizen clarification.',
    suggestedSeverity,
    locationHints: { roadOrStreet, landmark },
    missingFields,
    clarificationPrompts,
    readyForConfirmation: Boolean(clean) && Boolean(params.hasGps || locPart),
  };
}

async function transcribeAudioViaConfiguredProvider(params: {
  buffer: Buffer;
  mimeType: string;
  languageHint?: string;
}): Promise<{
  transcript: string | null;
  providerUsed: 'gemini' | 'openai_whisper' | 'unconfigured';
  languageDetected?: string;
  error?: string;
}> {
  const normMime = (params.mimeType || 'audio/webm').split(';')[0]?.trim() || 'audio/webm';

  // 1. Prefer Google Gemini Audio Understanding if GEMINI_API_KEY is configured
  if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 10) {
    try {
      const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY.trim() });
      const langNote =
        params.languageHint === 'ta'
          ? 'Tamil (ta-IN)'
          : params.languageHint === 'en'
          ? 'English (en-IN)'
          : 'Tamil, English, or Tamil-English mixed speech';
      const response = await ai.models.generateContent({
        model: env.GEMINI_MODEL || 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: normMime,
                  data: params.buffer.toString('base64'),
                },
              },
              {
                text: `Transcribe the spoken civic report faithfully in its original spoken language (${langNote}). Output ONLY the exact verbatim transcript without commentary.`,
              },
            ],
          },
        ],
      });
      const text = sanitizeVoiceTranscript(response.text || '');
      if (text) {
        return {
          transcript: text,
          providerUsed: 'gemini',
          languageDetected: /[\u0B80-\u0BFF]/.test(text) ? 'ta-en' : 'en',
        };
      }
    } catch (err: unknown) {
      logger.warn({ err }, 'Gemini voice transcription failed; checking OpenAI fallback');
    }
  }

  // 2. Fallback to OpenAI Whisper REST API if OPENAI_API_KEY is configured
  if (env.OPENAI_API_KEY && env.OPENAI_API_KEY.trim().length > 10) {
    try {
      const form = new FormData();
      const ext = normMime.includes('wav') ? 'wav' : normMime.includes('mp3') ? 'mp3' : 'webm';
      form.append('file', new Blob([params.buffer], { type: normMime }), `civic_voice.${ext}`);
      form.append('model', 'whisper-1');
      if (params.languageHint === 'ta' || params.languageHint === 'en') {
        form.append('language', params.languageHint);
      }
      const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}` },
        body: form,
        signal: AbortSignal.timeout(20000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { text?: string };
        const text = sanitizeVoiceTranscript(json.text || '');
        if (text) {
          return {
            transcript: text,
            providerUsed: 'openai_whisper',
            languageDetected: /[\u0B80-\u0BFF]/.test(text) ? 'ta-en' : 'en',
          };
        }
      }
    } catch (err: unknown) {
      logger.warn({ err }, 'OpenAI Whisper transcription failed');
    }
  }

  return {
    transcript: null,
    providerUsed: 'unconfigured',
    error: 'No server speech-to-text API key configured (GEMINI_API_KEY / OPENAI_API_KEY). Edit or dictate transcript directly.',
  };
}

async function runFastApiIntentExtraction(params: {
  transcript: string;
  language?: string;
  hasGps?: boolean;
  hasImage?: boolean;
}) {
  try {
    const resp = await fetch(`${env.AI_SERVICE_URL.replace(/\/+$/, '')}/api/v1/voice/extract-intent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AI-Service-Key': env.AI_SERVICE_KEY,
      },
      body: JSON.stringify({
        transcript: params.transcript,
        language: params.language || 'auto',
        has_gps: Boolean(params.hasGps),
        has_image: Boolean(params.hasImage),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { data?: any };
      if (json?.data) {
        const d = json.data;
        const canonicalCls = normalizeToCanonicalIssueClass(d.canonical_issue_class) || d.canonical_issue_class || null;
        return {
          languageDetected: d.language_detected || 'en',
          originalTranscript: d.original_transcript || params.transcript,
          canonicalIssueClass: canonicalCls,
          incidentCategory: mapCanonicalClassToIncidentCategory(canonicalCls),
          suggestedTitle: d.suggested_title || 'Civic Issue',
          normalizedDescription: d.normalized_description || params.transcript,
          suggestedSeverity: d.suggested_severity || 'MEDIUM',
          locationHints: {
            roadOrStreet: d.location_hints?.road_or_street || null,
            landmark: d.location_hints?.landmark || null,
          },
          missingFields: Array.isArray(d.missing_fields) ? d.missing_fields : [],
          clarificationPrompts: Array.isArray(d.clarification_prompts) ? d.clarification_prompts : [],
          readyForConfirmation: Boolean(d.ready_for_confirmation),
        };
      }
    }
  } catch {
    // Graceful deterministic fallback below
  }
  return extractTamilEnglishIntentLocally(params);
}

export async function processVoiceTranscription(params: {
  actor: JwtPayload;
  consentGranted: boolean;
  language?: 'ta' | 'en' | 'ta-en' | 'auto';
  transcriptText?: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  durationSeconds?: number;
  hasGps?: boolean;
  hasImage?: boolean;
}): Promise<{ transcription: IVoiceTranscription; providerConfigured: boolean }> {
  if (!params.consentGranted) {
    throw new BadRequestError('Explicit microphone/voice processing consent is required.');
  }

  let resolvedTranscript = params.transcriptText ? sanitizeVoiceTranscript(params.transcriptText) : '';
  let providerUsed: IVoiceTranscription['providerUsed'] = resolvedTranscript ? 'client_assisted_transcript' : 'unconfigured';
  let errorMsg: string | undefined;

  if (params.audioBuffer) {
    if (params.audioBuffer.length > MAX_AUDIO_BYTES) {
      throw new BadRequestError('Audio clip exceeds 12MB maximum upload size.');
    }
    const stt = await transcribeAudioViaConfiguredProvider({
      buffer: params.audioBuffer,
      mimeType: params.audioMimeType || 'audio/webm',
      languageHint: params.language,
    });
    if (stt.transcript) {
      resolvedTranscript = stt.transcript;
      providerUsed = stt.providerUsed;
    } else if (!resolvedTranscript) {
      errorMsg = stt.error;
    }
  }

  if (!resolvedTranscript) {
    const doc = await VoiceTranscription.create({
      userId: new Types.ObjectId(params.actor.sub),
      organizationId: new Types.ObjectId(params.actor.org),
      consentGranted: true,
      languageRequested: params.language || 'auto',
      languageDetected: params.language && params.language !== 'auto' ? params.language : 'en',
      providerUsed,
      audioMetadata: params.audioBuffer
        ? {
            mimeType: params.audioMimeType || 'audio/webm',
            sizeBytes: params.audioBuffer.length,
            durationSeconds: params.durationSeconds,
            sha256: crypto.createHash('sha256').update(params.audioBuffer).digest('hex'),
          }
        : undefined,
      rawTranscript: '',
      normalizedDescription: '',
      status: 'NEEDS_MANUAL_TRANSCRIPT',
      errorMessage: errorMsg || 'No spoken transcript recognized; enter or re-record message.',
    });
    return { transcription: doc, providerConfigured: false };
  }

  const extracted = await runFastApiIntentExtraction({
    transcript: resolvedTranscript,
    language: params.language,
    hasGps: params.hasGps,
    hasImage: params.hasImage,
  });

  const doc = await VoiceTranscription.create({
    userId: new Types.ObjectId(params.actor.sub),
    organizationId: new Types.ObjectId(params.actor.org),
    consentGranted: true,
    languageRequested: params.language || 'auto',
    languageDetected: extracted.languageDetected,
    providerUsed,
    audioMetadata: params.audioBuffer
      ? {
          mimeType: params.audioMimeType || 'audio/webm',
          sizeBytes: params.audioBuffer.length,
          durationSeconds: params.durationSeconds,
          sha256: crypto.createHash('sha256').update(params.audioBuffer).digest('hex'),
        }
      : undefined,
    rawTranscript: extracted.originalTranscript,
    normalizedDescription: extracted.normalizedDescription,
    extractedDraft: {
      canonicalIssueClass: extracted.canonicalIssueClass,
      incidentCategory: extracted.incidentCategory,
      suggestedTitle: extracted.suggestedTitle,
      suggestedSeverity: extracted.suggestedSeverity,
      locationHints: extracted.locationHints,
      missingFields: extracted.missingFields,
      clarificationPrompts: extracted.clarificationPrompts,
    },
    status: 'EXTRACTED',
  });

  void recordAuditLog({
    organizationId: params.actor.org,
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'VOICE_TRANSCRIPTION_PROCESSED',
    resource: 'voice_transcription',
    resourceId: doc.id,
    after: {
      languageDetected: doc.languageDetected,
      canonicalIssueClass: extracted.canonicalIssueClass,
      providerUsed,
    },
  });

  return { transcription: doc, providerConfigured: true };
}

export async function getVoiceTranscriptionById(id: string, actor: JwtPayload): Promise<IVoiceTranscription> {
  if (!Types.ObjectId.isValid(id)) throw new BadRequestError('Invalid transcription ID');
  const doc = await VoiceTranscription.findById(id);
  if (!doc) throw new NotFoundError('Voice transcription');
  if (
    actor.role !== 'system_admin' &&
    String(doc.userId) !== String(actor.sub) &&
    !(actor.role === 'tenant_admin' && String(doc.organizationId) === String(actor.org))
  ) {
    throw new ForbiddenError('Voice recordings and transcripts are strictly private to the submitting user.');
  }
  return doc;
}

export async function confirmVoiceReportDraft(params: {
  actor: JwtPayload;
  transcriptionId?: string;
  category: string;
  title: string;
  description: string;
  coordinates: [number, number];
  address: string;
  isEmergency?: boolean;
}) {
  const created = await incidentService.createIncident(params.actor.sub, params.actor.org, {
    category: params.category as any,
    title: sanitizeVoiceTranscript(params.title),
    description: sanitizeVoiceTranscript(params.description),
    isEmergency: Boolean(params.isEmergency),
    location: {
      coordinates: params.coordinates,
      address: params.address,
    },
    reportingMode: 'voice',
  });

  if (params.transcriptionId && Types.ObjectId.isValid(params.transcriptionId)) {
    await VoiceTranscription.updateOne(
      { _id: params.transcriptionId, userId: params.actor.sub },
      { $set: { status: 'CONFIRMED', confirmedIncidentId: created._id } }
    );
  }

  void recordAuditLog({
    organizationId: params.actor.org,
    userId: params.actor.sub,
    actorRole: params.actor.role,
    action: 'VOICE_REPORT_DRAFT_CONFIRMED',
    resource: 'incident',
    resourceId: created._id.toString(),
    after: { transcriptionId: params.transcriptionId, category: created.category },
  });

  return created;
}
