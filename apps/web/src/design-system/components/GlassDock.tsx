import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useThemeStore } from '../../stores/themeStore';
import { useAuthStore } from '../../stores/authStore';
import { usePermissions } from '../../auth/PermissionProvider';
import { PERMISSIONS } from '../../config/permissions';
import { GlassSurface } from './GlassSurface';
import { GlassButton } from './GlassButton';

export interface DockItem {
  id: string;
  label: string;
  icon: string;
  to: string;
  badge?: string | number;
}

export const GlassDock: React.FC = () => {
  const location = useLocation();
  const { resolvedTheme, toggleTheme } = useThemeStore();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { hasPermission } = usePermissions();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const canReport = !isAuthenticated || hasPermission(PERMISSIONS.REPORTS_CREATE);
  const navItems: DockItem[] = [
    { id: 'overview', label: 'City Vision', icon: 'buildings', to: '/' },
    { id: 'twin', label: '3D City Twin', icon: 'box-seam', to: '/live-map' },
    ...(canReport ? [{ id: 'report', label: 'Report Issue', icon: 'megaphone-fill', to: '/report' }] : []),
    { id: 'dashboard', label: 'Command Center', icon: 'grid-1x2-fill', to: '/dashboard' },
  ];

  return (
    <header
      className="position-fixed bottom-0 start-50 translate-middle-x mb-2 mb-sm-4 d-flex d-lg-none"
      style={{ zIndex: 1000, maxWidth: 'calc(100vw - 16px)' }}
    >
      <GlassSurface
        tier="ultra"
        depth="3d"
        refraction
        glow
        className="d-flex align-items-center justify-content-center gap-1"
        style={{
          borderRadius: '999px',
          padding: '0.35rem 0.6rem',
          maxWidth: '100%',
          overflowX: 'auto',
          boxShadow: '0 24px 60px -12px rgba(9, 23, 71, 0.85), 0 0 35px var(--cp-ambient-glow)',
        }}
      >
        {/* Brand Icon (visible on >= sm screens) */}
        <Link
          to="/"
          className="d-none d-sm-flex align-items-center justify-content-center p-2 rounded-circle me-1 flex-shrink-0"
          style={{
            background: 'linear-gradient(135deg, #3B82F6, #7DB2FF)',
            width: '34px',
            height: '34px',
            color: '#091747',
            boxShadow: '0 0 16px rgba(125, 178, 255, 0.5)',
          }}
          title="Civiora Civic Intelligence"
        >
          <i className="bi bi-shield-shaded fs-6" />
        </Link>

        {/* Navigation Items */}
        <nav aria-label="Main Navigation" className="d-flex align-items-center gap-1">
          {navItems.map((item) => {
            const isActive = location.pathname === item.to;
            const isHovered = hoveredId === item.id;

            return (
              <Link
                key={item.id}
                to={item.to}
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId(null)}
                className="position-relative d-flex flex-column align-items-center justify-content-center px-2 px-sm-3 py-1 py-sm-2 rounded-pill text-decoration-none flex-shrink-0"
                style={{
                  color: isActive ? '#E6F0FF' : 'var(--cp-text-secondary)',
                  background: isActive
                    ? 'radial-gradient(100% 100% at 50% 0%, rgba(59, 130, 246, 0.45) 0%, rgba(13, 44, 142, 0.8) 100%)'
                    : isHovered
                    ? 'rgba(125, 178, 255, 0.12)'
                    : 'transparent',
                  border: isActive
                    ? '1px solid rgba(125, 178, 255, 0.5)'
                    : '1px solid transparent',
                  transform: isHovered ? 'scale(1.05) translateY(-1px)' : 'scale(1)',
                  transition: 'all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)',
                  minWidth: '48px',
                }}
              >
                <i className={`bi bi-${item.icon} fs-6 fs-sm-5`} />
                <span
                  style={{
                    fontSize: '0.62rem',
                    fontWeight: isActive ? 700 : 500,
                    letterSpacing: '0.01em',
                    lineHeight: 1.1,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.label}
                </span>

                {/* Active Underline Glow */}
                {isActive && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '-2px',
                      width: '12px',
                      height: '2.5px',
                      borderRadius: '999px',
                      backgroundColor: 'var(--cp-accent-ice)',
                      boxShadow: '0 0 10px var(--cp-accent-ice)',
                    }}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Desktop-only secondary controls in dock (Already in PublicNavbar) */}
        <div
          className="d-none d-md-block"
          style={{ width: '1px', height: '24px', backgroundColor: 'var(--cp-glass-border)', margin: '0 4px' }}
        />

        {/* Theme Switcher Button */}
        <button
          onClick={toggleTheme}
          className="btn btn-sm text-secondary d-none d-md-flex align-items-center justify-content-center rounded-circle p-2 flex-shrink-0"
          style={{
            width: '34px',
            height: '34px',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid var(--cp-glass-border)',
            color: 'var(--cp-text-primary)',
          }}
          title={`Switch to ${resolvedTheme === 'dark' ? 'Light' : 'Dark'} Mode`}
        >
          <i className={`bi bi-${resolvedTheme === 'dark' ? 'sun' : 'moon-stars'} fs-6`} />
        </button>

        {/* User Account Capsule */}
        {isAuthenticated ? (
          <div className="d-none d-md-flex align-items-center gap-1 ms-1 flex-shrink-0">
            <Link
              to="/dashboard"
              className="d-flex align-items-center gap-2 px-3 py-1 rounded-pill text-decoration-none"
              style={{
                background: 'rgba(10, 132, 255, 0.15)',
                border: '1px solid rgba(10, 132, 255, 0.3)',
                color: 'var(--cp-text-primary)',
                fontSize: '0.8rem',
              }}
            >
              <i className="bi bi-person-circle text-primary" />
              <span className="fw-semibold small d-none d-sm-inline">
                {user?.profile?.firstName || 'Staff'}
              </span>
            </Link>
            <GlassButton
              type="button"
              onClick={() => logout()}
              variant="icon"
              size="xs"
              style={{ width: '30px', height: '30px' }}
              title="Sign Out"
            >
              <i className="bi bi-box-arrow-right" />
            </GlassButton>
          </div>
        ) : (
          <Link
            to="/login"
            className="d-none d-md-flex align-items-center gap-1 px-3 py-1 rounded-pill text-decoration-none ms-1 fw-semibold small flex-shrink-0"
            style={{
              background: 'linear-gradient(135deg, #0A84FF, #0066CC)',
              color: '#ffffff',
              boxShadow: '0 4px 14px rgba(10, 132, 255, 0.4)',
            }}
          >
            <i className="bi bi-box-arrow-in-right me-1" />
            Sign In
          </Link>
        )}
      </GlassSurface>
    </header>
  );
};
