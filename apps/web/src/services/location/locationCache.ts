// ============================================================
// Civiora Location Cache (Last-Known Device Fix & Address Cache)
// Never labels cached fixes as live fresh device locations.
// ============================================================

import { isValidCoordinatePair, type LocationReading } from './locationValidation';

const LAST_KNOWN_KEY = 'cp_last_known_device_location';
const DEFAULT_MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000; // 24h ceiling for fallback display

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // ignore quota errors
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Persists a validated device reading for temporary offline fallback.
 */
export function saveLastKnownDeviceReading(reading: LocationReading): void {
  if (reading.source !== 'device' || !reading.isValidated) return;
  if (!isValidCoordinatePair(reading.latitude, reading.longitude, reading.accuracy)) return;

  safeStorageSet(
    LAST_KNOWN_KEY,
    JSON.stringify({
      latitude: reading.latitude,
      longitude: reading.longitude,
      accuracy: reading.accuracy,
      altitude: reading.altitude ?? null,
      heading: reading.heading ?? null,
      speed: reading.speed ?? null,
      timestamp: reading.timestamp,
    }),
  );
}

/**
 * Loads last-known reading explicitly flagged as source='cached' and isFresh=false.
 */
export function getLastKnownDeviceReading(
  maxCacheAgeMs = DEFAULT_MAX_CACHE_AGE_MS,
  now = Date.now(),
): LocationReading | null {
  const raw = safeStorageGet(LAST_KNOWN_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    if (!isValidCoordinatePair(parsed.latitude, parsed.longitude, parsed.accuracy)) {
      clearLastKnownDeviceReading();
      return null;
    }
    if (!Number.isFinite(parsed.timestamp) || now - parsed.timestamp > maxCacheAgeMs) {
      clearLastKnownDeviceReading();
      return null;
    }

    return {
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      accuracy: parsed.accuracy ?? 0,
      altitude: parsed.altitude ?? null,
      heading: parsed.heading ?? null,
      speed: parsed.speed ?? null,
      timestamp: parsed.timestamp,
      source: 'cached',
      isFresh: false,
      isValidated: true,
    };
  } catch {
    clearLastKnownDeviceReading();
    return null;
  }
}

export function clearLastKnownDeviceReading(): void {
  safeStorageRemove(LAST_KNOWN_KEY);
}
