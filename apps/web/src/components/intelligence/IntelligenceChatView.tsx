// ============================================================
// Civiora Intelligence — Shared Conversation & Tool Timeline UI
// Used identically by ExpandedAIPanel and /intelligence workspace
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Mic,
  MicOff,
  Paperclip,
  RefreshCw,
  Send,
  Square,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { useIntelligenceVoice } from '../../hooks/useIntelligenceVoice';
import { GenerativeUIRenderer } from './GenerativeUIRenderer';
import { AIOrb } from './AIOrb';

interface IntelligenceChatViewProps {
  compact?: boolean;
}

export const IntelligenceChatView: React.FC<IntelligenceChatViewProps> = ({ compact = false }) => {
  const {
    messages,
    isStreaming,
    agentState,
    stateLabel,
    audioLevel,
    serverContext,
    errorMessage,
    sendPrompt,
    cancelStream,
  } = useIntelligenceStore();

  const {
    isListening,
    isSpeaking,
    voiceMode,
    transcript,
    voiceError,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  } = useIntelligenceVoice();

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Array<{ name: string; mimeType: string; sizeBytes?: number }>>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedToolMsgId, setExpandedToolMsgId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    if (transcript && isListening) {
      setInput(transcript);
    }
  }, [transcript, isListening]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = input.trim();
    if (!text || isStreaming) return;
    const filesToSend = attachments;
    setInput('');
    setAttachments([]);
    await sendPrompt(text, filesToSend.length > 0 ? filesToSend : undefined);
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleRegenerate = async (assistantIndex: number) => {
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user') {
        await sendPrompt(messages[i]!.content);
        break;
      }
    }
  };

  const prompts = serverContext?.suggestedPrompts || [
    'Show dashboard operational KPIs',
    'List unresolved civic reports',
    'Generate a monthly report in PDF',
  ];

  return (
    <div className="d-flex flex-column h-100 min-h-0">
      {/* Live Message Stream */}
      <div
        className="flex-grow-1 overflow-y-auto px-3 py-3"
        style={{ scrollbarWidth: 'thin', minHeight: compact ? '220px' : '320px' }}
      >
        {messages.length === 0 ? (
          <div className="text-center py-4 px-2">
            <div className="d-flex justify-content-center mb-3">
              <AIOrb state={agentState} size={compact ? 48 : 64} audioLevel={audioLevel} />
            </div>
            <h6 className="fw-bold text-white mb-1">
              Civiora Intelligence{serverContext?.roleLabel ? ` • ${serverContext.roleLabel}` : ''}
            </h6>
            <p className="small mb-3" style={{ color: '#94A3B8', maxWidth: 420, margin: '0 auto' }}>
              Role-scoped municipal command assistant connected to real MongoDB records, workflow approvals, and 8-format reports.
            </p>
            <div className="d-flex flex-wrap justify-content-center gap-2">
              {prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="btn btn-sm rounded-pill px-3 py-1 text-start"
                  style={{
                    background: 'rgba(16, 27, 49, 0.78)',
                    border: '1px solid rgba(59, 130, 246, 0.28)',
                    color: '#DCE8F8',
                    fontSize: '0.75rem',
                  }}
                  onClick={() => void sendPrompt(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-3">
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const hasTools = Boolean(msg.toolSteps && msg.toolSteps.length > 0);
              const toolsExpanded = expandedToolMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`d-flex flex-column ${isUser ? 'align-items-end' : 'align-items-start'}`}
                >
                  <div
                    className="px-3 py-2 rounded-4"
                    style={{
                      maxWidth: isUser ? '84%' : '96%',
                      background: isUser
                        ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.42), rgba(34, 211, 238, 0.24))'
                        : 'rgba(11, 18, 36, 0.78)',
                      border: isUser
                        ? '1px solid rgba(125, 178, 255, 0.42)'
                        : '1px solid rgba(130, 160, 220, 0.18)',
                      color: '#F4F7FF',
                    }}
                  >
                    {!isUser && hasTools && (
                      <div className="mb-2">
                        <button
                          type="button"
                          className="btn btn-xs d-inline-flex align-items-center gap-1 px-2 py-1 rounded-pill"
                          style={{
                            background: 'rgba(34, 211, 238, 0.12)',
                            border: '1px solid rgba(34, 211, 238, 0.25)',
                            color: '#22D3EE',
                            fontSize: '0.68rem',
                          }}
                          onClick={() => setExpandedToolMsgId(toolsExpanded ? null : msg.id)}
                        >
                          <Wrench size={11} />
                          <span>{msg.toolSteps!.length} tool step(s)</span>
                          {toolsExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                        </button>
                        {toolsExpanded && (
                          <div
                            className="mt-2 p-2 rounded-3 d-flex flex-column gap-1"
                            style={{ background: 'rgba(5, 8, 23, 0.68)', fontSize: '0.72rem' }}
                          >
                            {msg.toolSteps!.map((step) => (
                              <div key={step.id} className="d-flex justify-content-between gap-2">
                                <span className="text-info fw-semibold">{step.toolName}</span>
                                <span style={{ color: step.status === 'failed' ? '#EF4444' : '#94A3B8' }}>
                                  {step.summary}
                                  {step.durationMs !== undefined ? ` (${step.durationMs}ms)` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.86rem', lineHeight: 1.5 }}>
                      {msg.content || (isStreaming && !isUser ? 'Analyzing live municipal records...' : '')}
                    </div>

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="d-flex flex-wrap gap-1 mt-2">
                        {msg.attachments.map((att) => (
                          <span
                            key={att.name}
                            className="badge bg-secondary bg-opacity-25 text-light"
                            style={{ fontSize: '0.68rem' }}
                          >
                            <Paperclip size={10} className="me-1" />
                            {att.name}
                          </span>
                        ))}
                      </div>
                    )}

                    <GenerativeUIRenderer cards={msg.uiCards} />

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="d-flex flex-wrap gap-1 mt-2 pt-2 border-top border-secondary border-opacity-25">
                        {msg.sources.map((src) => (
                          <span
                            key={`${src.type}_${src.id}`}
                            className="badge bg-dark bg-opacity-50 border border-secondary border-opacity-25 text-info"
                            style={{ fontSize: '0.65rem' }}
                          >
                            {src.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {!isUser && msg.content && (
                    <div className="d-flex align-items-center gap-2 mt-1 ps-1">
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        style={{ color: '#94A3B8', fontSize: '0.7rem' }}
                        onClick={() => void handleCopy(msg.id, msg.content)}
                        title="Copy response"
                      >
                        {copiedId === msg.id ? <Check size={12} className="text-success" /> : <Copy size={12} />}
                      </button>
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        style={{ color: '#94A3B8', fontSize: '0.7rem' }}
                        onClick={() => void handleRegenerate(idx)}
                        title="Regenerate response"
                      >
                        <RefreshCw size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        style={{ color: isSpeaking ? '#22D3EE' : '#94A3B8', fontSize: '0.7rem' }}
                        onClick={() => (isSpeaking ? stopSpeaking() : speakText(msg.content))}
                        title={isSpeaking ? 'Stop speaking' : 'Read aloud'}
                      >
                        {isSpeaking ? <VolumeX size={12} /> : <Volume2 size={12} />}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Voice / Error Status Ribbon */}
      {(voiceError || errorMessage || isListening) && (
        <div
          className="px-3 py-1 d-flex align-items-center justify-content-between"
          style={{
            background: voiceError || errorMessage ? 'rgba(239, 68, 68, 0.14)' : 'rgba(34, 211, 238, 0.12)',
            fontSize: '0.72rem',
            color: voiceError || errorMessage ? '#FCA5A5' : '#22D3EE',
          }}
        >
          <span>
            {voiceError ||
              errorMessage ||
              `Microphone Active (${voiceMode === 'livekit_webrtc' ? 'LiveKit WebRTC' : 'Web Speech'}) — Speak your request`}
          </span>
          {isListening && (
            <button type="button" className="btn btn-link btn-sm p-0 text-info" onClick={stopListening}>
              Stop Mic
            </button>
          )}
        </div>
      )}

      {/* Attached Files Preview */}
      {attachments.length > 0 && (
        <div className="px-3 pt-2 d-flex flex-wrap gap-1">
          {attachments.map((att, idx) => (
            <span
              key={`${att.name}_${idx}`}
              className="badge bg-primary bg-opacity-25 text-info d-inline-flex align-items-center gap-1"
            >
              {att.name}
              <button
                type="button"
                className="btn-close btn-close-white ms-1"
                style={{ fontSize: '0.5rem' }}
                aria-label="Remove attachment"
                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
              />
            </span>
          ))}
        </div>
      )}

      {/* Glass Input Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-2 p-sm-3 border-top"
        style={{ borderColor: 'rgba(130, 160, 220, 0.16)' }}
      >
        <div
          className="d-flex align-items-center gap-2 px-2 py-1 rounded-pill"
          style={{
            background: 'rgba(5, 8, 23, 0.72)',
            border: '1px solid rgba(130, 160, 220, 0.25)',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            className="d-none"
            accept="image/*,.pdf,.csv,.json,.txt"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setAttachments((prev) => [
                  ...prev.slice(0, 4),
                  { name: f.name, mimeType: f.type || 'application/octet-stream', sizeBytes: f.size },
                ]);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn btn-sm rounded-circle p-2 border-0"
            style={{ color: '#A9C5F5' }}
            title="Attach file or evidence reference"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={16} />
          </button>

          <input
            type="text"
            className="form-control form-control-sm border-0 bg-transparent text-white shadow-none"
            placeholder={isStreaming ? stateLabel : 'Ask Civiora to search, assign, analyze, or generate a report...'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />

          <button
            type="button"
            className={`btn btn-sm rounded-circle p-2 border-0 ${isListening ? 'text-info' : ''}`}
            style={{ color: isListening ? '#22D3EE' : '#A9C5F5' }}
            title={isListening ? 'Stop microphone' : 'Activate voice input'}
            onClick={() =>
              isListening
                ? stopListening()
                : void startListening((finalTranscript) => {
                    setInput('');
                    void sendPrompt(finalTranscript);
                  })
            }
          >
            {isListening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>

          {isStreaming ? (
            <button
              type="button"
              className="btn btn-sm btn-danger rounded-circle p-2 d-inline-flex align-items-center justify-content-center"
              onClick={cancelStream}
              title="Stop streaming"
            >
              <Square size={14} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="btn btn-sm btn-primary rounded-circle p-2 d-inline-flex align-items-center justify-content-center"
              title="Send message"
            >
              <Send size={15} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
