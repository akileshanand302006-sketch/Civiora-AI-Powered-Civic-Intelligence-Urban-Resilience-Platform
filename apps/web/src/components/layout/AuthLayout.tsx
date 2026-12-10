import React from 'react';
import { motion } from 'framer-motion';

interface AuthLayoutProps {
  badge?: string;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

/**
 * Centered cosmic authentication wrapper keeping the rotating Earth visible behind glass cards.
 */
export const AuthLayout: React.FC<AuthLayoutProps> = ({
  badge,
  title,
  subtitle,
  children,
  maxWidthClass = 'col-12 col-lg-9 col-xl-8',
}) => {
  return (
    <div className="container py-3 py-md-4">
      <div className="row justify-content-center">
        <motion.div
          className={maxWidthClass}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        >
          {(badge || title || subtitle) && (
            <div className="text-center mb-3">
              {badge && (
                <span
                  className="badge rounded-pill text-uppercase mb-2"
                  style={{
                    background: 'rgba(23, 70, 162, 0.34)',
                    border: '1px solid rgba(125, 178, 255, 0.42)',
                    color: '#7DB2FF',
                    letterSpacing: '0.08em',
                  }}
                >
                  {badge}
                </span>
              )}
              {title && <h2 className="fw-bold mb-1 text-white">{title}</h2>}
              {subtitle && <p className="small text-secondary mb-0">{subtitle}</p>}
            </div>
          )}
          {children}
        </motion.div>
      </div>
    </div>
  );
};
