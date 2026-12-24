// ============================================================
// Civiora Intelligence — Optional LiveKit WebRTC Voice Service
// Issues short-lived participant tokens on backend only;
// gracefully reports Web Speech fallback availability when unconfigured.
// ============================================================

import { AccessToken } from 'livekit-server-sdk';
import { env } from '../../../config/env.js';
import type { JwtPayload } from '../../../middleware/authenticate.js';
import { getCanonicalActorRole } from './permission.service.js';
import { isVoiceConfigured } from './context.service.js';

export interface VoiceCapabilityStatus {
  livekitConfigured: boolean;
  livekitUrl: string | null;
  speechRecognitionFallbackSupported: boolean;
  mode: 'livekit_webrtc' | 'web_speech_hybrid';
}

export function getVoiceStatus(): VoiceCapabilityStatus {
  const configured = isVoiceConfigured();
  return {
    livekitConfigured: configured,
    livekitUrl: configured ? env.LIVEKIT_URL : null,
    speechRecognitionFallbackSupported: true,
    mode: configured ? 'livekit_webrtc' : 'web_speech_hybrid',
  };
}

export async function createVoiceSessionToken(actor: JwtPayload, conversationId?: string) {
  const configured = isVoiceConfigured();
  if (!configured) {
    return {
      configured: false,
      mode: 'web_speech_hybrid' as const,
      roomName: null,
      token: null,
      livekitUrl: null,
      expiresInSeconds: 0,
    };
  }

  const roomName = `civiora-ai-${actor.org}-${actor.sub.slice(-6)}-${conversationId ? conversationId.slice(-6) : 'main'}`;
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: actor.sub,
    name: actor.email,
    ttl: '15m',
    metadata: JSON.stringify({
      role: getCanonicalActorRole(actor),
      organizationId: actor.org,
    }),
  });
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const token = await at.toJwt();
  return {
    configured: true,
    mode: 'livekit_webrtc' as const,
    roomName,
    token,
    livekitUrl: env.LIVEKIT_URL,
    expiresInSeconds: 900,
  };
}
