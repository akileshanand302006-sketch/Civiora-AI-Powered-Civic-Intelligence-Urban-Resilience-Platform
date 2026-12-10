import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acquirePrecisionLocation,
  fetchApproximateIpFallback,
  getCachedFallbackLocation,
  LocationAcquisitionError,
  startLiveTrackingSession,
  type PrecisionAcquisitionOptions,
} from '../services/location/locationService';
import {
  assessLocationQuality,
  type LocationQualityAssessment,
} from '../services/location/locationQuality';
import {
  resolveAddressForCoordinates,
  type ReverseGeocodeDetails,
} from '../services/location/reverseGeocodingService';
import {
  isValidCoordinatePair,
  type LocationEngineState,
  type LocationReading,
} from '../services/location/locationValidation';
import { useLocationPermission } from './useLocationPermission';

export interface UseLiveLocationOptions {
  enableWatch?: boolean;
  minIntervalMs?: number;
  maxWaitMs?: number;
  autoResolveAddress?: boolean;
}

export function useLiveLocation(options?: UseLiveLocationOptions) {
  const { permission, refreshPermission } = useLocationPermission();

  const [state, setState] = useState<LocationEngineState>({
    status: 'idle',
    location: null,
    error: null,
    permission: 'prompt',
  });
  const [address, setAddress] = useState<ReverseGeocodeDetails | null>(null);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);
  const [isWatching, setIsWatching] = useState(false);
  const [manuallyAdjusted, setManuallyAdjusted] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const stopWatchRef = useRef<(() => void) | null>(null);
  const lastSeqRef = useRef(0);

  useEffect(() => {
    setState((prev) => ({ ...prev, permission }));
  }, [permission]);

  const resolveAddress = useCallback(
    async (reading: LocationReading) => {
      if (options?.autoResolveAddress === false) return null;
      const reqId = ++lastSeqRef.current;
      setIsResolvingAddress(true);
      try {
        const mappedSource =
          reading.source === 'device'
            ? 'CURRENT_GPS'
            : reading.source === 'manual'
              ? 'MAP_SELECTION'
              : 'SAVED_LOCATION';

        const details = await resolveAddressForCoordinates(reading.latitude, reading.longitude, {
          preserveAccuracy: reading.accuracy,
          preserveSource: mappedSource,
          preserveAccuracyConfidence:
            reading.source === 'ip'
              ? 'approximate'
              : assessLocationQuality(reading.accuracy).tier === 'high' ||
                  assessLocationQuality(reading.accuracy).tier === 'good'
                ? 'high'
                : 'approximate',
        });

        if (reqId === lastSeqRef.current) {
          setAddress(details);
        }
        return details;
      } catch {
        return null;
      } finally {
        if (reqId === lastSeqRef.current) {
          setIsResolvingAddress(false);
        }
      }
    },
    [options?.autoResolveAddress],
  );

  const applyReading = useCallback(
    async (reading: LocationReading, opts?: { skipAddress?: boolean }) => {
      const quality = assessLocationQuality(reading.accuracy, reading.timestamp);
      const nextStatus: LocationEngineState['status'] =
        reading.source === 'cached'
          ? 'cached'
          : reading.source === 'ip'
            ? 'approximate'
            : quality.tier === 'high' || quality.tier === 'good'
              ? 'accurate'
              : 'approximate';

      setState((prev) => ({
        ...prev,
        status: nextStatus,
        location: reading,
        error: null,
      }));

      if (!opts?.skipAddress) {
        await resolveAddress(reading);
      }
    },
    [resolveAddress],
  );

  const stopTracking = useCallback(() => {
    if (stopWatchRef.current) {
      stopWatchRef.current();
      stopWatchRef.current = null;
    }
    setIsWatching(false);
  }, []);

  const requestFreshLocation = useCallback(
    async (acquireOpts?: PrecisionAcquisitionOptions): Promise<LocationReading | null> => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setManuallyAdjusted(false);
      setState((prev) => ({ ...prev, status: 'requesting', error: null }));

      try {
        setState((prev) => ({ ...prev, status: 'acquiring', error: null }));
        const reading = await acquirePrecisionLocation({
          maxWaitMs: options?.maxWaitMs ?? 15_000,
          ...acquireOpts,
          signal: controller.signal,
          onIntermediateReading: (intermediate) => {
            setState((prev) => ({
              ...prev,
              status: 'acquiring',
              location: intermediate,
            }));
            acquireOpts?.onIntermediateReading?.(intermediate);
          },
        });

        await applyReading(reading);
        void refreshPermission();
        return reading;
      } catch (err: any) {
        if (err instanceof LocationAcquisitionError && err.type === 'ABORTED') {
          return null;
        }

        const cached = getCachedFallbackLocation();
        const errStatus: LocationEngineState['status'] =
          err?.type === 'PERMISSION_DENIED'
            ? 'denied'
            : err?.type === 'POSITION_UNAVAILABLE' || err?.type === 'UNSUPPORTED'
              ? 'unavailable'
              : 'error';

        setState((prev) => ({
          ...prev,
          status: errStatus,
          location: prev.location || cached,
          error: err?.message || 'Unable to retrieve your current device location.',
        }));
        void refreshPermission();
        return null;
      }
    },
    [applyReading, options?.maxWaitMs, refreshPermission],
  );

  const startTracking = useCallback(() => {
    stopTracking();
    try {
      setState((prev) => ({ ...prev, status: 'acquiring', error: null }));
      const stop = startLiveTrackingSession({
        minIntervalMs: options?.minIntervalMs ?? 3000,
        onReading: (reading) => {
          void applyReading(reading, { skipAddress: true });
        },
        onError: (err) => {
          setState((prev) => ({
            ...prev,
            status: err.type === 'PERMISSION_DENIED' ? 'denied' : 'unavailable',
            error: err.message,
          }));
          if (err.type === 'PERMISSION_DENIED') {
            stopTracking();
          }
        },
      });
      stopWatchRef.current = stop;
      setIsWatching(true);
    } catch (err: any) {
      setState((prev) => ({
        ...prev,
        status: 'unavailable',
        error: err?.message || 'Unable to start live location tracking.',
      }));
    }
  }, [applyReading, options?.minIntervalMs, stopTracking]);

  const setManualLocation = useCallback(
    async (latitude: number, longitude: number, accuracyMeters = 10) => {
      if (!isValidCoordinatePair(latitude, longitude, accuracyMeters)) return null;
      setManuallyAdjusted(true);
      const reading: LocationReading = {
        latitude,
        longitude,
        accuracy: accuracyMeters,
        timestamp: Date.now(),
        source: 'manual',
        isFresh: true,
        isValidated: true,
      };
      await applyReading(reading);
      return reading;
    },
    [applyReading],
  );

  const tryIpFallback = useCallback(async () => {
    const result = await fetchApproximateIpFallback();
    if (result.available && result.reading) {
      await applyReading(result.reading);
    }
    return result;
  }, [applyReading]);

  useEffect(() => {
    if (options?.enableWatch) {
      startTracking();
    }
    return () => {
      if (abortRef.current) abortRef.current.abort();
      stopTracking();
    };
  }, [options?.enableWatch, startTracking, stopTracking]);

  const quality: LocationQualityAssessment = state.location
    ? assessLocationQuality(
        state.location.accuracy,
        state.location.timestamp,
        state.location.source === 'cached' || state.location.source === 'ip'
          ? Infinity
          : undefined,
      )
    : assessLocationQuality(undefined);

  return {
    state,
    address,
    quality,
    isResolvingAddress,
    isWatching,
    manuallyAdjusted,
    requestFreshLocation,
    startTracking,
    stopTracking,
    setManualLocation,
    tryIpFallback,
    resolveAddress,
  };
}
