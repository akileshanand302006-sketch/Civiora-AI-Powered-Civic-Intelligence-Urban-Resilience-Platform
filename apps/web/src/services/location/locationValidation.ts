// ============================================================
// Civiora Location Validation & Plausibility Guard
// ============================================================

export type LocationSource = 'device' | 'cached' | 'ip' | 'manual';

export interface LocationReading {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  altitudeAccuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  timestamp: number;
  source: LocationSource;
  isFresh: boolean;
  isValidated: boolean;
}

export type LocationStatus =
  | 'idle'
  | 'requesting'
  | 'acquiring'
  | 'accurate'
  | 'approximate'
  | 'cached'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface LocationEngineState {
  status: LocationStatus;
  location: LocationReading | null;
  error: string | null;
  permission: PermissionState | 'unsupported';
}

export const DEFAULT_MAX_READING_AGE_MS = 60_000;
export const MAX_FUTURE_CLOCK_SKEW_MS = 60_000;
export const MAX_PLAUSIBLE_ACCURACY_M = 100_000;

/**
 * Validates latitude, longitude, and optional horizontal accuracy in meters.
 * Rejects NaN, Infinity, out-of-range coordinates, and negative/implausible accuracy.
 */
export function isValidCoordinatePair(
  latitude: number,
  longitude: number,
  accuracy?: number | null,
): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (latitude < -90 || latitude > 90) return false;
  if (longitude < -180 || longitude > 180) return false;
  if (accuracy !== undefined && accuracy !== null) {
    if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > MAX_PLAUSIBLE_ACCURACY_M) {
      return false;
    }
  }
  return true;
}

/**
 * Rejects null-island [0, 0] coordinates commonly emitted by uninitialized drivers.
 */
export function isNonZeroCoordinate(latitude: number, longitude: number): boolean {
  return !(Math.abs(latitude) < 1e-6 && Math.abs(longitude) < 1e-6);
}

/**
 * Validates that a GeolocationPosition timestamp is finite and not unreasonably in the future.
 */
export function isValidTimestamp(timestamp: number, now = Date.now()): boolean {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return false;
  if (timestamp > now + MAX_FUTURE_CLOCK_SKEW_MS) return false;
  return true;
}

/**
 * Checks whether a location timestamp is within the allowed freshness threshold.
 */
export function isFreshReading(
  timestamp: number,
  maxAgeMs = DEFAULT_MAX_READING_AGE_MS,
  now = Date.now(),
): boolean {
  if (!isValidTimestamp(timestamp, now)) return false;
  return now - timestamp <= maxAgeMs;
}

/**
 * Computes great-circle distance in meters using the Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Converts a browser GeolocationPosition into a validated LocationReading.
 * Throws Error if coordinates, accuracy, or timestamp are invalid.
 */
export function normalizeBrowserPosition(
  pos: GeolocationPosition,
  options?: { maxAgeMs?: number; now?: number },
): LocationReading {
  const now = options?.now ?? Date.now();
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_MAX_READING_AGE_MS;
  const { latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed } =
    pos.coords;

  if (!isValidCoordinatePair(latitude, longitude, accuracy) || !isNonZeroCoordinate(latitude, longitude)) {
    throw new Error('Device returned invalid or out-of-range coordinates.');
  }

  const timestamp = Number.isFinite(pos.timestamp) && pos.timestamp > 0 ? pos.timestamp : now;
  if (!isValidTimestamp(timestamp, now)) {
    throw new Error('Device returned an invalid location timestamp.');
  }

  const normalizedAccuracy = Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : 0;
  const fresh = isFreshReading(timestamp, maxAgeMs, now);

  return {
    latitude,
    longitude,
    accuracy: normalizedAccuracy,
    altitude: altitude ?? null,
    altitudeAccuracy: altitudeAccuracy ?? null,
    heading: heading ?? null,
    speed: speed ?? null,
    timestamp,
    source: 'device',
    isFresh: fresh,
    isValidated: true,
  };
}
