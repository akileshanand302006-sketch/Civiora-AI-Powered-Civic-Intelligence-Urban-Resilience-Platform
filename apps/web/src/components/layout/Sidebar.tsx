import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { usePermissions } from '../../auth/PermissionProvider';
import { ROLE_ACCENTS, ROLE_LABELS } from '../../config/roles';
import type { RoleNavItem } from '../../config/roleNavigation';
import { GlassSurface } from '../../design-system/components';

interface SidebarProps {
  activeSection: string;
  onSelectSection: (sectionId: string) => void;
  badges?: Record<string, number>;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  badges = {},
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const { role, navItems } = usePermissions();
  const navigate = useNavigate();

  if (!role) return null;
  const accent = ROLE_ACCENTS[role];

  const handleClick = (item: RoleNavItem) => {
    if (item.externalPath) {
      navigate(item.externalPath);
    } else {
      onSelectSection(item.id);
    }
    onCloseMobile?.();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="d-lg-none position-fixed top-0 start-0 w-100 h-100"
          style={{ background: 'rgba(4,8,18,0.65)', zIndex: 1039 }}
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`flex-column ${mobileOpen ? 'd-flex' : 'd-none d-lg-flex'}`}
        style={{
          width: collapsed ? 78 : 272,
          minWidth: collapsed ? 78 : 272,
          transition: 'width 0.25s ease',
          position: mobileOpen ? 'fixed' : 'sticky',
          top: mobileOpen ? 12 : 88,
          left: mobileOpen ? 12 : undefined,
          bottom: mobileOpen ? 12 : undefined,
          maxHeight: mobileOpen ? 'calc(100vh - 24px)' : 'calc(100vh - 104px)',
          zIndex: 1040,
        }}
      >
        <GlassSurface
          tier="strong"
          depth="3d"
          glow
          className="d-flex flex-column p-3 h-100"
          style={{
            borderRadius: '20px',
            overflowY: 'auto',
            maxHeight: mobileOpen ? 'calc(100vh - 24px)' : 'calc(100vh - 104px)',
          }}
        >
        <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom border-secondary border-opacity-25">
          {!collapsed && (
            <div className="d-flex align-items-center gap-2 overflow-hidden">
              <span
                className="rounded-circle flex-shrink-0"
                style={{ width: 10, height: 10, background: accent.badge }}
              />
              <span className="small fw-bold text-uppercase text-truncate" style={{ letterSpacing: '0.06em' }}>
                {ROLE_LABELS[role]}
              </span>
            </div>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              className="btn btn-sm btn-link text-secondary p-1"
              aria-label="Toggle sidebar"
              onClick={onToggleCollapse}
            >
              <i className={`bi ${collapsed ? 'bi-chevron-right' : 'bi-chevron-left'}`} />
            </button>
          )}
        </div>

        <nav className="d-flex flex-column gap-1 flex-grow-1">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            const badgeCount = item.badgeKey ? badges[item.badgeKey] : undefined;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleClick(item)}
                title={collapsed ? `${item.label}${badgeCount ? ` (${badgeCount})` : ''}` : undefined}
                aria-label={item.label}
                className="btn btn-sm position-relative d-flex align-items-center justify-content-between text-start rounded-3 px-2 py-2 border-0"
                style={{
                  color: isActive ? '#E6F0FF' : 'var(--cp-text-secondary)',
                  background: 'transparent',
                }}
              >
                {isActive && (
                  <motion.span
                    layoutId="civiora-sidebar-active"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="position-absolute inset-0 rounded-3"
                    style={{
                      inset: 0,
                      background: 'linear-gradient(90deg, rgba(59, 130, 246, 0.34), rgba(23, 70, 162, 0.26))',
                      border: 'none',
                      borderLeft: `3px solid ${accent.badge}`,
                      zIndex: 0,
                    }}
                  />
                )}
                <span className="d-flex align-items-center gap-2 text-truncate position-relative" style={{ zIndex: 1 }}>
                  <i className={`bi ${item.icon} flex-shrink-0`} style={{ color: isActive ? accent.badge : undefined }} />
                  {!collapsed && <span className="small fw-medium text-truncate">{item.label}</span>}
                </span>
                {!collapsed && badgeCount !== undefined && badgeCount > 0 && (
                  <span className="badge rounded-pill bg-primary bg-opacity-75 position-relative" style={{ fontSize: '0.68rem', zIndex: 1 }}>
                    {badgeCount}
                  </span>
                )}
                {collapsed && badgeCount !== undefined && badgeCount > 0 && (
                  <span
                    className="position-absolute top-0 end-0 translate-middle-y rounded-circle"
                    style={{ width: 8, height: 8, background: '#7DB2FF', zIndex: 2 }}
                  />
                )}
              </button>
            );
          })}
        </nav>
        </GlassSurface>
      </aside>
    </>
  );
};
