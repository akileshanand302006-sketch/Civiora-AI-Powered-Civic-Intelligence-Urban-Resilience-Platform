// ============================================================
// Civiora — Backend Location Validation, IP Honesty,
// GeoJSON Ordering & Worker Location Session Security Tests
// ============================================================

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Types } from 'mongoose';
import {
  detectIpLocation,
  validateLocation,
  setActiveLocation,
  reportLocationConfirmation,
  updateWorkerLocationSession,
} from '../modules/locations/location.controller.js';
import { createIncident } from '../modules/incidents/incident.service.js';
import { WorkerAvailability } from '../modules/operations/workerAvailability.model.js';
import { Assignment } from '../modules/operations/assignment.model.js';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('Backend Geospatial Validation & Location Security', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses to fabricate coordinates on private/loopback IPs in detectIpLocation', async () => {
    const req: any = { headers: {}, ip: '127.0.0.1' };
    const res = createMockRes();
    const next = vi.fn();

    await detectIpLocation(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.body?.data?.available).toBe(false);
    expect(res.body?.data?.source).toBe('IP_UNAVAILABLE');
    expect(res.body?.data?.latitude).toBeUndefined();
  });

  it('rejects out-of-range or Null Island coordinates on setActiveLocation and validateLocation', async () => {
    const req1: any = { body: { lat: 99, lng: 77 }, query: {} };
    const res1 = createMockRes();
    await validateLocation(req1, res1, vi.fn());
    expect(res1.statusCode).toBe(400);

    const req2: any = {
      user: { sub: new Types.ObjectId().toString() },
      body: { location: { coordinates: [0, 0] } },
    };
    const res2 = createMockRes();
    await setActiveLocation(req2, res2, vi.fn());
    expect(res2.statusCode).toBe(400);
    expect(res2.body?.error?.code).toBe('INVALID_COORDINATES');
  });

  it('blocks unconfirmed IP locations on reportLocationConfirmation while allowing citizen-confirmed coordinates', async () => {
    const reqInvalid: any = {
      user: { sub: new Types.ObjectId().toString(), org: new Types.ObjectId().toString(), role: 'citizen' },
      body: {
        confirmedCoordinates: [77.0279, 11.0289],
        source: 'ip',
        manuallyAdjusted: false,
      },
      ip: '127.0.0.1',
      requestId: 'req-1',
    };
    const resInvalid = createMockRes();
    await reportLocationConfirmation(reqInvalid, resInvalid, vi.fn());
    expect(resInvalid.statusCode).toBe(400);
    expect(resInvalid.body?.error?.code).toBe('UNCONFIRMED_IP_LOCATION');

    const reqValid: any = {
      user: { sub: new Types.ObjectId().toString(), org: new Types.ObjectId().toString(), role: 'citizen' },
      body: {
        confirmedCoordinates: [77.0279, 11.0289],
        deviceCoordinates: [77.0281, 11.0291],
        source: 'device',
        accuracyMeters: 8,
        manuallyAdjusted: true,
        address: 'Avinashi Road, Coimbatore',
      },
      ip: '127.0.0.1',
      requestId: 'req-2',
    };
    const resValid = createMockRes();
    await reportLocationConfirmation(reqValid, resValid, vi.fn());
    expect(resValid.statusCode).toBe(200);
    expect(resValid.body?.data?.location?.coordinates).toEqual([77.0279, 11.0289]);
    expect(resValid.body?.data?.locationMetadata?.confirmedByCitizen).toBe(true);
  });

  it('enforces worker assignment scope and update throttling on updateWorkerLocationSession', async () => {
    const workerId = new Types.ObjectId().toString();
    const orgId = new Types.ObjectId().toString();
    const assignmentId = new Types.ObjectId().toString();

    vi.spyOn(Assignment, 'findOne').mockResolvedValue(null as any);
    const reqDenied: any = {
      user: { sub: workerId, org: orgId, role: 'field_worker' },
      body: {
        coordinates: [77.0279, 11.0289],
        accuracyMeters: 9,
        assignmentId,
      },
      ip: '127.0.0.1',
    };
    const resDenied = createMockRes();
    await updateWorkerLocationSession(reqDenied, resDenied, vi.fn());
    expect(resDenied.statusCode).toBe(403);
    expect(resDenied.body?.error?.code).toBe('ASSIGNMENT_SCOPE_DENIED');

    vi.spyOn(WorkerAvailability, 'findOne').mockResolvedValue({
      currentLocation: { updatedAt: new Date(Date.now() - 1000) },
    } as any);
    const reqThrottled: any = {
      user: { sub: workerId, org: orgId, role: 'field_worker' },
      body: { coordinates: [77.0279, 11.0289], accuracyMeters: 9 },
      ip: '127.0.0.1',
    };
    const resThrottled = createMockRes();
    await updateWorkerLocationSession(reqThrottled, resThrottled, vi.fn());
    expect(resThrottled.statusCode).toBe(429);
    expect(resThrottled.body?.error?.code).toBe('UPDATE_THROTTLED');
  });

  it('rejects unadjusted IP coordinates and Null Island coordinates in createIncident', async () => {
    const userId = new Types.ObjectId().toString();
    const orgId = new Types.ObjectId().toString();

    await expect(
      createIncident(userId, orgId, {
        category: 'pothole',
        title: 'Null island coordinates',
        description: 'Should reject invalid null island location coordinates',
        location: { coordinates: [0, 0], address: 'Invalid Area' },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      createIncident(userId, orgId, {
        category: 'pothole',
        title: 'Unconfirmed IP fallback',
        description: 'Should not persist raw IP fallback as incident location',
        location: { coordinates: [77.0279, 11.0289], address: 'Approx IP' },
        locationMetadata: { source: 'ip', confirmedByCitizen: false, manuallyAdjusted: false },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
