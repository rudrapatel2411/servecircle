import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import {
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  MatchingSessionStatus,
  OutboxStatus,
  QuotationStatus,
  SkillApprovalStatus,
  UserRole,
  WorkerLevel,
  WorkerRequestStatus,
} from '@prisma/client';
import { createHttpServer } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { processDueMatchingSessionsAndExpiries } from '../src/services/matchingService.js';
import { flushNotificationOutbox } from '../src/services/outboxService.js';
import { closeRealtimeServer } from '../src/services/realtime.js';

// Test coordinates isolated in Pune (~520km from Ahmedabad seed workers so seeded workers never interfere)
const CUSTOMER_LAT = 18.5204;
const CUSTOMER_LNG = 73.8567;
// Offset ~3.00 km North (inside Stage 1: 4km)
const LAT_3KM = 18.5204 + 0.027;
// Offset ~6.45 km North (outside 4km, inside Stage 2: 8km)
const LAT_6_5KM = 18.5204 + 0.058;
// Offset ~11.45 km North (outside 8km, inside Stage 3: 15km)
const LAT_11_5KM = 18.5204 + 0.103;
// Offset ~18.0 km North (outside Stage 3 max 15km)
const LAT_18KM = 18.5204 + 0.162;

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

async function connectTestSocket(baseUrl: string, token: string): Promise<{
  socket: Socket;
  events: Array<{ event: string; data: any }>;
}> {
  const events: Array<{ event: string; data: any }> = [];
  const socket = createSocketClient(baseUrl, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });

  for (const eventName of [
    'booking:requests:sync',
    'booking:fast_request',
    'booking:advance_request',
    'booking:request_removed',
    'booking:matching_stage',
    'booking:status_updated',
    'booking:otp_ready',
    'booking:quote_received',
    'booking:quote_decided',
    'booking:payment_updated',
    'notification:new',
  ]) {
    socket.on(eventName, (data) => {
      events.push({ event: eventName, data });
    });
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket connection timed out')), 5000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return { socket, events };
}

describe('ServeCircle Complete Booking, Subscription, Matching, Concurrency & Real-Time Suite', () => {
  const runId = Date.now();
  const baseHttp = createHttpServer();
  let baseUrl = '';

  const emails = {
    freeCust: `test.free.${runId}@servecircle.test`,
    ultraCust: `test.ultra.${runId}@servecircle.test`,
    subExpCust: `test.exp.${runId}@servecircle.test`,
    wAcNear1: `test.wac1.${runId}@servecircle.test`,
    wAcNear2: `test.wac2.${runId}@servecircle.test`,
    wAcFar8: `test.wac8.${runId}@servecircle.test`,
    wAcFar12: `test.wac12.${runId}@servecircle.test`,
    wAcFar18: `test.wac18.${runId}@servecircle.test`,
    wElecSenior: `test.welec.${runId}@servecircle.test`,
    wElecJunior: `test.wjun.${runId}@servecircle.test`,
    wElecRookie: `test.wrookie.${runId}@servecircle.test`,
  };

  const createdUserIds: string[] = [];
  const openSockets: Socket[] = [];

  let adminToken = '';
  let adminUserId = '';

  let freeCustToken = '';
  let freeCustId = '';
  let ultraCustToken = '';
  let ultraCustId = '';
  let subExpCustToken = '';
  let subExpCustId = '';

  let acSkillId = '';
  let elecSkillId = '';

  const workers: Record<
    string,
    { userId: string; profileId: string; token: string; socket?: Socket; events?: Array<{ event: string; data: any }> }
  > = {};

  async function registerCustomer(email: string, name: string, phoneSuffix: string) {
    const res = await request(baseUrl)
      .post('/api/auth/register')
      .send({
        fullName: name,
        email,
        phone: `98${phoneSuffix}`,
        password: 'Password@123',
        role: 'CUSTOMER',
        city: 'Pune',
        address: 'Baner High Street, Pune',
      });
    expect(res.status).toBe(201);
    createdUserIds.push(res.body.user.id);
    return { token: res.body.token as string, userId: res.body.user.id as string };
  }

  async function registerApprovedWorker(opts: {
    key: string;
    email: string;
    name: string;
    phoneSuffix: string;
    skillId: string;
    level: WorkerLevel;
  }) {
    const res = await request(baseUrl)
      .post('/api/auth/register/worker')
      .send({
        fullName: opts.name,
        email: opts.email,
        phone: `97${opts.phoneSuffix}`,
        password: 'Password@123',
        city: 'Pune',
        address: 'Shivajinagar, Pune',
        experienceBand: '3_5_years',
        yearsOfExperience: 4,
        skillIds: [opts.skillId],
      });
    expect(res.status).toBe(201);
    const userId = res.body.user.id as string;
    const appId = res.body.applications[0].id as string;
    createdUserIds.push(userId);

    const profile = await prisma.workerProfile.findUniqueOrThrow({ where: { userId } });
    await prisma.workerSkillApplication.update({
      where: { id: appId },
      data: { status: 'APPROVED', reviewedById: adminUserId, reviewedAt: new Date() },
    });
    await prisma.workerApprovedSkill.create({
      data: {
        workerProfileId: profile.id,
        skillId: opts.skillId,
        applicationId: appId,
        currentLevel: opts.level,
        approvalStatus: SkillApprovalStatus.ACTIVE,
        approvedById: adminUserId,
        supervisedJobsRequired: opts.level === WorkerLevel.JUNIOR ? 3 : 0,
      },
    });
    await prisma.workerProfile.update({
      where: { id: profile.id },
      data: { isApprovedWorker: true, profileCompleted: true },
    });

    // Re-login so token session & worker access reflect approved status
    const loginRes = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: opts.email, password: 'Password@123' });
    expect(loginRes.status).toBe(200);

    workers[opts.key] = {
      userId,
      profileId: profile.id,
      token: loginRes.body.token,
    };
    return workers[opts.key];
  }

  async function setWorkerOnline(key: string, lat: number, lng: number, withSocket = true) {
    const w = workers[key];
    if (withSocket && !w.socket) {
      const conn = await connectTestSocket(baseUrl, w.token);
      w.socket = conn.socket;
      w.events = conn.events;
      openSockets.push(conn.socket);
    }
    const res = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${w.token}`)
      .send({
        dutyStatus: 'online',
        isReadyToGo: true,
        latitude: lat,
        longitude: lng,
        accuracyMeters: 15,
      });
    expect(res.status).toBe(200);
    if (withSocket && w.socket) {
      w.socket.emit('worker:heartbeat', { latitude: lat, longitude: lng, accuracyMeters: 15 });
      await sleep(60);
    }
  }

  async function resetWorkersOffline() {
    for (const w of Object.values(workers)) {
      await prisma.workerProfile.update({
        where: { id: w.profileId },
        data: {
          dutyStatus: 'offline',
          isReadyToGo: false,
          isOccupied: false,
          activeFastBookingId: null,
        },
      });
      if (w.events) w.events.length = 0;
    }
  }

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      baseHttp.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = baseHttp.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const adminLogin = await request(baseUrl)
      .post('/api/auth/login')
      .send({ email: 'admin@servecircle.in', password: 'Admin@123' });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;
    adminUserId = adminLogin.body.user.id;

    const acService = await prisma.serviceCatalogItem.findUniqueOrThrow({ where: { slug: 'ac-repair' } });
    const elecService = await prisma.serviceCatalogItem.findUniqueOrThrow({ where: { slug: 'electrician-visit' } });
    acSkillId = acService.requiredSkillId;
    elecSkillId = elecService.requiredSkillId;

    const baseSuffix = String(runId).slice(-8);
    const c1 = await registerCustomer(emails.freeCust, 'Test Free Customer', `1${baseSuffix.slice(1)}`);
    freeCustToken = c1.token;
    freeCustId = c1.userId;

    const c2 = await registerCustomer(emails.ultraCust, 'Test Ultra Customer', `2${baseSuffix.slice(1)}`);
    ultraCustToken = c2.token;
    ultraCustId = c2.userId;
    const switchRes = await request(baseUrl)
      .post('/api/subscriptions/switch')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ planCode: 'ULTRA', durationDays: 30 });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.subscription.plan.code).toBe('ULTRA');

    const c3 = await registerCustomer(emails.subExpCust, 'Test Expiry Customer', `3${baseSuffix.slice(1)}`);
    subExpCustToken = c3.token;
    subExpCustId = c3.userId;
    await request(baseUrl)
      .post('/api/subscriptions/switch')
      .set('Authorization', `Bearer ${subExpCustToken}`)
      .send({ planCode: 'ULTRA', durationDays: 30 });

    await registerApprovedWorker({
      key: 'wAcNear1',
      email: emails.wAcNear1,
      name: 'AC Senior Near 1',
      phoneSuffix: `4${baseSuffix.slice(1)}`,
      skillId: acSkillId,
      level: WorkerLevel.SENIOR,
    });
    await registerApprovedWorker({
      key: 'wAcNear2',
      email: emails.wAcNear2,
      name: 'AC Senior Near 2',
      phoneSuffix: `5${baseSuffix.slice(1)}`,
      skillId: acSkillId,
      level: WorkerLevel.SENIOR,
    });
    await registerApprovedWorker({
      key: 'wAcFar8',
      email: emails.wAcFar8,
      name: 'AC Senior Far 6.5km',
      phoneSuffix: `6${baseSuffix.slice(1)}`,
      skillId: acSkillId,
      level: WorkerLevel.SENIOR,
    });
    await registerApprovedWorker({
      key: 'wAcFar12',
      email: emails.wAcFar12,
      name: 'AC Senior Far 11.5km',
      phoneSuffix: `7${baseSuffix.slice(1)}`,
      skillId: acSkillId,
      level: WorkerLevel.SENIOR,
    });
    await registerApprovedWorker({
      key: 'wAcFar18',
      email: emails.wAcFar18,
      name: 'AC Senior Far 18km',
      phoneSuffix: `8${baseSuffix.slice(1)}`,
      skillId: acSkillId,
      level: WorkerLevel.SENIOR,
    });
    await registerApprovedWorker({
      key: 'wElecSenior',
      email: emails.wElecSenior,
      name: 'Electrician Senior',
      phoneSuffix: `9${baseSuffix.slice(1)}`,
      skillId: elecSkillId,
      level: WorkerLevel.SENIOR,
    });
    // Also add an unapproved SUBMITTED application for AC skill on Electrician Senior to ensure zero cross-skill bypass
    await prisma.workerSkillApplication.create({
      data: {
        applicationCode: `SC-APP-TST-${runId}`,
        workerProfileId: workers.wElecSenior.profileId,
        skillId: acSkillId,
        status: 'SUBMITTED',
        experienceYears: 1,
      },
    });

    await registerApprovedWorker({
      key: 'wElecJunior',
      email: emails.wElecJunior,
      name: 'Electrician Junior',
      phoneSuffix: `0${baseSuffix.slice(1)}`,
      skillId: elecSkillId,
      level: WorkerLevel.JUNIOR,
    });
    await registerApprovedWorker({
      key: 'wElecRookie',
      email: emails.wElecRookie,
      name: 'Electrician Rookie',
      phoneSuffix: `10${baseSuffix.slice(2)}`,
      skillId: elecSkillId,
      level: WorkerLevel.ROOKIE,
    });
  }, 30000);

  afterAll(async () => {
    for (const sock of openSockets) {
      sock.disconnect();
    }
    openSockets.length = 0;
    await sleep(120);
    if (createdUserIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { customerId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    closeRealtimeServer();
    await new Promise<void>((resolve) => baseHttp.server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('S1-S4: enforces subscription plan service access, mode rules, ULTRA FAST unlock, and strict ADVANCE-only limits', async () => {
    // S1: Free customer can access permitted service (electrician-visit) & prohibited luxury-cab is denied
    const luxEval = await request(baseUrl)
      .post('/api/subscriptions/evaluate')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({ serviceSlugOrId: 'luxury-cab' });
    expect(luxEval.status).toBe(200);
    expect(luxEval.body.entitlement.canAccessService).toBe(false);

    const luxBook = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'luxury-cab',
        bookingMode: 'ADVANCE',
        city: 'Pune',
        address: 'Baner Pune',
        problemDescription: 'Need airport cab',
        scheduledStartAt: new Date(Date.now() + 86400_000).toISOString(),
      });
    expect(luxBook.status).toBe(403);
    expect(luxBook.body.code).toBe('SERVICE_PLAN_RESTRICTED');

    // S2a: Free customer denied FAST on ADVANCE-oriented deep-clean
    const freeDeepFast = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'deep-clean',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Baner Road, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Full 2BHK deep clean urgently',
      });
    expect(freeDeepFast.status).toBe(403);
    expect(freeDeepFast.body.code).toBe('MODE_NOT_ELIGIBLE');

    // S2b: Ultra customer denied ADVANCE on FAST-only battery-jumpstart
    const ultraJumpAdvance = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'battery-jumpstart',
        bookingMode: 'ADVANCE',
        city: 'Pune',
        address: 'Baner Road, Pune',
        problemDescription: 'Car battery dead tomorrow',
        scheduledStartAt: new Date(Date.now() + 86400_000).toISOString(),
      });
    expect(ultraJumpAdvance.status).toBe(403);
    expect(ultraJumpAdvance.body.code).toBe('MODE_NOT_ELIGIBLE');

    // S3: Ultra customer allowed FAST on configured deep-clean without altering global service default mode
    const ultraDeepFast = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'deep-clean',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Kothrud, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Move-in apartment cleaning right now',
        idempotencyKey: `ultra-fast-${runId}`,
      });
    expect(ultraDeepFast.status).toBe(201);
    expect(ultraDeepFast.body.booking.status).toBe(BookingStatus.SEARCHING);
    expect(ultraDeepFast.body.booking.subscriptionSnapshot.planCode).toBe('ULTRA');
    expect(ultraDeepFast.body.booking.subscriptionSnapshot.ultraFastUnlocked).toBe(true);

    const svcDetail = await request(baseUrl).get('/api/catalog/services/deep-clean');
    expect(svcDetail.status).toBe(200);
    expect(svcDetail.body.service.defaultBookingMode).toBe(BookingMode.ADVANCE);
    expect(svcDetail.body.service.allowFast).toBe(false);

    // S4: Ultra customer STILL denied FAST on strict ADVANCE-only office-shifting
    const ultraOfficeFast = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'office-shifting',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Hinjewadi Phase 1, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Relocate 20 desks immediately',
      });
    expect(ultraOfficeFast.status).toBe(403);
    expect(ultraOfficeFast.body.code).toBe('MODE_NOT_ELIGIBLE');
  });

  it('S5: preserves immutable subscriptionSnapshot on existing booking even after subscription expires mid-flow', async () => {
    const createRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${subExpCustToken}`)
      .send({
        serviceSlugOrId: 'deep-clean',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Aundh, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Deep cleaning before expiry',
      });
    expect(createRes.status).toBe(201);
    const existingId = createRes.body.booking.id as string;

    // Expire Ultra subscription
    const expRes = await request(baseUrl)
      .post('/api/subscriptions/expire-demo')
      .set('Authorization', `Bearer ${subExpCustToken}`);
    expect(expRes.status).toBe(200);
    expect(expRes.body.activePlan.code).toBe('FREE');

    // New ULTRA-only FAST booking must now be denied
    const afterExpBook = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${subExpCustToken}`)
      .send({
        serviceSlugOrId: 'deep-clean',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Aundh, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Attempt after expiry',
      });
    expect(afterExpBook.status).toBe(403);

    // Earlier booking keeps immutable ULTRA snapshot untouched
    const refetchRes = await request(baseUrl)
      .get(`/api/bookings/${existingId}`)
      .set('Authorization', `Bearer ${subExpCustToken}`);
    expect(refetchRes.status).toBe(200);
    expect(refetchRes.body.booking.subscriptionSnapshot.planCode).toBe('ULTRA');
    expect(refetchRes.body.booking.subscriptionSnapshot.ultraFastUnlocked).toBe(true);
  });

  it('S6-S8: excludes wrong-skill workers, Rookie/Junior/unapproved skill holders, and stale/disconnected presence', async () => {
    await resetWorkersOffline();

    // Put Electrician Senior (3km), Electrician Junior (3km), and stale AC Senior Near 1 online
    await setWorkerOnline('wElecSenior', LAT_3KM, CUSTOMER_LNG, true);
    await setWorkerOnline('wElecJunior', LAT_3KM, CUSTOMER_LNG, true);
    await setWorkerOnline('wAcNear1', LAT_3KM, CUSTOMER_LNG, true);

    // Force stale presence on wAcNear1 AND Rookie blocked on /duty-status
    await prisma.workerProfile.update({
      where: { id: workers.wAcNear1.profileId },
      data: { presenceExpiresAt: new Date(Date.now() - 60_000) },
    });

    const rookieDutyRes = await request(baseUrl)
      .patch('/api/worker/duty-status')
      .set('Authorization', `Bearer ${workers.wElecRookie.token}`)
      .send({ dutyStatus: 'online', isReadyToGo: true, latitude: LAT_3KM, longitude: CUSTOMER_LNG });
    expect(rookieDutyRes.status).toBe(403);

    // Put AC Near 2 online briefly, then disconnect socket so socketConnected becomes false
    await setWorkerOnline('wAcNear2', LAT_3KM, CUSTOMER_LNG, true);
    workers.wAcNear2.socket!.disconnect();
    openSockets.splice(openSockets.indexOf(workers.wAcNear2.socket!), 1);
    workers.wAcNear2.socket = undefined;
    await waitForCondition(async () => {
      const wp = await prisma.workerProfile.findUniqueOrThrow({ where: { id: workers.wAcNear2.profileId } });
      return wp.socketConnected === false;
    });

    const acBookingRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'FC Road, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Split AC not cooling',
      });
    expect(acBookingRes.status).toBe(201);
    const acBookingId = acBookingRes.body.booking.id as string;

    // None of wElecSenior (wrong skill + unapproved AC application), wAcNear1 (stale), wAcNear2 (disconnected) should receive request
    const reqs = await prisma.workerBookingRequest.findMany({ where: { bookingId: acBookingId } });
    expect(reqs).toHaveLength(0);

    // Unapproved/Junior/Rookie cannot accept directly either
    for (const workerKey of ['wElecSenior', 'wElecJunior', 'wElecRookie']) {
      const acc = await request(baseUrl)
        .post(`/api/worker/requests/${acBookingId}/accept`)
        .set('Authorization', `Bearer ${workers[workerKey].token}`);
      expect([403, 404]).toContain(acc.status);
    }

    // Check Admin live worker diagnostics explains why each worker wasn't eligible
    const diagRes = await request(baseUrl)
      .get(`/api/admin/bookings/${acBookingId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(diagRes.status).toBe(200);
    const acNear1Diag = diagRes.body.workerDiagnostics.find(
      (d: any) => d.workerProfileId === workers.wAcNear1.profileId
    );
    expect(acNear1Diag.reasons.some((r: string) => r.includes('heartbeat expired'))).toBe(true);
    const elecDiag = diagRes.body.workerDiagnostics.find(
      (d: any) => d.workerProfileId === workers.wElecSenior.profileId
    );
    expect(elecDiag.reasons.some((r: string) => r.includes('required skill'))).toBe(true);
  });

  it('S9-S11: expands radius 4km -> 8km -> 15km without duplicates, excludes >15km, expires cleanly at deadline & converts to ADVANCE', async () => {
    await resetWorkersOffline();
    // Place workers at 6.5 km (stage 2), 11.5 km (stage 3), and 18 km (never matched)
    await setWorkerOnline('wAcFar8', LAT_6_5KM, CUSTOMER_LNG, true);
    await setWorkerOnline('wAcFar12', LAT_11_5KM, CUSTOMER_LNG, true);
    await setWorkerOnline('wAcFar18', LAT_18KM, CUSTOMER_LNG, true);

    const custSockConn = await connectTestSocket(baseUrl, freeCustToken);
    openSockets.push(custSockConn.socket);

    const bookRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Model Colony, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'AC compressor noise',
      });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.booking.id as string;

    // Stage 1 (4 km): 0 workers notified yet
    let stage1Reqs = await prisma.workerBookingRequest.findMany({ where: { bookingId } });
    expect(stage1Reqs).toHaveLength(0);

    // Advance Stage 1 -> Stage 2 (8 km)
    await prisma.matchingSession.update({
      where: { bookingId },
      data: { nextExpansionAt: new Date(Date.now() - 1000) },
    });
    await processDueMatchingSessionsAndExpiries();

    const afterStage2Reqs = await prisma.workerBookingRequest.findMany({ where: { bookingId } });
    expect(afterStage2Reqs.map((r) => r.workerProfileId)).toEqual([workers.wAcFar8.profileId]);
    expect(afterStage2Reqs[0].stageNumber).toBe(2);

    // Advance Stage 2 -> Stage 3 (15 km)
    await prisma.matchingSession.update({
      where: { bookingId },
      data: { nextExpansionAt: new Date(Date.now() - 1000) },
    });
    await processDueMatchingSessionsAndExpiries();

    const afterStage3Reqs = await prisma.workerBookingRequest.findMany({ where: { bookingId } });
    expect(afterStage3Reqs).toHaveLength(2);
    // Zero duplicates for wAcFar8, and wAcFar12 newly notified at stage 3; wAcFar18 excluded!
    expect(afterStage3Reqs.filter((r) => r.workerProfileId === workers.wAcFar8.profileId)).toHaveLength(1);
    expect(afterStage3Reqs.some((r) => r.workerProfileId === workers.wAcFar12.profileId && r.stageNumber === 3)).toBe(true);
    expect(afterStage3Reqs.some((r) => r.workerProfileId === workers.wAcFar18.profileId)).toBe(false);

    // S11: Hit deadline without anyone accepting -> NO_WORKER_FOUND + worker requests EXPIRED + convert to ADVANCE
    await prisma.matchingSession.update({
      where: { bookingId },
      data: {
        deadlineAt: new Date(Date.now() - 1000),
        nextExpansionAt: new Date(Date.now() - 1000),
      },
    });
    await processDueMatchingSessionsAndExpiries();

    const expiredBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: { matchingSession: true, workerRequests: true },
    });
    expect(expiredBooking.status).toBe(BookingStatus.NO_WORKER_FOUND);
    expect(expiredBooking.matchingSession?.status).toBe(MatchingSessionStatus.EXPIRED_NO_WORKER);
    expect(expiredBooking.workerRequests.every((r) => r.status === WorkerRequestStatus.EXPIRED)).toBe(true);

    const noWorkerSocketEvent = await waitForCondition(() =>
      custSockConn.events.some((e) => e.event === 'booking:status_updated' && e.data?.status === BookingStatus.NO_WORKER_FOUND)
    );
    expect(noWorkerSocketEvent).toBe(true);

    // Customer converts explicitly to ADVANCE
    const advConvert = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/convert-to-advance`)
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        scheduledStartAt: new Date(Date.now() + 2 * 86400_000).toISOString(),
        preferredWorkerId: workers.wAcFar8.profileId,
      });
    expect(advConvert.status).toBe(201);
    expect(advConvert.body.booking.bookingMode).toBe(BookingMode.ADVANCE);
    expect(advConvert.body.booking.id).not.toBe(bookingId);
  });

  it('S12: stops matching immediately and removes worker requests when customer cancels during SEARCHING', async () => {
    await resetWorkersOffline();
    await setWorkerOnline('wAcNear1', LAT_3KM, CUSTOMER_LNG, true);

    const bookRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Karve Nagar, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Cancel during searching test',
      });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.booking.id as string;

    const gotRequest = await waitForCondition(() =>
      workers.wAcNear1.events!.some((e) => e.event === 'booking:fast_request' && e.data?.bookingId === bookingId)
    );
    expect(gotRequest).toBe(true);

    const cancelRes = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({ reason: 'Found alternative time' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe(BookingStatus.CANCELLED);

    const session = await prisma.matchingSession.findUniqueOrThrow({ where: { bookingId } });
    expect(session.status).toBe(MatchingSessionStatus.CANCELLED);

    const removed = await waitForCondition(() =>
      workers.wAcNear1.events!.some(
        (e) => e.event === 'booking:request_removed' && e.data?.bookingId === bookingId && e.data?.reason === 'CANCELLED'
      )
    );
    expect(removed).toBe(true);
  });

  it('S13 & S15: allows only 1 winner when 2 workers accept concurrently and emits booking:request_removed to loser', async () => {
    await resetWorkersOffline();
    await setWorkerOnline('wAcNear1', LAT_3KM, CUSTOMER_LNG, true);
    await setWorkerOnline('wAcNear2', LAT_3KM, CUSTOMER_LNG, true);

    const bookRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Viman Nagar, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Concurrent 2-worker accept race test',
      });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.booking.id as string;

    const [r1, r2] = await Promise.all([
      request(baseUrl).post(`/api/worker/requests/${bookingId}/accept`).set('Authorization', `Bearer ${workers.wAcNear1.token}`),
      request(baseUrl).post(`/api/worker/requests/${bookingId}/accept`).set('Authorization', `Bearer ${workers.wAcNear2.token}`),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const loserKey = r1.status === 409 ? 'wAcNear1' : 'wAcNear2';
    const loserErr = r1.status === 409 ? r1.body.code : r2.body.code;
    expect(loserErr).toBe('ALREADY_ASSIGNED');

    const removedOnLoser = await waitForCondition(() =>
      workers[loserKey].events!.some(
        (e) =>
          e.event === 'booking:request_removed' &&
          e.data?.bookingId === bookingId &&
          e.data?.reason === 'ALREADY_ASSIGNED'
      )
    );
    expect(removedOnLoser).toBe(true);

    // Cleanup winner occupancy before next test
    const winnerId = r1.status === 200 ? workers.wAcNear1.profileId : workers.wAcNear2.profileId;
    await prisma.booking.update({ where: { id: bookingId }, data: { status: BookingStatus.CANCELLED } });
    await prisma.workerProfile.update({
      where: { id: winnerId },
      data: { isOccupied: false, activeFastBookingId: null },
    });
  });

  it('S14: prevents a single worker from concurrently accepting 2 different FAST jobs (WORKER_OCCUPIED + partial index)', async () => {
    await resetWorkersOffline();
    await setWorkerOnline('wAcNear1', LAT_3KM, CUSTOMER_LNG, true);

    const b1Res = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Magarpatta City, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Double accept test A',
      });
    const b2Res = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Magarpatta Tower, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Double accept test B',
      });
    expect(b1Res.status).toBe(201);
    expect(b2Res.status).toBe(201);

    const [accA, accB] = await Promise.all([
      request(baseUrl)
        .post(`/api/worker/requests/${b1Res.body.booking.id}/accept`)
        .set('Authorization', `Bearer ${workers.wAcNear1.token}`),
      request(baseUrl)
        .post(`/api/worker/requests/${b2Res.body.booking.id}/accept`)
        .set('Authorization', `Bearer ${workers.wAcNear1.token}`),
    ]);

    expect([accA.status, accB.status].sort()).toEqual([200, 409]);
    const rejected = accA.status === 409 ? accA.body : accB.body;
    expect(rejected.code).toBe('WORKER_OCCUPIED');

    const profile = await prisma.workerProfile.findUniqueOrThrow({ where: { id: workers.wAcNear1.profileId } });
    expect(profile.isOccupied).toBe(true);
    expect(profile.activeFastBookingId).toBeTruthy();

    await prisma.booking.update({
      where: { id: profile.activeFastBookingId! },
      data: { status: BookingStatus.CANCELLED },
    });
    await prisma.workerProfile.update({
      where: { id: workers.wAcNear1.profileId },
      data: { isOccupied: false, activeFastBookingId: null },
    });
  });

  it('S16 & S17: recovers deferred NotificationOutbox items and syncs only valid requests on reconnect', async () => {
    await resetWorkersOffline();
    await setWorkerOnline('wAcNear1', LAT_3KM, CUSTOMER_LNG, true);

    // Create 2 bookings while online so requests are created
    const validRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Kalyani Nagar, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Reconnect sync valid request',
      });
    const staleRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Kalyani Annexe, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Reconnect sync expired request',
      });
    expect(validRes.status).toBe(201);
    expect(staleRes.status).toBe(201);

    // Cancel stale booking so it must NOT show up in reconnect sync
    await request(baseUrl)
      .post(`/api/bookings/${staleRes.body.booking.id}/cancel`)
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({ reason: 'No longer needed' });

    // Disconnect worker, enqueue an outbox event while offline (fails delivery -> FAILED/PENDING retry), then reconnect
    workers.wAcNear1.socket!.disconnect();
    openSockets.splice(openSockets.indexOf(workers.wAcNear1.socket!), 1);
    workers.wAcNear1.socket = undefined;
    await sleep(60);

    const deferredOutbox = await prisma.notificationOutbox.create({
      data: {
        userId: workers.wAcNear1.userId,
        bookingId: validRes.body.booking.id,
        eventType: 'notification:new',
        room: `worker:${workers.wAcNear1.profileId}`,
        payload: { title: 'Outbox Recovery', message: 'Recovered after reconnect' },
        dedupeKey: `outbox-recovery-${runId}`,
        status: OutboxStatus.FAILED,
        attempts: 1,
        nextRetryAt: new Date(Date.now() - 1000),
      },
    });

    // Worker reconnects -> should immediately receive booking:requests:sync with ONLY valid booking
    const reconn = await connectTestSocket(baseUrl, workers.wAcNear1.token);
    workers.wAcNear1.socket = reconn.socket;
    workers.wAcNear1.events = reconn.events;
    openSockets.push(reconn.socket);

    const syncGotValid = await waitForCondition(() =>
      reconn.events.some(
        (e) =>
          e.event === 'booking:requests:sync' &&
          Array.isArray(e.data?.requests) &&
          e.data.requests.some((r: any) => r.bookingId === validRes.body.booking.id) &&
          !e.data.requests.some((r: any) => r.bookingId === staleRes.body.booking.id)
      )
    );
    expect(syncGotValid).toBe(true);

    // Flush outbox after socket connected -> recovers failed outbox delivery!
    const flushRes = await flushNotificationOutbox();
    expect(flushRes.delivered).toBeGreaterThanOrEqual(1);
    const updatedOutbox = await prisma.notificationOutbox.findUniqueOrThrow({ where: { id: deferredOutbox.id } });
    expect(updatedOutbox.status).toBe(OutboxStatus.DELIVERED);
    const gotRecoveredEvent = await waitForCondition(() =>
      reconn.events.some((e) => e.event === 'notification:new' && e.data?.title === 'Outbox Recovery')
    );
    expect(gotRecoveredEvent).toBe(true);
  });

  it('S18 & S19: ADVANCE conflict prevention, worker accept -> AWAITING_PAYMENT -> failed payment guard -> payment success -> CONFIRMED + contact unlock', async () => {
    await resetWorkersOffline();
    const slotStart = new Date(Date.now() + 48 * 3600_000);

    const adv1Res = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'ADVANCE',
        city: 'Pune',
        address: 'Senapati Bapat Road, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Scheduled AC service & gas check',
        scheduledStartAt: slotStart.toISOString(),
        preferredWorkerId: workers.wAcNear1.profileId,
      });
    expect(adv1Res.status).toBe(201);
    const advBookingId = adv1Res.body.booking.id as string;
    expect(adv1Res.body.booking.status).toBe(BookingStatus.PENDING_WORKER_ACCEPTANCE);
    expect(adv1Res.body.booking.workerContactUnlocked).toBe(false);

    // Before acceptance and before payment confirmation, customer cannot see worker contact
    const preAcceptView = await request(baseUrl)
      .get(`/api/bookings/${advBookingId}`)
      .set('Authorization', `Bearer ${freeCustToken}`);
    expect(preAcceptView.body.booking.workerContactUnlocked).toBe(false);
    expect(preAcceptView.body.booking.assignedWorker).toBeNull();

    // Overlapping slot for same worker must be rejected (409)
    const overlapSlot = new Date(slotStart.getTime() + 30 * 60_000);
    const overlapRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'ADVANCE',
        city: 'Pune',
        address: 'Shivaji Nagar, Pune',
        problemDescription: 'Overlapping AC check',
        scheduledStartAt: overlapSlot.toISOString(),
        preferredWorkerId: workers.wAcNear1.profileId,
      });
    expect(overlapRes.status).toBe(409);
    expect(overlapRes.body.code).toBe('NO_ADVANCE_SLOT_WORKER');

    // Worker accepts ADVANCE booking -> transitions to AWAITING_PAYMENT, contact STILL locked
    const workerAcc = await request(baseUrl)
      .post(`/api/worker/requests/${advBookingId}/advance-respond`)
      .set('Authorization', `Bearer ${workers.wAcNear1.token}`)
      .send({ decision: 'ACCEPT' });
    expect(workerAcc.status).toBe(200);
    expect(workerAcc.body.booking.status).toBe(BookingStatus.AWAITING_PAYMENT);
    expect(workerAcc.body.booking.workerContactUnlocked).toBe(false);

    const awaitingPayView = await request(baseUrl)
      .get(`/api/bookings/${advBookingId}`)
      .set('Authorization', `Bearer ${freeCustToken}`);
    expect(awaitingPayView.body.booking.assignedWorker.user.phone).toBeNull();

    // S19: Demo payment FAIL -> booking NEVER turns CONFIRMED; remains AWAITING_PAYMENT & paymentStatus=FAILED
    const failPay = await request(baseUrl)
      .post(`/api/bookings/${advBookingId}/demo-payment`)
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({ method: 'ONLINE_DEMO', simulateOutcome: 'FAIL', failureReason: 'Simulated 3DS failure' });
    expect(failPay.status).toBe(200);
    expect(failPay.body.isDemo).toBe(true);
    expect(failPay.body.payment.status).toBe('FAILED');
    expect(failPay.body.booking.status).toBe(BookingStatus.AWAITING_PAYMENT);
    expect(failPay.body.booking.paymentStatus).toBe(BookingPaymentStatus.FAILED);
    expect(failPay.body.booking.workerContactUnlocked).toBe(false);

    // Demo payment SUCCESS -> marks CONFIRMED and unlocks contacts!
    const okPay = await request(baseUrl)
      .post(`/api/bookings/${advBookingId}/demo-payment`)
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({ method: 'ONLINE_DEMO', simulateOutcome: 'SUCCESS' });
    expect(okPay.status).toBe(200);
    expect(okPay.body.booking.status).toBe(BookingStatus.CONFIRMED);
    expect(okPay.body.booking.workerContactUnlocked).toBe(true);
    expect(okPay.body.booking.customerContactUnlocked).toBe(true);

    const postPayView = await request(baseUrl)
      .get(`/api/bookings/${advBookingId}`)
      .set('Authorization', `Bearer ${freeCustToken}`);
    expect(postPayView.body.booking.assignedWorker.user.phone).toBeTruthy();

    // Verify completed/confirmed advance slot stays blocked against overlapping booking
    const confirmedOverlapRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'ADVANCE',
        city: 'Pune',
        address: 'Deccan, Pune',
        problemDescription: 'Second overlap check after CONFIRMED',
        scheduledStartAt: overlapSlot.toISOString(),
        preferredWorkerId: workers.wAcNear1.profileId,
      });
    expect(confirmedOverlapRes.status).toBe(409);
  });

  it('S7b & S20-S23: enforces OTP & max-attempts lock, proof rules, extra-work quote versioning, Junior supervision progression, settlement & real-time events', async () => {
    await resetWorkersOffline();
    await setWorkerOnline('wElecSenior', LAT_3KM, CUSTOMER_LNG, true);
    // Notice AC repair requires both BEFORE_SERVICE & AFTER_SERVICE proofs; let's test full execution on AC Repair!
    await setWorkerOnline('wAcNear2', LAT_3KM, CUSTOMER_LNG, true);

    const custSock = await connectTestSocket(baseUrl, ultraCustToken);
    openSockets.push(custSock.socket);

    const bookRes = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({
        serviceSlugOrId: 'ac-repair',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Koregaon Park Lane 7, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'Full execution lifecycle test with AC + OTP + Quote + Proofs',
        serviceRequirements: { acType: 'Split Inverter', tonnage: '1.5 Ton', units: 1 },
      });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.booking.id as string;
    const baseTotal = bookRes.body.booking.totalAmount as number;

    const accRes = await request(baseUrl)
      .post(`/api/worker/requests/${bookingId}/accept`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(accRes.status).toBe(200);

    // Pair Junior worker by Admin for supervised learning credit on completion (S7b)
    // Wait: let's create a tiny Electrician FAST job next OR pair junior here cleanly — wait let's also approve AC Junior on wElecJunior OR pair directly via admin! Actually pairJunior checks same skill, so let's also verify supervisedJobsCompleted in a dedicated quick electrician flow or pair wElecJunior after checking! Wait let's complete full execution on this AC job first:

    const enRouteRes = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/en-route`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(enRouteRes.status).toBe(200);
    expect(enRouteRes.body.booking.status).toBe(BookingStatus.EN_ROUTE);

    const arrivedRes = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/arrived`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(arrivedRes.status).toBe(200);
    expect(arrivedRes.body.booking.status).toBe(BookingStatus.ARRIVED);

    // S20: Worker cannot start before OTP verification
    const startBeforeOtp = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/start`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(startBeforeOtp.status).toBe(403);
    expect(startBeforeOtp.body.code).toBe('OTP_VERIFICATION_REQUIRED');

    // Customer sees generated OTP; worker listing MUST NOT expose OTP
    const custView = await request(baseUrl)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${ultraCustToken}`);
    expect(custView.status).toBe(200);
    const otp1 = custView.body.booking.otpRecord.otp as string;
    expect(otp1).toMatch(/^\d{4}$/);

    const workerJobs = await request(baseUrl)
      .get('/api/worker/jobs')
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    const thisWorkerJob = workerJobs.body.jobs.find((j: any) => j.id === bookingId);
    expect(thisWorkerJob.otpRecord).toBeUndefined();

    // Test invalid OTP 5 times -> triggers lock on 5th; subsequent attempt (even with valid OTP) blocked with 429 until regenerated
    for (let i = 0; i < 4; i++) {
      const badOtp = await request(baseUrl)
        .post(`/api/worker/bookings/${bookingId}/verify-otp`)
        .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
        .send({ otp: otp1 === '9999' ? '0000' : '9999' });
      expect(badOtp.status).toBe(400);
      expect(badOtp.body.code).toBe('INVALID_OTP');
    }
    const lockTrigger = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/verify-otp`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ otp: otp1 === '9999' ? '0000' : '9999' });
    expect(lockTrigger.status).toBe(400);
    expect(lockTrigger.body.code).toBe('OTP_LOCKED');

    const lockAttempt = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/verify-otp`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ otp: otp1 });
    expect(lockAttempt.status).toBe(429);
    expect(lockAttempt.body.code).toBe('OTP_LOCKED');

    const regenRes = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/otp/regenerate`)
      .set('Authorization', `Bearer ${ultraCustToken}`);
    expect(regenRes.status).toBe(200);
    const otp2 = regenRes.body.otp as string;
    expect(otp2).toMatch(/^\d{4}$/);

    const validOtp = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/verify-otp`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ otp: otp2 });
    expect(validOtp.status).toBe(200);
    expect(validOtp.body.booking.status).toBe(BookingStatus.OTP_VERIFIED);

    const startRes = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/start`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ workflowState: { inspection: true } });
    expect(startRes.status).toBe(200);
    expect(startRes.body.booking.status).toBe(BookingStatus.IN_PROGRESS);

    // S21: Extra-work quotation v1 (rejected) & v2 (approved + immutable)
    const q1Res = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/quotations`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({
        reason: 'Copper pipe flare nut + capacitor replacement',
        items: [{ label: '45uF Capacitor', category: 'PART', amount: 450 }],
      });
    expect(q1Res.status).toBe(201);
    expect(q1Res.body.quotation.version).toBe(1);

    const rejQ1 = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/quotations/${q1Res.body.quotation.id}/decide`)
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ decision: 'REJECTED', note: 'Try basic clean first' });
    expect(rejQ1.status).toBe(200);
    expect(rejQ1.body.quotation.status).toBe(QuotationStatus.REJECTED);

    const q2Res = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/quotations`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({
        reason: 'Final approved R32 top-up + capacitor',
        items: [
          { label: 'Capacitor', category: 'PART', amount: 350 },
          { label: 'Gas Top-up', category: 'LABOUR', amount: 300 },
        ],
      });
    expect(q2Res.status).toBe(201);
    expect(q2Res.body.quotation.version).toBe(2);

    const appQ2 = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/quotations/${q2Res.body.quotation.id}/decide`)
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ decision: 'APPROVED', note: 'Approved' });
    expect(appQ2.status).toBe(200);
    expect(appQ2.body.quotation.status).toBe(QuotationStatus.APPROVED);

    // Re-deciding an approved quote must be denied (immutability!)
    const reDecide = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/quotations/${q2Res.body.quotation.id}/decide`)
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ decision: 'REJECTED' });
    expect(reDecide.status).toBe(409);

    // S22: Completion fails without BEFORE & AFTER proofs on ac-repair
    const compFail = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/complete`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ completionNotes: 'Done' });
    expect(compFail.status).toBe(400);
    expect(compFail.body.code).toBe('BEFORE_PHOTO_REQUIRED');

    await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/proofs`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ stage: 'BEFORE_SERVICE', imageUrl: 'https://demo.servecircle.in/proofs/before.jpg', caption: 'Dusty coil' });
    await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/proofs`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ stage: 'AFTER_SERVICE', imageUrl: 'https://demo.servecircle.in/proofs/after.jpg', caption: 'Cleaned coil' });

    const compOk = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/complete`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`)
      .send({ completionNotes: 'AC serviced cleanly and airflow tested at 7°C.' });
    expect(compOk.status).toBe(200);
    expect(compOk.body.booking.status).toBe(BookingStatus.COMPLETED);
    expect(compOk.body.booking.totalAmount).toBe(baseTotal + 650);

    // Occupancy released immediately upon completion
    const workerAfterComplete = await prisma.workerProfile.findUniqueOrThrow({ where: { id: workers.wAcNear2.profileId } });
    expect(workerAfterComplete.isOccupied).toBe(false);
    expect(workerAfterComplete.activeFastBookingId).toBeNull();

    // Cash Demo settlement + Worker Collect Cash -> CLOSED + WorkerEarningLedger + Review
    const cashPay = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/demo-payment`)
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ method: 'CASH_DEMO', simulateOutcome: 'SUCCESS' });
    expect(cashPay.status).toBe(200);
    expect(cashPay.body.booking.paymentStatus).toBe(BookingPaymentStatus.CASH_PENDING);

    const collectCash = await request(baseUrl)
      .post(`/api/worker/bookings/${bookingId}/collect-cash`)
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(collectCash.status).toBe(200);
    expect(collectCash.body.booking.status).toBe(BookingStatus.CLOSED);

    const earningsRes = await request(baseUrl)
      .get('/api/worker/earnings')
      .set('Authorization', `Bearer ${workers.wAcNear2.token}`);
    expect(earningsRes.status).toBe(200);
    expect(earningsRes.body.entries.length).toBeGreaterThanOrEqual(1);
    expect(earningsRes.body.codLiability).toBeGreaterThan(0);

    const revRes = await request(baseUrl)
      .post(`/api/bookings/${bookingId}/review`)
      .set('Authorization', `Bearer ${ultraCustToken}`)
      .send({ rating: 5, comment: 'Punctual & transparent pricing!' });
    expect(revRes.status).toBe(201);

    const ratedWorker = await prisma.workerProfile.findUniqueOrThrow({ where: { id: workers.wAcNear2.profileId } });
    expect(ratedWorker.ratingAvg).toBe(5);
    expect(ratedWorker.ratingCount).toBe(1);

    // Verify S23 real-time status & quote events arrived on sockets
    expect(custSock.events.some((e) => e.event === 'booking:otp_ready' && e.data?.bookingId === bookingId)).toBe(true);
    expect(custSock.events.some((e) => e.event === 'booking:quote_received' && e.data?.bookingId === bookingId)).toBe(true);
    expect(
      workers.wAcNear2.events!.some((e) => e.event === 'booking:quote_decided' && e.data?.bookingId === bookingId)
    ).toBe(true);

    // Verify S7b supervised Junior progression on Electrician booking
    const elecBook = await request(baseUrl)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${freeCustToken}`)
      .send({
        serviceSlugOrId: 'electrician-visit',
        bookingMode: 'FAST',
        city: 'Pune',
        address: 'Camp Area, Pune',
        latitude: CUSTOMER_LAT,
        longitude: CUSTOMER_LNG,
        problemDescription: 'MCB tripping for Junior supervision test',
      });
    expect(elecBook.status).toBe(201);
    const elecId = elecBook.body.booking.id as string;

    const elecAcc = await request(baseUrl)
      .post(`/api/worker/requests/${elecId}/accept`)
      .set('Authorization', `Bearer ${workers.wElecSenior.token}`);
    expect(elecAcc.status).toBe(200);

    const pairRes = await request(baseUrl)
      .post(`/api/admin/bookings/${elecId}/pair-junior`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ juniorWorkerProfileId: workers.wElecJunior.profileId });
    expect(pairRes.status).toBe(200);

    await request(baseUrl).post(`/api/worker/bookings/${elecId}/arrived`).set('Authorization', `Bearer ${workers.wElecSenior.token}`);
    const elecView = await request(baseUrl).get(`/api/bookings/${elecId}`).set('Authorization', `Bearer ${freeCustToken}`);
    await request(baseUrl)
      .post(`/api/worker/bookings/${elecId}/verify-otp`)
      .set('Authorization', `Bearer ${workers.wElecSenior.token}`)
      .send({ otp: elecView.body.booking.otpRecord.otp });
    await request(baseUrl).post(`/api/worker/bookings/${elecId}/start`).set('Authorization', `Bearer ${workers.wElecSenior.token}`);
    await request(baseUrl)
      .post(`/api/worker/bookings/${elecId}/proofs`)
      .set('Authorization', `Bearer ${workers.wElecSenior.token}`)
      .send({ stage: 'AFTER_SERVICE', imageUrl: 'https://demo.servecircle.in/proofs/mcb.jpg' });
    const elecComp = await request(baseUrl)
      .post(`/api/worker/bookings/${elecId}/complete`)
      .set('Authorization', `Bearer ${workers.wElecSenior.token}`);
    expect(elecComp.status).toBe(200);

    const junSkillAfter = await prisma.workerApprovedSkill.findUniqueOrThrow({
      where: { workerProfileId_skillId: { workerProfileId: workers.wElecJunior.profileId, skillId: elecSkillId } },
    });
    expect(junSkillAfter.supervisedJobsCompleted).toBe(1);
  });
});
