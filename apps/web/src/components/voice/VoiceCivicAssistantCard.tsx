// ============================================================
// Civiora Tamil-English Multilingual Voice Assistant Card
// Supports Tamil (ta), English (en), and Tamil-English Code-Switching (ta-en)
// Explicit Consent • MediaRecorder Pause/Resume/Playback • Editable Draft Preview
// ============================================================

import React, { useState, useRef, useEffect } from 'react';
import { api } from '../../services/api';
import { GlassButton } from '../../design-system/components';
import { toast } from '../../stores/toastStore';
import type { IncidentCategory } from '@civicpulse/shared';

export interface VoiceDraftPayload {
  category: IncidentCategory;
  title: string;
  description: string;
  isEmergencySuggested?: boolean;
  locationHints?: { roadOrStreet?: string | null; landmark?: string | null };
  transcriptionId?: string;
}

interface VoiceCivicAssistantCardProps {
  hasGps: boolean;
  hasImage: boolean;
  gpsAddress?: string;
  onApplyDraft: (draft: VoiceDraftPayload) => void;
}

const UI_STRINGS = {
  en: {
    heading: 'Tamil / English Voice Assistant',
    sub: 'Speak naturally in Tamil, English, or mixed Tanglish to auto-fill your civic report.',
    consent: 'I consent to temporary audio processing solely for drafting this civic report (auto-purged within 24h, never shared publicly).',
    record: 'Start Recording',
    pause: 'Pause',
    resume: 'Resume',
    stop: 'Stop & Analyze',
    retry: 'Clear / Retry',
    analyzeText: 'Extract Report Draft',
    apply: 'Apply Voice Draft to Report Form',
    placeholder: 'Or type / edit Tamil or English transcript here (e.g., "எங்க தெருவில் பெரிய பள்ளம் இருக்கு")...',
  },
  ta: {
    heading: 'தமிழ் / ஆங்கில குரல் உதவியாளர்',
    sub: 'தமிழ், ஆங்கிலம் அல்லது கலந்து பேசி நகராட்சி புகாரை எளிதாக உருவாக்கவும்.',
    consent: 'இந்த புகாரை உருவாக்க மட்டுமே என் குரல் தற்காலிகமாக செயல்படுத்தப்பட சம்மதிக்கிறேன் (24 மணி நேரத்தில் நீக்கப்படும்).',
    record: 'பதிவு தொடங்கு',
    pause: 'இடைநிறுத்து',
    resume: 'தொடரவும்',
    stop: 'நிறுத்தி பகுப்பாய்வு செய்',
    retry: 'மீண்டும் முயற்சி',
    analyzeText: 'புகார் வரைவை உருவாக்கு',
    apply: 'படிவத்தில் இந்த வரைவை சேர்க்கவும்',
    placeholder: 'தமிழ் அல்லது ஆங்கில உரையை இங்கே திருத்தவும் (உதாரணம்: "எங்க தெருவில் பெரிய பள்ளம் இருக்கு")...',
  },
} as const;

export const VoiceCivicAssistantCard: React.FC<VoiceCivicAssistantCardProps> = ({
  hasGps,
  hasImage,
  gpsAddress,
  onApplyDraft,
}) => {
  const [uiLang, setUiLang] = useState<'en' | 'ta'>('en');
  const [speechLang, setSpeechLang] = useState<'auto' | 'ta' | 'en' | 'ta-en'>('ta-en');
  const [consent, setConsent] = useState(false);

  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const [transcript, setTranscript] = useState('');
  const [processing, setProcessing] = useState(false);
  const [extracted, setExtracted] = useState<any | null>(null);
  const [transcriptionId, setTranscriptionId] = useState<string | undefined>(undefined);
  const [gpsConflict, setGpsConflict] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const t = UI_STRINGS[uiLang];

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const startRecording = async () => {
    if (!consent) {
      toast.warning('Microphone Consent Needed', 'Please accept the voice processing privacy notice before recording.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error('Microphone Unavailable', 'Your browser does not support audio recording. You may type or dictate below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        setAudioBlob(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(URL.createObjectURL(blob));
        void submitVoicePayload(blob);
      };
      recorderRef.current = mr;
      mr.start(500);
      setRecordingState('recording');
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    } catch {
      toast.error('Permission Denied', 'Microphone permission was denied. Please enable mic access or enter text directly.');
    }
  };

  const togglePause = () => {
    const mr = recorderRef.current;
    if (!mr) return;
    if (recordingState === 'recording' && mr.state === 'recording') {
      mr.pause();
      setRecordingState('paused');
    } else if (recordingState === 'paused' && mr.state === 'paused') {
      mr.resume();
      setRecordingState('recording');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecordingState('idle');
  };

  const resetRecording = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setElapsedSeconds(0);
    setExtracted(null);
    setTranscript('');
    setTranscriptionId(undefined);
    setGpsConflict(false);
  };

  const submitVoicePayload = async (blobOverride?: Blob) => {
    if (!consent) {
      toast.warning('Consent Required', 'Please check the voice consent checkbox first.');
      return;
    }
    const targetBlob = blobOverride ?? audioBlob;
    setProcessing(true);
    try {
      const form = new FormData();
      form.append('consentGranted', 'true');
      form.append('language', speechLang);
      form.append('hasGps', String(hasGps));
      form.append('hasImage', String(hasImage));
      if (transcript.trim()) form.append('transcriptText', transcript.trim());
      if (targetBlob) form.append('audio', targetBlob, 'civic_voice.webm');
      if (elapsedSeconds > 0) form.append('durationSeconds', String(elapsedSeconds));

      const res = await api.post('/voice/transcriptions', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const data = res.data?.data;
      if (data) {
        setTranscriptionId(data.id);
        if (data.rawTranscript) setTranscript(data.rawTranscript);
        if (data.extractedDraft) {
          setExtracted(data.extractedDraft);
          const spoken = data.extractedDraft.locationHints?.roadOrStreet || data.extractedDraft.locationHints?.landmark;
          setGpsConflict(Boolean(spoken && gpsAddress && !gpsAddress.toLowerCase().includes(spoken.toLowerCase())));
        } else if (data.status === 'NEEDS_MANUAL_TRANSCRIPT') {
          toast.info('Audio Captured', data.errorMessage || 'Review or type your Tamil/English text below to generate the report draft.');
        }
      }
    } catch (err: any) {
      toast.error('Voice Processing Error', err?.response?.data?.error?.message || 'Unable to process voice clip right now.');
    } finally {
      setProcessing(false);
    }
  };

  const analyzeTranscriptOnly = async () => {
    if (!transcript.trim()) return;
    setProcessing(true);
    try {
      const res = await api.post('/voice/extract-report', {
        transcript: transcript.trim(),
        language: speechLang,
        hasGps,
        hasImage,
        gpsAddress,
      });
      if (res.data?.data) {
        setExtracted(res.data.data);
        setGpsConflict(Boolean(res.data.data.gpsLandmarkConflict));
      }
    } catch (err: any) {
      toast.error('Extraction Error', err?.response?.data?.error?.message || 'Failed to parse civic transcript.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      className="p-3 p-md-4 rounded-4 mb-4"
      style={{
        background: 'linear-gradient(145deg, rgba(16, 24, 43, 0.88), rgba(10, 15, 30, 0.94))',
        border: '1px solid rgba(128, 87, 255, 0.32)',
        backdropFilter: 'blur(18px)',
      }}
    >
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div>
          <span className="badge px-2 py-1 me-2" style={{ background: 'rgba(128,87,255,0.24)', color: '#C4B5FD' }}>
            <i className="bi bi-mic-fill me-1" /> VOICE AI
          </span>
          <strong className="text-white small">{t.heading}</strong>
          <div className="text-secondary mt-1" style={{ fontSize: '0.76rem' }}>{t.sub}</div>
        </div>
        <div className="d-flex gap-1 align-items-center">
          <button
            type="button"
            className={`btn btn-xs ${uiLang === 'en' ? 'btn-primary' : 'btn-outline-secondary'} rounded-pill px-2 py-1`}
            style={{ fontSize: '0.7rem' }}
            onClick={() => setUiLang('en')}
          >
            English
          </button>
          <button
            type="button"
            className={`btn btn-xs ${uiLang === 'ta' ? 'btn-primary' : 'btn-outline-secondary'} rounded-pill px-2 py-1`}
            style={{ fontSize: '0.7rem' }}
            onClick={() => setUiLang('ta')}
          >
            தமிழ்
          </button>
          <select
            aria-label="Speech language mode"
            value={speechLang}
            onChange={(e) => setSpeechLang(e.target.value as any)}
            className="form-select form-select-sm bg-dark text-info border-secondary ms-1"
            style={{ width: 'auto', fontSize: '0.72rem' }}
          >
            <option value="ta-en">Tamil + English</option>
            <option value="ta">Tamil (தமிழ்)</option>
            <option value="en">English</option>
            <option value="auto">Auto Detect</option>
          </select>
        </div>
      </div>

      <label className="d-flex align-items-start gap-2 small mb-3 p-2 rounded-3" style={{ background: 'rgba(255,255,255,0.04)', cursor: 'pointer' }}>
        <input
          type="checkbox"
          className="form-check-input mt-0.5 flex-shrink-0"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span className="text-secondary" style={{ fontSize: '0.74rem' }}>{t.consent}</span>
      </label>

      {/* Recorder Controls */}
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        {recordingState === 'idle' ? (
          <GlassButton type="button" variant="primary" size="xs" icon="mic-fill" onClick={() => void startRecording()}>
            {t.record}
          </GlassButton>
        ) : (
          <>
            <GlassButton type="button" variant="secondary" size="xs" icon={recordingState === 'paused' ? 'play-fill' : 'pause-fill'} onClick={togglePause}>
              {recordingState === 'paused' ? t.resume : t.pause}
            </GlassButton>
            <GlassButton type="button" variant="danger" size="xs" icon="stop-fill" onClick={stopRecording}>
              {t.stop} ({Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')})
            </GlassButton>
          </>
        )}
        {audioUrl && (
          <>
            <audio controls src={audioUrl} style={{ height: '30px', maxWidth: '220px' }} />
            <GlassButton type="button" variant="ghost" size="xs" onClick={resetRecording}>{t.retry}</GlassButton>
          </>
        )}
      </div>

      {/* Editable Transcript */}
      <div className="mb-2">
        <textarea
          rows={2}
          className="form-control form-control-sm bg-dark text-white border-secondary"
          placeholder={t.placeholder}
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
        />
      </div>
      <div className="d-flex justify-content-end mb-2">
        <GlassButton
          type="button"
          variant="ice"
          size="xs"
          loading={processing}
          disabled={!transcript.trim()}
          onClick={() => void analyzeTranscriptOnly()}
        >
          {t.analyzeText}
        </GlassButton>
      </div>

      {/* Extracted Structured Preview */}
      {extracted && (
        <div className="p-3 rounded-3 mt-2" style={{ background: 'rgba(24, 213, 245, 0.08)', border: '1px solid rgba(24, 213, 245, 0.3)' }}>
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 small">
            <span className="text-info fw-bold">
              Detected: {extracted.canonicalIssueClass || 'NEEDS CLARIFICATION'} ({extracted.languageDetected})
            </span>
            <span className="badge bg-warning bg-opacity-25 text-warning">
              Suggested Severity: {extracted.suggestedSeverity}
            </span>
          </div>
          <div className="small text-white mb-1"><strong>Draft Title:</strong> {extracted.suggestedTitle}</div>
          <div className="small text-secondary mb-2"><strong>Normalized:</strong> {extracted.normalizedDescription}</div>

          {gpsConflict && (
            <div className="alert alert-warning py-1 px-2 small mb-2">
              Spoken street/landmark differs from your current GPS lock. Please verify pin location below.
            </div>
          )}

          {(extracted.clarificationPrompts || []).length > 0 && (
            <div className="small text-warning mb-2">
              {(extracted.clarificationPrompts as any[]).map((c, idx) => (
                <div key={idx}>• {uiLang === 'ta' ? c.ta : c.en}</div>
              ))}
            </div>
          )}

          <GlassButton
            type="button"
            variant="success"
            size="xs"
            icon="check2-all"
            onClick={() =>
              onApplyDraft({
                category: (extracted.incidentCategory || 'other') as IncidentCategory,
                title: extracted.suggestedTitle || '',
                description: extracted.normalizedDescription || transcript,
                isEmergencySuggested: extracted.suggestedSeverity === 'CRITICAL',
                locationHints: extracted.locationHints,
                transcriptionId,
              })
            }
          >
            {t.apply}
          </GlassButton>
        </div>
      )}
    </div>
  );
};
