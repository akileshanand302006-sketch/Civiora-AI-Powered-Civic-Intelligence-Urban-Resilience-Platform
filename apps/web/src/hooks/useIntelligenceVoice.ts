// ============================================================
// Civiora Intelligence — Voice Controller Hook
// Supports LiveKit WebRTC when backend room credentials exist,
// plus Web Speech API STT/TTS with genuine Web Audio AnalyserNode
// energy metering and barge-in interruption handling.
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { api } from '../services/api';
import { useIntelligenceStore } from '../stores/intelligenceStore';

interface VoiceHookResult {
  isListening: boolean;
  isSpeaking: boolean;
  voiceMode: 'livekit_webrtc' | 'web_speech_hybrid';
  transcript: string;
  voiceError: string | null;
  micActive: boolean;
  startListening: (onFinalTranscript: (text: string) => void) => Promise<void>;
  stopListening: () => void;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
}

export function useIntelligenceVoice(): VoiceHookResult {
  const { setAgentState, setAudioLevel } = useIntelligenceStore();
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'livekit_webrtc' | 'web_speech_hybrid'>('web_speech_hybrid');
  const [transcript, setTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const roomRef = useRef<Room | null>(null);

  const cleanupAudioMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, [setAudioLevel]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setAudioLevel(0);
  }, [setAudioLevel]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (roomRef.current) {
      void roomRef.current.disconnect();
      roomRef.current = null;
    }
    cleanupAudioMeter();
    setIsListening(false);
    setAgentState('idle', 'Ready');
  }, [cleanupAudioMeter, setAgentState]);

  useEffect(() => {
    return () => {
      cleanupAudioMeter();
      if (roomRef.current) void roomRef.current.disconnect();
    };
  }, [cleanupAudioMeter]);

  const startAudioMeter = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = mediaStream;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(mediaStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) sum += data[i]!;
      const avg = sum / Math.max(1, data.length) / 180;
      setAudioLevel(avg);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [setAudioLevel]);

  const startListening = useCallback(
    async (onFinalTranscript: (text: string) => void) => {
      setVoiceError(null);
      // Barge-in: interrupt any active TTS utterance immediately when user triggers mic
      stopSpeaking();

      try {
        await startAudioMeter();

        // Check if backend LiveKit WebRTC voice room is configured
        try {
          const tokenRes = await api.post('/intelligence/voice/token', {});
          const cfg = tokenRes.data?.data;
          if (cfg?.configured && cfg?.token && cfg?.livekitUrl) {
            setVoiceMode('livekit_webrtc');
            const room = new Room();
            roomRef.current = room;
            room.on(RoomEvent.Disconnected, () => stopListening());
            await room.connect(cfg.livekitUrl, cfg.token);
            await room.localParticipant.setMicrophoneEnabled(true);
          } else {
            setVoiceMode('web_speech_hybrid');
          }
        } catch {
          setVoiceMode('web_speech_hybrid');
        }

        const SpeechRecognition =
          (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

        if (!SpeechRecognition) {
          setIsListening(true);
          setAgentState('listening', 'Mic active (use text composer if browser STT unavailable)');
          return;
        }

        const recognition = new SpeechRecognition();
        recognition.lang = 'en-IN';
        recognition.interimResults = true;
        recognition.continuous = false;
        recognitionRef.current = recognition;

        let captured = '';
        recognition.onresult = (event: any) => {
          let interim = '';
          let finalStr = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (res.isFinal) finalStr += res[0].transcript;
            else interim += res[0].transcript;
          }
          captured = (finalStr || interim).trim();
          setTranscript(captured);
          if (finalStr.trim()) {
            stopListening();
            onFinalTranscript(finalStr.trim());
          }
        };

        recognition.onerror = (ev: any) => {
          setVoiceError(ev?.error === 'not-allowed' ? 'Microphone permission denied' : `Voice error: ${ev?.error || 'unavailable'}`);
          stopListening();
        };

        recognition.onend = () => {
          if (captured && isListening) {
            onFinalTranscript(captured);
          }
          stopListening();
        };

        setIsListening(true);
        setAgentState('listening', 'Listening...');
        recognition.start();
      } catch (err: any) {
        cleanupAudioMeter();
        setIsListening(false);
        setVoiceError(err?.message || 'Unable to access microphone');
        setAgentState('error', 'Microphone blocked');
      }
    },
    [cleanupAudioMeter, isListening, setAgentState, startAudioMeter, stopListening, stopSpeaking],
  );

  const speakText = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
      stopSpeaking();
      const plain = text.replace(/[*_`#]/g, '').slice(0, 600);
      const utterance = new SpeechSynthesisUtterance(plain);
      utterance.rate = 1.04;
      utterance.onstart = () => {
        setIsSpeaking(true);
        setAgentState('speaking', 'Speaking...');
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setAudioLevel(0);
        setAgentState('completed', 'Ready');
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        setAudioLevel(0);
      };
      window.speechSynthesis.speak(utterance);
    },
    [setAgentState, setAudioLevel, stopSpeaking],
  );

  return {
    isListening,
    isSpeaking,
    voiceMode,
    transcript,
    voiceError,
    micActive: isListening,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  };
}
