// ============================================================
// Civiora Intelligence — Frontend Store, Context & State Tests
// ============================================================

import { describe, it, expect, beforeEach } from 'vitest';
import { useIntelligenceStore } from '../stores/intelligenceStore';

describe('Civiora Intelligence Frontend Store & State Machine', () => {
  beforeEach(() => {
    useIntelligenceStore.getState().resetOnLogout();
  });

  it('manages Siri-inspired orb & panel UI states reliably', () => {
    const store = useIntelligenceStore.getState();
    expect(store.isOpen).toBe(false);
    expect(store.agentState).toBe('idle');

    store.setOpen(true);
    expect(useIntelligenceStore.getState().isOpen).toBe(true);

    store.setAgentState('waiting_approval', 'Confirm assignment');
    expect(useIntelligenceStore.getState().agentState).toBe('waiting_approval');
    expect(useIntelligenceStore.getState().stateLabel).toBe('Confirm assignment');

    store.setAudioLevel(1.8);
    expect(useIntelligenceStore.getState().audioLevel).toBe(1);

    store.toggleWidePanel();
    expect(useIntelligenceStore.getState().isWidePanel).toBe(true);
  });

  it('tracks live application route and selected incident context accurately', () => {
    const store = useIntelligenceStore.getState();
    store.setAppContext({
      currentRoute: '/dashboard',
      currentPage: 'Department Manager',
      selectedIncidentId: 'CP-2026-AB12',
    });

    const ctx = useIntelligenceStore.getState().appContext;
    expect(ctx.currentRoute).toBe('/dashboard');
    expect(ctx.currentPage).toBe('Department Manager');
    expect(ctx.selectedIncidentId).toBe('CP-2026-AB12');
  });

  it('resets sensitive conversation state cleanly on logout', () => {
    const store = useIntelligenceStore.getState();
    store.setOpen(true);
    store.setAgentState('executing');
    store.resetOnLogout();

    const cleared = useIntelligenceStore.getState();
    expect(cleared.isOpen).toBe(false);
    expect(cleared.agentState).toBe('idle');
    expect(cleared.messages).toEqual([]);
    expect(cleared.conversations).toEqual([]);
  });
});
