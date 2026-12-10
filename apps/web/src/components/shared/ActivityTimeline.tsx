import React from 'react';
import { GlassSurface } from '../../design-system/components';
import { AnimatedContent } from '../reactbits';
import { EmptyState } from './EmptyState';

export interface ActivityTimelineItem {
  id: string;
  title: string;
  subtitle?: string;
  timestamp: string;
  accent?: string;
  icon?: string;
}

export const ActivityTimeline: React.FC<{
  title?: string;
  items: ActivityTimelineItem[];
  emptyMessage?: string;
}> = ({ title = 'Operational Activity Timeline', items, emptyMessage = 'No lifecycle events logged yet.' }) => (
  <GlassSurface tier="medium" depth="subtle" glow className="p-3 p-md-4 h-100" style={{ borderRadius: '18px' }}>
    <h6 className="fw-bold mb-3 d-flex align-items-center gap-2 text-white">
      <i className="bi bi-clock-history text-info" />
      {title}
    </h6>
    {items.length === 0 ? (
      <EmptyState icon="bi-activity" title="No Recent Activity" message={emptyMessage} />
    ) : (
      <AnimatedContent className="d-flex flex-column gap-2" distance={14} stagger={0.04} duration={0.45} trigger="mount">
        {items.map((ev) => (
          <div
            key={ev.id}
            className="d-flex align-items-start gap-2 p-2 rounded-3"
            style={{
              background: 'rgba(9, 23, 71, 0.65)',
              border: '1px solid rgba(125, 178, 255, 0.2)',
            }}
          >
            <span
              className="rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0 mt-1"
              style={{
                width: 26,
                height: 26,
                background: `${ev.accent || '#3B82F6'}26`,
                color: ev.accent || '#7DB2FF',
                fontSize: '0.78rem',
              }}
            >
              <i className={`bi ${ev.icon || 'bi-dot'}`} />
            </span>
            <div className="min-w-0 flex-grow-1">
              <div className="small fw-semibold text-white text-truncate">{ev.title}</div>
              {ev.subtitle && <div className="small text-secondary text-truncate">{ev.subtitle}</div>}
              <div className="text-muted font-monospace" style={{ fontSize: '0.68rem' }}>
                {ev.timestamp}
              </div>
            </div>
          </div>
        ))}
      </AnimatedContent>
    )}
  </GlassSurface>
);
