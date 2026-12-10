// ============================================================
// Civiora Centralized Live Geolocation Acquisition Engine
// Priority hierarchy:
//   1) Bounded high-accuracy watchPosition acquisition window
//   2) Best validated reading selection (stale/jitter filtered)
//   3) Last-known cached reading (explicitly tagged 'cached')
//   4) Approximate backend IP fallback (never labeled as GPS)
// ============================================================

import { api } from '../api';
import {
  getLastKnownDeviceReading,
  saveLastKnownDeviceReading,
} from './locationCache';
import {
  ACCURACY_THRESHOLDS,
  assessLocationQuality,
  selectBetterLocationReading,
} from './locationQuality';
import {
  DEFAULT_MAX_READING_AGE_MS,
  normalizeBrowserPosition,
  type LocationReading,
} from './locationValidation';

export type LocationAcquisitionErrorType =
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED'
  | 'INVALID_COORDINATES'
  | 'ABORTED'
  | 'UNKNOWN';

export class LocationAcquisitionError extends Error {
  public readonly type: LocationAcquisitionErrorType;
  public readonly canRetry: boolean;

  constructor(type: LocationAcquisitionErrorType, message: string, canRetry = true) {
    super(message);
    this.name = 'LocationAcquisitionError';
    this.type = type;
    this.canRetry = canRetry;
  }
}

export interface PrecisionAcquisitionOptions {
  targetAccuracyMeters?: number;
  goodAccuracyMeters?: number;
  maxWaitMs?: number;
  settleAfterGoodMs?: number;
  maxReadingAgeMs?: number;
  signal?: AbortSignal;
  onIntermediateReading?: (reading: LocationReading) => void;
}

export interface IpFallbackResult {
  available: boolean;
  reading: LocationReading | null;
  city?: string;
  district?: string;
  districtId?: string;
  state?: string;
  country?: string;
  note?: string;
}

/**
 * Queries Permissions API safely across modern/legacy browsers.
 */
export async function checkGeolocationPermission(): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unsupported';
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    return status.state;
  } catch {
    return 'unsupported';
  }
}

/**
 * Subscribes to live browser permission state changes when supported.
 */
export async function subscribeGeolocationPermission(
  onChange: (state: PermissionState) => void,
): Promise<() => void> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return () => {};
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    onChange(status.state);
    const handler = () => onChange(status.state);
    status.addEventListener?.('change', handler);
    return () => {
      status.removeEventListener?.('change', handler);
    };
  } catch {
    return () => {};
  }
}

export function assertGeolocationCapable(): void {
  if (typeof window === 'undefined' || !navigator?.geolocation) {
    throw new LocationAcquisitionError(
      'UNSUPPORTED',
      'Geolocation is not supported by your browser. Please pick your location manually on the map.',
      false,
    );
  }
  if (
    window.isSecureContext === false &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    throw new LocationAcquisitionError(
      'INSECURE_CONTEXT',
      'Live location requires HTTPS. Switch to HTTPS or select your exact location manually on the map.',
      false,
    );
  }
}

/**
 * Maps browser GeolocationPositionError to structured LocationAcquisitionError.
 */
export function mapBrowserGeolocationError(err: GeolocationPositionError): LocationAcquisitionError {
  if (err.code === 1) {
    return new LocationAcquisitionError(
      'PERMISSION_DENIED',
      'Location permission was denied. Enable Location in browser site settings or select manually on the map.',
      true,
    );
  }
  if (err.code === 2) {
    return new LocationAcquisitionError(
      'POSITION_UNAVAILABLE',
      'Device position is currently unavailable. Check device location services or pick on the map.',
      true,
    );
  }
  if (err.code === 3) {
    return new LocationAcquisitionError(
      'TIMEOUT',
      'Location acquisition timed out while waiting for a fresh fix. Move outdoors or retry.',
      true,
    );
  }
  return new LocationAcquisitionError(
    'UNKNOWN',
    err.message || 'Unable to acquire device location.',
    true,
  );
}

/**
 * Acquires the highest-accuracy fresh device reading inside a bounded watchPosition window.
 * Never returns fabricated coordinates or stale cached values as fresh fixes.
 */
export function acquirePrecisionLocation(
  options?: PrecisionAcquisitionOptions,
): Promise<LocationReading> {
  assertGeolocationCapable();

  const targetAccuracy = options?.targetAccuracyMeters ?? ACCURACY_THRESHOLDS.HIGH_MAX_METERS;
  const goodAccuracy = options?.goodAccuracyMeters ?? ACCURACY_THRESHOLDS.GOOD_MAX_METERS;
  const maxWaitMs = options?.maxWaitMs ?? 15_000;
  const settleAfterGoodMs = options?.settleAfterGoodMs ?? 2_500;
  const maxAgeMs = options?.maxReadingAgeMs ?? DEFAULT_MAX_READING_AGE_MS;

  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new LocationAcquisitionError('ABORTED', 'Location request was cancelled.', true));
      return;
    }

    let settled = false;
    let bestReading: LocationReading | null = null;
    let lastError: LocationAcquisitionError | null = null;
    let watchId: number | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let goodTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (maxTimer !== null) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      if (goodTimer !== null) {
        clearTimeout(goodTimer);
        goodTimer = null;
      }
      options?.signal?.removeEventListener('abort', handleAbort);
    };

    const finishWithBest = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (bestReading) {
        saveLastKnownDeviceReading(bestReading);
        resolve(bestReading);
      } else if (lastError) {
        reject(lastError);
      } else {
        reject(
          new LocationAcquisitionError(
            'TIMEOUT',
            'Unable to obtain a valid fresh fix within the acquisition window.',
            true,
          ),
        );
      }
    };

    const failImmediately = (err: LocationAcquisitionError) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const handleAbort = () => {
      failImmediately(
        new LocationAcquisitionError('ABORTED', 'Location acquisition cancelled.', true),
      );
    };
    options?.signal?.addEventListener('abort', handleAbort);

    maxTimer = setTimeout(finishWithBest, maxWaitMs);

    if (typeof navigator.geolocation.watchPosition !== 'function') {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          try {
            bestReading = normalizeBrowserPosition(pos, { maxAgeMs });
            finishWithBest();
          } catch (validationErr: any) {
            failImmediately(
              new LocationAcquisitionError(
                'INVALID_COORDINATES',
                validationErr?.message || 'Invalid device reading.',
                true,
              ),
            );
          }
        },
        (geoErr) => failImmediately(mapBrowserGeolocationError(geoErr)),
        { enableHighAccuracy: true, maximumAge: 0, timeout: maxWaitMs },
      );
      return;
    }

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (settled) return;
          try {
            const candidate = normalizeBrowserPosition(pos, { maxAgeMs });
            const selection = selectBetterLocationReading(bestReading, candidate, { maxAgeMs });
            if (!selection.accepted || !selection.selected) return;

            bestReading = selection.selected;
            options?.onIntermediateReading?.(bestReading);

            const quality = assessLocationQuality(
              bestReading.accuracy,
              bestReading.timestamp,
              maxAgeMs,
            );

            // Settle immediately once high-precision lock achieved
            if (bestReading.accuracy <= targetAccuracy && quality.tier === 'high') {
              finishWithBest();
              return;
            }

            // Settle shortly after achieving good accuracy unless a sharper reading arrives
            if (bestReading.accuracy <= goodAccuracy && goodTimer === null) {
              goodTimer = setTimeout(finishWithBest, settleAfterGoodMs);
            }
          } catch (validationErr: any) {
            lastError = new LocationAcquisitionError(
              'INVALID_COORDINATES',
              validationErr?.message || 'Ignored invalid device reading.',
              true,
            );
          }
        },
        (geoErr) => {
          const mapped = mapBrowserGeolocationError(geoErr);
          lastError = mapped;

          if (mapped.type === 'PERMISSION_DENIED') {
            failImmediately(mapped);
            return;
          }

          // If we already acquired a valid reading during the window, return it rather than failing
          if (bestReading) {
            finishWithBest();
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: maxWaitMs,
        },
      );
    } catch (watchErr: any) {
      failImmediately(
        new LocationAcquisitionError(
          'UNKNOWN',
          watchErr?.message || 'Failed to start browser geolocation watcher.',
          true,
        ),
      );
    }
  });
}

let activeSingletonStop: (() => void) | null = null;

/**
 * Starts a single live tracking session for operational workflows (e.g., field worker tracking).
 * Automatically tears down any superseded watcher so concurrent watchers cannot accumulate.
 */
export function startLiveTrackingSession(params: {
  onReading: (reading: LocationReading) => void;
  onError: (err: LocationAcquisitionError) => void;
  minIntervalMs?: number;
  jitterThresholdMeters?: number;
}): () => void {
  assertGeolocationCapable();

  if (activeSingletonStop) {
    activeSingletonStop();
    activeSingletonStop = null;
  }

  const minIntervalMs = params.minIntervalMs ?? 3000;
  let lastAccepted: LocationReading | null = null;
  let lastEmittedAt = 0;

  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      try {
        const candidate = normalizeBrowserPosition(pos);
        const decision = selectBetterLocationReading(lastAccepted, candidate, {
          jitterThresholdMeters: params.jitterThresholdMeters ?? 4,
        });
        if (!decision.accepted || !decision.selected) return;

        lastAccepted = decision.selected;
        saveLastKnownDeviceReading(lastAccepted);

        const now = Date.now();
        if (now - lastEmittedAt >= minIntervalMs) {
          lastEmittedAt = now;
          params.onReading(lastAccepted);
        }
      } catch {
        // reject silent corrupt frames cleanly
      }
    },
    (geoErr) => {
      params.onError(mapBrowserGeolocationError(geoErr));
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15_000,
    },
  );

  const stop = () => {
    navigator.geolocation.clearWatch(watchId);
    if (activeSingletonStop === stop) {
      activeSingletonStop = null;
    }
  };
  activeSingletonStop = stop;
  return stop;
}

/**
 * Returns last-known validated device fix labeled explicitly as 'cached' (never fresh).
 */
export function getCachedFallbackLocation(): LocationReading | null {
  return getLastKnownDeviceReading();
}

/**
 * Requests coarse approximate IP geolocation from backend API (never labeled as GPS).
 */
export async function fetchApproximateIpFallback(): Promise<IpFallbackResult> {
  try {
    const res = await api.get('/locations/ip');
    const data = res.data?.data;
    if (!data || !data.available || typeof data.latitude !== 'number' || typeof data.longitude !== 'number') {
      return {
        available: false,
        reading: null,
        note: data?.note || 'Coarse IP location is unavailable for this network.',
      };
    }

    const reading: LocationReading = {
      latitude: data.latitude,
      longitude: data.longitude,
      accuracy: typeof data.accuracy === 'number' && data.accuracy > 0 ? data.accuracy : 5000,
      timestamp: Date.now(),
      source: 'ip',
      isFresh: false,
      isValidated: true,
    };

    return {
      available: true,
      reading,
      city: data.city,
      district: data.district,
      districtId: data.districtId,
      state: data.state,
      country: data.country,
    };
  } catch {
    return {
      available: false,
      reading: null,
      note: 'Unable to resolve approximate network location.',
    };
  }
}
