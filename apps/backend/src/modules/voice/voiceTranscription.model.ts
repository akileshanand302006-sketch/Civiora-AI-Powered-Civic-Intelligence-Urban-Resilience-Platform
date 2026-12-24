// ============================================================
// Voice Transcription & Multilingual Civic Draft Model (voice_transcriptions)
// Enforces explicit consent, zero public audio URLs, and 24-hour TTL privacy cleanup
// ============================================================

import mongoose, { type Document, type Model, Schema, type Types } from 'mongoose';

export type VoiceTranscriptionStatus =
  | 'TRANSCRIBED'
  | 'NEEDS_MANUAL_TRANSCRIPT'
  | 'EXTRACTED'
  | 'CONFIRMED'
  | 'FAILED';

export interface IVoiceTranscription extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId: Types.ObjectId;
  consentGranted: boolean;
  languageRequested: 'ta' | 'en' | 'ta-en' | 'auto';
  languageDetected: string;
  providerUsed: 'gemini' | 'openai_whisper' | 'client_assisted_transcript' | 'unconfigured';
  audioMetadata?: {
    mimeType: string;
    sizeBytes: number;
    durationSeconds?: number;
    sha256: string;
  };
  rawTranscript: string;
  normalizedDescription: string;
  extractedDraft?: {
    canonicalIssueClass: string | null;
    incidentCategory: string;
    suggestedTitle: string;
    suggestedSeverity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    locationHints?: {
      roadOrStreet?: string | null;
      landmark?: string | null;
    };
    missingFields: string[];
    clarificationPrompts: Array<{ field: string; en: string; ta: string }>;
  };
  status: VoiceTranscriptionStatus;
  confirmedIncidentId?: Types.ObjectId;
  errorMessage?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const voiceTranscriptionSchema = new Schema<IVoiceTranscription>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    consentGranted: { type: Boolean, required: true, default: false },
    languageRequested: {
      type: String,
      enum: ['ta', 'en', 'ta-en', 'auto'],
      default: 'auto',
    },
    languageDetected: { type: String, default: 'en' },
    providerUsed: {
      type: String,
      enum: ['gemini', 'openai_whisper', 'client_assisted_transcript', 'unconfigured'],
      default: 'unconfigured',
    },
    audioMetadata: {
      mimeType: String,
      sizeBytes: Number,
      durationSeconds: Number,
      sha256: String,
    },
    rawTranscript: { type: String, default: '', maxlength: 4000 },
    normalizedDescription: { type: String, default: '', maxlength: 4000 },
    extractedDraft: { type: Schema.Types.Mixed },
    status: {
      type: String,
      enum: ['TRANSCRIBED', 'NEEDS_MANUAL_TRANSCRIPT', 'EXTRACTED', 'CONFIRMED', 'FAILED'],
      default: 'TRANSCRIBED',
      index: true,
    },
    confirmedIncidentId: { type: Schema.Types.ObjectId, ref: 'Incident' },
    errorMessage: { type: String },
    // Automatic 24-hour privacy retention cleanup for temporary voice captures
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: true,
    collection: 'voice_transcriptions',
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const VoiceTranscription: Model<IVoiceTranscription> = mongoose.model<IVoiceTranscription>(
  'VoiceTranscription',
  voiceTranscriptionSchema
);
