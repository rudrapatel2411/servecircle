import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();

describe('ServeCircle Worker Onboarding, Skill Application & Admin Assessment Integration', () => {
  const testRunId = Date.now();
  const worker1Email = `test.worker1.${testRunId}@servecircle.test`;
  const worker2Email = `test.worker2.${testRunId}@servecircle.test`;
  const rookieEmail = `test.rookie.${testRunId}@servecircle.test`;

  let adminToken = '';
  let worker1Token = '';
  let worker2Token = '';
  let rookieToken = '';

  let skillIds: string[] = [];
  let centreId = '';
  let adminUserId = '';

  let app1Id = '';
  let app2Id = '';
  let appointment1Id = '';

  beforeAll(async () => {
    // Login seeded admin
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@servecircle.in', password: 'Admin@123' });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;
    adminUserId = adminLogin.body.user.id;

    // Fetch catalog skills & centres
    const catsRes = await request(app).get('/api/catalog/categories');
    expect(catsRes.status).toBe(200);
    const homeRepairs = catsRes.body.categories.find((c: { slug: string }) => c.slug === 'home-repairs');
    expect(homeRepairs).toBeTruthy();
    skillIds = homeRepairs.skills.slice(0, 3).map((s: { id: string }) => s.id);
    expect(skillIds.length).toBeGreaterThanOrEqual(3);

    const centresRes = await request(app).get('/api/catalog/centres');
    expect(centresRes.status).toBe(200);
    centreId = centresRes.body.centres[0].id;
  });

  afterAll(async () => {
    // Clean up only test users created in this run
    await prisma.user.deleteMany({
      where: {
        email: { in: [worker1Email, worker2Email, rookieEmail] },
      },
    });
    await prisma.$disconnect();
  });

  it('rejects invalid registration input and short passwords', async () => {
    const res = await request(app).post('/api/auth/register/worker').send({
      fullName: 'A',
      email: 'not-an-email',
      phone: '123',
      password: 'short',
      city: 'A',
      skillIds: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('registers a worker with multiple skills without operational access', async () => {
    const res = await request(app).post('/api/auth/register/worker').send({
      fullName: 'Test Worker One',
      email: worker1Email,
      phone: `91${String(testRunId).slice(-8)}`,
      password: 'Password@123',
      city: 'Ahmedabad',
      experienceBand: '3_5_years',
      skillIds: [skillIds[0], skillIds[1]],
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.isApprovedWorker).toBe(false);
    expect(res.body.user.workerAccess.canAccessJobRequests).toBe(false);
    expect(res.body.user.workerAccess.canAccessSchedule).toBe(false);
    expect(res.body.user.workerAccess.canAccessEarnings).toBe(false);
    expect(res.body.applications).toHaveLength(2);

    worker1Token = res.body.token;
    app1Id = res.body.applications[0].id;
    app2Id = res.body.applications[1].id;

    // Verify password is hashed in DB
    const dbUser = await prisma.user.findUnique({ where: { email: worker1Email } });
    expect(dbUser?.passwordHash).not.toBe('Password@123');
    expect(dbUser?.passwordHash.startsWith('$2')).toBe(true);
  });

  it('rejects duplicate email registration', async () => {
    const res = await request(app).post('/api/auth/register/worker').send({
      fullName: 'Duplicate Worker',
      email: worker1Email,
      phone: `92${String(testRunId).slice(-8)}`,
      password: 'Password@123',
      city: 'Surat',
      skillIds: [skillIds[0]],
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_EMAIL');
  });

  it('rejects duplicate skill application for the same worker', async () => {
    const res = await request(app)
      .post('/api/worker/applications')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ skillIds: [skillIds[0]], experienceYears: 2 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_SKILL_APPLICATION');
  });

  it('blocks unapproved worker from operational job, schedule, earnings, and admin APIs', async () => {
    const [jobsRes, schedRes, earnRes, adminRes] = await Promise.all([
      request(app).get('/api/worker/jobs').set('Authorization', `Bearer ${worker1Token}`),
      request(app).get('/api/worker/schedule').set('Authorization', `Bearer ${worker1Token}`),
      request(app).get('/api/worker/earnings').set('Authorization', `Bearer ${worker1Token}`),
      request(app).get('/api/admin/applications').set('Authorization', `Bearer ${worker1Token}`),
    ]);

    expect(jobsRes.status).toBe(403);
    expect(schedRes.status).toBe(403);
    expect(earnRes.status).toBe(403);
    expect(adminRes.status).toBe(403);
  });

  it('rejects invalid application status transitions and supports info request flow', async () => {
    // Cannot jump straight from SUBMITTED to ASSESSMENT_SCHEDULED
    const badReview = await request(app)
      .patch(`/api/admin/applications/${app1Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ASSESSMENT_SCHEDULED' });
    expect(badReview.status).toBe(400);

    // Request info
    const infoReq = await request(app)
      .patch(`/api/admin/applications/${app1Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INFO_REQUESTED', infoRequestMessage: 'Please share your tool kit details.' });
    expect(infoReq.status).toBe(200);
    expect(infoReq.body.application.status).toBe('INFO_REQUESTED');

    // Worker responds
    const infoResp = await request(app)
      .post(`/api/worker/applications/${app1Id}/respond-info`)
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ response: 'I carry a full insulated plumbing and pressure-testing kit.' });
    expect(infoResp.status).toBe(200);
    expect(infoResp.body.application.status).toBe('UNDER_REVIEW');

    // Admin approves for practical assessment
    const approveTest = await request(app)
      .patch(`/api/admin/applications/${app1Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED_FOR_ASSESSMENT', adminInstructions: 'Bring ID proof.' });
    expect(approveTest.status).toBe(200);
    expect(approveTest.body.application.status).toBe('APPROVED_FOR_ASSESSMENT');
  });

  it('schedules practical assessment, rejects overlapping conflicts, and enforces worker ownership', async () => {
    const start = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);

    const schedRes = await request(app)
      .post('/api/admin/appointments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationId: app1Id,
        centreId,
        assessorId: adminUserId,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        instructions: 'Arrive 15 minutes early.',
      });
    expect(schedRes.status).toBe(201);
    appointment1Id = schedRes.body.appointment.id;

    // Register Worker 2 and approve their app for assessment to test conflict
    const w2Reg = await request(app).post('/api/auth/register/worker').send({
      fullName: 'Test Worker Two',
      email: worker2Email,
      phone: `93${String(testRunId).slice(-8)}`,
      password: 'Password@123',
      city: 'Ahmedabad',
      skillIds: [skillIds[2]],
    });
    expect(w2Reg.status).toBe(201);
    worker2Token = w2Reg.body.token;
    const w2AppId = w2Reg.body.applications[0].id;

    await request(app)
      .patch(`/api/admin/applications/${w2AppId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED_FOR_ASSESSMENT' });

    // Attempt overlapping appointment at same centre & assessor -> 409 Conflict
    const conflictRes = await request(app)
      .post('/api/admin/appointments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationId: w2AppId,
        centreId,
        assessorId: adminUserId,
        startTime: new Date(start.getTime() + 15 * 60 * 1000).toISOString(),
        endTime: new Date(end.getTime() + 15 * 60 * 1000).toISOString(),
      });
    expect(conflictRes.status).toBe(409);

    // Worker 2 cannot confirm Worker 1's appointment (IDOR check)
    const idorConfirm = await request(app)
      .post(`/api/worker/appointments/${appointment1Id}/confirm`)
      .set('Authorization', `Bearer ${worker2Token}`);
    expect(idorConfirm.status).toBe(404);

    // Worker 1 can see and confirm own appointment
    const confirmRes = await request(app)
      .post(`/api/worker/appointments/${appointment1Id}/confirm`)
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.appointment.status).toBe('CONFIRMED');
  });

  it('preserves assessment retest history and unlocks operational access only for approved skill level', async () => {
    // Attempt 1: RETEST_REQUIRED
    const attempt1 = await request(app)
      .post('/api/admin/assessments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationId: app1Id,
        appointmentId: appointment1Id,
        attendance: 'PRESENT',
        practicalObservations: 'Needs better pressure gauge calibration.',
        safetyScore: 75,
        qualityScore: 65,
        technicalScore: 60,
        outcome: 'RETEST_REQUIRED',
        approvalDecision: 'RETEST_REQUIRED',
        retestRequired: true,
      });
    expect(attempt1.status).toBe(201);
    expect(attempt1.body.result.attemptNumber).toBe(1);

    // Worker cannot manipulate results
    const workerAttempt = await request(app)
      .post('/api/admin/assessments')
      .set('Authorization', `Bearer ${worker1Token}`)
      .send({ applicationId: app1Id });
    expect(workerAttempt.status).toBe(403);

    // Attempt 2: PASS as SENIOR
    const attempt2 = await request(app)
      .post('/api/admin/assessments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationId: app1Id,
        attendance: 'PRESENT',
        practicalObservations: 'Excellent joint sealing and safety isolation.',
        safetyScore: 94,
        qualityScore: 92,
        technicalScore: 95,
        outcome: 'PASS',
        approvalDecision: 'APPROVED',
        assignedLevel: 'SENIOR',
      });
    expect(attempt2.status).toBe(201);
    expect(attempt2.body.result.attemptNumber).toBe(2);

    // Check dashboard: 2 results preserved, 1 approved skill, 1 still SUBMITTED (independent!)
    const dash = await request(app)
      .get('/api/worker/dashboard')
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.results).toHaveLength(2);
    expect(dash.body.approvedSkills).toHaveLength(1);
    expect(dash.body.approvedSkills[0].currentLevel).toBe('SENIOR');
    const secondApp = dash.body.applications.find((a: { id: string }) => a.id === app2Id);
    expect(secondApp.status).toBe('SUBMITTED');
    expect(dash.body.notifications.length).toBeGreaterThan(0);

    // Now Worker 1 can access /api/worker/jobs
    const jobsRes = await request(app)
      .get('/api/worker/jobs')
      .set('Authorization', `Bearer ${worker1Token}`);
    expect(jobsRes.status).toBe(200);
  });

  it('enforces Rookie training-only access and revokes session on logout', async () => {
    const rReg = await request(app).post('/api/auth/register/worker').send({
      fullName: 'Rookie Tester',
      email: rookieEmail,
      phone: `94${String(testRunId).slice(-8)}`,
      password: 'Password@123',
      city: 'Vadodara',
      skillIds: [skillIds[0]],
    });
    expect(rReg.status).toBe(201);
    rookieToken = rReg.body.token;
    const rAppId = rReg.body.applications[0].id;

    // Approve as ROOKIE
    const assessRes = await request(app)
      .post('/api/admin/assessments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        applicationId: rAppId,
        attendance: 'PRESENT',
        practicalObservations: 'Basic familiarity, needs structured training.',
        safetyScore: 70,
        qualityScore: 68,
        technicalScore: 65,
        outcome: 'PASS',
        approvalDecision: 'TRAINING_REQUIRED',
        assignedLevel: 'ROOKIE',
        trainingRequired: true,
      });
    expect(assessRes.status).toBe(201);

    // Rookie can access training, but CANNOT access operational jobs
    const trainRes = await request(app)
      .get('/api/worker/training')
      .set('Authorization', `Bearer ${rookieToken}`);
    expect(trainRes.status).toBe(200);
    expect(trainRes.body.modules.length).toBeGreaterThan(0);

    const jobsRes = await request(app)
      .get('/api/worker/jobs')
      .set('Authorization', `Bearer ${rookieToken}`);
    expect(jobsRes.status).toBe(403);

    // Logout revokes session
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${rookieToken}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${rookieToken}`);
    expect(meAfterLogout.status).toBe(401);
  });
});
