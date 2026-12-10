// ============================================================
// Civiora Location Quality Classification & Reading Selection
// ============================================================

import {
  DEFAULT_MAX_READING_AGE_MS,
  haversineDistanceMeters,
  isFreshReading,
  isValidCoordinatePair,
  type LocationReading,
} from './locationValidation';

export type LocationQualityTier = 'high' | 'good' | 'approximate' | 'low' | 'invalid';

export interface LocationQualityAssessment {
  tier: LocationQualityTier;
  label: string;
  guidance: string;
  isPrecisionEligible: boolean;
  requiresConfirmation: boolean;
}

export const ACCURACY_THRESHOLDS = {
  HIGH_MAX_METERS: 10,
  GOOD_MAX_METERS: 25,
  APPROXIMATE_MAX_METERS: 50,
  STATIONARY_JITTER_METERS: 4,
} as const;

/**
 * Classifies reported horizontal accuracy & freshness under Civiora accuracy policy:
 *  - 0–10 m     -> high (suitable for precision-sensitive incident confirmation)
 *  - >10–25 m   -> good (usable with accuracy notice)
 *  - >25–50 m   -> approximate (prompt citizen confirmation or manual pin refinement)
 *  - >50 m      -> low (continue acquiring or verify on map)
 *  - invalid/stale/missing -> invalid
 */
export function assessLocationQuality(
  accuracyMeters?: number | null,
  timestampMs?: number,
  maxAgeMs = DEFAULT_MAX_READING_AGE_MS,
  now = Date.now(),
): LocationQualityAssessment {
  if (
    accuracyMeters === undefined ||
    accuracyMeters === null ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters <= 0
  ) {
    return {
      tier: 'invalid',
      label: 'Unavailable',
      guidance: 'No valid accuracy radius reported by device.',
      isPrecisionEligible: false,
      requiresConfirmation: true,
    };
  }

  if (timestampMs !== undefined && !isFreshReading(timestampMs, maxAgeMs, now)) {
    return {
      tier: 'invalid',
      label: 'Stale Fix',
      guidance: 'Reading exceeded freshness window; waiting for fresh fix.',
      isPrecisionEligible: false,
      requiresConfirmation: true,
    };
  }

  if (accuracyMeters <= ACCURACY_THRESHOLDS.HIGH_MAX_METERS) {
    return {
      tier: 'high',
      label: 'High Accuracy',
      guidance: 'Suitable for precision-sensitive location confirmation.',
      isPrecisionEligible: true,
      requiresConfirmation: false,
    };
  }

  if (accuracyMeters <= ACCURACY_THRESHOLDS.GOOD_MAX_METERS) {
    return {
      tier: 'good',
      label: 'Good Accuracy',
      guidance: 'Usable device fix; verify exact hazard placement on map.',
      isPrecisionEligible: true,
      requiresConfirmation: true,
    };
  }

  if (accuracyMeters <= ACCURACY_THRESHOLDS.APPROXIMATE_MAX_METERS) {
    return {
      tier: 'approximate',
      label: 'Approximate',
      guidance: 'Moderate uncertainty; inspect pin and adjust on map if needed.',
      isPrecisionEligible: false,
      requiresConfirmation: true,
    };
  }

  return {
    tier: 'low',
    label: 'Low Accuracy',
    guidance: 'Coarse network or cell fix detected; continue acquiring or pin manually.',
    isPrecisionEligible: false,
    requiresConfirmation: true,
  };
}

/**
 * Compares candidate vs current reading cleanly:
 * - Rejects invalid readings
 * - Never allows an older reading to overwrite a newer accepted fix
 * - Guards against noisy stationary GPS jitter (<4m) unless accuracy improves noticeably
 * - Prefers sharp accuracy inside a live acquisition window
 */
export function selectBetterLocationReading(
  current: LocationReading | null,
  candidate: LocationReading,
  options?: {
    maxAgeMs?: number;
    jitterThresholdMeters?: number;
    allowCoarserUpdateIfMovedMeters?: number;
  },
): { accepted: boolean; selected: LocationReading | null; reason: string } {
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_MAX_READING_AGE_MS;
  const jitterThreshold = options?.jitterThresholdMeters ?? ACCURACY_THRESHOLDS.STATIONARY_JITTER_METERS;
  const moveOverrideMeters = options?.allowCoarserUpdateIfMovedMeters ?? 35;

  if (
    !candidate.isValidated ||
    !isValidCoordinatePair(candidate.latitude, candidate.longitude, candidate.accuracy)
  ) {
    return { accepted: false, selected: current, reason: 'invalid_candidate' };
  }

  if (!isFreshReading(candidate.timestamp, maxAgeMs)) {
    return { accepted: false, selected: current, reason: 'stale_candidate' };
  }

  if (!current) {
    return { accepted: true, selected: candidate, reason: 'initial_valid' };
  }

  // Never allow older timestamp to overwrite a newer accepted reading
  if (candidate.timestamp < current.timestamp) {
    return { accepted: false, selected: current, reason: 'older_timestamp_rejected' };
  }

  const distMeters = haversineDistanceMeters(
    current.latitude,
    current.longitude,
    candidate.latitude,
    candidate.longitude,
  );

  // If stationary jitter (<4m) and accuracy did not tighten meaningfully, suppress churn
  if (distMeters < jitterThreshold && candidate.accuracy >= current.accuracy - 2) {
    return { accepted: false, selected: current, reason: 'stationary_jitter_ignored' };
  }

  // If candidate accuracy is dramatically worse while user barely moved and current is fresh, hold current
  const currentStillFresh = isFreshReading(current.timestamp, maxAgeMs, candidate.timestamp);
  if (
    currentStillFresh &&
    candidate.accuracy > current.accuracy * 1.5 &&
    candidate.accuracy > ACCURACY_THRESHOLDS.GOOD_MAX_METERS &&
    distMeters < moveOverrideMeters
  ) {
    return { accepted: false, selected: current, reason: 'coarser_fix_ignored' };
  }

  return { accepted: true, selected: candidate, reason: 'improved_or_moved' };
}
