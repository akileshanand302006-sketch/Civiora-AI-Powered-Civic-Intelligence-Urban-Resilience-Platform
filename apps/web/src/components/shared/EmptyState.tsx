import React from 'react';
import { GlassSurface } from '../../design-system/components';

export const EmptyState: React.FC<{
  icon?: string;
  title?: string;
  message?: string;
  action?: React.ReactNode;
}> = ({
  icon = 'bi-inbox',
  title = 'No Records Available',
  message = 'No records match the current scope or filters.',
  action,
}) => (
  <GlassSurface
    tier="soft"
    depth="flat"
    className="p-4 text-center"
    style={{ borderRadius: '16px' }}
  >
    <div
      className="d-inline-flex align-items-center justify-content-center rounded-circle mb-2"
      style={{
        width: 44,
        height: 44,
        background: 'rgba(23, 70, 162, 0.28)',
        border: '1px solid rgba(125, 178, 255, 0.34)',
        color: '#7DB2FF',
      }}
    >
      <i className={`bi ${icon} fs-5`} />
    </div>
    <h6 className="fw-semibold mb-1 text-white">{title}</h6>
    <p className="small text-secondary mb-0 mx-auto" style={{ maxWidth: 420 }}>
      {message}
    </p>
    {action && <div className="mt-3">{action}</div>}
  </GlassSurface>
);
