import React from 'react';

interface StatusBadgeProps {
  status?: string | null;
  type?: 'status' | 'priority' | 'tier';
  size?: 'sm' | 'md';
}

const STATUS_STYLE_MAP: Record<string, { bg: string; border: string; color: string; label?: string }> = {
  // Resolved / Approved / Success
  resolved: { bg: 'rgba(48, 209, 88, 0.16)', border: 'rgba(48, 209, 88, 0.42)', color: '#30D158' },
  approved: { bg: 'rgba(48, 209, 88, 0.16)', border: 'rgba(48, 209, 88, 0.42)', color: '#30D158' },
  completed: { bg: 'rgba(48, 209, 88, 0.16)', border: 'rgba(48, 209, 88, 0.42)', color: '#30D158' },
  active: { bg: 'rgba(48, 209, 88, 0.14)', border: 'rgba(48, 209, 88, 0.36)', color: '#30D158' },
  available: { bg: 'rgba(48, 209, 88, 0.14)', border: 'rgba(48, 209, 88, 0.36)', color: '#30D158' },
  high: { bg: 'rgba(48, 209, 88, 0.14)', border: 'rgba(48, 209, 88, 0.36)', color: '#30D158' },

  // Info / Verified / In Progress (Royal Sapphire tones)
  verified: { bg: 'rgba(125, 178, 255, 0.18)', border: 'rgba(125, 178, 255, 0.45)', color: '#7DB2FF' },
  accepted: { bg: 'rgba(125, 178, 255, 0.18)', border: 'rgba(125, 178, 255, 0.45)', color: '#E6F0FF' },
  in_progress: { bg: 'rgba(59, 130, 246, 0.22)', border: 'rgba(59, 130, 246, 0.5)', color: '#7DB2FF' },
  assigned: { bg: 'rgba(23, 70, 162, 0.34)', border: 'rgba(125, 178, 255, 0.48)', color: '#E6F0FF' },
  reported: { bg: 'rgba(125, 178, 255, 0.14)', border: 'rgba(125, 178, 255, 0.34)', color: '#E6F0FF' },
  under_review: { bg: 'rgba(59, 130, 246, 0.18)', border: 'rgba(125, 178, 255, 0.42)', color: '#7DB2FF' },
  triaged: { bg: 'rgba(59, 130, 246, 0.18)', border: 'rgba(125, 178, 255, 0.42)', color: '#7DB2FF' },

  // Warning / Pending Completion / Paused / Rework
  completion_submitted: { bg: 'rgba(255, 159, 10, 0.18)', border: 'rgba(255, 159, 10, 0.45)', color: '#FFB340', label: 'Awaiting Approval' },
  awaiting_verification: { bg: 'rgba(255, 159, 10, 0.18)', border: 'rgba(255, 159, 10, 0.45)', color: '#FFB340', label: 'Pending Review' },
  paused: { bg: 'rgba(255, 159, 10, 0.16)', border: 'rgba(255, 159, 10, 0.40)', color: '#FF9F0A' },
  rework_required: { bg: 'rgba(255, 107, 53, 0.18)', border: 'rgba(255, 107, 53, 0.45)', color: '#FF8A5B', label: 'Rework Required' },
  reopened: { bg: 'rgba(255, 159, 10, 0.18)', border: 'rgba(255, 159, 10, 0.45)', color: '#FF9F0A' },
  medium: { bg: 'rgba(255, 159, 10, 0.16)', border: 'rgba(255, 159, 10, 0.40)', color: '#FF9F0A' },
  busy: { bg: 'rgba(255, 159, 10, 0.16)', border: 'rgba(255, 159, 10, 0.40)', color: '#FF9F0A' },

  // Critical / Blocked / Rejected
  critical: { bg: 'rgba(255, 69, 58, 0.20)', border: 'rgba(255, 69, 58, 0.50)', color: '#FF6961' },
  blocked: { bg: 'rgba(255, 69, 58, 0.20)', border: 'rgba(255, 69, 58, 0.50)', color: '#FF6961' },
  declined: { bg: 'rgba(255, 69, 58, 0.18)', border: 'rgba(255, 69, 58, 0.45)', color: '#FF6961' },
  rejected: { bg: 'rgba(255, 69, 58, 0.18)', border: 'rgba(255, 69, 58, 0.45)', color: '#FF6961' },
  cancelled: { bg: 'rgba(148, 163, 184, 0.16)', border: 'rgba(148, 163, 184, 0.35)', color: '#94A3B8' },
  suspended: { bg: 'rgba(255, 69, 58, 0.18)', border: 'rgba(255, 69, 58, 0.45)', color: '#FF6961' },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, type = 'status', size = 'sm' }) => {
  const key = (status || 'unknown').toLowerCase().replace(/\s+/g, '_');
  let style = STATUS_STYLE_MAP[key];

  if (type === 'priority' && key === 'high') {
    style = { bg: 'rgba(255, 146, 43, 0.18)', border: 'rgba(255, 146, 43, 0.45)', color: '#FFA94D' };
  } else if (type === 'priority' && key === 'low') {
    style = { bg: 'rgba(48, 209, 88, 0.14)', border: 'rgba(48, 209, 88, 0.35)', color: '#30D158' };
  }

  const resolved = style || {
    bg: 'rgba(148, 163, 184, 0.14)',
    border: 'rgba(148, 163, 184, 0.32)',
    color: '#CBD5E1',
  };

  const displayText = resolved.label || (status || 'Unknown').replace(/_/g, ' ');

  return (
    <span
      className="d-inline-flex align-items-center gap-1 rounded-pill fw-semibold text-uppercase"
      style={{
        background: resolved.bg,
        border: `1px solid ${resolved.border}`,
        color: resolved.color,
        padding: size === 'sm' ? '2px 10px' : '4px 12px',
        fontSize: size === 'sm' ? '0.68rem' : '0.75rem',
        letterSpacing: '0.04em',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        className="rounded-circle"
        style={{ width: 6, height: 6, background: resolved.color, display: 'inline-block' }}
      />
      {displayText}
    </span>
  );
};
