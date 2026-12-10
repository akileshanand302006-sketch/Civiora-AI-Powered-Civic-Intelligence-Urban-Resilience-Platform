import {
  acquirePrecisionLocation,
  LocationAcquisitionError,
  startLiveTrackingSession,
} from './location/locationService';

export type LocationAcquisitionStatus =
  | 'idle'
  | 'requesting'
  | 'acquired'
  | 'resolving_address'
  | 'confirmed'
  | 'permission_denied'
  | 'timeout'
  | 'unavailable'
  | 'error';

export type AccuracyConfidence = 'high' | 'approximate' | 'low' | 'unavailable';

export interface ValidatedCoordinates {
  latitude: number;
  longitude: number;
  accuracy: number;
  accuracyConfidence: AccuracyConfidence;
  timestamp: string;
  heading?: number | null;
  speed?: number | null;
  source: 'CURRENT_GPS' | 'NETWORK_TRIANGULATION';
}

export type GeolocationErrorType =
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED'
  | 'INVALID_COORDINATES'
  | 'UNKNOWN';

export class GeolocationServiceError extends Error {
  public readonly type: GeolocationErrorType;
  public readonly userMessage: string;
  public readonly canRetry: boolean;

  constructor(type: GeolocationErrorType, userMessage: string, canRetry: boolean = true) {
    super(userMessage);
    this.name = 'GeolocationServiceError';
    this.type = type;
    this.userMessage = userMessage;
    this.canRetry = canRetry;
  }
}

/**
 * Classify reported horizontal accuracy into civic operational confidence
 * Guidelines:
 * - 0–20m: High Confidence (Hardware GNSS/GPS lock)
 * - 20–50m: Approximate (Wi-Fi beacon triangulation)
 * - >50m: Low Confidence (Cellular tower or network centroid)
 */
export function classifyAccuracy(accuracyMeters?: number): AccuracyConfidence {
  if (accuracyMeters === undefined || accuracyMeters === null || accuracyMeters <= 0) {
    return 'unavailable';
  }
  if (accuracyMeters <= 20) return 'high';
  if (accuracyMeters <= 50) return 'approximate';
  return 'low';
}

/**
 * Rigorously validate coordinate plausibility and range
 */
export function validateCoordinates(lat: number, lng: number, accuracy?: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  if (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0)) return false;
  return true;
}

/**
 * Acquire fresh device geolocation position using bounded high-accuracy W3C watchPosition window.
 * NEVER silently degrades to low-accuracy stale cache or fabricated fallback coordinates.
 */
export async function acquireDevicePosition(
  options?: Partial<PositionOptions>
): Promise<ValidatedCoordinates> {
  try {
    const reading = await acquirePrecisionLocation({
      maxWaitMs: options?.timeout ?? 15000,
    });
    return {
      latitude: reading.latitude,
      longitude: reading.longitude,
      accuracy: reading.accuracy,
      accuracyConfidence: classifyAccuracy(reading.accuracy),
      timestamp: new Date(reading.timestamp).toISOString(),
      heading: reading.heading ?? null,
      speed: reading.speed ?? null,
      source: 'CURRENT_GPS',
    };
  } catch (err: any) {
    if (err instanceof LocationAcquisitionError) {
      const mappedType: GeolocationErrorType =
        err.type === 'ABORTED' ? 'UNKNOWN' : (err.type as GeolocationErrorType);
      throw new GeolocationServiceError(mappedType, err.message, err.canRetry);
    }
    throw new GeolocationServiceError(
      'UNKNOWN',
      err?.message || 'Unable to acquire device location.',
      true
    );
  }
}

/**
 * Safe watchPosition for continuous tracking when required
 * Returns an unwatch cleanup callback
 */
export function watchDevicePosition(
  onUpdate: (coords: ValidatedCoordinates) => void,
  onError: (err: GeolocationServiceError) => void,
  options?: PositionOptions
): () => void {
  try {
    return startLiveTrackingSession({
      onReading: (reading) => {
        onUpdate({
          latitude: reading.latitude,
          longitude: reading.longitude,
          accuracy: reading.accuracy,
          accuracyConfidence: classifyAccuracy(reading.accuracy),
          timestamp: new Date(reading.timestamp).toISOString(),
          heading: reading.heading ?? null,
          speed: reading.speed ?? null,
          source: 'CURRENT_GPS',
        });
      },
      onError: (err) => {
        const mappedType: GeolocationErrorType =
          err.type === 'ABORTED' ? 'UNKNOWN' : (err.type as GeolocationErrorType);
        onError(new GeolocationServiceError(mappedType, err.message, err.canRetry));
      },
      minIntervalMs: options?.maximumAge ?? 2000,
    });
  } catch (err: any) {
    const mappedType: GeolocationErrorType =
      err instanceof LocationAcquisitionError && err.type !== 'ABORTED'
        ? (err.type as GeolocationErrorType)
        : 'UNSUPPORTED';
    onError(
      new GeolocationServiceError(
        mappedType,
        err?.message || 'Geolocation is not supported by your current browser.',
        false
      )
    );
    return () => {};
  }
}
