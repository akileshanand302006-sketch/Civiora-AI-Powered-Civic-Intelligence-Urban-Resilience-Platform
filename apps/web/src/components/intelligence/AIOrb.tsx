// ============================================================
// Civiora Intelligence — Siri-Inspired State & Audio-Reactive AI Orb
// ============================================================

import React from 'react';
import type { AgentUiState } from '@civicpulse/shared';
import './AIOrb.css';

interface AIOrbProps {
  state: AgentUiState;
  size?: number;
  audioLevel?: number; // real 0..1 amplitude from AnalyserNode during listening/speaking
  paused?: boolean;
}

export const AIOrb: React.FC<AIOrbProps> = React.memo(
  ({ state, size = 34, audioLevel = 0, paused = false }) => {
    const isReactive = state === 'listening' || state === 'speaking';
    const dynamicScale = isReactive ? 1 + Math.min(0.28, audioLevel * 0.32) : 1;

    return (
      <div
        className={`civiora-orb-shell civiora-orb--${state}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <div
          className="civiora-orb-halo"
          style={{
            background:
              state === 'waiting_approval'
                ? 'radial-gradient(circle, rgba(245, 158, 11, 0.58) 0%, transparent 70%)'
                : state === 'error'
                ? 'radial-gradient(circle, rgba(239, 68, 68, 0.58) 0%, transparent 70%)'
                : state === 'completed'
                ? 'radial-gradient(circle, rgba(34, 197, 94, 0.52) 0%, transparent 70%)'
                : 'radial-gradient(circle, rgba(34, 211, 238, 0.52) 0%, rgba(167, 139, 250, 0.32) 48%, transparent 72%)',
            transform: `scale(${dynamicScale})`,
            opacity: paused && state === 'idle' ? 0.35 : 0.78,
          }}
        />
        <div
          className="civiora-orb-core"
          style={{
            transform: isReactive ? `scale(${dynamicScale})` : undefined,
            transition: 'transform 90ms linear',
          }}
        >
          <div
            className="civiora-orb-aurora"
            style={paused && state === 'idle' ? { animationPlayState: 'paused' } : undefined}
          />
          <div className="civiora-orb-glass-highlight" />
        </div>
        <div
          className="civiora-orb-ring"
          style={
            isReactive
              ? {
                  opacity: Math.max(0.35, Math.min(1, 0.35 + audioLevel * 0.7)),
                  transform: `scale(${1.05 + audioLevel * 0.38})`,
                  borderColor: state === 'listening' ? '#22D3EE' : '#A78BFA',
                }
              : undefined
          }
        />
      </div>
    );
  },
);

AIOrb.displayName = 'AIOrb';
