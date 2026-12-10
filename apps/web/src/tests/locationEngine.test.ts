// ============================================================
// Civiora — Geolocation Engine, Accuracy Filtering, Jitter Guard,
// Bounded WatchPosition & Cache Isolation Verification Tests
// ============================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isValidCoordinatePair,
  isNonZeroCoordinate,
  isFreshReading,
  normalizeBrowserPosition,
  type LocationReading,
} from '../services/location/locationValidation';
import {
  assessLocationQuality,
  selectBetterLocationReading,
} from '../services/location/locationQuality';
import {
  saveLastKnownDeviceReading,
  getLastKnownDeviceReading,
  clearLastKnownDeviceReading,
} from '../services/location/locationCache';
import { acquirePrecisionLocation } from '../services/location/locationService';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
}

describe('Civiora Live Location Engine', () => {
  beforeEach(() => {
    if (typeof globalThis.localStorage === 'undefined') {
      vi.stubGlobal('localStorage', createMemoryStorage());
    } else {
      localStorage.clear();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('Coordinate Validation & Plausibility', () => {
    it('rejects NaN, Infinity, out-of-range coordinates, negative accuracy, and Null Island [0,0]', () => {
      expect(isValidCoordinatePair(11.0289, 77.0279, 8)).toBe(true);
      expect(isValidCoordinatePair(95, 77, 10)).toBe(false);
      expect(isValidCoordinatePair(11, -181, 10)).toBe(false);
      expect(isValidCoordinatePair(NaN, 77, 10)).toBe(false);
      expect(isValidCoordinatePair(11, 77, -1)).toBe(false);
      expect(isNonZeroCoordinate(0, 0)).toBe(false);
      expect(isNonZeroCoordinate(11.0289, 77.0279)).toBe(true);
    });

    it('rejects stale readings beyond freshness threshold', () => {
      const now = 1_700_000_000_000;
      expect(isFreshReading(now - 5_000, 60_000, now)).toBe(true);
      expect(isFreshReading(now - 120_000, 60_000, now)).toBe(false);
    });
  });

  describe('Accuracy Classification & Reading Selection', () => {
    it('classifies horizontal accuracy into high / good / approximate / low / invalid', () => {
      const now = Date.now();
      expect(assessLocationQuality(7, now, 60_000, now).tier).toBe('high');
      expect(assessLocationQuality(18, now, 60_000, now).tier).toBe('good');
      expect(assessLocationQuality(42, now, 60_000, now).tier).toBe('approximate');
      expect(assessLocationQuality(120, now, 60_000, now).tier).toBe('low');
      expect(assessLocationQuality(0, now, 60_000, now).tier).toBe('invalid');
      expect(assessLocationQuality(8, now - 120_000, 60_000, now).tier).toBe('invalid');
    });

    it('never allows older timestamps to overwrite newer accepted readings', () => {
      const now = Date.now();
      const newer: LocationReading = {
        latitude: 11.029,
        longitude: 77.028,
        accuracy: 10,
        timestamp: now,
        source: 'device',
        isFresh: true,
        isValidated: true,
      };
      const older: LocationReading = {
        latitude: 11.1,
        longitude: 77.1,
        accuracy: 5,
        timestamp: now - 5_000,
        source: 'device',
        isFresh: true,
        isValidated: true,
      };
      const result = selectBetterLocationReading(newer, older);
      expect(result.accepted).toBe(false);
      expect(result.selected).toEqual(newer);
      expect(result.reason).toBe('older_timestamp_rejected');
    });

    it('ignores stationary GPS jitter (<4m) unless accuracy improves significantly', () => {
      const now = Date.now();
      const base: LocationReading = {
        latitude: 11.0289,
        longitude: 77.0279,
        accuracy: 12,
        timestamp: now,
        source: 'device',
        isFresh: true,
        isValidated: true,
      };
      const jitter: LocationReading = {
        ...base,
        latitude: 11.02891, // ~1.1m north
        longitude: 77.02791,
        accuracy: 14,
        timestamp: now + 1000,
      };
      const result = selectBetterLocationReading(base, jitter);
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('stationary_jitter_ignored');
    });
  });

  describe('Bounded watchPosition Acquisition & Cache Isolation', () => {
    it('upgrades from initial coarse fix to sharp GNSS fix and cleans up watchPosition', async () => {
      const clearWatchMock = vi.fn();
      const watchPositionMock = vi.fn((successCb: PositionCallback) => {
        const now = Date.now();
        // 1st emit: coarse 250m fix
        setTimeout(() => {
          successCb({
            coords: {
              latitude: 11.031,
              longitude: 77.03,
              accuracy: 250,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: now,
            toJSON: () => ({}),
          });
        }, 5);

        // 2nd emit: sharp 8m GNSS lock
        setTimeout(() => {
          successCb({
            coords: {
              latitude: 11.0289,
              longitude: 77.0279,
              accuracy: 8,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: now + 20,
            toJSON: () => ({}),
          });
        }, 15);

        return 42;
      });

      vi.stubGlobal('window', {
        isSecureContext: true,
        location: { hostname: 'localhost' },
      });
      vi.stubGlobal('navigator', {
        geolocation: {
          watchPosition: watchPositionMock,
          clearWatch: clearWatchMock,
          getCurrentPosition: vi.fn(),
        },
      });

      const reading = await acquirePrecisionLocation({ maxWaitMs: 1000 });
      expect(reading.latitude).toBe(11.0289);
      expect(reading.longitude).toBe(77.0279);
      expect(reading.accuracy).toBe(8);
      expect(reading.source).toBe('device');
      expect(reading.isFresh).toBe(true);
      expect(clearWatchMock).toHaveBeenCalledWith(42);
    });

    it('tags restored cached readings explicitly as cached and non-fresh', () => {
      clearLastKnownDeviceReading();
      const now = Date.now();
      saveLastKnownDeviceReading({
        latitude: 13.0827,
        longitude: 80.2707,
        accuracy: 12,
        timestamp: now - 30_000,
        source: 'device',
        isFresh: true,
        isValidated: true,
      });

      const restored = getLastKnownDeviceReading();
      expect(restored).not.toBeNull();
      expect(restored!.source).toBe('cached');
      expect(restored!.isFresh).toBe(false);
      expect(restored!.latitude).toBe(13.0827);
      expect(restored!.longitude).toBe(80.2707);
    });

    it('normalizes raw GeolocationPosition safely', () => {
      const pos = {
        coords: {
          latitude: 11.1085,
          longitude: 77.3411,
          accuracy: 9.4,
          altitude: 310,
          altitudeAccuracy: 4,
          heading: 90,
          speed: 0,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      } as GeolocationPosition;

      const normalized = normalizeBrowserPosition(pos);
      expect(normalized.accuracy).toBe(9);
      expect(normalized.isValidated).toBe(true);
      expect(normalized.source).toBe('device');
    });
  });
});
