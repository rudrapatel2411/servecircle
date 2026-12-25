import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AccountStatus, ApplicationStatus, UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { env } from '../config/env.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { invalidateSessionCache, requireAuth } from '../middleware/auth.js';
import { computeWorkerAccess } from '../services/permissionService.js';
import { createNotification } from '../services/notificationService.js';
import { decryptWorkerIdQr } from '../lib/idCardCrypto.js';
import { screenPendingWorkerApplications } from '../services/workerAutoSchedulerService.js';

export const authRouter = Router();
const authMeCache = new TtlCache<unknown>(500);
const AUTH_ME_TTL_MS = 20_000;

export function invalidateAuthMeCache(userId?: string) {
  if (userId) authMeCache.del(userId);
  else authMeCache.clear();
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 1000 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.', code: 'RATE_LIMITED' },
});

const experienceBandYears: Record<string, number> = {
  fresher: 0,
  '1_2_years': 2,
  '3_5_years': 4,
  '5_plus': 6,
};

const workerRegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{10,15}$/, 'Valid 10-15 digit mobile number is required'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  city: z.string().trim().min(2, 'City is required').max(80),
  address: z.string().trim().max(250).optional(),
  bio: z.string().trim().max(500).optional(),
  experienceBand: z.enum(['fresher', '1_2_years', '3_5_years', '5_plus']).default('fresher'),
  experienceYears: z.number().int().min(0).max(50).optional(),
  skillIds: z.array(z.string().uuid()).min(1, 'Select at least one skill to apply for'),
  experienceNotes: z.string().trim().max(500).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const standardRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/),
  password: z.string().min(8).max(100),
  city: z.string().trim().max(80).optional(),
  role: z.enum(['CUSTOMER', 'B2B']).default('CUSTOMER'),
});

async function issueSession(user: { id: string; role: UserRole; email: string; fullName: string }, reqIp?: string, userAgent?: string) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.userSession.create({
    data: {
      userId: user.id,
      jti,
      expiresAt,
      ipAddress: reqIp,
      userAgent,
    },
  });

  const token = jwt.sign(
    { sub: user.id, role: user.role, jti },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );

  return { token, expiresAt };
}

function generateWorkerCode() {
  const rand = crypto.randomInt(10000, 99999);
  return `SC-W-${rand}`;
}

function generateApplicationCode() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `APP-${year}-${suffix}`;
}

authRouter.post(
  '/register/worker',
  authLimiter,
  asyncHandler(async (req, res) => {
    const data = workerRegisterSchema.parse(req.body);
    const normalizedPhone = data.phone.replace(/\s+/g, '');

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email: data.email }, { phone: normalizedPhone }],
      },
    });

    if (existingUser) {
      if (existingUser.email === data.email) {
        throw new AppError(409, 'An account with this email already exists', 'DUPLICATE_EMAIL');
      }
      throw new AppError(409, 'An account with this mobile number already exists', 'DUPLICATE_PHONE');
    }

    const uniqueSkillIds = Array.from(new Set(data.skillIds));
    const skills = await prisma.serviceSkill.findMany({
      where: { id: { in: uniqueSkillIds }, isActive: true },
      include: { category: true },
    });

    if (skills.length !== uniqueSkillIds.length) {
      throw new AppError(400, 'One or more selected skills are invalid or inactive', 'INVALID_SKILLS');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const yearsOfExperience = data.experienceYears ?? experienceBandYears[data.experienceBand] ?? 0;

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: data.fullName,
          email: data.email,
          phone: normalizedPhone,
          passwordHash,
          role: UserRole.WORKER,
          accountStatus: AccountStatus.ACTIVE,
          city: data.city,
          address: data.address,
        },
      });

      const workerCode = generateWorkerCode();
      const profile = await tx.workerProfile.create({
        data: {
          userId: user.id,
          workerCode,
          city: data.city,
          address: data.address,
          bio: data.bio,
          experienceBand: data.experienceBand,
          yearsOfExperience,
          profileCompleted: Boolean(data.city && data.fullName && normalizedPhone),
          isApprovedWorker: false,
          qrToken: `SCQR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
          qrActive: false,
        },
      });

      const applications = [];
      for (const skill of skills) {
        const app = await tx.workerSkillApplication.create({
          data: {
            applicationCode: generateApplicationCode(),
            workerProfileId: profile.id,
            skillId: skill.id,
            experienceYears: yearsOfExperience,
            experienceNotes: data.experienceNotes,
            status: ApplicationStatus.SUBMITTED,
          },
          include: { skill: { include: { category: true } } },
        });
        applications.push(app);
      }

      await createNotification(
        {
          userId: user.id,
          type: 'APPLICATION_RECEIVED',
          title: 'Skill Application Received',
          message: `Your application for ${skills.map((s) => s.name).join(', ')} has been received and is pending Manager review.`,
          metadata: { applicationIds: applications.map((a) => a.id) },
        },
        tx
      );

      const managersAndAdmins = await tx.user.findMany({
        where: {
          accountStatus: AccountStatus.ACTIVE,
          OR: [
            { role: UserRole.ADMIN },
            {
              role: UserRole.MANAGER,
              OR: [
                { city: null },
                { city: '' },
                { city: { equals: data.city, mode: 'insensitive' } },
              ],
            },
          ],
        },
        select: { id: true },
      });

      for (const reviewer of managersAndAdmins) {
        await createNotification(
          {
            userId: reviewer.id,
            type: 'NEW_WORKER_APPLICATION',
            title: 'New Worker Skill Application',
            message: `${user.fullName} (${data.city}) applied for ${skills.length} skill(s): ${skills.map((s) => s.name).join(', ')}.`,
            metadata: { workerProfileId: profile.id, applicationIds: applications.map((a) => a.id) },
          },
          tx
        );
      }

      return { user, profile, applications };
    });

    const session = await issueSession(
      created.user,
      req.ip,
      req.headers['user-agent']
    );
    const workerAccess = await computeWorkerAccess(created.user.id);

    res.status(201).json({
      token: session.token,
      user: {
        id: created.user.id,
        name: created.user.fullName,
        fullName: created.user.fullName,
        email: created.user.email,
        phone: created.user.phone,
        role: created.user.role.toLowerCase(),
        city: created.user.city,
        isApprovedWorker: false,
        workerStatus: workerAccess.workerStatus,
        workerAccess,
      },
      workerProfile: created.profile,
      applications: created.applications,
    });

    // Non-blocking AI screening runs right after response so registration stays instant
    const createdIds = created.applications.map((a) => a.id);
    setImmediate(() => {
      void screenPendingWorkerApplications({ applicationIds: createdIds }).catch(() => {});
    });
  })
);

authRouter.post(
  '/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const data = standardRegisterSchema.parse(req.body);
    const normalizedPhone = data.phone.replace(/\s+/g, '');

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: data.email }, { phone: normalizedPhone }] },
    });
    if (existing) {
      throw new AppError(409, 'Email or phone already registered', 'DUPLICATE_USER');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        fullName: data.fullName,
        email: data.email,
        phone: normalizedPhone,
        passwordHash,
        role: data.role as UserRole,
        city: data.city,
      },
    });

    const session = await issueSession(user, req.ip, req.headers['user-agent']);
    res.status(201).json({
      token: session.token,
      user: {
        id: user.id,
        name: user.fullName,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role.toLowerCase(),
        city: user.city,
      },
    });
  })
);

authRouter.post(
  '/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const data = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: data.email },
      include: { workerProfile: true },
    });

    if (!user) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.accountStatus === AccountStatus.SUSPENDED || user.accountStatus === AccountStatus.DEACTIVATED) {
      throw new AppError(403, 'Account is suspended or deactivated', 'ACCOUNT_DISABLED');
    }

    const validPassword = await bcrypt.compare(data.password, user.passwordHash);
    if (!validPassword) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const [session, workerAccess] = await Promise.all([
      issueSession(user, req.ip, req.headers['user-agent']),
      user.role === UserRole.WORKER ? computeWorkerAccess(user.id) : Promise.resolve(null),
    ]);

    res.json({
      token: session.token,
      user: {
        id: user.id,
        name: user.fullName,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role.toLowerCase(),
        city: user.city,
        address: user.address,
        avatarUrl: user.avatarUrl || null,
        isApprovedWorker: user.workerProfile?.isApprovedWorker ?? false,
        workerStatus: workerAccess?.workerStatus ?? null,
        dutyStatus: user.workerProfile?.dutyStatus ?? 'offline',
        isReadyToGo: user.workerProfile?.isReadyToGo ?? false,
        isOccupied: user.workerProfile?.isOccupied ?? false,
        notificationPrefs: user.workerProfile?.notificationPrefs ?? null,
        workerAccess,
      },
    });
  })
);

authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await prisma.userSession.updateMany({
      where: { jti: req.auth!.jti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    invalidateSessionCache(req.auth!.jti);
    invalidateAuthMeCache(req.auth!.userId);
    res.json({ ok: true, message: 'Signed out successfully' });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const payload = await authMeCache.getOrSet(req.auth!.userId, AUTH_ME_TTL_MS, async () => {
      const user = await prisma.user.findUnique({
        where: { id: req.auth!.userId },
        include: { workerProfile: true },
      });
      if (!user) {
        throw new AppError(404, 'User not found', 'NOT_FOUND');
      }

      const workerAccess = user.role === UserRole.WORKER ? await computeWorkerAccess(user.id) : null;

      return {
        user: {
          id: user.id,
          name: user.fullName,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          role: user.role.toLowerCase(),
          city: user.city,
          address: user.address,
          avatarUrl: user.avatarUrl || null,
          accountStatus: user.accountStatus,
          isApprovedWorker: user.workerProfile?.isApprovedWorker ?? false,
          workerStatus: workerAccess?.workerStatus ?? null,
          dutyStatus: user.workerProfile?.dutyStatus ?? 'offline',
          isReadyToGo: user.workerProfile?.isReadyToGo ?? false,
          isOccupied: user.workerProfile?.isOccupied ?? false,
          notificationPrefs: user.workerProfile?.notificationPrefs ?? null,
          workerAccess,
        },
      };
    });

    res.json(payload);
  })
);

authRouter.post(
  '/verify-worker-qr',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      qrPayload: z.string().trim().min(10).max(2000),
    });
    const { qrPayload } = schema.parse(req.body);
    const decoded = decryptWorkerIdQr(qrPayload);

    const profile = await prisma.workerProfile.findFirst({
      where: {
        id: decoded.wid,
        qrToken: decoded.qrt,
        qrActive: true,
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
            accountStatus: true,
          },
        },
        approvedSkills: {
          include: {
            skill: { include: { category: true } },
          },
        },
      },
    });

    if (!profile || profile.user.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError(404, 'Worker ID card is inactive or revoked.', 'WORKER_ID_INACTIVE');
    }

    if (!profile.isApprovedWorker && profile.approvedSkills.length === 0) {
      throw new AppError(403, 'Worker has not passed skill verification yet.', 'WORKER_NOT_VERIFIED');
    }

    res.json({
      verified: true,
      expiresInSeconds: 15,
      verifiedAt: new Date().toISOString(),
      worker: {
        id: profile.id,
        workerCode: profile.workerCode,
        fullName: profile.user.fullName,
        avatarUrl: profile.user.avatarUrl || null,
        city: profile.city,
        experienceBand: profile.experienceBand,
        ratingAvg: profile.ratingAvg,
        ratingCount: profile.ratingCount,
        completedBookingsCount: profile.completedBookingsCount,
        isApprovedWorker: profile.isApprovedWorker,
        approvedSkills: profile.approvedSkills.map((s) => ({
          id: s.skill.id,
          name: s.skill.name,
          categoryName: s.skill.category.name,
        })),
      },
    });
  })
);
