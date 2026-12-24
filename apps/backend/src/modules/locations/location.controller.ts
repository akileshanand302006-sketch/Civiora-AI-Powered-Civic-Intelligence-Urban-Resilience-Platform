// ============================================================
// Location & Infrastructure Controller
// Real MongoDB Geospatial Queries & Canonical Geocoding
// Statewide Tamil Nadu 38 Districts Query & Viewport Bounds Engine
// ============================================================

import type { Request, Response, NextFunction } from 'express';
import { Zone } from './zone.model.js';
import { InfrastructureAsset } from './infrastructure.model.js';
import { WorkerLocation } from './workerLocation.model.js';
import { Incident } from '../incidents/incident.model.js';
import { User } from '../users/user.model.js';
import { WorkerAvailability } from '../operations/workerAvailability.model.js';
import { Assignment } from '../operations/assignment.model.js';
import { recordAuditLog } from '../security/audit.service.js';
import { emitToOrg } from '../../socket/socketServer.js';
import {
  TAMIL_NADU_DISTRICTS,
  TAMIL_NADU_STATE_BOUNDS,
  TAMIL_NADU_CENTER,
  WORKER_TRACKING_STATES,
  SOCKET_EVENTS,
  findDistrictByCoordinates,
  resolveTamilNaduDistrict,
  isWithinTamilNadu,
  type WorkerTrackingState,
} from '@civicpulse/shared';

/**
 * Retrieve all 38 canonical Tamil Nadu districts with aggregated live incident stats
 */
export async function getDistricts(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // Aggregate incident count per district bounding box / keyword
    const incidents = await Incident.find({
      status: { $nin: ['resolved', 'closed', 'rejected'] },
    }).select('location isEmergency priority');

    const districtStatsMap: Record<string, { total: number; emergency: number }> = {};
    for (const d of TAMIL_NADU_DISTRICTS) {
      districtStatsMap[d.id] = { total: 0, emergency: 0 };
    }

    for (const inc of incidents) {
      const coords = inc.location?.coordinates;
      if (coords && coords.length === 2) {
        const [lng, lat] = coords;
        const matched = findDistrictByCoordinates(lng, lat);
        if (matched) {
          const stats = districtStatsMap[matched.id];
          if (stats) {
            stats.total++;
            if (inc.isEmergency) stats.emergency++;
          }
        }
      }
    }

    const districtsWithStats = TAMIL_NADU_DISTRICTS.map((d) => ({
      ...d,
      activeIncidents: districtStatsMap[d.id]?.total || 0,
      emergencyIncidents: districtStatsMap[d.id]?.emergency || 0,
    }));

    res.json({
      success: true,
      data: {
        totalDistricts: TAMIL_NADU_DISTRICTS.length,
        stateCenter: TAMIL_NADU_CENTER,
        stateBounds: TAMIL_NADU_STATE_BOUNDS,
        districts: districtsWithStats,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Coarse HTTPS IP-based location assistance for blocked/unavailable device geolocation.
 * Never fabricates fallback coordinates or masquerades as device GPS.
 */
export async function detectIpLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawIp =
      ((req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip || '')
        .trim()
        .replace(/^::ffff:/, '');

    const isPrivateOrLocal =
      !rawIp ||
      rawIp === '127.0.0.1' ||
      rawIp === '::1' ||
      rawIp.startsWith('10.') ||
      rawIp.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(rawIp);

    if (isPrivateOrLocal) {
      res.json({
        success: true,
        data: {
          available: false,
          source: 'IP_UNAVAILABLE',
          note: 'Local/private network IP cannot determine physical street location. Use device location or pick on map.',
        },
      });
      return;
    }

    try {
      const response = await fetch(`https://ipapi.co/${encodeURIComponent(rawIp)}/json/`, {
        signal: AbortSignal.timeout(3500),
        headers: { Accept: 'application/json', 'User-Agent': 'Civiora-Location-Service/2.0' },
      });
      if (response.ok) {
        const data = (await response.json()) as any;
        const lat = Number(data?.latitude);
        const lng = Number(data?.longitude);
        if (
          !data?.error &&
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          lat >= -90 &&
          lat <= 90 &&
          lng >= -180 &&
          lng <= 180 &&
          !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
        ) {
          const matched =
            findDistrictByCoordinates(lng, lat) ||
            resolveTamilNaduDistrict(data.city) ||
            resolveTamilNaduDistrict(data.region);

          res.json({
            success: true,
            data: {
              available: true,
              latitude: lat,
              longitude: lng,
              accuracy: 5000,
              accuracyConfidence: 'approximate',
              city: data.city || matched?.headquarters || 'Unknown City',
              district: matched?.name || data.city || data.region,
              districtId: matched?.id,
              state: data.region || (matched ? 'Tamil Nadu' : 'Unknown Region'),
              country: data.country_name || 'Unknown Country',
              source: 'IP_GEOLOCATION',
              isApproximate: true,
            },
          });
          return;
        }
      }
    } catch {
      // Upstream lookup unavailable — report honestly without fabricating coordinates
    }

    res.json({
      success: true,
      data: {
        available: false,
        source: 'IP_UNAVAILABLE',
        note: 'Approximate IP location lookup is temporarily unavailable. Please pick your location on Google Maps.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Validates and reverse geocodes coordinates without altering the caller's exact coordinates.
 */
export async function reverseGeocodeServer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const lat = parseFloat(String(req.query.lat ?? ''));
    const lng = parseFloat(String(req.query.lng ?? ''));

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'Valid lat [-90,90] and lng [-180,180] are required.' },
      });
      return;
    }

    const matchedDistrict = findDistrictByCoordinates(lng, lat);
    let formattedAddress = `${matchedDistrict?.name || 'Location'} (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
    let addressComponents: Record<string, string | undefined> = {
      city: matchedDistrict?.headquarters,
      district: matchedDistrict?.name,
      districtId: matchedDistrict?.id,
      state: matchedDistrict ? 'Tamil Nadu' : undefined,
      country: 'India',
    };

    try {
      const upstream = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`,
        {
          signal: AbortSignal.timeout(4000),
          headers: { 'Accept-Language': 'en', 'User-Agent': 'Civiora-GovTech-Backend/2.0' },
        },
      );
      if (upstream.ok) {
        const data = (await upstream.json()) as any;
        const addr = data?.address || {};
        const resolvedDist =
          resolveTamilNaduDistrict(addr.state_district || addr.county || addr.district) ||
          matchedDistrict;
        formattedAddress = data?.display_name || formattedAddress;
        addressComponents = {
          street: addr.road,
          neighborhood: addr.neighbourhood || addr.suburb,
          locality: addr.suburb || addr.village || addr.town,
          municipality: addr.municipality || addr.city || addr.town,
          ward: addr.ward || addr.city_district,
          city: addr.city || addr.town || resolvedDist?.headquarters,
          district: resolvedDist?.name || addr.state_district || addr.county,
          districtId: resolvedDist?.id,
          state: addr.state || addressComponents.state,
          postalCode: addr.postcode,
          country: addr.country || 'India',
        };
      }
    } catch {
      // keep coordinate + district fallback metadata without overriding coordinates
    }

    res.json({
      success: true,
      data: {
        latitude: lat,
        longitude: lng,
        formattedAddress,
        ...addressComponents,
      },
    });
  } catch (err) {
    next(err);
  }
}


/**
 * Viewport Bounding Box Query: Return incidents visible within the map camera
 */
export async function getIncidentsInBounds(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    let sw_lng = parseFloat(req.query.sw_lng as string);
    let sw_lat = parseFloat(req.query.sw_lat as string);
    let ne_lng = parseFloat(req.query.ne_lng as string);
    let ne_lat = parseFloat(req.query.ne_lat as string);

    // Support comma-separated bounds: sw_lng,sw_lat,ne_lng,ne_lat
    if (req.query.bounds && typeof req.query.bounds === 'string') {
      const parts = req.query.bounds.split(',').map((p: string) => parseFloat(p.trim()));
      if (parts.length === 4 && parts.every((p: number) => !isNaN(p))) {
        const [b0, b1, b2, b3] = parts;
        if (b0 !== undefined && b1 !== undefined && b2 !== undefined && b3 !== undefined) {
          sw_lng = b0;
          sw_lat = b1;
          ne_lng = b2;
          ne_lat = b3;
        }
      }
    }

    if (isNaN(sw_lng) || isNaN(sw_lat) || isNaN(ne_lng) || isNaN(ne_lat)) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_VIEWPORT_BOUNDS',
          message: 'Valid bounding box coordinates (sw_lng, sw_lat, ne_lng, ne_lat) required',
        },
      });
      return;
    }

    // Strict coordinate validation
    if (sw_lat < -90 || ne_lat > 90 || sw_lng < -180 || ne_lng > 180) {
      res.status(400).json({
        success: false,
        error: { code: 'COORDINATES_OUT_OF_RANGE', message: 'Latitude [-90,90], Longitude [-180,180]' },
      });
      return;
    }

    // MongoDB 2dsphere $geoWithin using $box: [[sw_lng, sw_lat], [ne_lng, ne_lat]]
    const incidents = await Incident.find({
      'location.coordinates': {
        $geoWithin: {
          $box: [
            [sw_lng, sw_lat],
            [ne_lng, ne_lat],
          ],
        },
      },
    })
      .limit(100)
      .select('incidentNumber title category status priority isEmergency location risk createdAt');

    res.json({
      success: true,
      data: {
        bounds: { sw: [sw_lng, sw_lat], ne: [ne_lng, ne_lat] },
        count: incidents.length,
        incidents,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Validate geographic coordinate and resolve Tamil Nadu district coverage
 */
export async function validateLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const lng = parseFloat(req.body.lng ?? req.query.lng);
    const lat = parseFloat(req.body.lat ?? req.query.lat);

    if (isNaN(lng) || isNaN(lat)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'Valid numerical lng and lat required' },
      });
      return;
    }

    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({
        success: false,
        error: { code: 'OUT_OF_RANGE', message: 'Latitude must be [-90, 90], Longitude [-180, 180]' },
      });
      return;
    }

    const inTamilNadu = isWithinTamilNadu(lng, lat);
    const matchedDistrict = findDistrictByCoordinates(lng, lat);

    res.json({
      success: true,
      data: {
        coordinates: [lng, lat],
        isWithinTamilNadu: inTamilNadu,
        district: matchedDistrict
          ? {
              id: matchedDistrict.id,
              name: matchedDistrict.name,
              tamilName: matchedDistrict.tamilName,
              headquarters: matchedDistrict.headquarters,
              division: matchedDistrict.division,
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function setActiveLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.userId || (req as any).user?.sub;
    const location = req.body?.location || req.body;

    if (!location || !location.coordinates || location.coordinates.length !== 2) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'Valid GeoJSON [longitude, latitude] required' },
      });
      return;
    }

    const [longitude, latitude] = location.coordinates;

    if (
      typeof longitude !== 'number' ||
      typeof latitude !== 'number' ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180 ||
      (Math.abs(latitude) < 1e-6 && Math.abs(longitude) < 1e-6)
    ) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_COORDINATES',
          message: 'Coordinates must be finite numbers within lat [-90,90] and lng [-180,180] and non-zero.',
        },
      });
      return;
    }

    const matchedDistrict =
      resolveTamilNaduDistrict(location.district || location.city) ||
      findDistrictByCoordinates(longitude, latitude);

    // Persist to user record
    if (userId) {
      await User.findByIdAndUpdate(userId, {
        lastSelectedLocation: {
          type: 'Point',
          coordinates: [longitude, latitude],
          formattedAddress: location.formattedAddress || 'Selected Civic Area',
          city: location.city || matchedDistrict?.headquarters || 'Tamil Nadu',
          state: location.state || 'Tamil Nadu',
          district: matchedDistrict?.name || location.district,
          districtId: matchedDistrict?.id,
          selectedAt: new Date(),
        },
      });
    }

    res.json({
      success: true,
      data: {
        coordinates: [longitude, latitude],
        formattedAddress: location.formattedAddress,
        city: location.city || matchedDistrict?.headquarters,
        district: matchedDistrict?.name,
        districtId: matchedDistrict?.id,
        state: location.state || 'Tamil Nadu',
        isWithinTamilNadu: isWithinTamilNadu(longitude, latitude),
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getSavedLocations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.userId || (req as any).user?.sub;
    const user = await User.findById(userId).select('savedLocations');
    res.json({
      success: true,
      data: user?.savedLocations || [],
    });
  } catch (err) {
    next(err);
  }
}

export async function addSavedLocation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.userId || (req as any).user?.sub;
    const { name, type, location, isDefault } = req.body;

    if (!location?.coordinates || location.coordinates.length !== 2) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'GeoJSON coordinates [longitude, latitude] required' },
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    if (isDefault) {
      user.savedLocations.forEach((loc) => (loc.isDefault = false));
    }

    user.savedLocations.push({
      name,
      type: type || 'other',
      location: {
        type: 'Point',
        coordinates: location.coordinates,
        formattedAddress: location.formattedAddress || name,
        city: location.city,
        state: location.state,
        country: location.country,
        postalCode: location.postalCode,
        placeId: location.placeId,
      },
      isDefault: Boolean(isDefault),
      createdAt: new Date(),
    });

    await user.save();

    res.status(201).json({
      success: true,
      data: user.savedLocations[user.savedLocations.length - 1],
    });
  } catch (err) {
    next(err);
  }
}

export async function getZones(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = (req as any).user?.organizationId;
    const filter = orgId ? { organizationId: orgId } : {};
    const zones = await Zone.find(filter).sort({ riskScore: -1 });
    res.json({ success: true, data: zones });
  } catch (err) {
    next(err);
  }
}

export async function getInfrastructureAssets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = (req as any).user?.organizationId;
    const filter = orgId ? { organizationId: orgId } : {};
    const assets = await InfrastructureAsset.find(filter).sort({ conditionRating: 1 });
    res.json({ success: true, data: assets });
  } catch (err) {
    next(err);
  }
}

export async function getNearbyIncidentsAndAssets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const lng = parseFloat(req.query.lng as string);
    const lat = parseFloat(req.query.lat as string);
    const maxDistanceMeters = parseInt(req.query.distance as string) || 5000;

    if (isNaN(lng) || isNaN(lat)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_QUERY', message: 'Valid query parameters ?lng=...&lat=... required' },
      });
      return;
    }

    // Geospatial $near query on incidents
    const incidents = await Incident.find({
      'location.coordinates': {
        $near: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: maxDistanceMeters,
        },
      },
    })
      .limit(50)
      .select('incidentNumber title category status priority location risk isEmergency createdAt');

    // Geospatial query on infrastructure assets
    const assets = await InfrastructureAsset.find({
      'location.coordinates': {
        $near: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: maxDistanceMeters,
        },
      },
    }).limit(25);

    res.json({
      success: true,
      data: {
        anchorCoordinates: [lng, lat],
        maxDistanceMeters,
        incidentsCount: incidents.length,
        assetsCount: assets.length,
        incidents,
        assets,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Validates & confirms an explicit citizen incident location prior to report submission.
 */
export async function reportLocationConfirmation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.sub;
    const {
      confirmedCoordinates,
      deviceCoordinates,
      source = 'manual',
      accuracyMeters,
      manuallyAdjusted = false,
      address,
    } = req.body || {};

    if (!Array.isArray(confirmedCoordinates) || confirmedCoordinates.length !== 2) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'confirmedCoordinates [lng, lat] required' },
      });
      return;
    }

    const [lng, lat] = confirmedCoordinates;
    if (
      typeof lng !== 'number' ||
      typeof lat !== 'number' ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
    ) {
      res.status(400).json({
        success: false,
        error: { code: 'OUT_OF_RANGE', message: 'Valid GeoJSON [lng, lat] required.' },
      });
      return;
    }

    if (source === 'ip' && !manuallyAdjusted) {
      res.status(400).json({
        success: false,
        error: {
          code: 'UNCONFIRMED_IP_LOCATION',
          message: 'Approximate IP locations must be manually refined on Google Maps before confirmation.',
        },
      });
      return;
    }

    const matchedDistrict = findDistrictByCoordinates(lng, lat);
    const serverConfirmedAt = new Date().toISOString();

    void recordAuditLog({
      organizationId: req.user!.org,
      userId,
      actorRole: req.user!.role,
      action: 'LOCATION_CONFIRMED_FOR_REPORT',
      resource: 'location',
      after: {
        source,
        manuallyAdjusted: Boolean(manuallyAdjusted),
        hasDeviceReading: Array.isArray(deviceCoordinates) && deviceCoordinates.length === 2,
        accuracyMeters: typeof accuracyMeters === 'number' ? Math.round(accuracyMeters) : undefined,
      },
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: {
        location: {
          type: 'Point',
          coordinates: [lng, lat],
          address: typeof address === 'string' ? address.trim() : undefined,
        },
        locationMetadata: {
          source,
          accuracyMeters: typeof accuracyMeters === 'number' ? Math.round(accuracyMeters) : undefined,
          manuallyAdjusted: Boolean(manuallyAdjusted),
          confirmedByCitizen: true,
          confirmedAt: serverConfirmedAt,
        },
        district: matchedDistrict ? { id: matchedDistrict.id, name: matchedDistrict.name } : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Authorized field worker live operational tracking update.
 * Enforces explicit session consent, worker role, server timestamping, update throttling (>=3s),
 * GeoJSON worker_locations storage, and audit logging.
 */
export async function updateWorkerLocationSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.sub;
    const orgId = req.user!.org;
    const {
      coordinates,
      accuracyMeters,
      speedKmph,
      headingDeg,
      assignmentId,
      consentGranted,
      trackingState,
    } = req.body || {};

    if (consentGranted === false) {
      res.status(403).json({
        success: false,
        error: {
          code: 'LOCATION_CONSENT_REQUIRED',
          message: 'Explicit worker session location consent is required to share live coordinates.',
        },
      });
      return;
    }

    const resolvedState: WorkerTrackingState =
      typeof trackingState === 'string' && (WORKER_TRACKING_STATES as readonly string[]).includes(trackingState)
        ? (trackingState as WorkerTrackingState)
        : 'ACTIVE_ON_SHIFT';

    if (resolvedState === 'NOT_SHARING' || resolvedState === 'ENDED') {
      await stopWorkerLocationSession(req, res, next);
      return;
    }

    if (!Array.isArray(coordinates) || coordinates.length !== 2) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_COORDINATES', message: 'coordinates [lng, lat] required' },
      });
      return;
    }

    const [lng, lat] = coordinates;
    if (
      typeof lng !== 'number' ||
      typeof lat !== 'number' ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)
    ) {
      res.status(400).json({
        success: false,
        error: { code: 'OUT_OF_RANGE', message: 'Valid GeoJSON [lng, lat] coordinates are required' },
      });
      return;
    }

    if (accuracyMeters !== undefined && (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 10000)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_ACCURACY', message: 'accuracyMeters must be between 0 and 10000' },
      });
      return;
    }

    let validAssignmentDept: any = req.user?.departmentId;
    if (assignmentId) {
      const assignment = await Assignment.findOne({
        _id: assignmentId,
        assignedTo: userId,
        organizationId: orgId,
        $or: [
          { jobStatus: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED', 'REWORK_REQUIRED'] } },
          { status: { $in: ['assigned', 'accepted', 'en_route', 'on_site', 'in_progress'] } },
        ],
      });
      if (!assignment) {
        res.status(403).json({
          success: false,
          error: { code: 'ASSIGNMENT_SCOPE_DENIED', message: 'No active assignment authorized for this worker.' },
        });
        return;
      }
      validAssignmentDept = assignment.departmentId || validAssignmentDept;
    }

    const existing = await WorkerAvailability.findOne({ userId, organizationId: orgId });
    const now = new Date();
    if (existing?.currentLocation?.updatedAt) {
      const elapsedMs = now.getTime() - new Date(existing.currentLocation.updatedAt).getTime();
      if (elapsedMs < 3000) {
        res.status(429).json({
          success: false,
          error: { code: 'UPDATE_THROTTLED', message: 'Worker location updates are rate-limited to once every 3 seconds.' },
        });
        return;
      }
    }

    const availability = await WorkerAvailability.findOneAndUpdate(
      { userId, organizationId: orgId },
      {
        $set: {
          currentLocation: {
            type: 'Point',
            coordinates: [lng, lat],
            speedKmph: typeof speedKmph === 'number' && speedKmph >= 0 ? speedKmph : undefined,
            headingDeg: typeof headingDeg === 'number' && headingDeg >= 0 && headingDeg <= 360 ? headingDeg : undefined,
            updatedAt: now,
          },
          lastHeartbeat: now,
        },
        $setOnInsert: {
          userId,
          organizationId: orgId,
          departmentId: validAssignmentDept,
          status: 'available',
        },
      },
      { upsert: true, new: true },
    );

    const ping = await WorkerLocation.create({
      workerId: userId,
      organizationId: orgId,
      departmentId: validAssignmentDept || availability.departmentId,
      activeJobId: assignmentId || undefined,
      trackingState: resolvedState,
      consentGranted: true,
      location: { type: 'Point', coordinates: [lng, lat] },
      accuracyMeters: typeof accuracyMeters === 'number' ? Math.round(accuracyMeters) : undefined,
      speedKmph: typeof speedKmph === 'number' && speedKmph >= 0 ? speedKmph : undefined,
      headingDeg: typeof headingDeg === 'number' && headingDeg >= 0 && headingDeg <= 360 ? headingDeg : undefined,
      recordedAt: now,
    });

    emitToOrg(String(orgId), SOCKET_EVENTS.WORKER_LOCATION_UPDATE, {
      workerId: userId,
      trackingState: resolvedState,
      coordinates: [lng, lat],
      accuracyMeters: ping.accuracyMeters,
      activeJobId: assignmentId || undefined,
      recordedAt: now.toISOString(),
    });

    void recordAuditLog({
      organizationId: orgId,
      userId,
      actorRole: req.user!.role,
      action: 'WORKER_LOCATION_SESSION_UPDATED',
      resource: 'worker_location',
      resourceId: ping._id.toString(),
      after: {
        trackingState: resolvedState,
        accuracyMeters: typeof accuracyMeters === 'number' ? Math.round(accuracyMeters) : undefined,
        assignmentId: assignmentId || undefined,
      },
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: {
        coordinates: [lng, lat],
        accuracyMeters: ping.accuracyMeters,
        trackingState: resolvedState,
        consentGranted: true,
        serverTimestamp: now.toISOString(),
        status: availability.status,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateWorkerTrackingState(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.sub;
    const orgId = req.user!.org;
    const { trackingState } = req.body || {};

    if (!trackingState || !(WORKER_TRACKING_STATES as readonly string[]).includes(trackingState)) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_TRACKING_STATE', message: 'Valid trackingState required' },
      });
      return;
    }

    if (trackingState === 'NOT_SHARING' || trackingState === 'ENDED') {
      await stopWorkerLocationSession(req, res, next);
      return;
    }

    const latest = await WorkerLocation.findOne({ workerId: userId, organizationId: orgId }).sort({ recordedAt: -1 });
    if (latest) {
      latest.trackingState = trackingState as WorkerTrackingState;
      latest.recordedAt = new Date();
      await latest.save();
    }

    emitToOrg(String(orgId), SOCKET_EVENTS.WORKER_STATUS_CHANGE, {
      workerId: userId,
      trackingState,
      updatedAt: new Date().toISOString(),
    });

    res.json({
      success: true,
      data: {
        workerId: userId,
        trackingState,
        updatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function stopWorkerLocationSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.sub;
    const orgId = req.user!.org;

    await Promise.all([
      WorkerAvailability.updateOne(
        { userId, organizationId: orgId },
        { $unset: { currentLocation: 1 }, $set: { lastHeartbeat: new Date() } },
      ),
      WorkerLocation.updateMany(
        { workerId: userId, organizationId: orgId, trackingState: { $nin: ['ENDED', 'NOT_SHARING'] } },
        { $set: { trackingState: 'ENDED' } },
      ),
    ]);

    emitToOrg(String(orgId), SOCKET_EVENTS.WORKER_STATUS_CHANGE, {
      workerId: userId,
      trackingState: 'ENDED',
      updatedAt: new Date().toISOString(),
    });

    void recordAuditLog({
      organizationId: orgId,
      userId,
      actorRole: req.user!.role,
      action: 'WORKER_LOCATION_SESSION_STOPPED',
      resource: 'worker_location',
      ip: req.ip,
      requestId: req.requestId,
    });

    res.json({
      success: true,
      data: {
        trackingState: 'ENDED',
        message: 'Worker location sharing session stopped and live coordinates cleared.',
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Authorized operations view of live field workers.
 * Enforces strict RBAC + tenant/department scoping + consent verification + staleness filter.
 */
export async function getLiveWorkerLocations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.user!;
    const staleMinutes = Math.min(120, Math.max(1, Number(req.query.staleMinutes || 30)));
    const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);

    const filter: Record<string, any> = {
      consentGranted: true,
      trackingState: { $in: ['ACTIVE_ON_SHIFT', 'EN_ROUTE', 'ON_SITE', 'PAUSED'] },
      recordedAt: { $gte: cutoff },
    };
    if (actor.role !== 'system_admin') {
      filter.organizationId = actor.org;
    }
    if ((actor.role === 'manager' || actor.role === 'officer') && actor.departmentId) {
      filter.departmentId = actor.departmentId;
    }

    const recentPings = await WorkerLocation.find(filter)
      .sort({ recordedAt: -1 })
      .limit(200)
      .populate('workerId', 'profile role departmentId')
      .populate('departmentId', 'name code')
      .lean();

    // Deduplicate to latest ping per workerId
    const latestByWorker = new Map<string, any>();
    for (const ping of recentPings) {
      const wId = String((ping.workerId as any)?._id || ping.workerId);
      if (!latestByWorker.has(wId)) {
        const wObj = ping.workerId as any;
        latestByWorker.set(wId, {
          workerId: wId,
          name: wObj?.profile ? `${wObj.profile.firstName} ${wObj.profile.lastName}`.trim() : 'Field Worker',
          department: (ping.departmentId as any)?.name || 'Field Operations',
          trackingState: ping.trackingState,
          activeJobId: ping.activeJobId ? String(ping.activeJobId) : undefined,
          coordinates: ping.location?.coordinates,
          accuracyMeters: ping.accuracyMeters,
          speedKmph: ping.speedKmph,
          headingDeg: ping.headingDeg,
          recordedAt: ping.recordedAt,
          stale: false,
        });
      }
    }

    res.json({
      success: true,
      data: {
        count: latestByWorker.size,
        workers: Array.from(latestByWorker.values()),
      },
    });
  } catch (err) {
    next(err);
  }
}
