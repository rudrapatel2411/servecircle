import { Router } from 'express';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  AccountStatus,
  ApplicationStatus,
  AppointmentStatus,
  BookingMode,
  BookingStatus,
  TrainingStatus,
  UserRole,
  WorkerRequestStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole, requireWorkerCapability } from '../middleware/auth.js';
import { computeWorkerAccess } from '../services/permissionService.js';
import { screenPendingWorkerApplications } from '../services/workerAutoSchedulerService.js';
import { createNotification } from '../services/notificationService.js';
import { maskCustomerArea } from '../services/geoService.js';
import { encryptWorkerIdQr } from '../lib/idCardCrypto.js';
import { uploadImageToCloudinary } from '../services/cloudinaryService.js';
import { recordWorkerHeartbeat, updateWorkerDutyStatus } from '../services/presenceService.js';
import { computeStageDeadline } from '../services/bookingTimeoutService.js';
import { getCommercialConfig } from '../services/configService.js';
import {
  buildPetSummaryForPendingRequest,
  enrichBookingsWithLivePetDocs,
} from '../services/petService.js';
import {
  getWorkerB2BAssignments,
  updateWorkerB2BAssignmentStatus,
} from '../services/b2bService.js';
import {
  acceptFastBookingRequest,
  ignoreFastBookingRequest,
  respondAdvanceBookingRequest,
} from '../services/bookingService.js';
import {
  completeBookingExecution,
  deleteBookingProof,
  startBookingExecution,
  startQuoteFirstBooking,
  submitExtraWorkQuotation,
  transitionWorkerArrivalStage,
  updateBookingWorkflowState,
  uploadBookingProof,
  verifyBookingOtp,
} from '../services/executionService.js';
import { isQuoteFirstBookingRecord } from '../services/quoteFirstConfig.js';
import { confirmCashDemoCollected } from '../services/paymentService.js';
import {
  computeWorkerEarningsSummary,
  listWorkerWithdrawals,
  requestWorkerWithdrawal,
  saveWorkerPayoutAccount,
} from '../services/workerPayoutService.js';
import {
  getWorkerTrainingCatalog,
  getWorkerTrainingState,
  recordRookieVideoOpen,
  requestRookieTraining,
} from '../services/trainingService.js';

export const workerRouter = Router();
const workerProfileIdCache = new TtlCache<string>(500);

async function getWorkerProfileIdFast(userId: string): Promise<string> {
  return workerProfileIdCache.getOrSet(userId, 5 * 60_000, async () => {
    const profile = await prisma.workerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) {
      throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
    }
    return profile.id;
  });
}

workerRouter.use(requireAuth, requireRole(UserRole.WORKER));

async function getWorkerProfileOrThrow(userId: string) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId },
    include: { user: true },
  });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  }
  return profile;
}

function nextActionForStatus(status: ApplicationStatus): string {
  switch (status) {
    case ApplicationStatus.SUBMITTED:
      return 'Waiting for Admin review of your application.';
    case ApplicationStatus.UNDER_REVIEW:
      return 'Admin is currently reviewing your profile and experience.';
    case ApplicationStatus.INFO_REQUESTED:
      return 'Admin requested additional information. Please respond below.';
    case ApplicationStatus.APPROVED_FOR_ASSESSMENT:
      return 'Approved for practical test. Admin will schedule your assessment slot shortly.';
    case ApplicationStatus.ASSESSMENT_SCHEDULED:
      return 'Attend your scheduled practical skill assessment at the assigned hub.';
    case ApplicationStatus.ASSESSMENT_COMPLETED:
      return 'Practical assessment completed. Awaiting final result and level assignment.';
    case ApplicationStatus.RETEST_REQUIRED:
      return 'Retest requested. Wait for your rescheduled assessment slot.';
    case ApplicationStatus.APPROVED:
      return 'Skill approved! Check your assigned worker level and training/operational access.';
    case ApplicationStatus.REJECTED:
      return 'Application was not approved. Review the Admin feedback.';
    default:
      return '';
  }
}

workerRouter.get(
  '/access',
  asyncHandler(async (req, res) => {
    const access = await computeWorkerAccess(req.auth!.userId);
    res.json({ access });
  })
);

async function formatWorkerIdCard(
  profile: {
    id: string;
    workerCode: string;
    city: string;
    experienceBand: string;
    ratingAvg: number;
    ratingCount: number;
    completedBookingsCount: number;
    isApprovedWorker: boolean;
    qrToken: string | null;
    qrActive: boolean;
    user: { fullName: string; avatarUrl: string | null };
  },
  approvedSkills: Array<{
    currentLevel: string;
    skill: { id: string; name: string; category: { name: string } };
  }>
) {
  const passedTest = profile.isApprovedWorker || approvedSkills.length > 0;
  const hasPhoto = Boolean(profile.user.avatarUrl);
  let qrToken = profile.qrToken;
  let qrActive = profile.qrActive;

  if (passedTest && (!qrToken || !qrActive)) {
    qrToken = qrToken || `SCQR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    qrActive = true;
    await prisma.workerProfile.update({
      where: { id: profile.id },
      data: { qrToken, qrActive: true },
    });
  }

  const encryptedQrPayload =
    passedTest && qrActive && qrToken
      ? encryptWorkerIdQr({
          wid: profile.id,
          code: profile.workerCode,
          qrt: qrToken,
        })
      : null;

  const hasSenior = approvedSkills.some((s) => s.currentLevel === 'SENIOR');
  const hasJunior = approvedSkills.some((s) => s.currentLevel === 'JUNIOR');
  const highestLevel = hasSenior ? 'SENIOR' : hasJunior ? 'JUNIOR' : profile.isApprovedWorker ? 'PRO' : 'ROOKIE';

  return {
    eligible: passedTest,
    requiresPhoto: passedTest && !hasPhoto,
    workerCode: profile.workerCode,
    highestLevel,
    fullName: profile.user.fullName,
    avatarUrl: profile.user.avatarUrl || null,
    city: profile.city,
    experienceBand: profile.experienceBand,
    ratingAvg: profile.ratingAvg,
    ratingCount: profile.ratingCount,
    completedBookingsCount: profile.completedBookingsCount,
    isApprovedWorker: profile.isApprovedWorker,
    qrActive,
    approvedSkills: approvedSkills.map((s) => ({
      id: s.skill.id,
      name: s.skill.name,
      categoryName: s.skill.category.name,
      currentLevel: s.currentLevel,
    })),
    encryptedQrPayload,
  };
}

async function buildWorkerIdCardPayload(userId: string) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          avatarUrl: true,
        },
      },
      approvedSkills: {
        include: {
          skill: { include: { category: true } },
        },
      },
    },
  });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'NOT_FOUND');
  }
  return formatWorkerIdCard(profile, profile.approvedSkills);
}

workerRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const [profile, access] = await Promise.all([
      getWorkerProfileOrThrow(req.auth!.userId),
      computeWorkerAccess(req.auth!.userId),
    ]);

    const [applications, appointments, results, approvedSkills, trainingProgress, notifications, rookieTraining] =
      await Promise.all([
        prisma.workerSkillApplication.findMany({
          where: { workerProfileId: profile.id },
          include: {
            skill: { include: { category: true } },
            appointments: {
              include: { centre: true, assessor: { select: { id: true, fullName: true } } },
              orderBy: { createdAt: 'desc' },
            },
            assessmentResults: {
              orderBy: { attemptNumber: 'desc' },
            },
          },
          orderBy: { submittedAt: 'desc' },
        }),
        prisma.assessmentAppointment.findMany({
          where: { workerProfileId: profile.id },
          include: {
            skill: { include: { category: true } },
            centre: true,
            assessor: { select: { id: true, fullName: true } },
            application: { select: { applicationCode: true, status: true } },
          },
          orderBy: { startTime: 'asc' },
        }),
        prisma.assessmentResult.findMany({
          where: { workerProfileId: profile.id },
          include: {
            skill: { include: { category: true } },
            assessor: { select: { id: true, fullName: true } },
            application: { select: { applicationCode: true } },
          },
          orderBy: { assessedAt: 'desc' },
        }),
        prisma.workerApprovedSkill.findMany({
          where: { workerProfileId: profile.id },
          include: {
            skill: { include: { category: true } },
          },
          orderBy: { approvedAt: 'desc' },
        }),
        prisma.workerTrainingProgress.findMany({
          where: { workerProfileId: profile.id },
          include: { skill: true },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.notification.findMany({
          where: { userId: req.auth!.userId },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
        getWorkerTrainingState(req.auth!.userId).catch(() => null),
      ]);

    const idCard = await formatWorkerIdCard(profile, approvedSkills);

    res.json({
      profile: {
        id: profile.id,
        workerCode: profile.workerCode,
        fullName: profile.user.fullName,
        email: profile.user.email,
        phone: profile.user.phone,
        avatarUrl: profile.user.avatarUrl || null,
        city: profile.city,
        address: profile.address,
        bio: profile.bio,
        experienceBand: profile.experienceBand,
        yearsOfExperience: profile.yearsOfExperience,
        profileCompleted: profile.profileCompleted,
        isApprovedWorker: profile.isApprovedWorker,
        dutyStatus: profile.dutyStatus,
        isReadyToGo: profile.isReadyToGo,
        latitude: profile.latitude,
        longitude: profile.longitude,
        presenceExpiresAt: profile.presenceExpiresAt,
        socketConnected: profile.socketConnected,
        isOccupied: profile.isOccupied,
        activeFastBookingId: profile.activeFastBookingId,
        ratingAvg: profile.ratingAvg,
        completedBookingsCount: profile.completedBookingsCount,
        notificationPrefs: profile.notificationPrefs,
        qrToken: idCard.qrActive ? profile.qrToken : null,
        qrActive: idCard.qrActive,
      },
      access,
      idCard,
      applications: applications.map((a) => ({
        ...a,
        nextAction: nextActionForStatus(a.status),
      })),
      appointments,
      results,
      approvedSkills,
      trainingProgress,
      notifications,
      rookieTraining,
    });
  })
);

workerRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const access = await computeWorkerAccess(req.auth!.userId);
    res.json({
      profile: {
        id: profile.id,
        workerCode: profile.workerCode,
        name: profile.user.fullName,
        fullName: profile.user.fullName,
        email: profile.user.email,
        phone: profile.user.phone,
        city: profile.city,
        address: profile.address,
        bio: profile.bio,
        avatarUrl: profile.user.avatarUrl || null,
        experienceBand: profile.experienceBand,
        yearsOfExperience: profile.yearsOfExperience,
        profileCompleted: profile.profileCompleted,
        isApprovedWorker: profile.isApprovedWorker,
        dutyStatus: profile.dutyStatus,
        workerStatus: access.workerStatus,
        workerAccess: access,
      },
    });
  })
);

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{10,15}$/).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().max(250).optional(),
  bio: z.string().trim().max(500).optional(),
  experienceBand: z.enum(['fresher', '1_2_years', '3_5_years', '5_plus']).optional(),
  yearsOfExperience: z.number().int().min(0).max(50).optional(),
});

workerRouter.put(
  '/profile',
  asyncHandler(async (req, res) => {
    const data = updateProfileSchema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);

    const updated = await prisma.$transaction(async (tx) => {
      if (data.fullName || data.phone || data.city || data.address !== undefined) {
        await tx.user.update({
          where: { id: req.auth!.userId },
          data: {
            ...(data.fullName ? { fullName: data.fullName } : {}),
            ...(data.phone ? { phone: data.phone.replace(/\s+/g, '') } : {}),
            ...(data.city ? { city: data.city } : {}),
            ...(data.address !== undefined ? { address: data.address } : {}),
          },
        });
      }

      const nextCity = data.city ?? profile.city;
      const nextAddress = data.address !== undefined ? data.address : profile.address;

      return tx.workerProfile.update({
        where: { id: profile.id },
        data: {
          city: nextCity,
          address: nextAddress,
          ...(data.bio !== undefined ? { bio: data.bio } : {}),
          ...(data.experienceBand ? { experienceBand: data.experienceBand } : {}),
          ...(data.yearsOfExperience !== undefined ? { yearsOfExperience: data.yearsOfExperience } : {}),
          profileCompleted: Boolean(nextCity),
        },
        include: { user: true },
      });
    });

    res.json({
      profile: {
        id: updated.id,
        workerCode: updated.workerCode,
        fullName: updated.user.fullName,
        email: updated.user.email,
        phone: updated.user.phone,
        city: updated.city,
        address: updated.address,
        bio: updated.bio,
        avatarUrl: updated.user.avatarUrl || null,
        experienceBand: updated.experienceBand,
        yearsOfExperience: updated.yearsOfExperience,
        profileCompleted: updated.profileCompleted,
      },
    });
  })
);

workerRouter.post(
  '/profile/photo',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      avatarUrl: z
        .string()
        .trim()
        .min(20)
        .max(2_200_000)
        .refine(
          (val) => /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\r\n\s]+$/.test(val),
          'Upload a valid JPG, PNG, or WebP photo (max ~1.5 MB)'
        ),
    });
    const parsed = schema.parse(req.body);
    const cleanedAvatar = parsed.avatarUrl.replace(/[\r\n\s]+/g, '');
    const uploaded = await uploadImageToCloudinary(
      cleanedAvatar,
      'avatars',
      `user_${req.auth!.userId}`
    );
    await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { avatarUrl: uploaded.url },
    });
    const idCard = await buildWorkerIdCardPayload(req.auth!.userId);
    res.json({
      ok: true,
      avatarUrl: uploaded.url,
      storedInCloudinary: uploaded.uploadedToCloudinary,
      idCard,
    });
  })
);

workerRouter.get(
  '/id-card',
  asyncHandler(async (req, res) => {
    const idCard = await buildWorkerIdCardPayload(req.auth!.userId);
    res.json({ idCard });
  })
);

const applySkillSchema = z.object({
  skillIds: z.array(z.string().uuid()).min(1, 'Select at least one skill'),
  experienceYears: z.number().int().min(0).max(50).default(0),
  experienceNotes: z.string().trim().max(500).optional(),
});

workerRouter.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const applications = await prisma.workerSkillApplication.findMany({
      where: { workerProfileId: profile.id },
      include: {
        skill: { include: { category: true } },
        appointments: {
          include: { centre: true, assessor: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        assessmentResults: { orderBy: { attemptNumber: 'desc' } },
      },
      orderBy: { submittedAt: 'desc' },
    });

    res.json({
      applications: applications.map((a) => ({
        ...a,
        nextAction: nextActionForStatus(a.status),
      })),
    });
  })
);

workerRouter.post(
  '/applications',
  asyncHandler(async (req, res) => {
    const data = applySkillSchema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const uniqueSkillIds = Array.from(new Set(data.skillIds));

    const skills = await prisma.serviceSkill.findMany({
      where: { id: { in: uniqueSkillIds }, isActive: true },
      include: { category: true },
    });

    if (skills.length !== uniqueSkillIds.length) {
      throw new AppError(400, 'One or more selected skills are invalid or inactive', 'INVALID_SKILLS');
    }

    const existing = await prisma.workerSkillApplication.findMany({
      where: {
        workerProfileId: profile.id,
        skillId: { in: uniqueSkillIds },
      },
      include: { skill: true },
    });

    if (existing.length > 0) {
      const names = existing.map((e) => e.skill.name).join(', ');
      throw new AppError(409, `You already have an application for: ${names}`, 'DUPLICATE_SKILL_APPLICATION');
    }

    const createdApps = await prisma.$transaction(async (tx) => {
      const apps = [];
      for (const skill of skills) {
        const appCode = `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const app = await tx.workerSkillApplication.create({
          data: {
            applicationCode: appCode,
            workerProfileId: profile.id,
            skillId: skill.id,
            experienceYears: data.experienceYears,
            experienceNotes: data.experienceNotes,
            status: ApplicationStatus.SUBMITTED,
          },
          include: { skill: { include: { category: true } } },
        });
        apps.push(app);
      }

      await createNotification(
        {
          userId: req.auth!.userId,
          type: 'APPLICATION_RECEIVED',
          title: 'New Skill Application Submitted',
          message: `Submitted application for ${skills.map((s) => s.name).join(', ')}.`,
          metadata: { applicationIds: apps.map((a) => a.id) },
        },
        tx
      );

      const workerCity = profile.city || '';
      const reviewers = await tx.user.findMany({
        where: {
          accountStatus: AccountStatus.ACTIVE,
          OR: [
            { role: UserRole.ADMIN },
            {
              role: UserRole.MANAGER,
              ...(workerCity
                ? {
                    OR: [
                      { city: null },
                      { city: '' },
                      { city: { equals: workerCity, mode: 'insensitive' } },
                    ],
                  }
                : {}),
            },
          ],
        },
        select: { id: true },
      });
      for (const reviewer of reviewers) {
        await createNotification(
          {
            userId: reviewer.id,
            type: 'NEW_WORKER_APPLICATION',
            title: 'New Worker Skill Application',
            message: `${req.auth!.fullName} applied for ${skills.map((s) => s.name).join(', ')}.`,
            metadata: { workerProfileId: profile.id, applicationIds: apps.map((a) => a.id) },
          },
          tx
        );
      }

      return apps;
    });

    res.status(201).json({
      applications: createdApps.map((a) => ({
        ...a,
        nextAction: nextActionForStatus(a.status),
      })),
    });

    const createdIds = createdApps.map((a) => a.id);
    setImmediate(() => {
      void screenPendingWorkerApplications({ applicationIds: createdIds }).catch(() => {});
    });
  })
);

const respondInfoSchema = z.object({
  response: z.string().trim().min(1, 'Please provide the requested information').max(1000),
});

workerRouter.post(
  '/applications/:id/respond-info',
  asyncHandler(async (req, res) => {
    const data = respondInfoSchema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);

    const app = await prisma.workerSkillApplication.findFirst({
      where: { id: String(req.params.id), workerProfileId: profile.id },
      include: { skill: true },
    });
    if (!app) {
      throw new AppError(404, 'Skill application not found', 'NOT_FOUND');
    }
    if (app.status !== ApplicationStatus.INFO_REQUESTED) {
      throw new AppError(400, 'Application is not awaiting additional information', 'INVALID_STATE');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextApp = await tx.workerSkillApplication.update({
        where: { id: app.id },
        data: {
          workerInfoResponse: data.response,
          status: ApplicationStatus.UNDER_REVIEW,
        },
        include: { skill: { include: { category: true } } },
      });

      const workerCity = profile.city || profile.user.city || '';
      const reviewers = await tx.user.findMany({
        where: {
          accountStatus: AccountStatus.ACTIVE,
          OR: [
            { role: UserRole.ADMIN },
            {
              role: UserRole.MANAGER,
              ...(workerCity
                ? {
                    OR: [
                      { city: null },
                      { city: '' },
                      { city: { equals: workerCity, mode: 'insensitive' } },
                    ],
                  }
                : {}),
            },
          ],
        },
        select: { id: true },
      });
      for (const reviewer of reviewers) {
        await createNotification(
          {
            userId: reviewer.id,
            type: 'INFO_RESPONSE_RECEIVED',
            title: 'Worker Submitted Requested Info',
            message: `${profile.user.fullName} responded to info request for ${app.skill.name} (${app.applicationCode}).`,
            metadata: { applicationId: app.id },
          },
          tx
        );
      }

      return nextApp;
    });

    res.json({ application: { ...updated, nextAction: nextActionForStatus(updated.status) } });
  })
);

workerRouter.get(
  '/appointments',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const appointments = await prisma.assessmentAppointment.findMany({
      where: { workerProfileId: profile.id },
      include: {
        skill: { include: { category: true } },
        centre: true,
        assessor: { select: { id: true, fullName: true } },
        application: { select: { id: true, applicationCode: true, status: true } },
      },
      orderBy: { startTime: 'asc' },
    });
    res.json({ appointments });
  })
);

workerRouter.post(
  '/appointments/:id/confirm',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const appt = await prisma.assessmentAppointment.findFirst({
      where: { id: String(req.params.id), workerProfileId: profile.id },
    });
    if (!appt) {
      throw new AppError(404, 'Appointment not found', 'NOT_FOUND');
    }
    if (appt.status !== AppointmentStatus.SCHEDULED && appt.status !== AppointmentStatus.RESCHEDULED) {
      throw new AppError(400, 'Only scheduled or rescheduled appointments can be confirmed', 'INVALID_STATE');
    }

    const updated = await prisma.assessmentAppointment.update({
      where: { id: appt.id },
      data: { status: AppointmentStatus.CONFIRMED },
      include: { centre: true, skill: true },
    });
    res.json({ appointment: updated });
  })
);

workerRouter.get(
  '/results',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const results = await prisma.assessmentResult.findMany({
      where: { workerProfileId: profile.id },
      include: {
        skill: { include: { category: true } },
        assessor: { select: { id: true, fullName: true } },
        application: { select: { applicationCode: true } },
      },
      orderBy: { assessedAt: 'desc' },
    });
    res.json({ results });
  })
);

workerRouter.get(
  '/approved-skills',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const approvedSkills = await prisma.workerApprovedSkill.findMany({
      where: { workerProfileId: profile.id },
      include: { skill: { include: { category: true } } },
      orderBy: { approvedAt: 'desc' },
    });
    res.json({ approvedSkills });
  })
);

workerRouter.get(
  '/training',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const modules = await prisma.workerTrainingProgress.findMany({
      where: { workerProfileId: profile.id },
      include: { skill: { include: { category: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ modules });
  })
);

workerRouter.post(
  '/training/:moduleCode/complete',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const moduleCode = String(req.params.moduleCode);

    const existing = await prisma.workerTrainingProgress.findUnique({
      where: { workerProfileId_moduleCode: { workerProfileId: profile.id, moduleCode } },
    });

    if (!existing) {
      throw new AppError(404, 'Assigned training module not found', 'NOT_FOUND');
    }

    const certificateCode = existing.certificateCode || `CERT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const updated = await prisma.workerTrainingProgress.update({
      where: { id: existing.id },
      data: {
        status: TrainingStatus.COMPLETED,
        completedAt: new Date(),
        certificateCode,
      },
    });

    res.json({ module: updated });
  })
);

workerRouter.get(
  '/training/catalog',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const categories = await getWorkerTrainingCatalog(req.auth!.userId);
    res.json({ categories });
  })
);

workerRouter.get(
  '/training/current',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const state = await getWorkerTrainingState(req.auth!.userId);
    res.json(state);
  })
);

workerRouter.post(
  '/training/request',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      skillId: z.string().uuid(),
      preferredCentreId: z.string().uuid().optional(),
      requestNotes: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await requestRookieTraining(req.auth!.userId, data);
    res.status(201).json({ enrollment });
  })
);

workerRouter.post(
  '/training/videos/:videoId/open',
  requireWorkerCapability('canAccessTraining'),
  asyncHandler(async (req, res) => {
    const result = await recordRookieVideoOpen(req.auth!.userId, String(req.params.videoId));
    res.json(result);
  })
);

workerRouter.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ notifications });
  })
);

workerRouter.patch(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    const notif = await prisma.notification.findFirst({
      where: { id: String(req.params.id), userId: req.auth!.userId },
    });
    if (!notif) {
      throw new AppError(404, 'Notification not found', 'NOT_FOUND');
    }
    const updated = await prisma.notification.update({
      where: { id: notif.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ notification: updated });
  })
);

workerRouter.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  })
);

// ── Operational endpoints gated by backend permissions ────────────────────
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 200 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP verification attempts. Please wait.', code: 'RATE_LIMITED' },
});

workerRouter.get(
  '/jobs',
  requireWorkerCapability('canAccessJobRequests'),
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const now = new Date();

    const [pendingRequests, assignedBookings, commercialCfg] = await Promise.all([
      prisma.workerBookingRequest.findMany({
        where: {
          workerProfileId: profile.id,
          status: WorkerRequestStatus.PENDING,
          expiresAt: { gt: now },
          booking: {
            status: { in: [BookingStatus.SEARCHING, BookingStatus.PENDING_WORKER_ACCEPTANCE] },
          },
        },
        include: {
          booking: {
            include: {
              service: true,
              category: true,
              requiredSkill: true,
            },
          },
        },
        orderBy: { notifiedAt: 'desc' },
      }),
      prisma.booking.findMany({
        where: { assignedWorkerId: profile.id },
        include: {
          service: true,
          category: true,
          requiredSkill: true,
          customer: { select: { id: true, fullName: true, phone: true } },
          proofs: { orderBy: { createdAt: 'asc' } },
          quotations: { orderBy: { version: 'desc' } },
          payments: { orderBy: { createdAt: 'desc' } },
          earningLedger: true,
          review: true,
          statusHistory: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      getCommercialConfig(),
    ]);

    const sanitizedPending = pendingRequests
      .filter((r) => !(profile.isOccupied && r.bookingMode === 'FAST'))
      .map((r) => ({
      requestId: r.id,
      bookingId: r.bookingId,
      bookingCode: r.booking.bookingCode,
      bookingMode: r.bookingMode,
      serviceName: r.booking.service.name,
      categoryName: r.booking.category.name,
      requiredSkillName: r.booking.requiredSkill.name,
      workDescription: r.booking.problemDescription,
      petSummary: buildPetSummaryForPendingRequest(
        r.booking.category.slug,
        r.booking.serviceRequirements
      ),
      approxLocation: maskCustomerArea(r.booking.city, r.booking.address, r.booking.landmark),
      city: r.booking.city,
      distanceKm: r.distanceKm,
      estimatedEarning: r.estimatedEarning,
      scheduledStartAt: r.booking.scheduledStartAt,
      scheduledEndAt: r.booking.scheduledEndAt,
      expiresAt: r.expiresAt,
      status: r.status,
    }));

    const enrichedAssigned = await enrichBookingsWithLivePetDocs(assignedBookings);
    const sanitizedAssigned = enrichedAssigned.map((b) => {
      const wf = (b.workflowState as Record<string, unknown> | null) || {};
      const isQF = isQuoteFirstBookingRecord(b);
      const unlockContact = Boolean(b.customerContactUnlocked || isQF);
      return {
        ...b,
        isQuoteFirst: isQF,
        stageDeadline: computeStageDeadline(b, commercialCfg),
        isEmergency:
          b.subStatus === 'emergency_admin_dispatch' ||
          b.subStatus === 'emergency_dispatched' ||
          Boolean(wf.isEmergency),
        emergencyScenario: typeof wf.emergencyScenario === 'string' ? wf.emergencyScenario : null,
        address: unlockContact ? b.address : maskCustomerArea(b.city, b.address, b.landmark),
        addressComponents: unlockContact ? b.addressComponents : null,
        customer: {
          id: b.customer.id,
          fullName:
            (unlockContact &&
              typeof (b.addressComponents as any)?.contactName === 'string' &&
              (b.addressComponents as any).contactName.trim()) ||
            b.customer.fullName,
          phone: unlockContact
            ? ((typeof (b.addressComponents as any)?.contactPhone === 'string' &&
                (b.addressComponents as any).contactPhone.trim()) ||
              b.customer.phone)
            : null,
        },
      };
    });

    res.json({
      pendingRequests: sanitizedPending,
      jobs: sanitizedAssigned,
      access: req.workerAccess,
      presence: {
        dutyStatus: profile.dutyStatus,
        isReadyToGo: profile.isReadyToGo,
        latitude: profile.latitude,
        longitude: profile.longitude,
        locationAccuracyM: profile.locationAccuracyM,
        locationUpdatedAt: profile.locationUpdatedAt,
        locationPermissionState: profile.locationPermissionState,
        presenceExpiresAt: profile.presenceExpiresAt,
        socketConnected: profile.socketConnected,
        isOccupied: profile.isOccupied,
        activeFastBookingId: profile.activeFastBookingId,
      },
    });
  })
);

workerRouter.post(
  '/requests/:bookingId/accept',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const booking = await acceptFastBookingRequest(req.auth!.userId, String(req.params.bookingId));
    res.json({ booking, message: 'Job accepted atomically!' });
  })
);

workerRouter.post(
  '/requests/:bookingId/ignore',
  requireWorkerCapability('canAccessJobRequests'),
  asyncHandler(async (req, res) => {
    const result = await ignoreFastBookingRequest(req.auth!.userId, String(req.params.bookingId));
    res.json(result);
  })
);

workerRouter.post(
  '/requests/:bookingId/advance-respond',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      decision: z.enum(['ACCEPT', 'REJECT']),
      reason: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const booking = await respondAdvanceBookingRequest({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.bookingId),
      decision: data.decision,
      reason: data.reason,
    });
    res.json({ booking });
  })
);

const stageLocationSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().min(0).max(1000000).optional(),
});

workerRouter.post(
  '/bookings/:id/en-route',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const loc = stageLocationSchema.parse(req.body || {});
    const [booking, commercialCfg] = await Promise.all([
      transitionWorkerArrivalStage({
        workerUserId: req.auth!.userId,
        bookingId: String(req.params.id),
        stage: 'EN_ROUTE',
        ...loc,
      }),
      getCommercialConfig(),
    ]);
    res.json({
      booking: {
        ...booking,
        stageDeadline: computeStageDeadline(booking, commercialCfg),
      },
    });
  })
);

workerRouter.post(
  '/bookings/:id/arrived',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const loc = stageLocationSchema.parse(req.body || {});
    const [booking, commercialCfg] = await Promise.all([
      transitionWorkerArrivalStage({
        workerUserId: req.auth!.userId,
        bookingId: String(req.params.id),
        stage: 'ARRIVED',
        ...loc,
      }),
      getCommercialConfig(),
    ]);
    const customer = await prisma.user.findUnique({
      where: { id: booking.customerId },
      select: { id: true, fullName: true, phone: true },
    });
    res.json({
      booking: {
        ...booking,
        stageDeadline: computeStageDeadline(booking, commercialCfg),
        ...(customer
          ? {
              customer: {
                id: customer.id,
                fullName:
                  (typeof (booking.addressComponents as any)?.contactName === 'string' &&
                    (booking.addressComponents as any).contactName.trim()) ||
                  customer.fullName,
                phone:
                  (typeof (booking.addressComponents as any)?.contactPhone === 'string' &&
                    (booking.addressComponents as any).contactPhone.trim()) ||
                  customer.phone,
              },
            }
          : {}),
      },
    });
  })
);

workerRouter.post(
  '/bookings/:id/verify-otp',
  requireWorkerCapability('canAccessIndependentJobs'),
  otpLimiter,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      otp: z.string().trim().min(4).max(8),
      autoStart: z.boolean().optional(),
    });
    const { otp, autoStart } = schema.parse(req.body);
    const [booking, commercialCfg] = await Promise.all([
      verifyBookingOtp({
        workerUserId: req.auth!.userId,
        bookingId: String(req.params.id),
        otp,
        autoStart,
      }),
      getCommercialConfig(),
    ]);
    res.json({
      booking: {
        ...booking,
        stageDeadline: computeStageDeadline(booking, commercialCfg),
      },
    });
  })
);

workerRouter.post(
  '/bookings/:id/start',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({ workflowState: z.record(z.string(), z.unknown()).optional() });
    const data = schema.parse(req.body || {});
    const [booking, commercialCfg] = await Promise.all([
      startBookingExecution({
        workerUserId: req.auth!.userId,
        bookingId: String(req.params.id),
        workflowState: data.workflowState,
      }),
      getCommercialConfig(),
    ]);
    res.json({
      booking: {
        ...booking,
        stageDeadline: computeStageDeadline(booking, commercialCfg),
      },
    });
  })
);

workerRouter.post(
  '/bookings/:id/proofs',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      stage: z.enum(['BEFORE_SERVICE', 'AFTER_SERVICE', 'INSPECTION', 'EXTRA_WORK']),
      imageUrl: z.string().trim().min(5).max(2_200_000),
      caption: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const proof = await uploadBookingProof({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      ...data,
    });
    res.status(201).json({ proof });
  })
);

workerRouter.delete(
  '/bookings/:id/proofs/:proofId',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const result = await deleteBookingProof({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      proofId: String(req.params.proofId),
    });
    res.json(result);
  })
);

workerRouter.patch(
  '/bookings/:id/workflow',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({ workflowState: z.record(z.string(), z.unknown()) });
    const data = schema.parse(req.body);
    const booking = await updateBookingWorkflowState({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      workflowState: data.workflowState,
    });
    res.json({ booking });
  })
);

workerRouter.post(
  '/bookings/:id/quotations',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      reason: z.string().trim().min(3).max(500),
      notes: z.string().trim().max(1000).optional(),
      quoteType: z.enum(['INITIAL', 'REVISION', 'EXTRA_WORK']).optional(),
      suggestedAdvancePct: z.number().int().min(10).max(80).optional(),
      items: z
        .array(
          z.object({
            label: z.string().trim().min(2).max(150),
            category: z.enum(['PART', 'LABOUR', 'OTHER']).default('PART'),
            amount: z.number().int().min(1).max(500000),
          })
        )
        .min(1),
      evidenceUrls: z.array(z.string().max(2_200_000)).max(8).optional(),
    });
    const data = schema.parse(req.body);
    const quotation = await submitExtraWorkQuotation({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      ...data,
    });
    res.status(201).json({ quotation });
  })
);

workerRouter.post(
  '/bookings/:id/quote-start',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      notes: z.string().trim().max(500).optional(),
      workflowState: z.record(z.string(), z.unknown()).optional(),
    });
    const data = schema.parse(req.body || {});
    const booking = await startQuoteFirstBooking({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      ...data,
    });
    res.json({ booking });
  })
);

workerRouter.post(
  '/bookings/:id/complete',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      completionNotes: z.string().trim().max(1000).optional(),
      workflowState: z.record(z.string(), z.unknown()).optional(),
    });
    const data = schema.parse(req.body || {});
    const booking = await completeBookingExecution({
      workerUserId: req.auth!.userId,
      bookingId: String(req.params.id),
      ...data,
    });
    res.json({ booking });
  })
);

workerRouter.post(
  '/bookings/:id/collect-cash',
  requireWorkerCapability('canAccessIndependentJobs'),
  asyncHandler(async (req, res) => {
    const booking = await confirmCashDemoCollected(req.auth!.userId, String(req.params.id));
    res.json({ booking, isDemo: true });
  })
);

workerRouter.get(
  '/schedule',
  requireWorkerCapability('canAccessSchedule'),
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const [availabilities, leaves, advanceBookings, pendingAdvanceRequests] = await Promise.all([
      prisma.workerAvailabilitySlot.findMany({
        where: { workerProfileId: profile.id },
        orderBy: { dayOfWeek: 'asc' },
      }),
      prisma.workerLeave.findMany({
        where: { workerProfileId: profile.id },
        orderBy: { startDate: 'asc' },
      }),
      prisma.booking.findMany({
        where: { assignedWorkerId: profile.id, bookingMode: BookingMode.ADVANCE },
        include: {
          service: true,
          customer: { select: { fullName: true, phone: true } },
        },
        orderBy: { scheduledStartAt: 'asc' },
      }),
      prisma.workerBookingRequest.findMany({
        where: {
          workerProfileId: profile.id,
          bookingMode: BookingMode.ADVANCE,
          status: WorkerRequestStatus.PENDING,
          expiresAt: { gt: new Date() },
        },
        include: {
          booking: { include: { service: true, category: true } },
        },
        orderBy: { notifiedAt: 'desc' },
      }),
    ]);

    res.json({
      availabilities,
      leaves,
      advanceBookings: advanceBookings.map((b) => ({
        ...b,
        address: b.customerContactUnlocked ? b.address : maskCustomerArea(b.city, b.address, b.landmark),
        addressComponents: b.customerContactUnlocked ? b.addressComponents : null,
        customer: {
          fullName:
            (b.customerContactUnlocked &&
              typeof (b.addressComponents as any)?.contactName === 'string' &&
              (b.addressComponents as any).contactName.trim()) ||
            b.customer.fullName,
          phone: b.customerContactUnlocked
            ? ((typeof (b.addressComponents as any)?.contactPhone === 'string' &&
                (b.addressComponents as any).contactPhone.trim()) ||
              b.customer.phone)
            : null,
        },
      })),
      pendingAdvanceRequests,
      access: req.workerAccess,
    });
  })
);

workerRouter.put(
  '/availability',
  requireWorkerCapability('canAccessSchedule'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      slots: z.array(
        z.object({
          dayOfWeek: z.number().int().min(0).max(6),
          startTime: z.string().regex(/^\d{2}:\d{2}$/),
          endTime: z.string().regex(/^\d{2}:\d{2}$/),
          isActive: z.boolean().default(true),
        })
      ),
    });
    const { slots } = schema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);

    const saved = await prisma.$transaction(async (tx) => {
      await tx.workerAvailabilitySlot.deleteMany({ where: { workerProfileId: profile.id } });
      if (slots.length > 0) {
        await tx.workerAvailabilitySlot.createMany({
          data: slots.map((s) => ({
            workerProfileId: profile.id,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            isActive: s.isActive,
          })),
        });
      }
      return tx.workerAvailabilitySlot.findMany({
        where: { workerProfileId: profile.id },
        orderBy: { dayOfWeek: 'asc' },
      });
    });

    res.json({ availabilities: saved });
  })
);

workerRouter.post(
  '/leave',
  requireWorkerCapability('canAccessSchedule'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      startDate: z.string().min(8),
      endDate: z.string().min(8),
      reason: z.string().trim().min(2).max(300),
    });
    const data = schema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const leave = await prisma.workerLeave.create({
      data: {
        workerProfileId: profile.id,
        startDate: new Date(data.startDate),
        endDate: new Date(new Date(data.endDate).setHours(23, 59, 59, 999)),
        reason: data.reason,
      },
    });
    res.status(201).json({ leave });
  })
);

workerRouter.delete(
  '/leave/:id',
  requireWorkerCapability('canAccessSchedule'),
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    await prisma.workerLeave.deleteMany({
      where: { id: String(req.params.id), workerProfileId: profile.id },
    });
    res.json({ ok: true });
  })
);

workerRouter.get(
  '/earnings',
  requireWorkerCapability('canAccessEarnings'),
  asyncHandler(async (req, res) => {
    const profileId = await getWorkerProfileIdFast(req.auth!.userId);
    const summary = await computeWorkerEarningsSummary(profileId);
    res.json({
      ...summary,
      access: req.workerAccess,
    });
  })
);

workerRouter.put(
  '/payout-account',
  requireWorkerCapability('canAccessEarnings'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      payoutType: z.enum(['UPI', 'BANK_ACCOUNT']),
      upiId: z.string().trim().max(100).optional(),
      accountNumber: z.string().trim().max(40).optional(),
      ifscCode: z.string().trim().max(20).optional(),
      accountHolderName: z.string().trim().max(100).optional(),
    });
    const data = schema.parse(req.body);
    const saved = await saveWorkerPayoutAccount(req.auth!.userId, data);
    res.json({ payoutAccount: saved, isDemo: true });
  })
);

workerRouter.get(
  '/withdrawals',
  requireWorkerCapability('canAccessEarnings'),
  asyncHandler(async (req, res) => {
    const withdrawals = await listWorkerWithdrawals(req.auth!.userId);
    res.json({ withdrawals, isDemo: true });
  })
);

workerRouter.post(
  '/withdrawals',
  requireWorkerCapability('canAccessEarnings'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      amount: z.number().finite().positive().max(500000),
      notes: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const result = await requestWorkerWithdrawal(req.auth!.userId, data);
    res.status(201).json(result);
  })
);

workerRouter.patch(
  '/duty-status',
  requireWorkerCapability('canAccessJobRequests'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      dutyStatus: z.enum(['online', 'offline', 'paused']),
      isReadyToGo: z.boolean().optional(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      accuracyMeters: z.number().min(0).max(1000000).optional(),
      locationPermissionState: z.enum(['granted', 'denied', 'unavailable', 'prompt', 'unknown']).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await updateWorkerDutyStatus({
      userId: req.auth!.userId,
      ...data,
    });
    res.json({
      dutyStatus: updated.dutyStatus,
      isReadyToGo: updated.isReadyToGo,
      latitude: updated.latitude,
      longitude: updated.longitude,
      locationAccuracyM: updated.locationAccuracyM,
      locationUpdatedAt: updated.locationUpdatedAt,
      locationPermissionState: updated.locationPermissionState,
      presenceExpiresAt: updated.presenceExpiresAt,
      isOccupied: updated.isOccupied,
    });
  })
);

workerRouter.post(
  '/presence/heartbeat',
  requireWorkerCapability('canAccessJobRequests'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      accuracyMeters: z.number().min(0).max(1000000).optional(),
      isReadyToGo: z.boolean().optional(),
      locationPermissionState: z.enum(['granted', 'denied', 'unavailable', 'prompt', 'unknown']).optional(),
    });
    const data = schema.parse(req.body || {});
    const updated = await recordWorkerHeartbeat({
      userId: req.auth!.userId,
      ...data,
    });
    res.json({
      dutyStatus: updated.dutyStatus,
      isReadyToGo: updated.isReadyToGo,
      latitude: updated.latitude,
      longitude: updated.longitude,
      locationAccuracyM: updated.locationAccuracyM,
      locationUpdatedAt: updated.locationUpdatedAt,
      locationPermissionState: updated.locationPermissionState,
      lastHeartbeatAt: updated.lastHeartbeatAt,
      presenceExpiresAt: updated.presenceExpiresAt,
      socketConnected: updated.socketConnected,
    });
  })
);

workerRouter.patch(
  '/notification-prefs',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      soundEnabled: z.boolean(),
      vibrationEnabled: z.boolean(),
      pushEnabled: z.boolean(),
      quietReminders: z.boolean().default(false),
    });
    const prefs = schema.parse(req.body);
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    await prisma.$transaction([
      prisma.workerProfile.update({
        where: { id: profile.id },
        data: { notificationPrefs: prefs },
      }),
      prisma.user.update({
        where: { id: req.auth!.userId },
        data: { notificationPrefs: prefs },
      }),
    ]);
    res.json({ notificationPrefs: prefs });
  })
);

workerRouter.get(
  '/b2b-jobs',
  asyncHandler(async (req, res) => {
    const assignments = await getWorkerB2BAssignments(req.auth!.userId);
    res.json({ assignments });
  })
);

workerRouter.patch(
  '/b2b-jobs/:assignmentId/status',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['ACCEPTED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'DECLINED']),
      completionNote: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const assignment = await updateWorkerB2BAssignmentStatus(
      req.auth!.userId,
      String(req.params.assignmentId),
      data
    );
    res.json({ assignment });
  })
);

// ── Dedicated Emergency Jobs Endpoint for Worker Emergency Page ────────────
workerRouter.get(
  '/emergency-jobs',
  asyncHandler(async (req, res) => {
    const profile = await getWorkerProfileOrThrow(req.auth!.userId);
    const bookings = await prisma.booking.findMany({
      where: {
        assignedWorkerId: profile.id,
        subStatus: { in: ['emergency_admin_dispatch', 'emergency_dispatched'] },
      },
      include: {
        service: true,
        category: true,
        requiredSkill: true,
        customer: { select: { id: true, fullName: true, phone: true } },
        proofs: { orderBy: { createdAt: 'asc' } },
        quotations: { orderBy: { version: 'desc' } },
        payments: { orderBy: { createdAt: 'desc' } },
        earningLedger: true,
        review: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const emergencyJobs = bookings.map((b) => {
      const wf = (b.workflowState as Record<string, unknown> | null) || {};
      return {
        ...b,
        isEmergency: true,
        emergencyScenario: typeof wf.emergencyScenario === 'string' ? wf.emergencyScenario : null,
      };
    });

    res.json({ jobs: emergencyJobs });
  })
);
