// ============================================================
// Civiora Reverse Geocoding Service
// Preserves exact measured coordinates & avoids duplicate lookups
// ============================================================

import { findDistrictByCoordinates, resolveTamilNaduDistrict } from '@civicpulse/shared';
import type { CivicLocation } from '../../stores/locationStore';
import { getGoogleMaps, parseGoogleAddressComponents } from '../googleMapsService';

export interface ReverseGeocodeDetails extends CivicLocation {
  neighborhood?: string;
  municipality?: string;
  ward?: string;
  addressResolved: boolean;
}

const addressCache = new Map<string, Omit<ReverseGeocodeDetails, 'latitude' | 'longitude'>>();
const inflightRequests = new Map<string, Promise<ReverseGeocodeDetails>>();

function makeCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

/**
 * Resolves street/locality/city/district/postalCode/country for an exact coordinate pair.
 * Never overwrites or shifts the caller's original latitude/longitude or device accuracy.
 */
export async function resolveAddressForCoordinates(
  lat: number,
  lng: number,
  options?: {
    preserveAccuracy?: number;
    preserveSource?: CivicLocation['source'];
    preserveAccuracyConfidence?: CivicLocation['accuracyConfidence'];
    skipCache?: boolean;
  },
): Promise<ReverseGeocodeDetails> {
  const key = makeCacheKey(lat, lng);

  if (!options?.skipCache) {
    const cached = addressCache.get(key);
    if (cached) {
      return {
        ...cached,
        latitude: lat,
        longitude: lng,
        accuracy: options?.preserveAccuracy ?? cached.accuracy,
        accuracyConfidence: options?.preserveAccuracyConfidence ?? cached.accuracyConfidence,
        source: options?.preserveSource ?? cached.source,
        selectedAt: new Date().toISOString(),
      };
    }

    const existing = inflightRequests.get(key);
    if (existing) {
      const resolved = await existing;
      return {
        ...resolved,
        latitude: lat,
        longitude: lng,
        accuracy: options?.preserveAccuracy ?? resolved.accuracy,
        accuracyConfidence: options?.preserveAccuracyConfidence ?? resolved.accuracyConfidence,
        source: options?.preserveSource ?? resolved.source,
      };
    }
  }

  const job = performReverseGeocode(lat, lng, options);
  inflightRequests.set(key, job);
  try {
    const result = await job;
    if (result.addressResolved) {
      const { latitude: _lat, longitude: _lng, ...cacheable } = result;
      addressCache.set(key, cacheable);
      if (addressCache.size > 150) {
        const oldestKey = addressCache.keys().next().value;
        if (oldestKey) addressCache.delete(oldestKey);
      }
    }
    return result;
  } finally {
    inflightRequests.delete(key);
  }
}

async function performReverseGeocode(
  lat: number,
  lng: number,
  options?: {
    preserveAccuracy?: number;
    preserveSource?: CivicLocation['source'];
    preserveAccuracyConfidence?: CivicLocation['accuracyConfidence'];
  },
): Promise<ReverseGeocodeDetails> {
  // 1. Google Maps Geocoder when loaded
  try {
    const g = await getGoogleMaps();
    if (g?.maps?.Geocoder) {
      const geocoder = new g.maps.Geocoder();
      const response = await geocoder.geocode({ location: { lat, lng } });
      if (response.results && response.results.length > 0) {
        const top = response.results[0]!;
        const parsed = parseGoogleAddressComponents(
          lat,
          lng,
          top.formatted_address,
          top.address_components,
          top.place_id,
          options?.preserveAccuracy,
        );

        let ward: string | undefined;
        let neighborhood: string | undefined;
        for (const comp of top.address_components || []) {
          if (comp.types.includes('neighborhood')) neighborhood = comp.long_name;
          if (comp.types.includes('sublocality_level_2') || comp.types.includes('ward' as any)) {
            ward = comp.long_name;
          }
        }

        return {
          ...parsed,
          latitude: lat,
          longitude: lng,
          accuracy: options?.preserveAccuracy,
          accuracyConfidence: options?.preserveAccuracyConfidence ?? parsed.accuracyConfidence,
          source: options?.preserveSource ?? parsed.source,
          neighborhood,
          municipality: parsed.city,
          ward,
          addressResolved: true,
        };
      }
    }
  } catch (err) {
    console.warn('[Civiora] Google Geocoder fallback engaged:', err);
  }

  // 2. Nominatim fallback
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`,
      {
        headers: {
          'Accept-Language': 'en',
          'User-Agent': 'Civiora-GovTech-TamilNadu/2.0',
        },
      },
    );

    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const locality = addr.suburb || addr.neighbourhood || addr.village || addr.hamlet;
      const districtRaw = addr.state_district || addr.county || addr.district;

      const matchedDistrict =
        resolveTamilNaduDistrict(districtRaw) ||
        resolveTamilNaduDistrict(addr.city || addr.town) ||
        findDistrictByCoordinates(lng, lat);

      const districtName = matchedDistrict?.name || districtRaw || 'Unknown District';
      const cityName =
        addr.city || addr.town || addr.municipality || matchedDistrict?.headquarters || locality || 'Unknown Locality';
      const ward = addr.ward || addr.city_district || undefined;

      return {
        latitude: lat,
        longitude: lng,
        accuracy: options?.preserveAccuracy,
        accuracyConfidence: options?.preserveAccuracyConfidence ?? 'approximate',
        formattedAddress: data.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        name: data.name || addr.amenity || addr.road || cityName,
        street: addr.road,
        locality,
        neighborhood: addr.neighbourhood || addr.suburb,
        municipality: addr.municipality || addr.city || addr.town,
        ward,
        city: cityName,
        district: districtName,
        districtId: matchedDistrict?.id,
        state: addr.state || (matchedDistrict ? 'Tamil Nadu' : 'Unknown State'),
        country: addr.country || 'India',
        postalCode: addr.postcode,
        placeId: data.place_id ? String(data.place_id) : undefined,
        source: options?.preserveSource ?? 'MAP_SELECTION',
        selectedAt: new Date().toISOString(),
        addressResolved: true,
      };
    }
  } catch (fallbackErr) {
    console.error('[Civiora] Reverse geocode fallback note:', fallbackErr);
  }

  // 3. Coordinate-only fallback (never mutates coordinates)
  const districtFallback = findDistrictByCoordinates(lng, lat);
  return {
    latitude: lat,
    longitude: lng,
    accuracy: options?.preserveAccuracy,
    accuracyConfidence: options?.preserveAccuracyConfidence ?? 'unavailable',
    formattedAddress: `${districtFallback?.name || 'Coordinates'} Coordinates: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    city: districtFallback?.headquarters || 'Unknown City',
    district: districtFallback?.name || 'Unknown District',
    districtId: districtFallback?.id,
    state: districtFallback ? 'Tamil Nadu' : 'Unknown State',
    country: 'India',
    source: options?.preserveSource ?? 'MAP_SELECTION',
    selectedAt: new Date().toISOString(),
    addressResolved: false,
  };
}
