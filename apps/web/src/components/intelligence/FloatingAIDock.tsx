// ============================================================
// Civiora Intelligence — Siri-Inspired Liquid Glass Dock & Panel
// Smooth Framer Motion capsule-to-panel morphing anchored cleanly
// at bottom center without modifying the rotating Earth background.
// ============================================================

import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Download,
  History,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useLocationStore } from '../../stores/locationStore';
import { useIntelligenceStore } from '../../stores/intelligenceStore';
import { useIntelligenceVoice } from '../../hooks/useIntelligenceVoice';
import { GlassSurface } from '../../design-system/components';
import { API_BASE_URL, getStoredAccessToken } from '../../services/api';
import { AIOrb } from './AIOrb';
import { IntelligenceChatView } from './IntelligenceChatView';

export const FloatingAIDock: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthStore();
  const { selectedLocation, openAuthGate } = useLocationStore();
  const {
    isOpen,
    isWidePanel,
    agentState,
    stateLabel,
    audioLevel,
    activeConversationId,
    conversations,
    serverContext,
    setOpen,
    toggleWidePanel,
    setAppContext,
    bootstrap,
    refreshConversations,
    selectConversation,
    startNewConversation,
    deleteConversation,
    sendPrompt,
    resetOnLogout,
  } = useIntelligenceStore();

  const { isListening, startListening, stopListening } = useIntelligenceVoice();
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClearId, setConfirmClearId] = useState<string | null>(null);

  // Sync live route & selected location into application context
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const incParam = params.get('incident') || undefined;
    setAppContext({
      currentRoute: location.pathname,
      currentPage: location.pathname === '/' ? 'City Overview' : location.pathname.replace('/', ''),
      ...(incParam ? { selectedIncidentId: incParam } : {}),
      location: selectedLocation
        ? {
            latitude: selectedLocation.latitude,
            longitude: selectedLocation.longitude,
            city: selectedLocation.city,
            district: selectedLocation.district,
            formattedAddress: selectedLocation.formattedAddress,
          }
        : undefined,
    });
  }, [location.pathname, location.search, selectedLocation, setAppContext]);

  // Hydrate backend context & tools on authentication
  useEffect(() => {
    if (isAuthenticated) {
      void bootstrap();
    } else {
      resetOnLogout();
    }
  }, [isAuthenticated, bootstrap, resetOnLogout]);

  // Hide floating dock when already on the dedicated /intelligence workspace
  if (location.pathname.startsWith('/intelligence')) {
    return null;
  }

  const handleDockActivate = () => {
    if (!isAuthenticated) {
      openAuthGate('Sign in to access Civiora Intelligence AI Operations Assistant.', '/intelligence');
      return;
    }
    setOpen(true);
  };

  const handleVoiceShortcut = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAuthenticated) {
      openAuthGate('Sign in to use voice commands with Civiora Intelligence.', '/intelligence');
      return;
    }
    if (isListening) {
      stopListening();
      return;
    }
    setOpen(true);
    await startListening((text) => {
      void sendPrompt(text);
    });
  };

  const handleExportConversation = async () => {
    if (!activeConversationId) return;
    const token = getStoredAccessToken();
    const res = await fetch(
      `${API_BASE_URL}/intelligence/conversations/${encodeURIComponent(activeConversationId)}/export`,
      {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `civiora-conversation-${activeConversationId.slice(-8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="position-fixed bottom-0 start-50 translate-middle-x mb-3 px-2 d-flex flex-column align-items-center pointer-events-none"
      style={{ zIndex: 995, width: '100%', maxWidth: isWidePanel ? '760px' : '560px' }}
    >
      <AnimatePresence mode="wait">
        {!isOpen ? (
          /* ── Compact Siri-Inspired Liquid Glass Capsule ──────────── */
          <motion.div
            key="civiora-ai-capsule"
            layoutId="civiora-intelligence-shell"
            initial={{ opacity: 0, y: 20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            className="pointer-events-auto"
          >
            <div
              role="button"
              tabIndex={0}
              onClick={handleDockActivate}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') handleDockActivate();
              }}
              aria-label="Open Civiora Intelligence Assistant"
              style={{
                cursor: 'pointer',
                borderRadius: '999px',
                padding: '2px',
                background:
                  'linear-gradient(110deg, rgba(34,211,238,0.55), rgba(59,130,246,0.45), rgba(167,139,250,0.55))',
                boxShadow:
                  '0 18px 46px -10px rgba(5, 8, 23, 0.85), 0 0 28px rgba(59, 130, 246, 0.28)',
              }}
            >
              <GlassSurface
                tier="ultra"
                depth="3d"
                refraction
                borderRadius={999}
                distortionScale={-42}
                displace={0.38}
                backgroundOpacity={0.28}
                className="d-flex align-items-center gap-2 gap-sm-3 px-3 py-2"
                style={{
                  borderRadius: '999px',
                  background: 'rgba(11, 18, 36, 0.84)',
                  border: '1px solid rgba(220, 232, 248, 0.16)',
                }}
              >
                <AIOrb state={agentState} size={32} audioLevel={audioLevel} paused={!isAuthenticated && agentState === 'idle'} />

                <div className="d-flex flex-column lh-sm pe-1">
                  <div className="d-flex align-items-center gap-1">
                    <span className="fw-bold text-white" style={{ fontSize: '0.84rem', letterSpacing: '-0.01em' }}>
                      Ask Civiora
                    </span>
                    <Sparkles size={12} className="text-info" />
                  </div>
                  <span style={{ fontSize: '0.67rem', color: '#94A3B8' }}>
                    {isAuthenticated
                      ? `${serverContext?.roleLabel || 'Operations'} • ${stateLabel}`
                      : 'Sign in for AI Command'}
                  </span>
                </div>

                <div className="d-flex align-items-center gap-1 ps-1">
                  <button
                    type="button"
                    className="btn btn-sm rounded-circle p-1 border-0 d-inline-flex align-items-center justify-content-center"
                    style={{
                      width: 30,
                      height: 30,
                      background: isListening ? 'rgba(34, 211, 238, 0.24)' : 'rgba(255, 255, 255, 0.08)',
                      color: isListening ? '#22D3EE' : '#DCE8F8',
                    }}
                    title="Voice command"
                    onClick={handleVoiceShortcut}
                  >
                    {isListening ? <MicOff size={14} /> : <Mic size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm rounded-circle p-1 border-0 d-inline-flex align-items-center justify-content-center"
                    style={{
                      width: 30,
                      height: 30,
                      background: 'rgba(59, 130, 246, 0.22)',
                      color: '#DCE8F8',
                    }}
                    title="Expand AI panel"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDockActivate();
                    }}
                  >
                    <Maximize2 size={13} />
                  </button>
                </div>
              </GlassSurface>
            </div>
          </motion.div>
        ) : (
          /* ── Expanded Morphing Liquid Glass Conversation Panel ────── */
          <motion.div
            key="civiora-ai-panel"
            layoutId="civiora-intelligence-shell"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="pointer-events-auto w-100"
          >
            <div
              style={{
                borderRadius: '26px',
                padding: '1.5px',
                background:
                  'linear-gradient(135deg, rgba(34,211,238,0.45), rgba(59,130,246,0.3), rgba(167,139,250,0.42))',
                boxShadow: '0 28px 70px -12px rgba(5, 8, 23, 0.92), 0 0 42px rgba(59, 130, 246, 0.25)',
              }}
            >
              <GlassSurface
                tier="ultra"
                depth="3d"
                borderRadius={26}
                backgroundOpacity={0.32}
                className="d-flex flex-column overflow-hidden"
                style={{
                  borderRadius: '25px',
                  height: 'min(74vh, 620px)',
                  background: 'rgba(11, 18, 36, 0.88)',
                  backdropFilter: 'blur(24px)',
                  WebkitBackdropFilter: 'blur(24px)',
                }}
              >
                {/* Header */}
                <div
                  className="d-flex align-items-center justify-content-between px-3 py-2 border-bottom"
                  style={{ borderColor: 'rgba(130, 160, 220, 0.16)' }}
                >
                  <div className="d-flex align-items-center gap-2">
                    <AIOrb state={agentState} size={30} audioLevel={audioLevel} />
                    <div>
                      <div className="fw-bold text-white d-flex align-items-center gap-2" style={{ fontSize: '0.86rem' }}>
                        <span>Civiora Intelligence</span>
                        <span
                          className="badge rounded-pill"
                          style={{
                            fontSize: '0.62rem',
                            background: 'rgba(34, 211, 238, 0.16)',
                            color: '#22D3EE',
                          }}
                        >
                          {stateLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                        {serverContext?.roleLabel || 'Municipal Operations'} •{' '}
                        {serverContext?.organizationName || 'Verified Scope'}
                      </div>
                    </div>
                  </div>

                  <div className="d-flex align-items-center gap-1">
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 rounded-circle text-light opacity-75"
                      title="Conversation history"
                      onClick={() => setShowHistory((v) => !v)}
                    >
                      <History size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 rounded-circle text-light opacity-75"
                      title="New thread"
                      onClick={() => {
                        startNewConversation();
                        setShowHistory(false);
                      }}
                    >
                      <Plus size={15} />
                    </button>
                    {activeConversationId && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm border-0 p-1 rounded-circle text-light opacity-75"
                          title="Export conversation (.md)"
                          onClick={() => void handleExportConversation()}
                        >
                          <Download size={14} />
                        </button>
                        {confirmClearId === activeConversationId ? (
                          <button
                            type="button"
                            className="btn btn-xs btn-danger rounded-pill px-2 py-0"
                            style={{ fontSize: '0.66rem' }}
                            onClick={() => {
                              void deleteConversation(activeConversationId);
                              setConfirmClearId(null);
                            }}
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm border-0 p-1 rounded-circle text-danger opacity-75"
                            title="Delete thread"
                            onClick={() => setConfirmClearId(activeConversationId)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 rounded-circle text-light opacity-75 d-none d-md-inline-flex"
                      title={isWidePanel ? 'Compact panel' : 'Expand panel width'}
                      onClick={toggleWidePanel}
                    >
                      {isWidePanel ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline-info rounded-pill px-2 py-0 ms-1"
                      style={{ fontSize: '0.68rem' }}
                      onClick={() => {
                        setOpen(false);
                        navigate('/intelligence');
                      }}
                    >
                      Workspace
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 rounded-circle text-light opacity-75 ms-1"
                      title="Minimize assistant"
                      onClick={() => setOpen(false)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {/* Collapsible Conversation History Drawer */}
                {showHistory && (
                  <div
                    className="p-2 border-bottom"
                    style={{
                      maxHeight: '185px',
                      overflowY: 'auto',
                      background: 'rgba(5, 8, 23, 0.78)',
                      borderColor: 'rgba(130, 160, 220, 0.16)',
                    }}
                  >
                    <div className="input-group input-group-sm mb-2">
                      <span className="input-group-text bg-transparent border-secondary border-opacity-25 text-secondary">
                        <Search size={12} />
                      </span>
                      <input
                        type="text"
                        className="form-control bg-transparent border-secondary border-opacity-25 text-white"
                        placeholder="Search conversations..."
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          void refreshConversations(e.target.value);
                        }}
                      />
                    </div>
                    {conversations.length === 0 ? (
                      <div className="small text-secondary px-2 py-1">No saved conversations yet.</div>
                    ) : (
                      <div className="d-flex flex-column gap-1">
                        {conversations.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className={`btn btn-sm text-start d-flex justify-content-between align-items-center rounded-3 ${
                              c.id === activeConversationId ? 'btn-primary bg-opacity-25 text-white' : 'text-light'
                            }`}
                            style={{ fontSize: '0.75rem' }}
                            onClick={() => {
                              void selectConversation(c.id);
                              setShowHistory(false);
                            }}
                          >
                            <span className="text-truncate me-2">{c.title}</span>
                            <span style={{ fontSize: '0.66rem', color: '#94A3B8' }}>
                              {c.messageCount} msgs
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <IntelligenceChatView compact />
              </GlassSurface>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
