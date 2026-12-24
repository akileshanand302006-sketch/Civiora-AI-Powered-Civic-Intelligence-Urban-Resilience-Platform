// ============================================================
// Multilingual Tamil-English Voice Reporting Routes (/api/voice)
// ============================================================

import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  authenticate,
  checkSessionRevocation,
  requireActiveAccount,
} from '../../middleware/authenticate.js';
import {
  ALLOWED_AUDIO_MIMES,
  MAX_AUDIO_BYTES,
  confirmVoiceReportDraft,
  extractTamilEnglishIntentLocally,
  getVoiceTranscriptionById,
  processVoiceTranscription,
} from './voice.service.js';

const router = Router();

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES },
  fileFilter: (_req, file, cb) => {
    const norm = (file.mimetype || '').split(';')[0]?.trim().toLowerCase() || '';
    if (!norm || ALLOWED_AUDIO_MIMES.has(norm)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported audio format. Permitted: webm, ogg, wav, mp3, m4a, aac.'));
    }
  },
});

function handleOptionalAudioUpload(req: Request, res: Response, next: NextFunction): void {
  if (req.is('multipart/form-data')) {
    audioUpload.single('audio')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_AUDIO_UPLOAD', message: err instanceof Error ? err.message : 'Audio upload error' },
        });
        return;
      }
      next();
    });
    return;
  }
  next();
}

router.use(authenticate, checkSessionRevocation, requireActiveAccount);

router.post(
  '/transcriptions',
  handleOptionalAudioUpload,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const consentGranted =
        req.body?.consentGranted === true ||
        req.body?.consentGranted === 'true';

      const result = await processVoiceTranscription({
        actor: req.user!,
        consentGranted,
        language: (req.body?.language as any) || 'auto',
        transcriptText: req.body?.transcript || req.body?.transcriptText,
        audioBuffer: req.file?.buffer,
        audioMimeType: req.file?.mimetype,
        durationSeconds: req.body?.durationSeconds ? Number(req.body.durationSeconds) : undefined,
        hasGps: req.body?.hasGps === true || req.body?.hasGps === 'true',
        hasImage: req.body?.hasImage === true || req.body?.hasImage === 'true',
      });

      res.status(201).json({
        success: true,
        providerConfigured: result.providerConfigured,
        data: result.transcription,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/transcriptions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await getVoiceTranscriptionById(String(req.params.id || ''), req.user!);
    res.json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
});

router.post('/extract-report', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const transcript = String(req.body?.transcript || '');
    if (!transcript.trim()) {
      res.status(400).json({ success: false, error: { message: 'transcript is required' } });
      return;
    }
    const draft = extractTamilEnglishIntentLocally({
      transcript,
      language: req.body?.language,
      hasGps: Boolean(req.body?.hasGps),
      hasImage: Boolean(req.body?.hasImage),
    });

    // GPS vs spoken landmark mismatch advisory check
    let gpsLandmarkConflict = false;
    const spokenArea = draft.locationHints.roadOrStreet || draft.locationHints.landmark;
    const gpsAddress = String(req.body?.gpsAddress || '').toLowerCase();
    if (spokenArea && gpsAddress && !gpsAddress.includes(spokenArea.toLowerCase())) {
      gpsLandmarkConflict = true;
    }

    res.json({
      success: true,
      data: {
        ...draft,
        gpsLandmarkConflict,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/confirm-report-draft', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { transcriptionId, category, title, description, coordinates, address, isEmergency } = req.body || {};
    if (
      !title ||
      !description ||
      !Array.isArray(coordinates) ||
      coordinates.length !== 2 ||
      !Number.isFinite(Number(coordinates[0])) ||
      !Number.isFinite(Number(coordinates[1])) ||
      !address
    ) {
      res.status(400).json({
        success: false,
        error: { message: 'title, description, valid coordinates [lng, lat], and address are required' },
      });
      return;
    }
    const tupleCoords: [number, number] = [Number(coordinates[0]), Number(coordinates[1])];
    const incident = await confirmVoiceReportDraft({
      actor: req.user!,
      transcriptionId,
      category: category || 'other',
      title,
      description,
      coordinates: tupleCoords,
      address,
      isEmergency,
    });
    res.status(201).json({ success: true, data: incident });
  } catch (err) {
    next(err);
  }
});

export default router;
