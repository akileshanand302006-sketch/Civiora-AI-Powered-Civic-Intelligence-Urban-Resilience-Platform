// ============================================================
// Civiora Minimalistic Production-Grade Top Navbar
// Single-Capsule <GlassSurface /> + <PillNav /> Navigation
// Always includes Overview, Live Map, Report Issue, Contact & Command Center
// ============================================================

import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuthStore } from '../stores/authStore';
import { useLocationStore } from '../stores/locationStore';
import { ROLE_LABELS } from '../config/roles';
import { GlassSurface, GlassButton } from '../design-system/components';
import { PillNav } from '../components/reactbits';
import { NotificationCenter } from '../components/shared/NotificationCenter';

export const PublicNavbar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuthStore();
  const { selectedLocation, openLocationModal, openAuthGate } = useLocationStore();

  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 24);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  const navLinks = [
    { label: 'Overview', to: '/', icon: 'house-door' },
    { label: 'Live Map', to: '/live-map', icon: 'map' },
    { label: 'Report Issue', to: '/report', icon: 'megaphone', requiresAuth: true },
    { label: 'Contact', to: '/contact', icon: 'envelope' },
    { label: 'Command Center', to: '/dashboard', icon: 'speedometer2', requiresAuth: true },
  ];

  const matchedIndex = navLinks.findIndex((item) =>
    item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to),
  );

  const navigateItem = (link: (typeof navLinks)[number]) => {
    if (link.requiresAuth && !isAuthenticated) {
      openAuthGate(
        link.to === '/report'
          ? 'Please sign in to report and track municipal issues.'
          : 'Please sign in to access the Civiora Command Center.',
        link.to,
      );
      return;
    }
    navigate(link.to);
  };

  const currentCity = selectedLocation?.name || selectedLocation?.city || 'Select Area';

  return (
    <header
      className="fixed-top px-2 px-md-3 py-2 d-flex flex-column align-items-center pointer-events-none"
      style={{ zIndex: 1000 }}
    >
      <div
        className="pointer-events-auto"
        style={{
          width: 'fit-content',
          maxWidth: 'min(980px, calc(100vw - 20px))',
          transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <GlassSurface
          tier="ultra"
          depth="subtle"
          refraction
          borderRadius={999}
          distortionScale={-44}
          displace={0.42}
          backgroundOpacity={0.22}
          width="auto"
          className="d-flex align-items-center justify-content-between gap-2 gap-xl-3 px-3"
          style={{
            height: isScrolled ? '48px' : '52px',
            borderRadius: '999px',
            overflow: 'visible',
            background: isScrolled ? 'rgba(9, 23, 71, 0.56)' : 'rgba(9, 23, 71, 0.44)',
            border: 'none',
            boxShadow: isScrolled
              ? '0 14px 36px -8px rgba(3, 8, 28, 0.72)'
              : '0 10px 28px -8px rgba(3, 8, 28, 0.56)',
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* ── LEFT: Minimal Cosmic Brand ──────────────────────── */}
          <Link to="/" className="d-flex align-items-center gap-2 text-decoration-none flex-shrink-0 pe-1">
            <div
              style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                background: 'radial-gradient(circle at 35% 35%, #7DB2FF 0%, #3B82F6 55%, #0D2C8E 100%)',
                boxShadow: '0 0 12px rgba(59, 130, 246, 0.5), inset 0 1px 1px rgba(230, 240, 255, 0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: '5px',
                  height: '5px',
                  borderRadius: '50%',
                  backgroundColor: '#E6F0FF',
                }}
              />
            </div>

            <span
              className="fw-bold tracking-tight text-white lh-1"
              style={{ fontSize: '0.92rem', letterSpacing: '-0.02em' }}
            >
              CIVIORA
            </span>
          </Link>

          {/* ── CENTER: Royal Sapphire PillNav ──────────────────── */}
          <div className="d-none d-lg-flex align-items-center justify-content-center flex-shrink-0">
            <PillNav
              ariaLabel="Primary navigation"
              theme="dark"
              layout="joined"
              size="sm"
              surface="none"
              itemStyle="plain"
              hoverEffect="glide"
              indicator="pill"
              collapse="never"
              intro={false}
              highlightColor="#3B82F6"
              highlightTextColor="#E6F0FF"
              textColor="#A9C5F5"
              activeHref={navLinks[matchedIndex >= 0 ? matchedIndex : 0]?.to}
              items={navLinks.map((link) => ({
                label: link.label,
                href: link.to,
                icon: <i className={`bi bi-${link.icon}`} style={{ fontSize: '0.8rem' }} />,
              }))}
              onItemClick={(_pill, idx, event) => {
                event.preventDefault();
                const target = navLinks[idx];
                if (target) navigateItem(target);
              }}
            />
          </div>

          {/* ── RIGHT: Compact Utility Controls ─────────────────── */}
          <div className="d-flex align-items-center gap-1 gap-sm-2 flex-shrink-0 ps-1">
            <GlassButton
              type="button"
              variant="secondary"
              size="xs"
              onClick={openLocationModal}
              className="text-nowrap px-2"
              style={{
                height: '30px',
                maxWidth: '136px',
                fontSize: '0.75rem',
                color: selectedLocation ? '#E6F0FF' : '#FFB547',
              }}
              title="Click to switch active civic area"
            >
              <i className="bi bi-geo-alt-fill flex-shrink-0" style={{ fontSize: '0.72rem', color: '#7DB2FF' }} />
              <span className="text-truncate">{currentCity}</span>
            </GlassButton>

            {isAuthenticated ? (
              <div className="d-flex align-items-center gap-1 flex-shrink-0 position-relative">
                <div className="d-none d-sm-block">
                  <NotificationCenter />
                </div>

                <GlassButton
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  aria-expanded={profileMenuOpen}
                  aria-label="Open user menu"
                  className="text-nowrap px-2"
                  style={{
                    height: '30px',
                    fontSize: '0.75rem',
                  }}
                >
                  <span
                    className="rounded-circle d-inline-flex align-items-center justify-content-center fw-bold"
                    style={{
                      width: '20px',
                      height: '20px',
                      background: 'linear-gradient(135deg, #3B82F6, #0D2C8E)',
                      fontSize: '0.68rem',
                      color: '#E6F0FF',
                    }}
                  >
                    {user?.profile?.firstName?.[0] || 'U'}
                  </span>
                  <span className="d-none d-xl-inline fw-semibold">
                    {user?.profile?.firstName || 'User'}
                  </span>
                  <i className="bi bi-chevron-down" style={{ fontSize: '0.6rem', opacity: 0.7 }} />
                </GlassButton>

                <AnimatePresence>
                  {profileMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.96 }}
                      transition={{ duration: 0.16 }}
                      className="position-absolute end-0 top-100 mt-2"
                      style={{ width: 224, zIndex: 1100 }}
                    >
                      <GlassSurface tier="ultra" depth="3d" glow className="p-2" style={{ borderRadius: '16px' }}>
                        <div className="px-2 py-2 border-bottom border-secondary border-opacity-25 mb-1">
                          <div className="small fw-bold text-white text-truncate">
                            {user?.profile?.firstName} {user?.profile?.lastName}
                          </div>
                          <div className="text-info" style={{ fontSize: '0.72rem' }}>
                            {user?.role ? ROLE_LABELS[user.role] : 'Citizen'}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-light text-decoration-none w-100 text-start px-2 py-1 d-flex align-items-center gap-2"
                          onClick={() => navigate('/dashboard')}
                        >
                          <i className="bi bi-speedometer2 text-info" />
                          <span>Command Center</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-light text-decoration-none w-100 text-start px-2 py-1 d-flex align-items-center gap-2"
                          onClick={() => openLocationModal()}
                        >
                          <i className="bi bi-geo-alt text-primary" />
                          <span>Switch Municipality Area</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-link text-danger text-decoration-none w-100 text-start px-2 py-1 d-flex align-items-center gap-2 mt-1 border-top border-secondary border-opacity-25 pt-2"
                          onClick={async () => {
                            await logout();
                            navigate('/login');
                          }}
                        >
                          <i className="bi bi-box-arrow-right" />
                          <span>Sign Out</span>
                        </button>
                      </GlassSurface>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <div className="d-flex align-items-center gap-1 flex-shrink-0">
                <Link to="/register" className="text-decoration-none d-none d-sm-inline-block">
                  <GlassButton variant="ice" size="xs">
                    Register
                  </GlassButton>
                </Link>
                <Link to="/login" className="text-decoration-none">
                  <GlassButton variant="primary" size="xs">
                    Sign In
                  </GlassButton>
                </Link>
              </div>
            )}

            <GlassButton
              type="button"
              variant="icon"
              size="xs"
              className="d-lg-none"
              style={{ width: 30, height: 30 }}
              aria-label="Toggle mobile navigation"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              <i className={`bi ${mobileMenuOpen ? 'bi-x-lg' : 'bi-list'}`} />
            </GlassButton>
          </div>
        </GlassSurface>

        {/* ── RESPONSIVE MOBILE NAVIGATION DRAWER ─────────────── */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 8 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="d-lg-none"
            >
              <GlassSurface tier="ultra" depth="3d" glow className="p-3" style={{ borderRadius: '18px' }}>
                <div className="d-flex flex-column gap-1">
                  {navLinks.map((link) => {
                    const isActive =
                      link.to === '/' ? location.pathname === '/' : location.pathname.startsWith(link.to);
                    return (
                      <GlassButton
                        key={link.to}
                        type="button"
                        variant={isActive ? 'primary' : 'ghost'}
                        size="sm"
                        onClick={() => navigateItem(link)}
                        className="w-100 justify-content-start px-3 py-2"
                        style={{ borderRadius: '12px' }}
                      >
                        <span className="d-flex align-items-center gap-2 small fw-semibold">
                          <i className={`bi bi-${link.icon}`} />
                          {link.label}
                        </span>
                      </GlassButton>
                    );
                  })}
                  {!isAuthenticated && (
                    <div className="d-flex gap-2 mt-2 pt-2 border-top border-secondary border-opacity-25">
                      <Link to="/register" className="flex-grow-1 text-decoration-none">
                        <GlassButton variant="ice" size="sm" className="w-100">Register</GlassButton>
                      </Link>
                      <Link to="/login" className="flex-grow-1 text-decoration-none">
                        <GlassButton variant="primary" size="sm" className="w-100">Sign In</GlassButton>
                      </Link>
                    </div>
                  )}
                </div>
              </GlassSurface>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
};

export default PublicNavbar;
