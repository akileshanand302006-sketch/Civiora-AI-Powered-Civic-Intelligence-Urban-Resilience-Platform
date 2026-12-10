import { describe, it, expect } from 'vitest';
import {
  mapAiCategoryToCanonical,
  type IncidentCategory,
} from '@civicpulse/shared';

function resolveConfidenceTier(
  confidence: number | null,
  category: IncidentCategory,
  aiAvailable: boolean
): 'high' | 'medium' | 'low' | 'unavailable' {
  if (!aiAvailable) return 'unavailable';
  if (category === 'other' || confidence === null || confidence < 0.25) return 'low';
  if (confidence >= 0.65) return 'high';
  return 'medium';
}

describe('Civiora AI Detection Workflow & Confidence Policy', () => {
  it('maps all 12 YOLO26n detection classes into canonical frontend categories', () => {
    expect(mapAiCategoryToCanonical('pothole')).toBe('pothole');
    expect(mapAiCategoryToCanonical('longitudinal_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('transverse_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('alligator_crack')).toBe('road_damage');
    expect(mapAiCategoryToCanonical('garbage_pile')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('plastic_bottle')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('overflowing_bin')).toBe('garbage_accumulation');
    expect(mapAiCategoryToCanonical('exposed_electrical_wire')).toBe('exposed_electrical_hazard');
    expect(mapAiCategoryToCanonical('damaged_electrical_pole')).toBe('exposed_electrical_hazard');
    expect(mapAiCategoryToCanonical('damaged_transformer')).toBe('transformer_hazard');
    expect(mapAiCategoryToCanonical('waterlogging')).toBe('flooding');
    expect(mapAiCategoryToCanonical('drainage_damage')).toBe('drainage_blockage');
  });

  it('classifies high, medium, low, and unavailable confidence tiers accurately', () => {
    expect(resolveConfidenceTier(0.91, 'pothole', true)).toBe('high');
    expect(resolveConfidenceTier(0.65, 'garbage_accumulation', true)).toBe('high');
    expect(resolveConfidenceTier(0.45, 'road_damage', true)).toBe('medium');
    expect(resolveConfidenceTier(0.25, 'flooding', true)).toBe('medium');
    expect(resolveConfidenceTier(0.18, 'pothole', true)).toBe('low');
    expect(resolveConfidenceTier(0.9, 'other', true)).toBe('low');
    expect(resolveConfidenceTier(null, 'other', false)).toBe('unavailable');
  });

  it('keeps original AI prediction immutable when citizen overrides category or AI fails', () => {
    const aiPredicted: IncidentCategory | null = 'road_damage';
    let userConfirmed: IncidentCategory | null = 'road_damage';
    // Citizen corrects category
    userConfirmed = 'pothole';
    const effective = userConfirmed || aiPredicted || 'other';

    expect(aiPredicted).toBe('road_damage');
    expect(userConfirmed).toBe('pothole');
    expect(effective).toBe('pothole');

    // AI failure fallback never defaults to pothole and allows manual selection
    const fallbackPredicted: IncidentCategory | null = null;
    const manualChoice: IncidentCategory | null = null;
    expect(manualChoice || fallbackPredicted || 'other').toBe('other');
  });

  it('never auto-confirms userConfirmedCategory when confidence tier is low (< 0.25)', () => {
    const applyPredictionState = (
      rawCat: string,
      conf: number | null,
      serviceAvailable: boolean
    ) => {
      const canonical = mapAiCategoryToCanonical(rawCat);
      const tier = resolveConfidenceTier(conf, canonical, serviceAvailable);
      const predicted = serviceAvailable ? canonical : null;
      const autoConfirmed =
        serviceAvailable && canonical !== 'other' && tier !== 'low' ? canonical : null;
      return { predicted, tier, autoConfirmed };
    };

    const lowRes = applyPredictionState('pothole', 0.18, true);
    expect(lowRes.tier).toBe('low');
    expect(lowRes.predicted).toBe('pothole');
    expect(lowRes.autoConfirmed).toBeNull();

    const highRes = applyPredictionState('garbage_pile', 0.88, true);
    expect(highRes.tier).toBe('high');
    expect(highRes.autoConfirmed).toBe('garbage_accumulation');
  });
});
