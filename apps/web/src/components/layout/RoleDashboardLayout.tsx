import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { GlassSurface } from '../../design-system/components';
import { AnimatedContent, FadeContent, PillNav } from '../reactbits';
import { usePermissions } from '../../auth/PermissionProvider';
import { ROLE_ACCENTS, ROLE_LABELS } from '../../config/roles';

interface RoleDashboardLayoutProps {
  title: string;
  subtitle?: string;
  activeSection: string;
  onSelectSection: (section: string) => void;
  badges?: Record<string, number>;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

export const RoleDashboardLayout: React.FC<RoleDashboardLayoutProps> = ({
  title,
  subtitle,
  activeSection,
  onSelectSection,
  badges,
  headerRight,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const { role, navItems } = usePermissions();
  const accent = role ? ROLE_ACCENTS[role] : null;
  const activeItemLabel = navItems.find((n) => n.id === activeSection)?.label;

  return (
    <div className="container-fluid px-3 px-lg-4 py-3 position-relative">
      <div className="d-flex gap-3 align-items-start position-relative" style={{ zIndex: 2 }}>
        <Sidebar
          activeSection={activeSection}
          onSelectSection={onSelectSection}
          badges={badges}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
        <main className="flex-grow-1 min-w-0">
          <FadeContent effect="focus" duration={0.45} trigger="mount">
            <Header
              title={title}
              subtitle={subtitle}
              activeSectionLabel={activeItemLabel}
              onOpenMobileNav={() => setMobileOpen(true)}
              rightSlot={headerRight}
            />
          </FadeContent>
          {navItems.length > 0 && (
            <div className="mb-3 position-relative" style={{ zIndex: 20, maxWidth: '100%' }}>
              <GlassSurface
                tier="strong"
                depth="subtle"
                refraction
                borderRadius={999}
                distortionScale={-42}
                displace={0.42}
                backgroundOpacity={0.2}
                className="px-2 py-1"
                style={{ overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none' }}
              >
                <div style={{ width: 'max-content', minWidth: '100%' }}>
                  <PillNav
                    ariaLabel={`${title} quick navigation`}
                    theme="dark"
                    layout="joined"
                    size="sm"
                    surface="none"
                    itemStyle="plain"
                    hoverEffect="glide"
                    indicator="pill"
                    collapse="never"
                    intro={false}
                    highlightColor={accent?.badge || '#3B82F6'}
                    highlightTextColor="#E6F0FF"
                    textColor="#A9C5F5"
                    logo={
                      role ? (
                        <i
                          className={`bi ${navItems[0]?.icon || 'bi-grid'}`}
                          style={{ color: '#7DB2FF', fontSize: '0.86rem' }}
                        />
                      ) : undefined
                    }
                    logoAlt={role ? ROLE_LABELS[role] : 'Dashboard'}
                    logoHref={`#${navItems[0]?.id || 'overview'}`}
                    activeHref={
                      navItems.find((n) => n.id === activeSection)?.externalPath || `#${activeSection}`
                    }
                    items={navItems.map((item) => ({
                      label:
                        item.badgeKey && badges?.[item.badgeKey]
                          ? `${item.label} (${badges[item.badgeKey]})`
                          : item.label,
                      href: item.externalPath || `#${item.id}`,
                      icon: <i className={`bi ${item.icon}`} style={{ fontSize: '0.78rem' }} />,
                    }))}
                    onItemClick={(_pill, idx, event) => {
                      event.preventDefault();
                      const target = navItems[idx];
                      if (!target) return;
                      if (target.externalPath) {
                        navigate(target.externalPath);
                      } else {
                        onSelectSection(target.id);
                      }
                    }}
                  />
                </div>
              </GlassSurface>
            </div>
          )}
          <AnimatedContent
            key={activeSection}
            distance={14}
            direction="vertical"
            duration={0.32}
            ease="power3.out"
            blur={0}
            trigger="mount"
          >
            {children}
          </AnimatedContent>
        </main>
      </div>
    </div>
  );
};
