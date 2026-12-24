// ============================================================
// Civiora Intelligence — Server-Sent Events (SSE) Streamer
// Formats genuine backend orchestration state & tokens for React UI
// ============================================================

import type { Response } from 'express';
import type { AgentStreamEvent } from '@civicpulse/shared';

export class IntelligenceStreamWriter {
  private closed = false;

  constructor(private readonly res: Response) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    res.on('close', () => {
      this.closed = true;
    });
  }

  send(event: AgentStreamEvent): void {
    if (this.closed || this.res.writableEnded) return;
    try {
      this.res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      this.closed = true;
    }
  }

  end(): void {
    if (this.closed || this.res.writableEnded) return;
    this.closed = true;
    this.res.end();
  }
}
