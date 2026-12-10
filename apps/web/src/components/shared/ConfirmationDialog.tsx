import React, { useEffect, useState } from 'react';
import { GlassSurface, GlassButton } from '../../design-system/components';

interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger' | 'warning' | 'success';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  auditSummary?: string;
  loading?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmationDialog: React.FC<ConfirmationDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm Action',
  cancelLabel = 'Cancel',
  variant = 'primary',
  requireReason = false,
  reasonLabel = 'Audit Reason / Operational Notes',
  reasonPlaceholder = 'Provide clear reason for this audited action...',
  auditSummary,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  if (!open) return null;

  const canSubmit = !requireReason || reason.trim().length >= 3;

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ background: 'rgba(4, 8, 18, 0.72)', backdropFilter: 'blur(8px)', zIndex: 1100 }}
      role="dialog"
      aria-modal="true"
    >
      <GlassSurface tier="ultra" depth="3d" glow className="p-4 w-100" style={{ maxWidth: 480, borderRadius: '24px' }}>
        <div className="d-flex justify-content-between align-items-start mb-2">
          <h5 className="fw-bold mb-0">{title}</h5>
          <button type="button" className="btn-close btn-close-white" aria-label="Close" onClick={onCancel} />
        </div>
        <p className="small text-secondary mb-3">{message}</p>

        {auditSummary && (
          <GlassSurface tier="soft" depth="flat" className="p-2 mb-3 small text-info" style={{ borderRadius: '12px' }}>
            <i className="bi bi-shield-check me-2" />
            {auditSummary}
          </GlassSurface>
        )}

        {(requireReason || reasonLabel) && (
          <div className="mb-3">
            <label className="form-label small text-secondary">
              {reasonLabel} {requireReason && <span className="text-danger">*</span>}
            </label>
            <textarea
              className="form-control bg-transparent text-light border-secondary"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
            />
          </div>
        )}

        <div className="d-flex justify-content-end gap-2">
          <GlassButton
            type="button"
            variant="secondary"
            size="sm"
            disabled={loading}
            onClick={onCancel}
          >
            {cancelLabel}
          </GlassButton>
          <GlassButton
            type="button"
            variant={variant === 'danger' ? 'danger' : variant === 'success' ? 'success' : 'primary'}
            size="sm"
            loading={loading}
            disabled={!canSubmit || loading}
            onClick={() => void onConfirm(reason.trim())}
          >
            {loading ? 'Processing...' : confirmLabel}
          </GlassButton>
        </div>
      </GlassSurface>
    </div>
  );
};
