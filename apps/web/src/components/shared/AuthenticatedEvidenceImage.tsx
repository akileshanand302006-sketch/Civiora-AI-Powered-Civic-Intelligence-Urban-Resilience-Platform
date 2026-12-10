import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

interface AuthenticatedEvidenceImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}

export const AuthenticatedEvidenceImage: React.FC<AuthenticatedEvidenceImageProps> = ({
  src,
  alt,
  className = '',
  style,
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }

    // External or already-local blob/data URLs can render directly
    if (src.startsWith('blob:') || src.startsWith('data:') || /^https?:\/\//i.test(src)) {
      setObjectUrl(src);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    const normalizedPath = src.replace(/^\/api\/v1/, '');

    void api
      .get(normalizedPath, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.data);
        setObjectUrl(createdUrl);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src]);

  if (!src) return null;
  if (failed) {
    return (
      <div
        className={`glass-soft d-flex align-items-center justify-content-center text-secondary small ${className}`}
        style={{ minHeight: 96, borderRadius: 10, ...style }}
      >
        <i className="bi bi-image-alt me-1" aria-hidden="true" />
        Evidence unavailable
      </div>
    );
  }
  if (!objectUrl) {
    return (
      <div
        className={`glass-soft d-flex align-items-center justify-content-center text-secondary small ${className}`}
        style={{ minHeight: 96, borderRadius: 10, ...style }}
      >
        Loading photo...
      </div>
    );
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      className={className}
      style={{ borderRadius: 10, objectFit: 'cover', maxHeight: 160, width: '100%', ...style }}
    />
  );
};
