import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useThemeStore } from '../../stores/themeStore';
import { useLocationStore } from '../../stores/locationStore';
import { ROLE_ACCENTS, ROLE_LABELS } from '../../config/roles';
import { getDashboardPathForRole } from '../../config/navigation/navigationResolver';
import { NotificationCenter } from '../shared/NotificationCenter';
import { api } from '../../services/api';
import { useToastStore } from '../../stores/toastStore';
import { GlassSurface, GlassButton } from '../../design-system/components';
import { Breadcrumbs } from './Breadcrumbs';

interface HeaderProps {
  title: string;
  subtitle?: string;
  activeSectionLabel?: string;
  onOpenMobileNav?: () => void;
  rightSlot?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  activeSectionLabel,
  onOpenMobileNav,
  rightSlot,
}) => {
  const { user, logout } = useAuthStore();
  const { resolvedTheme, toggleTheme } = useThemeStore();
  const { selectedLocation, openLocationModal } = useLocationStore();
  const toast = useToastStore();
  const navigate = useNavigate();

  if (!user) return null;
  const accent = ROLE_ACCENTS[user.role];

  const handleLogoutAll = async () => {
    try {
      await api.post('/auth/logout-all');
      await logout();
      toast.info('Security', 'All active sessions revoked.');
      navigate('/login');
    } catch {
      await logout();
      navigate('/login');
    }
  };

  return (
    <header className="mb-3">
      <GlassSurface
        tier="strong"
        depth="3d"
        refraction
        distortionScale={-36}
        displace={0.4}
        backgroundOpacity={0.22}
        glow
        className="p-3 d-flex flex-wrap align-items-center justify-content-between gap-3"
        style={{ background: accent.gradient, borderRadius: '18px' }}
      >
        <div className="d-flex align-items-center gap-3">
          {onOpenMobileNav && (
            <GlassButton
              type="button"
              variant="secondary"
              size="sm"
              className="d-lg-none text-light"
              aria-label="Open role navigation"
              onClick={onOpenMobileNav}
            >
              <i className="bi bi-list fs-5" />
            </GlassButton>
          )}
          <div>
            <Breadcrumbs
              items={[
                { label: 'Overview', to: '/' },
                { label: ROLE_LABELS[user.role], to: getDashboardPathForRole(user.role) },
                ...(activeSectionLabel ? [{ label: activeSectionLabel }] : [{ label: title }]),
              ]}
            />
            <div className="d-flex flex-wrap align-items-center gap-2">
              <h4 className="fw-bold mb-0">{title}</h4>
              <span
                className="badge rounded-pill"
                style={{
                  background: `${accent.badge}28`,
                  border: `1px solid ${accent.badge}66`,
                  color: accent.badge,
                }}
              >
                {ROLE_LABELS[user.role]}
              </span>
            </div>
            <p className="small text-secondary mb-0">{subtitle || accent.subtitle}</p>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          {rightSlot}

          <GlassButton
            type="button"
            variant="secondary"
            size="sm"
            className="text-light d-none d-md-inline-flex"
            icon="geo-alt-fill"
            onClick={openLocationModal}
          >
            <span className="small">{selectedLocation?.district || selectedLocation?.city || 'Tamil Nadu'}</span>
          </GlassButton>

          <GlassButton
            type="button"
            variant="icon"
            size="sm"
            className="text-light"
            aria-label="Toggle theme"
            onClick={toggleTheme}
          >
            <i className={`bi ${resolvedTheme === 'dark' ? 'bi-sun' : 'bi-moon-stars'}`} />
          </GlassButton>

          <NotificationCenter />

          <GlassSurface
            tier="soft"
            depth="flat"
            className="d-flex align-items-center gap-2 px-3 py-1"
            style={{ borderRadius: '999px', width: 'auto' }}
          >
            <span className="small fw-semibold d-none d-sm-inline">
              {user.profile?.firstName} {user.profile?.lastName}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-link text-warning p-0 text-decoration-none"
              title="Revoke all sessions"
              onClick={() => void handleLogoutAll()}
            >
              <i className="bi bi-shield-x" />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-link text-danger p-0 text-decoration-none"
              title="Sign out"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
            >
              <i className="bi bi-box-arrow-right" />
            </button>
          </GlassSurface>
        </div>
      </GlassSurface>
    </header>
  );
};
