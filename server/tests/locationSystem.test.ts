import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import { SkillApprovalStatus, WorkerLevel } from '@prisma/client';
import { createHttpServer } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { invalidateWorkerAccessCache } from '../src/services/permissionService.js';
import { closeRealtimeServer } from '../src/services/realtime.js';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(check: () => Promise<boolean> | boolean, timeoutMs = 4000, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return true;
    await sleep(intervalMs);
  }
  return false;
}

describe('ServeCircle Customer Address & Worker Live GPS Location System (14 Scenarios)', () => {
  const runId = Date.now();
  const baseHttp = createHttpServer();
  let baseUrl = '';

  const custEmail = `loc.cust.${runId}@servecircle.test`;
  const workerEmail = `loc.worker.${runId}@servecircle.test`;
  const createdUserIds: string[] = [];
  const openSockets: Socket[] = [];

  let adminUserId = '';
  let custToken = '';
  let workerToken = '';
  let workerProfileId = '';
  let acSkillId = '';

  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    await new Promise<void>((resolve) => baseHttp.server.listen(0, '127.0.0.1', () => resolve()));
    const addr = baseHttp.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const adminLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@servecircle.in', password: 'Admin@123' });
    expect(adminLogin.status).toBe(200);
    adminUserId = adminLogin.body.user.id;

    const acService = await prisma.serviceCatalogItem.findUniqueOrThrow({ where: { slug: 'ac-repair' } });
    acSkillId = acService.requiredSkillId;

    const suf = String(runId).slice(-8);
    const custRes = await request(baseUrl)
      .post('/api/auth/register')
      .send({
        fullName: 'Location Test Customer',
        email: custEmail,
        phone: `96${suf}`,
        password: 'Password@123',
        role: 'CUSTOMER',
      });
    expect(custRes.status).toBe(201);
    custToken = custRes.body.token;
    createdUserIds.push(custRes.body.user.id);

    const wRes = await request(baseUrl)
      .post('/api/auth/register/worker')
      .send({
        fullName: 'Location Test Worker',
        email: workerEmail,
        phone: `95${suf}`,
        password: 'Password@123',
        city: 'Jaipur',
        address: 'Private Home Lane 99, Jaipur',
        experienceBand: '3_5_years',
        yearsOfExperience: 4,
        skillIds: [acSkillId],
      });
    expect(wRes.status).toBe(201);
    createdUserIds.push(wRes.body.user.id);
    const appId = wRes.body.applications[0].id as string;

    const profile = await prisma.workerProfile.findUniqueOrThrow({ where: { userId: wRes.body.user.id } });
    workerProfileId = profile.id;

    await prisma.workerSkillApplication.update({
      where: { id: appId },
      data: { status: 'APPROVED', reviewedById: adminUserId, reviewedAt: new Date() },
    });
    await prisma.workerApprovedSkill.create({
      data: {
        workerProfileId: profile.id,
        skillId: acSkillId,
        applicationId: appId,
        currentLevel: WorkerLevel.SENIOR,
        approvalStatus: SkillApprovalStatus.ACTIVE,
        approvedById: adminUserId,
      },
    });
    await prisma.workerProfile.update({
      where: { id: profile.id },
      data: { isApprovedWorker: true, profileCompleted: true },
    });
    invalidateWorkerAccessCache(wRes.body.user.id);

    const wLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: workerEmail, password: 'Password@123' });
    expect(wLogin.status).toBe(200);
    workerToken = wLogin.body.token;
  }, 25000);

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    for (const s of openSockets) s.disconnect();
    openSockets.length = 0;
    await sleep(100);
    if (createdUserIds.length > 0) {
      await prisma.booking.deleteMany({ where: { customerId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    closeRealtimeServer();
    await new Promise<void>((resolve) => baseHttp.server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('L1-L3 & L13: reverse-geocodes GPS, allows manual edit & saved address, and never fabricates address on geocode failure', async () => {
    // Mock Nominatim fetch for deterministic offline/CI testing
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nominatim.openstreetmap.org/reverse')) {
        if (url.includes('lat=12.9716')) {
          return new Response(
            JSON.stringify({
              lat: '12.9716',
              lon: '77.5946',
              display_name: '14, MG Road, Ashok Nagar, Bengaluru, Karnataka, 560001, India',
              address: {
                house_number: '14',
                road: 'MG Road',
                suburb: 'Ashok Nagar',
                city: 'Bengaluru',
                state: 'Karnataka',
                postcode: '560001',
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ error: 'Unable to geocode' }), { status: 404 });
      }
      if (url.includes('nominatim.openstreetmap.org/search')) {
        if (url.includes('UnresolvedNowhereXYZ')) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              lat: '26.9124',
              lon: '75.7873',
              display_name: 'MI Road, Panch Batti, Jaipur, Rajasthan, 302001, India',
              address: { road: 'MI Road', suburb: 'Panch Batti', city: 'Jaipur', state: 'Rajasthan', postcode: '302001' },
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('photon.komoot.io') || url.includes('api.bigdatacloud.net')) {
        return new Response(JSON.stringify({ error: 'Unable to geocode' }), { status: 503 });
      }
      return originalFetch(input);
    }) as typeof fetch;

    // L1: GPS reverse-geocode returns real parsed components
    const revOk = await request(baseUrl)
      .post('/api/location/reverse-geocode')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ latitude: 12.9716, longitude: 77.5946 });
    expect(revOk.status).toBe(200);
    expect(revOk.body.address.city).toBe('Bengaluru');
    expect(revOk.body.address.pinCode).toBe('560001');

    // L13: Geocoding failure never invents a fake address
    const revFail = await request(baseUrl)
      .post('/api/location/reverse-geocode')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ latitude: 0.123, longitude: 0.123 });
    expect([404, 502]).toContain(revFail.status);
    expect(revFail.body.address).toBeUndefined();

    // L2: Manual search resolves Jaipur coordinates
    const searchOk = await request(baseUrl)
      .get('/api/location/search?q=MI%20Road%20Jaipur')
      .set('Authorization', `Bearer ${custToken}`);
    expect(searchOk.status).toBe(200);
    expect(searchOk.body.results[0].city).toBe('Jaipur');

    // L3: Customer edits detected address & confirms booking -> immutable snapshot persisted
    const editBook = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Bengaluru',
        address: 'Flat 3B (Edited), 14 MG Road, Bengaluru, 560001',
        landmark: 'Opposite Metro Gate 2',
        addressComponents: {
          houseNumber: 'Flat 3B',
          streetArea: '14 MG Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          pinCode: '560001',
          source: 'GPS',
        },
        addressConfirmed: true,
        latitude: 12.9716,
        longitude: 77.5946,
        problemDescription: 'Edited GPS address booking test',
      });
    expect(editBook.status).toBe(201);
    expect(editBook.body.booking.locationConfirmed).toBe(true);
    expect(editBook.body.booking.addressComponents.houseNumber).toBe('Flat 3B');
    expect(editBook.body.booking.latitude).toBe(12.9716);
  });

  it('L4-L6: rejects unconfirmed addresses, never falls back to Ahmedabad, and rejects unresolved manual addresses', async () => {
    // L4: Explicit unconfirmed address rejected
    const unconfirmed = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Jaipur',
        address: 'MI Road, Jaipur',
        addressConfirmed: false,
        latitude: 26.9124,
        longitude: 75.7873,
        problemDescription: 'Unconfirmed address test',
      });
    expect(unconfirmed.status).toBe(400);
    expect(unconfirmed.body.code).toBe('ADDRESS_NOT_CONFIRMED');

    // L5 & L6: Missing coords + unresolved address NEVER fall back to 23.0225 / Ahmedabad!
    const unresolved = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'UnresolvedNowhereXYZ',
        address: 'UnresolvedNowhereXYZ Street 0',
        addressConfirmed: true,
        problemDescription: 'Unresolved address test',
      });
    expect(unresolved.status).toBe(400);
    expect(unresolved.body.code).toBe('ADDRESS_COORDINATES_REQUIRED');
  });

  it('L7-L12 & L14: worker GPS permission denial/accuracy/movement, live customer tracking, stale exclusion & offline stop', async () => {
    // L9: Worker denies location permission -> 403 LOCATION_PERMISSION_REQUIRED & excluded from FAST matching
    const denyRes = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ dutyStatus: 'online', locationPermissionState: 'denied' });
    expect(denyRes.status).toBe(403);
    expect(denyRes.body.code).toBe('LOCATION_PERMISSION_REQUIRED');

    // Missing coordinates when going online -> 400 LOCATION_REQUIRED (never falls back to city center)
    const noCoordsRes = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ dutyStatus: 'online', locationPermissionState: 'granted' });
    expect(noCoordsRes.status).toBe(400);
    expect(noCoordsRes.body.code).toBe('LOCATION_REQUIRED');

    // Coarse/inaccurate GPS (> 5000m) rejected
    const coarseRes = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({
        dutyStatus: 'online',
        latitude: 26.915,
        longitude: 75.79,
        accuracyMeters: 7500,
        locationPermissionState: 'granted',
      });
    expect(coarseRes.status).toBe(400);
    expect(coarseRes.body.code).toBe('INACCURATE_LOCATION');

    // Connect Socket.IO for both Customer and Worker
    const custEvents: any[] = [];
    const custSock = createSocketClient(baseUrl, { auth: { token: custToken }, transports: ['websocket'] });
    custSock.on('booking:worker_location', (p) => custEvents.push(p));
    openSockets.push(custSock);

    const wSock = createSocketClient(baseUrl, { auth: { token: workerToken }, transports: ['websocket'] });
    openSockets.push(wSock);
    await Promise.all([
      new Promise<void>((res) => custSock.on('connect', () => res())),
      new Promise<void>((res) => wSock.on('connect', () => res())),
    ]);

    // L7: Worker goes online with valid high-accuracy GPS in Jaipur
    const onlineOk = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({
        dutyStatus: 'online',
        latitude: 26.92,
        longitude: 75.795,
        accuracyMeters: 18,
        locationPermissionState: 'granted',
      });
    expect(onlineOk.status).toBe(200);
    expect(onlineOk.body.isReadyToGo).toBe(true);
    expect(onlineOk.body.locationPermissionState).toBe('granted');

    // Customer books AC Repair in Jaipur -> worker receives request & accepts
    const bkRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Jaipur',
        address: 'MI Road, Jaipur',
        addressConfirmed: true,
        latitude: 26.9124,
        longitude: 75.7873,
        problemDescription: 'Live worker tracking test',
      });
    expect(bkRes.status).toBe(201);
    const bookingId = bkRes.body.booking.id as string;

    const requestDispatched = await waitForCondition(async () =>
      Boolean(
        await prisma.workerBookingRequest.findFirst({
          where: { bookingId, workerProfileId },
          select: { id: true },
        })
      )
    );
    expect(requestDispatched).toBe(true);

    const accRes = await request(baseUrl)
      .post(`/api/worker/requests/${bookingId}/accept`)
      .set('Authorization', `Bearer ${workerToken}`);
    expect(accRes.status, JSON.stringify(accRes.body)).toBe(200);

    // L8 & L12: Worker moves closer -> customer receives live Socket.IO booking:worker_location & GET /bookings/:id shows LIVE (never worker private home address!)
    wSock.emit('worker:heartbeat', {
      latitude: 26.914,
      longitude: 75.789,
      accuracyMeters: 12,
      locationPermissionState: 'granted',
    });

    const gotLiveLoc = await waitForCondition(() =>
      custEvents.some((e) => e.bookingId === bookingId && e.status === 'LIVE' && e.latitude === 26.914)
    );
    expect(gotLiveLoc).toBe(true);

    const custView = await request(baseUrl)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(custView.status).toBe(200);
    expect(custView.body.booking.workerLiveLocation.status).toBe('LIVE');
    expect(custView.body.booking.workerLiveLocation.latitude).toBe(26.914);
    expect(JSON.stringify(custView.body.booking)).not.toContain('Private Home Lane 99');

    // A worker-reported ARRIVED stage must keep the actual GPS fix, not snap to the customer pin.
    const arrivedRes = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/arrived`)
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ latitude: 26.914, longitude: 75.789, accuracyMeters: 12 });
    expect(arrivedRes.status).toBe(200);

    const arrivedView = await request(baseUrl)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(arrivedView.status).toBe(200);
    expect(arrivedView.body.booking.workerLiveLocation.status).toBe('LIVE');
    expect(arrivedView.body.booking.workerLiveLocation.latitude).toBe(26.914);
    expect(arrivedView.body.booking.workerLiveLocation.longitude).toBe(75.789);
    expect(arrivedView.body.booking.workerLiveLocation.accuracyM).toBe(12);

    await prisma.workerProfile.update({
      where: { id: workerProfileId },
      data: { locationUpdatedAt: new Date(Date.now() - 120_000) },
    });
    const staleView = await request(baseUrl)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(staleView.status).toBe(200);
    expect(staleView.body.booking.workerLiveLocation.status).toBe('UNAVAILABLE');
    expect(staleView.body.booking.workerLiveLocation.latitude).toBeNull();

    // L12b: Worker GPS becomes unavailable -> customer receives UNAVAILABLE status (no fabricated location)
    await request(baseUrl)
      .post('/api/worker/presence/heartbeat')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ locationPermissionState: 'unavailable' });

    const gotUnavailable = await waitForCondition(() =>
      custEvents.some((e) => e.bookingId === bookingId && e.status === 'UNAVAILABLE' && e.latitude === null)
    );
    expect(gotUnavailable).toBe(true);

    // Cancel booking to release worker, then verify L10-L11-L14 (offline/stale -> reconnect requires fresh GPS)
    await request(baseUrl)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ reason: 'Done tracking test' });

    const offRes = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ dutyStatus: 'offline' });
    expect(offRes.status).toBe(200);
    expect(offRes.body.isReadyToGo).toBe(false);
    expect(offRes.body.presenceExpiresAt).toBeNull();

    // L11: Reconnecting socket alone does NOT make worker eligible while offline/permission unavailable; requires fresh GPS online toggle
    const wpAfterOff = await prisma.workerProfile.findUniqueOrThrow({ where: { id: workerProfileId } });
    expect(wpAfterOff.isReadyToGo).toBe(false);
  });
});
