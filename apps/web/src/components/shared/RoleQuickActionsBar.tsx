// ============================================================
// Civiora — Role-Specific Quick Actions & AI Assistant Prompts Bar
// Displays ONLY actions and prompts permitted for the active role.
// ============================================================

import React from 'react';
import { Sparkles } from 'lucide-react';
import { GlassSurface, GlassButton } from '../../design-system/components';
import { useIntelligenceStore } from '../../stores/intelligenceStore';

export interface RoleQuickAction {
  id: string;
  label: string;
  icon: string;
  variant?: 'primary' | 'secondary' | 'ice' | 'success' | 'danger';
  onClick: () => void;
}

interface RoleQuickActionsBarProps {
  actions: RoleQuickAction[];
  aiPrompts?: string[];
}

export const RoleQuickActionsBar: React.FC<RoleQuickActionsBarProps> = ({ actions, aiPrompts = [] }) => {
  const { setOpen, sendPrompt } = useIntelligenceStore();

  if (actions.length === 0 && aiPrompts.length === 0) return null;

  return (
    <GlassSurface
      tier="strong"
      depth="subtle"
      className="p-3 mb-4"
      style={{
        borderRadius: '18px',
        background: 'rgba(11, 18, 36, 0.72)',
        border: '1px solid rgba(130, 160, 220, 0.18)',
      }}
    >
      <div className="d-flex flex-column flex-xl-row align-items-xl-center justify-content-between gap-3">
        {actions.length > 0 && (
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="text-uppercase fw-bold me-1" style={{ fontSize: '0.68rem', color: '#94A3B8', letterSpacing: '0.08em' }}>
              Quick Actions
            </span>
            {actions.map((act) => (
              <GlassButton
                key={act.id}
                type="button"
                variant={act.variant || 'secondary'}
                size="xs"
                onClick={act.onClick}
                className="d-inline-flex align-items-center gap-1"
              >
                <i className={`bi ${act.icon}`} />
                <span>{act.label}</span>
              </GlassButton>
            ))}
          </div>
        )}

        {aiPrompts.length > 0 && (
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span className="d-inline-flex align-items-center gap-1 text-info fw-semibold" style={{ fontSize: '0.72rem' }}>
              <Sparkles size={13} /> Ask Civiora:
            </span>
            {aiPrompts.slice(0, 2).map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="btn btn-xs rounded-pill px-2 py-1"
                style={{
                  background: 'rgba(34, 211, 238, 0.12)',
                  border: '1px solid rgba(34, 211, 238, 0.25)',
                  color: '#DCE8F8',
                  fontSize: '0.7rem',
                }}
                onClick={() => {
                  setOpen(true);
                  void sendPrompt(prompt);
                }}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
      </div>
    </GlassSurface>
  );
};
