// ============================================================
// CivicPulse Spatial Public Layout
// Multi-layer Atmospheric Environment + Floating Glass Dock + Location Modals
// ============================================================

import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PublicNavbar } from './PublicNavbar';
import { PublicFooter } from './PublicFooter';
import { AtmosphericCanvas } from '../design-system/environment/AtmosphericCanvas';
import { GlassDock } from '../design-system/components/GlassDock';
import { GlassCommandBar } from '../design-system/components/GlassCommandBar';
import { AuthGateModal } from '../components/guards/AuthGateModal';
import { LocationSwitcherModal } from '../components/location/LocationSwitcherModal';
import { useLocationStore } from '../stores/locationStore';
import { GlowCursor } from '../components/reactbits';

export const PublicLayout: React.FC = () => {
  const location = useLocation();
  const { initializeLocation } = useLocationStore();

  useEffect(() => {
    initializeLocation();
  }, [initializeLocation]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.pathname]);

  const isFullScreenMap = location.pathname.startsWith('/live-map');

  return (
    <div className="d-flex flex-column min-vh-100 position-relative overflow-hidden">
      {/* ── Layer 1-4: Interactive Atmospheric Canvas ─────────── */}
      <AtmosphericCanvas />

      {/* ── Layer 4.5: Ambient Liquid Glow Cursor ─────────────── */}
      <div
        className="position-fixed top-0 start-0 w-100 h-100 pe-none"
        style={{ zIndex: 3 }}
        aria-hidden="true"
      >
        <GlowCursor
          color="#3B82F6"
          secondaryColor="#7DB2FF"
          intensity={1.0}
          trailWidth={2.8}
          linger={1.2}
          glow={0.9}
          quality="medium"
          maxDevicePixelRatio={1.25}
        />
      </div>

      {/* ── Layer 5: Global Modals (Auth Gate & Location Switcher) */}
      <AuthGateModal />
      <LocationSwitcherModal />
      <GlassCommandBar />

      {/* ── Layer 6: Floating Glass Navbar ──────────────────── */}
      <PublicNavbar />

      {/* ── Layer 7: Main Content Stage ─────────────────────── */}
      <main
        id="main-content-flow"
        className="flex-grow-1 position-relative"
        style={{
          zIndex: 5,
          paddingTop: isFullScreenMap ? '68px' : '88px',
          paddingBottom: isFullScreenMap ? '0px' : '40px',
        }}
      >
        <Outlet />
      </main>

      {/* ── Layer 8: Spatial Floating Dock Navigation ───────── */}
      {!isFullScreenMap && <GlassDock />}

      {/* ── Layer 9: Premium Civiora Spatial Footer ─────────── */}
      {!isFullScreenMap && <PublicFooter />}
    </div>
  );
};

export default PublicLayout;
