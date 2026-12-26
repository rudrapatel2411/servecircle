import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  ApplicationStatus,
  AppointmentStatus,
  ApprovalDecision,
  AssessmentOutcome,
  AttendanceStatus,
  BookingMode,
  BookingStatus,
  CouponDiscountType,
  CouponTargetScope,
  SubscriptionTier,
  DailyAttendanceStatus,
  NotificationPriority,
  Prisma,
  SkillApprovalStatus,
  TrainingEnrollmentStatus,
  TrainingStatus,
  TrainingTestResult,
  UserRole,
  WorkerLevel,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { assertValidApplicationTransition, assertValidAppointmentTransition } from '../services/workflowRules.js';
import { encryptWorkerIdQr } from '../lib/idCardCrypto.js';
import { createNotification } from '../services/notificationService.js';
import { recordAdminAudit } from '../services/auditService.js';
import { invalidateWorkerAccessCache } from '../services/permissionService.js';
import {
  createAdminCoupon,
  deleteAdminCoupon,
  listAdminCoupons,
  updateAdminCoupon,
} from '../services/couponService.js';
import {
  assignWorkersToWorkOrder,
  getAdminB2BOverview,
  markAdminB2BInvoicePaid,
  replyAdminB2BSupportTicket,
  reviewB2BContract,
  updateAdminB2BWorkOrderStatus,
} from '../services/b2bService.js';
import {
  adminDispatchEmergencyWorker,
  getActivityLedger,
  getBookingDispatchBundle,
  withEmergencyMeta,
} from '../services/bookingService.js';
import {
  approveTrainingEnrollment,
  createTrainingVideo,
  deleteTrainingVideo,
  directScheduleRookie,
  getAdminTrainingOverview,
  gradeTrainingTest,
  markRookieDroppedOut,
  markTrainingAttendance,
  promoteEnrollmentToJunior,
  rejectTrainingEnrollment,
  updateEnrollmentSchedule,
  updateSkillTrainingConfig,
} from '../services/trainingService.js';
import {
  listAdminWithdrawals,
  listManagerCancellations,
  processCancellationRefund,
  updateWithdrawalStatusAdmin,
} from '../services/workerPayoutService.js';
import { computePlatformRevenueAnalytics } from '../services/analyticsService.js';
import {
  autoScheduleDailyInterviews,
  screenPendingWorkerApplications,
} from '../services/workerAutoSchedulerService.js';

export const managerRouter = Router();

managerRouter.use(requireAuth, requireRole(UserRole.MANAGER));

// Invalidate short-lived manager read caches on any successful mutation.
managerRouter.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        invalidateManagerCache();
      }
    });
  }
  next();
});

const managerCache = new TtlCache<unknown>(100);
const DASHBOARD_TTL_MS = 15_000;
const OVERVIEW_TTL_MS = 20_000;
const ASSESSORS_TTL_MS = 2 * 60_000;

function invalidateManagerCache() {
  managerCache.clear();
}

function getManagerCityScope(req: import('express').Request): { assignedCity: string | null; activeCityFilter: string | null } {
  const assignedCity = req.auth?.city?.trim() || null;
  const requested = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  if (requested.toUpperCase() === 'ALL') {
    return { assignedCity, activeCityFilter: null };
  }
  return { assignedCity, activeCityFilter: requested || assignedCity };
}

managerRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const { assignedCity, activeCityFilter } = getManagerCityScope(req);
    const cacheKey = `dashboard:${(activeCityFilter || 'ALL').toLowerCase()}`;

    const stats = await managerCache.getOrSet(cacheKey, DASHBOARD_TTL_MS, async () => {
      const cityFilter = activeCityFilter ? activeCityFilter.toLowerCase() : null;
      const rows = await prisma.$queryRaw<
        Array<{
          pending_applications: bigint;
          scheduled_appointments: bigint;
          total_workers: bigint;
          pending_training_requests: bigint;
          active_trainees: bigint;
          pending_grade_tests: bigint;
        }>
      >`
        SELECT
          (
            SELECT COUNT(*) FROM worker_skill_applications a
            JOIN worker_profiles wp ON wp.id = a."workerProfileId"
            JOIN users u ON u.id = wp."userId"
            WHERE a.status::text IN ('SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'RETEST_REQUIRED')
              AND (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS pending_applications,
          (
            SELECT COUNT(*) FROM assessment_appointments ap
            JOIN worker_profiles wp ON wp.id = ap."workerProfileId"
            JOIN users u ON u.id = wp."userId"
            WHERE ap.status::text IN ('SCHEDULED', 'RESCHEDULED', 'CONFIRMED')
              AND (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS scheduled_appointments,
          (
            SELECT COUNT(*) FROM worker_profiles wp
            JOIN users u ON u.id = wp."userId"
            WHERE (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS total_workers,
          (
            SELECT COUNT(*) FROM rookie_training_enrollments re
            JOIN worker_profiles wp ON wp.id = re."workerProfileId"
            JOIN users u ON u.id = wp."userId"
            WHERE re.status::text = 'REQUESTED'
              AND (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS pending_training_requests,
          (
            SELECT COUNT(*) FROM rookie_training_enrollments re
            JOIN worker_profiles wp ON wp.id = re."workerProfileId"
            JOIN users u ON u.id = wp."userId"
            WHERE re.status::text IN ('APPROVED_SCHEDULED', 'IN_TRAINING')
              AND (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS active_trainees,
          (
            SELECT COUNT(*) FROM training_test_records tt
            JOIN rookie_training_enrollments re ON re.id = tt."enrollmentId"
            JOIN worker_profiles wp ON wp.id = re."workerProfileId"
            JOIN users u ON u.id = wp."userId"
            WHERE tt.result::text = 'PENDING'
              AND (${cityFilter}::text IS NULL OR LOWER(COALESCE(wp.city, '')) = ${cityFilter} OR LOWER(COALESCE(u.city, '')) = ${cityFilter})
          ) AS pending_grade_tests
      `;
      const row = rows[0];
      return {
        pendingApplications: Number(row?.pending_applications ?? 0),
        scheduledAppointments: Number(row?.scheduled_appointments ?? 0),
        totalWorkers: Number(row?.total_workers ?? 0),
        pendingTrainingRequests: Number(row?.pending_training_requests ?? 0),
        activeTrainees: Number(row?.active_trainees ?? 0),
        pendingGradeTests: Number(row?.pending_grade_tests ?? 0),
      };
    });

    const analytics = await computePlatformRevenueAnalytics({ cityFilter: activeCityFilter });

    res.json({
      assignedCity,
      activeCityFilter,
      stats,
      revenue: analytics.revenueBreakdown,
      kpis: analytics.kpis,
    });
  })
);

const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  AppointmentStatus.SCHEDULED,
  AppointmentStatus.RESCHEDULED,
  AppointmentStatus.CONFIRMED,
];

async function checkAppointmentConflicts(
  tx: Prisma.TransactionClient,
  params: {
    assessorId: string;
    centreId: string;
    workerProfileId: string;
    startTime: Date;
    endTime: Date;
    excludeAppointmentId?: string;
  }
) {
  const baseWhere: Prisma.AssessmentAppointmentWhereInput = {
    status: { in: ACTIVE_APPOINTMENT_STATUSES },
    ...(params.excludeAppointmentId ? { id: { not: params.excludeAppointmentId } } : {}),
    AND: [
      { startTime: { lt: params.endTime } },
      { endTime: { gt: params.startTime } },
    ],
  };

  const [assessorConflict, centreConflict, workerConflict] = await Promise.all([
    tx.assessmentAppointment.findFirst({
      where: { ...baseWhere, assessorId: params.assessorId },
      include: { workerProfile: { include: { user: { select: { fullName: true } } } } },
    }),
    tx.assessmentAppointment.findFirst({
      where: { ...baseWhere, centreId: params.centreId },
      include: { centre: { select: { name: true } } },
    }),
    tx.assessmentAppointment.findFirst({
      where: { ...baseWhere, workerProfileId: params.workerProfileId },
    }),
  ]);

  if (assessorConflict) {
    throw new AppError(
      409,
      `Assessor already has an overlapping appointment (${assessorConflict.workerProfile.user.fullName}) during this time slot.`,
      'ASSESSOR_CONFLICT'
    );
  }
  if (centreConflict) {
    throw new AppError(
      409,
      `Assessment centre "${centreConflict.centre.name}" already has an overlapping slot booked.`,
      'CENTRE_CONFLICT'
    );
  }
  if (workerConflict) {
    throw new AppError(
      409,
      'This worker already has another assessment appointment scheduled during this time slot.',
      'WORKER_CONFLICT'
    );
  }
}

// ── Applications Queue ────────────────────────────────────────────────────
managerRouter.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const categorySlug = typeof req.query.categorySlug === 'string' && req.query.categorySlug ? req.query.categorySlug : undefined;
    const skillId = typeof req.query.skillId === 'string' && req.query.skillId ? req.query.skillId : undefined;
    const experienceBand =
      typeof req.query.experienceBand === 'string' && req.query.experienceBand
        ? req.query.experienceBand.trim()
        : undefined;
    const minYears = req.query.minYears !== undefined && req.query.minYears !== '' ? Number(req.query.minYears) : undefined;
    const maxYears = req.query.maxYears !== undefined && req.query.maxYears !== '' ? Number(req.query.maxYears) : undefined;
    const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'newest';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));

    const { activeCityFilter } = await getManagerCityScope(req);
    const workerProfileFilter: Prisma.WorkerProfileWhereInput = {
      ...(activeCityFilter
        ? {
            OR: [
              { city: { equals: activeCityFilter, mode: 'insensitive' } },
              { user: { city: { equals: activeCityFilter, mode: 'insensitive' } } },
            ],
          }
        : {}),
      ...(experienceBand ? { experienceBand } : {}),
    };

    const expYearFilter: Prisma.IntFilter = {
      ...(Number.isFinite(minYears) ? { gte: minYears } : {}),
      ...(Number.isFinite(maxYears) ? { lte: maxYears } : {}),
    };

    const where: Prisma.WorkerSkillApplicationWhereInput = {
      ...(Object.keys(workerProfileFilter).length > 0 ? { workerProfile: workerProfileFilter } : {}),
      ...(status ? { status: status as ApplicationStatus } : {}),
      ...(skillId ? { skillId } : {}),
      ...(categorySlug ? { skill: { category: { slug: categorySlug } } } : {}),
      ...(Object.keys(expYearFilter).length > 0 ? { experienceYears: expYearFilter } : {}),
      ...(search
        ? {
            OR: [
              { applicationCode: { contains: search, mode: 'insensitive' } },
              { workerProfile: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
              { workerProfile: { user: { email: { contains: search, mode: 'insensitive' } } } },
              { workerProfile: { user: { phone: { contains: search, mode: 'insensitive' } } } },
              { skill: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.WorkerSkillApplicationOrderByWithRelationInput[] =
      sortBy === 'experience_desc'
        ? [{ experienceYears: 'desc' }, { submittedAt: 'desc' }]
        : sortBy === 'experience_asc'
        ? [{ experienceYears: 'asc' }, { submittedAt: 'desc' }]
        : [{ submittedAt: 'desc' }];

    const [total, applications] = await Promise.all([
      prisma.workerSkillApplication.count({ where }),
      prisma.workerSkillApplication.findMany({
        where,
        include: {
          skill: { include: { category: true } },
          workerProfile: {
            include: {
              user: { select: { id: true, fullName: true, email: true, phone: true, city: true, accountStatus: true } },
              approvedSkills: { include: { skill: true } },
            },
          },
          appointments: {
            include: { centre: true, assessor: { select: { id: true, fullName: true } } },
            orderBy: { createdAt: 'desc' },
          },
          assessmentResults: {
            orderBy: { attemptNumber: 'desc' },
          },
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({
      applications,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  })
);

managerRouter.post(
  '/applications/ai-screen',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      categorySlug: z.string().trim().optional(),
      experienceBand: z.string().trim().optional(),
    });
    const data = schema.parse(req.body || {});
    const { activeCityFilter } = getManagerCityScope(req);
    const result = await screenPendingWorkerApplications({
      cityFilter: activeCityFilter,
      categorySlug: data.categorySlug || undefined,
      experienceBand: data.experienceBand || undefined,
      actorId: req.auth!.userId,
    });
    res.json(result);
  })
);

managerRouter.post(
  '/appointments/auto-schedule-daily',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      categorySlug: z.string().trim().optional(),
      experienceBand: z.string().trim().optional(),
      startDate: z.string().trim().optional(),
      autoScreenFirst: z.boolean().optional(),
    });
    const data = schema.parse(req.body || {});
    const { activeCityFilter } = getManagerCityScope(req);
    const result = await autoScheduleDailyInterviews({
      managerUserId: req.auth!.userId,
      cityFilter: activeCityFilter,
      categorySlug: data.categorySlug || undefined,
      experienceBand: data.experienceBand || undefined,
      startDate: data.startDate || undefined,
      autoScreenFirst: data.autoScreenFirst,
    });
    res.json(result);
  })
);

managerRouter.get(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    const application = await prisma.workerSkillApplication.findUnique({
      where: { id: String(req.params.id) },
      include: {
        skill: { include: { category: true } },
        workerProfile: {
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true, city: true, address: true, createdAt: true } },
            approvedSkills: { include: { skill: true } },
            levelHistory: { include: { skill: true }, orderBy: { createdAt: 'desc' } },
          },
        },
        appointments: {
          include: { centre: true, assessor: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        assessmentResults: {
          include: { assessor: { select: { id: true, fullName: true } } },
          orderBy: { attemptNumber: 'desc' },
        },
      },
    });

    if (!application) {
      throw new AppError(404, 'Application not found', 'NOT_FOUND');
    }

    res.json({ application });
  })
);

const reviewApplicationSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED_FOR_ASSESSMENT', 'REJECTED']),
  adminInstructions: z.string().trim().max(1000).optional(),
  infoRequestMessage: z.string().trim().max(1000).optional(),
  rejectionReason: z.string().trim().max(1000).optional(),
});

managerRouter.patch(
  '/applications/:id/review',
  asyncHandler(async (req, res) => {
    const data = reviewApplicationSchema.parse(req.body);
    const appId = String(req.params.id);

    const existing = await prisma.workerSkillApplication.findUnique({
      where: { id: appId },
      include: { workerProfile: true, skill: true },
    });

    if (!existing) {
      throw new AppError(404, 'Application not found', 'NOT_FOUND');
    }

    const nextStatus = data.status as ApplicationStatus;
    assertValidApplicationTransition(existing.status, nextStatus);

    if (nextStatus === ApplicationStatus.INFO_REQUESTED && !data.infoRequestMessage) {
      throw new AppError(400, 'Please specify what additional information is requested', 'MISSING_INFO_REQUEST');
    }
    if (nextStatus === ApplicationStatus.REJECTED && !data.rejectionReason) {
      throw new AppError(400, 'Rejection reason is required', 'MISSING_REJECTION_REASON');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const app = await tx.workerSkillApplication.update({
        where: { id: appId },
        data: {
          status: nextStatus,
          reviewedById: req.auth!.userId,
          reviewedAt: new Date(),
          ...(data.adminInstructions !== undefined ? { adminInstructions: data.adminInstructions } : {}),
          ...(data.infoRequestMessage !== undefined ? { infoRequestMessage: data.infoRequestMessage } : {}),
          ...(data.rejectionReason !== undefined ? { rejectionReason: data.rejectionReason } : {}),
        },
        include: { skill: { include: { category: true } } },
      });

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: `APPLICATION_${nextStatus}`,
          targetType: 'WorkerSkillApplication',
          targetId: app.id,
          previousState: { status: existing.status },
          newState: { status: nextStatus },
          note: data.rejectionReason || data.infoRequestMessage || data.adminInstructions,
        },
        tx
      );

      let notifTitle = 'Application Status Updated';
      let notifMsg = `Your application for ${existing.skill.name} is now ${nextStatus.replace(/_/g, ' ')}.`;
      if (nextStatus === ApplicationStatus.INFO_REQUESTED) {
        notifTitle = 'Additional Information Requested';
        notifMsg = `Admin requested info for ${existing.skill.name}: ${data.infoRequestMessage}`;
      } else if (nextStatus === ApplicationStatus.APPROVED_FOR_ASSESSMENT) {
        notifTitle = 'Approved for Practical Assessment';
        notifMsg = `Your application for ${existing.skill.name} is approved for practical assessment. An appointment will be scheduled shortly.`;
      } else if (nextStatus === ApplicationStatus.REJECTED) {
        notifTitle = 'Skill Application Rejected';
        notifMsg = `Your application for ${existing.skill.name} was rejected. Reason: ${data.rejectionReason}`;
      }

      await createNotification(
        {
          userId: existing.workerProfile.userId,
          type: `APPLICATION_${nextStatus}`,
          title: notifTitle,
          message: notifMsg,
          metadata: { applicationId: app.id, skillId: existing.skillId },
        },
        tx
      );

      return app;
    });

    res.json({ application: updated });
  })
);

// ── Assessment Appointments ───────────────────────────────────────────────
managerRouter.get(
  '/appointments',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = await getManagerCityScope(req);
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const centreId = typeof req.query.centreId === 'string' && req.query.centreId ? req.query.centreId : undefined;
    const assessorId = typeof req.query.assessorId === 'string' && req.query.assessorId ? req.query.assessorId : undefined;

    const appointments = await prisma.assessmentAppointment.findMany({
      where: {
        ...(activeCityFilter ? { workerProfile: { OR: [{ city: { equals: activeCityFilter, mode: 'insensitive' } }, { user: { city: { equals: activeCityFilter, mode: 'insensitive' } } }] } } : {}),
        ...(status ? { status: status as AppointmentStatus } : {}),
        ...(centreId ? { centreId } : {}),
        ...(assessorId ? { assessorId } : {}),
      },
      include: {
        skill: { include: { category: true } },
        centre: true,
        assessor: { select: { id: true, fullName: true, email: true } },
        workerProfile: {
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true, city: true } },
          },
        },
        application: { select: { id: true, applicationCode: true, status: true } },
        assessmentResult: true,
      },
      orderBy: { startTime: 'asc' },
    });

    res.json({ appointments });
  })
);

const scheduleAppointmentSchema = z.object({
  applicationId: z.string().uuid(),
  centreId: z.string().uuid(),
  assessorId: z.string().uuid().optional(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  instructions: z.string().trim().max(1000).optional(),
});

managerRouter.post(
  '/appointments',
  asyncHandler(async (req, res) => {
    const data = scheduleAppointmentSchema.parse(req.body);
    const startTime = new Date(data.startTime);
    const endTime = new Date(data.endTime);

    if (endTime <= startTime) {
      throw new AppError(400, 'End time must be after start time', 'INVALID_TIME_RANGE');
    }

    const assessorId = data.assessorId || req.auth!.userId;

    const appointment = await prisma.$transaction(async (tx) => {
      const app = await tx.workerSkillApplication.findUnique({
        where: { id: data.applicationId },
        include: { workerProfile: true, skill: true },
      });

      if (!app) {
        throw new AppError(404, 'Skill application not found', 'NOT_FOUND');
      }

      if (
        app.status !== ApplicationStatus.APPROVED_FOR_ASSESSMENT &&
        app.status !== ApplicationStatus.RETEST_REQUIRED
      ) {
        throw new AppError(
          400,
          `Application must be APPROVED_FOR_ASSESSMENT or RETEST_REQUIRED before scheduling (current: ${app.status})`,
          'INVALID_APPLICATION_STATE'
        );
      }

      const [centre, assessor] = await Promise.all([
        tx.assessmentCentre.findUnique({ where: { id: data.centreId } }),
        tx.user.findFirst({ where: { id: assessorId, role: { in: [UserRole.MANAGER, UserRole.ADMIN] } } }),
      ]);
      if (!centre) throw new AppError(404, 'Assessment centre not found', 'CENTRE_NOT_FOUND');
      if (!assessor) throw new AppError(404, 'Assessor user not found', 'ASSESSOR_NOT_FOUND');

      await checkAppointmentConflicts(tx, {
        assessorId,
        centreId: data.centreId,
        workerProfileId: app.workerProfileId,
        startTime,
        endTime,
      });

      const created = await tx.assessmentAppointment.create({
        data: {
          applicationId: app.id,
          workerProfileId: app.workerProfileId,
          skillId: app.skillId,
          centreId: data.centreId,
          assessorId,
          scheduledDate: new Date(startTime.toISOString().slice(0, 10)),
          startTime,
          endTime,
          status: AppointmentStatus.SCHEDULED,
          instructions: data.instructions,
          createdById: req.auth!.userId,
        },
        include: {
          centre: true,
          skill: true,
          assessor: { select: { id: true, fullName: true } },
        },
      });

      await tx.workerSkillApplication.update({
        where: { id: app.id },
        data: { status: ApplicationStatus.ASSESSMENT_SCHEDULED },
      });

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'APPOINTMENT_SCHEDULED',
          targetType: 'AssessmentAppointment',
          targetId: created.id,
          newState: {
            applicationId: app.id,
            centreId: data.centreId,
            assessorId,
            startTime: startTime.toISOString(),
            endTime: endTime.toISOString(),
          },
          note: data.instructions,
        },
        tx
      );

      await createNotification(
        {
          userId: app.workerProfile.userId,
          type: 'ASSESSMENT_SCHEDULED',
          title: 'Practical Assessment Scheduled',
          message: `Your practical assessment for ${app.skill.name} is scheduled at ${centre.name} on ${startTime.toLocaleString('en-IN')}.`,
          metadata: { appointmentId: created.id, applicationId: app.id },
        },
        tx
      );

      return created;
    });

    res.status(201).json({ appointment });
  })
);

const rescheduleSchema = z.object({
  centreId: z.string().uuid().optional(),
  assessorId: z.string().uuid().optional(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  reason: z.string().trim().min(3, 'Reschedule reason is required').max(500),
  instructions: z.string().trim().max(1000).optional(),
});

managerRouter.patch(
  '/appointments/:id/reschedule',
  asyncHandler(async (req, res) => {
    const data = rescheduleSchema.parse(req.body);
    const apptId = String(req.params.id);
    const startTime = new Date(data.startTime);
    const endTime = new Date(data.endTime);

    if (endTime <= startTime) {
      throw new AppError(400, 'End time must be after start time', 'INVALID_TIME_RANGE');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.assessmentAppointment.findUnique({
        where: { id: apptId },
        include: { workerProfile: true, skill: true, centre: true },
      });
      if (!existing) throw new AppError(404, 'Appointment not found', 'NOT_FOUND');

      assertValidAppointmentTransition(existing.status, AppointmentStatus.RESCHEDULED);

      const nextCentreId = data.centreId || existing.centreId;
      const nextAssessorId = data.assessorId || existing.assessorId;

      await checkAppointmentConflicts(tx, {
        assessorId: nextAssessorId,
        centreId: nextCentreId,
        workerProfileId: existing.workerProfileId,
        startTime,
        endTime,
        excludeAppointmentId: existing.id,
      });

      const prevHistory = Array.isArray(existing.rescheduleHistory) ? existing.rescheduleHistory : [];
      const nextHistory = [
        ...prevHistory,
        {
          previousStartTime: existing.startTime.toISOString(),
          previousEndTime: existing.endTime.toISOString(),
          previousCentreId: existing.centreId,
          reason: data.reason,
          rescheduledAt: new Date().toISOString(),
          rescheduledById: req.auth!.userId,
        },
      ];

      const appt = await tx.assessmentAppointment.update({
        where: { id: apptId },
        data: {
          centreId: nextCentreId,
          assessorId: nextAssessorId,
          scheduledDate: new Date(startTime.toISOString().slice(0, 10)),
          startTime,
          endTime,
          status: AppointmentStatus.RESCHEDULED,
          rescheduleCount: existing.rescheduleCount + 1,
          rescheduleHistory: nextHistory as Prisma.InputJsonValue,
          ...(data.instructions !== undefined ? { instructions: data.instructions } : {}),
        },
        include: { centre: true, skill: true, assessor: { select: { id: true, fullName: true } } },
      });

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'APPOINTMENT_RESCHEDULED',
          targetType: 'AssessmentAppointment',
          targetId: appt.id,
          previousState: { startTime: existing.startTime, endTime: existing.endTime },
          newState: { startTime, endTime },
          note: data.reason,
        },
        tx
      );

      await createNotification(
        {
          userId: existing.workerProfile.userId,
          type: 'APPOINTMENT_RESCHEDULED',
          title: 'Assessment Appointment Rescheduled',
          message: `Your ${existing.skill.name} assessment was rescheduled to ${startTime.toLocaleString('en-IN')} at ${appt.centre.name}. Reason: ${data.reason}`,
          metadata: { appointmentId: appt.id },
        },
        tx
      );

      return appt;
    });

    res.json({ appointment: updated });
  })
);

const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(500),
});

managerRouter.patch(
  '/appointments/:id/cancel',
  asyncHandler(async (req, res) => {
    const { reason } = cancelSchema.parse(req.body);
    const apptId = String(req.params.id);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.assessmentAppointment.findUnique({
        where: { id: apptId },
        include: { workerProfile: true, skill: true, application: true },
      });
      if (!existing) throw new AppError(404, 'Appointment not found', 'NOT_FOUND');

      assertValidAppointmentTransition(existing.status, AppointmentStatus.CANCELLED);

      const appt = await tx.assessmentAppointment.update({
        where: { id: apptId },
        data: {
          status: AppointmentStatus.CANCELLED,
          cancellationReason: reason,
        },
      });

      if (existing.application.status === ApplicationStatus.ASSESSMENT_SCHEDULED) {
        await tx.workerSkillApplication.update({
          where: { id: existing.applicationId },
          data: { status: ApplicationStatus.APPROVED_FOR_ASSESSMENT },
        });
      }

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'APPOINTMENT_CANCELLED',
          targetType: 'AssessmentAppointment',
          targetId: appt.id,
          previousState: { status: existing.status },
          newState: { status: AppointmentStatus.CANCELLED },
          note: reason,
        },
        tx
      );

      await createNotification(
        {
          userId: existing.workerProfile.userId,
          type: 'APPOINTMENT_CANCELLED',
          title: 'Assessment Appointment Cancelled',
          message: `Your ${existing.skill.name} assessment appointment was cancelled. Reason: ${reason}`,
          metadata: { appointmentId: appt.id },
        },
        tx
      );

      return appt;
    });

    res.json({ appointment: updated });
  })
);

const attendanceSchema = z.object({
  attendanceStatus: z.enum(['PRESENT', 'ABSENT', 'NO_SHOW']),
});

managerRouter.patch(
  '/appointments/:id/attendance',
  asyncHandler(async (req, res) => {
    const { attendanceStatus } = attendanceSchema.parse(req.body);
    const apptId = String(req.params.id);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.assessmentAppointment.findUnique({
        where: { id: apptId },
        include: { workerProfile: true, skill: true },
      });
      if (!existing) throw new AppError(404, 'Appointment not found', 'NOT_FOUND');

      const nextStatus =
        attendanceStatus === 'NO_SHOW' ? AppointmentStatus.NO_SHOW : existing.status;

      const appt = await tx.assessmentAppointment.update({
        where: { id: apptId },
        data: {
          attendanceStatus: attendanceStatus as AttendanceStatus,
          attendanceMarkedAt: new Date(),
          status: nextStatus,
        },
      });

      if (attendanceStatus === 'NO_SHOW') {
        await tx.workerSkillApplication.update({
          where: { id: existing.applicationId },
          data: { status: ApplicationStatus.RETEST_REQUIRED },
        });

        await createNotification(
          {
            userId: existing.workerProfile.userId,
            type: 'ASSESSMENT_NO_SHOW',
            title: 'Marked No-Show for Assessment',
            message: `You were marked as no-show for your ${existing.skill.name} practical assessment. A retest slot is required.`,
            metadata: { appointmentId: appt.id },
          },
          tx
        );
      }

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: `ATTENDANCE_${attendanceStatus}`,
          targetType: 'AssessmentAppointment',
          targetId: appt.id,
          newState: { attendanceStatus },
        },
        tx
      );

      return appt;
    });

    res.json({ appointment: updated });
  })
);

// ── Practical Assessment Result Recording ─────────────────────────────────
const recordAssessmentSchema = z.object({
  applicationId: z.string().uuid(),
  appointmentId: z.string().uuid().optional(),
  attendance: z.enum(['PRESENT', 'ABSENT', 'NO_SHOW']).default('PRESENT'),
  practicalObservations: z.string().trim().min(5, 'Practical observations are required').max(2000),
  safetyScore: z.number().int().min(0).max(100),
  qualityScore: z.number().int().min(0).max(100),
  technicalScore: z.number().int().min(0).max(100),
  skillCriteriaScores: z.record(z.string(), z.number().min(0).max(10)).optional(),
  outcome: z.enum(['PASS', 'FAIL', 'NEEDS_IMPROVEMENT', 'RETEST_REQUIRED']),
  assignedLevel: z.enum(['ROOKIE', 'JUNIOR', 'SENIOR']).optional().nullable(),
  approvalDecision: z.enum(['APPROVED', 'REJECTED', 'RETEST_REQUIRED', 'TRAINING_REQUIRED']),
  trainingRequired: z.boolean().default(false),
  trainingNotes: z.string().trim().max(1000).optional(),
  retestRequired: z.boolean().default(false),
  adminNotes: z.string().trim().max(1000).optional(),
});

managerRouter.post(
  '/assessments',
  asyncHandler(async (req, res) => {
    const data = recordAssessmentSchema.parse(req.body);

    if (
      (data.approvalDecision === 'APPROVED' || data.approvalDecision === 'TRAINING_REQUIRED') &&
      !data.assignedLevel
    ) {
      throw new AppError(400, 'Assigned worker level is required when approving or assigning training', 'MISSING_LEVEL');
    }

    const result = await prisma.$transaction(async (tx) => {
      const app = await tx.workerSkillApplication.findUnique({
        where: { id: data.applicationId },
        include: { workerProfile: true, skill: { include: { category: true } } },
      });
      if (!app) throw new AppError(404, 'Skill application not found', 'NOT_FOUND');

      if (data.appointmentId) {
        const appt = await tx.assessmentAppointment.findFirst({
          where: { id: data.appointmentId, applicationId: app.id },
        });
        if (!appt) throw new AppError(404, 'Linked appointment not found', 'APPOINTMENT_NOT_FOUND');

        await tx.assessmentAppointment.update({
          where: { id: appt.id },
          data: {
            status: AppointmentStatus.COMPLETED,
            attendanceStatus: data.attendance as AttendanceStatus,
            attendanceMarkedAt: appt.attendanceMarkedAt || new Date(),
          },
        });
      }

      const previousAttempts = await tx.assessmentResult.count({
        where: { applicationId: app.id },
      });

      const createdResult = await tx.assessmentResult.create({
        data: {
          applicationId: app.id,
          appointmentId: data.appointmentId ?? null,
          workerProfileId: app.workerProfileId,
          skillId: app.skillId,
          assessorId: req.auth!.userId,
          attendance: data.attendance as AttendanceStatus,
          practicalObservations: data.practicalObservations,
          safetyScore: data.safetyScore,
          qualityScore: data.qualityScore,
          technicalScore: data.technicalScore,
          skillCriteriaScores: data.skillCriteriaScores ?? undefined,
          outcome: data.outcome as AssessmentOutcome,
          assignedLevel: data.assignedLevel ? (data.assignedLevel as WorkerLevel) : null,
          approvalDecision: data.approvalDecision as ApprovalDecision,
          trainingRequired: data.trainingRequired || data.assignedLevel === 'ROOKIE',
          trainingNotes: data.trainingNotes,
          retestRequired: data.retestRequired || data.approvalDecision === 'RETEST_REQUIRED',
          adminNotes: data.adminNotes,
          attemptNumber: previousAttempts + 1,
        },
        include: { skill: true },
      });

      let nextAppStatus: ApplicationStatus;
      if (data.approvalDecision === 'APPROVED' || data.approvalDecision === 'TRAINING_REQUIRED') {
        nextAppStatus = ApplicationStatus.APPROVED;
      } else if (data.approvalDecision === 'RETEST_REQUIRED') {
        nextAppStatus = ApplicationStatus.RETEST_REQUIRED;
      } else {
        nextAppStatus = ApplicationStatus.REJECTED;
      }

      await tx.workerSkillApplication.update({
        where: { id: app.id },
        data: {
          status: nextAppStatus,
          reviewedById: req.auth!.userId,
          reviewedAt: new Date(),
          ...(nextAppStatus === ApplicationStatus.REJECTED && data.adminNotes
            ? { rejectionReason: data.adminNotes }
            : {}),
        },
      });

      if (
        (data.approvalDecision === 'APPROVED' || data.approvalDecision === 'TRAINING_REQUIRED') &&
        data.assignedLevel
      ) {
        const level = data.assignedLevel as WorkerLevel;
        const existingApproved = await tx.workerApprovedSkill.findUnique({
          where: {
            workerProfileId_skillId: {
              workerProfileId: app.workerProfileId,
              skillId: app.skillId,
            },
          },
        });

        await tx.workerApprovedSkill.upsert({
          where: {
            workerProfileId_skillId: {
              workerProfileId: app.workerProfileId,
              skillId: app.skillId,
            },
          },
          update: {
            currentLevel: level,
            approvalStatus: SkillApprovalStatus.ACTIVE,
            trainingCompleted: level === WorkerLevel.SENIOR || level === WorkerLevel.JUNIOR,
            approvedById: req.auth!.userId,
            approvedAt: new Date(),
          },
          create: {
            workerProfileId: app.workerProfileId,
            skillId: app.skillId,
            applicationId: app.id,
            currentLevel: level,
            approvalStatus: SkillApprovalStatus.ACTIVE,
            trainingCompleted: level === WorkerLevel.SENIOR || level === WorkerLevel.JUNIOR,
            approvedById: req.auth!.userId,
          },
        });

        await tx.workerLevelHistory.create({
          data: {
            workerProfileId: app.workerProfileId,
            skillId: app.skillId,
            previousLevel: existingApproved?.currentLevel ?? null,
            newLevel: level,
            reason: `Practical assessment #${createdResult.attemptNumber} (${data.outcome})`,
            changedById: req.auth!.userId,
            assessmentResultId: createdResult.id,
          },
        });

        await tx.workerProfile.update({
          where: { id: app.workerProfileId },
          data: { isApprovedWorker: true, qrActive: true },
        });

        if (level === WorkerLevel.ROOKIE || data.trainingRequired) {
          const defaultModules = [
            { moduleCode: 'safety-101', moduleTitle: 'Safety Basics for On-site Jobs', categorySlug: 'core' },
            { moduleCode: 'customer-comm', moduleTitle: 'Customer Communication and Etiquette', categorySlug: 'soft-skills' },
            {
              moduleCode: `skill-${app.skill.slug}`,
              moduleTitle: `${app.skill.name} Practical Standards`,
              categorySlug: app.skill.category.slug,
            },
          ];

          for (const mod of defaultModules) {
            await tx.workerTrainingProgress.upsert({
              where: {
                workerProfileId_moduleCode: {
                  workerProfileId: app.workerProfileId,
                  moduleCode: mod.moduleCode,
                },
              },
              update: {},
              create: {
                workerProfileId: app.workerProfileId,
                skillId: app.skillId,
                moduleCode: mod.moduleCode,
                moduleTitle: mod.moduleTitle,
                categorySlug: mod.categorySlug,
                status: TrainingStatus.ASSIGNED,
                assignedById: req.auth!.userId,
              },
            });
          }

          if (app.skill.isTrainingAvailable && app.skill.trainingDays > 0) {
            const activeEnroll = await tx.rookieTrainingEnrollment.findFirst({
              where: {
                workerProfileId: app.workerProfileId,
                status: {
                  in: [
                    TrainingEnrollmentStatus.REQUESTED,
                    TrainingEnrollmentStatus.APPROVED_SCHEDULED,
                    TrainingEnrollmentStatus.IN_TRAINING,
                  ],
                },
              },
            });
            if (!activeEnroll) {
              const enrollCount = await tx.rookieTrainingEnrollment.count();
              await tx.rookieTrainingEnrollment.create({
                data: {
                  enrollmentCode: `TRN-${3001 + enrollCount + Math.floor(Math.random() * 90)}`,
                  workerProfileId: app.workerProfileId,
                  skillId: app.skillId,
                  status: TrainingEnrollmentStatus.REQUESTED,
                  requestNotes: data.trainingNotes || 'Auto-enrolled from Rookie practical assessment',
                  baseDays: app.skill.trainingDays,
                  minAttendancePct: app.skill.minAttendancePct,
                },
              });
            }
          }

          await createNotification(
            {
              userId: app.workerProfile.userId,
              type: 'TRAINING_ASSIGNED',
              title: 'Training Modules Assigned',
              message: `Training modules have been assigned for ${app.skill.name}. Complete them in your Training tab.`,
              metadata: { skillId: app.skillId },
            },
            tx
          );
        }
      }

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'ASSESSMENT_RECORDED',
          targetType: 'AssessmentResult',
          targetId: createdResult.id,
          newState: {
            applicationId: app.id,
            outcome: data.outcome,
            assignedLevel: data.assignedLevel,
            approvalDecision: data.approvalDecision,
            attemptNumber: createdResult.attemptNumber,
          },
          note: data.adminNotes,
        },
        tx
      );

      await createNotification(
        {
          userId: app.workerProfile.userId,
          type: 'ASSESSMENT_RESULT_PUBLISHED',
          title: `Assessment Result: ${app.skill.name}`,
          message:
            data.approvalDecision === 'APPROVED' || data.approvalDecision === 'TRAINING_REQUIRED'
              ? `Result published for ${app.skill.name}: ${data.outcome}. Assigned level: ${data.assignedLevel}.`
              : data.approvalDecision === 'RETEST_REQUIRED'
              ? `Retest requested for ${app.skill.name}. Check your application notes for details.`
              : `Your assessment for ${app.skill.name} was not approved (${data.outcome}).`,
          metadata: { resultId: createdResult.id, applicationId: app.id },
        },
        tx
      );

      return { createdResult, workerUserId: app.workerProfile.userId };
    });

    invalidateWorkerAccessCache(result.workerUserId);
    res.status(201).json({ result: result.createdResult });
  })
);

// ── Worker Management & Progression ───────────────────────────────────────
managerRouter.get(
  '/workers',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = await getManagerCityScope(req);
    const workers = await prisma.workerProfile.findMany({
      where: activeCityFilter ? { OR: [{ city: { equals: activeCityFilter, mode: 'insensitive' } }, { user: { city: { equals: activeCityFilter, mode: 'insensitive' } } }] } : undefined,
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, city: true, avatarUrl: true, accountStatus: true, createdAt: true } },
        approvedSkills: { include: { skill: { include: { category: true } } } },
        skillApplications: { include: { skill: true } },
        trainingProgress: true,
        levelHistory: { include: { skill: true }, orderBy: { createdAt: 'desc' }, take: 5 },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ workers });
  })
);

managerRouter.get(
  '/workers/:id',
  asyncHandler(async (req, res) => {
    const worker = await prisma.workerProfile.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, city: true, address: true, accountStatus: true, createdAt: true } },
        approvedSkills: { include: { skill: { include: { category: true } } } },
        skillApplications: {
          include: {
            skill: { include: { category: true } },
            appointments: { include: { centre: true } },
            assessmentResults: { orderBy: { attemptNumber: 'desc' } },
          },
          orderBy: { submittedAt: 'desc' },
        },
        trainingProgress: { include: { skill: true } },
        levelHistory: { include: { skill: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!worker) throw new AppError(404, 'Worker not found', 'NOT_FOUND');
    res.json({ worker });
  })
);

const progressionSchema = z.object({
  skillId: z.string().uuid(),
  newLevel: z.enum(['ROOKIE', 'JUNIOR', 'SENIOR']),
  trainingCompleted: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
});

managerRouter.patch(
  '/workers/:id/progression',
  asyncHandler(async (req, res) => {
    const data = progressionSchema.parse(req.body);
    const workerProfileId = String(req.params.id);

    const updated = await prisma.$transaction(async (tx) => {
      const approved = await tx.workerApprovedSkill.findUnique({
        where: { workerProfileId_skillId: { workerProfileId, skillId: data.skillId } },
        include: { workerProfile: true, skill: true },
      });
      if (!approved) {
        throw new AppError(404, 'Approved skill record not found for this worker', 'NOT_FOUND');
      }

      const nextLevel = data.newLevel as WorkerLevel;
      const skill = await tx.workerApprovedSkill.update({
        where: { id: approved.id },
        data: {
          currentLevel: nextLevel,
          ...(data.trainingCompleted !== undefined ? { trainingCompleted: data.trainingCompleted } : {}),
        },
      });

      if (approved.currentLevel !== nextLevel) {
        await tx.workerLevelHistory.create({
          data: {
            workerProfileId,
            skillId: data.skillId,
            previousLevel: approved.currentLevel,
            newLevel: nextLevel,
            reason: data.reason,
            changedById: req.auth!.userId,
          },
        });

        await createNotification(
          {
            userId: approved.workerProfile.userId,
            type: 'WORKER_LEVEL_UPDATED',
            title: `Worker Level Updated: ${approved.skill.name}`,
            message: `Your level for ${approved.skill.name} was updated from ${approved.currentLevel} to ${nextLevel}.`,
            metadata: { skillId: data.skillId, newLevel: nextLevel },
          },
          tx
        );
      }

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'WORKER_PROGRESSION_UPDATED',
          targetType: 'WorkerApprovedSkill',
          targetId: approved.id,
          previousState: { currentLevel: approved.currentLevel },
          newState: { currentLevel: nextLevel },
          note: data.reason,
        },
        tx
      );

      return { skill, workerUserId: approved.workerProfile.userId };
    });

    invalidateWorkerAccessCache(updated.workerUserId);
    res.json({ approvedSkill: updated.skill });
  })
);

managerRouter.patch(
  '/workers/:id/qr',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['regenerate', 'toggle']),
    });
    const { action } = schema.parse(req.body);
    const worker = await prisma.workerProfile.findUnique({ where: { id: String(req.params.id) } });
    if (!worker) throw new AppError(404, 'Worker not found', 'NOT_FOUND');

    const updated = await prisma.workerProfile.update({
      where: { id: worker.id },
      data:
        action === 'regenerate'
          ? { qrToken: `SCQR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, qrActive: true }
          : { qrActive: !worker.qrActive },
    });

    await recordAdminAudit({
      adminId: req.auth!.userId,
      action: action === 'regenerate' ? 'QR_REGENERATED' : 'QR_TOGGLED',
      targetType: 'WorkerProfile',
      targetId: worker.id,
      newState: { qrActive: updated.qrActive },
    });

    res.json({ worker: updated });
  })
);

managerRouter.get(
  '/workers/:id/id-card',
  asyncHandler(async (req, res) => {
    const profile = await prisma.workerProfile.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true, avatarUrl: true },
        },
        approvedSkills: {
          include: { skill: { include: { category: true } } },
        },
      },
    });
    if (!profile) throw new AppError(404, 'Worker not found', 'NOT_FOUND');

    const encryptedQrPayload = profile.qrActive
      ? encryptWorkerIdQr({
          wid: profile.id,
          code: profile.workerCode,
          qrt: profile.qrToken,
        })
      : null;

    res.json({
      idCard: {
        workerCode: profile.workerCode,
        fullName: profile.user.fullName,
        avatarUrl: profile.user.avatarUrl,
        isApprovedWorker: profile.isApprovedWorker,
        qrActive: profile.qrActive,
        encryptedQrPayload,
        approvedSkills: profile.approvedSkills.map((s) => ({
          id: s.skill.id,
          name: s.skill.name,
          category: s.skill.category?.name,
        })),
      },
    });
  })
);

managerRouter.get(
  '/assessors',
  asyncHandler(async (_req, res) => {
    const assessors = await managerCache.getOrSet('assessors', ASSESSORS_TTL_MS, () =>
      prisma.user.findMany({
        where: { role: { in: [UserRole.MANAGER, UserRole.ADMIN] } },
        select: { id: true, fullName: true, email: true, city: true },
        orderBy: { fullName: 'asc' },
      })
    );
    res.json({ assessors });
  })
);

managerRouter.get(
  '/audit-logs',
  asyncHandler(async (_req, res) => {
    const logs = await managerCache.getOrSet('audit-logs', DASHBOARD_TTL_MS, () =>
      prisma.adminAuditLog.findMany({
        include: { admin: { select: { id: true, fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    );
    res.json({ logs });
  })
);
managerRouter.get(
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

managerRouter.patch(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    const notif = await prisma.notification.findFirst({
      where: { id: String(req.params.id), userId: req.auth!.userId },
    });
    if (!notif) throw new AppError(404, 'Notification not found', 'NOT_FOUND');
    const updated = await prisma.notification.update({
      where: { id: notif.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ notification: updated });
  })
);

managerRouter.get(
  '/training/overview',
  asyncHandler(async (_req, res) => {
    const overview = await managerCache.getOrSet('training:overview', OVERVIEW_TTL_MS, () =>
      getAdminTrainingOverview()
    );
    res.json(overview);
  })
);

managerRouter.post(
  '/training/enrollments/direct-schedule',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      workerProfileId: z.string().uuid(),
      skillId: z.string().uuid(),
      centreId: z.string().uuid(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dailyStartTime: z.string().regex(/^\d{2}:\d{2}$/),
      dailyEndTime: z.string().regex(/^\d{2}:\d{2}$/),
      weeklyOffDay: z.number().int().min(0).max(6).optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await directScheduleRookie(req.auth!.userId, data);
    res.status(201).json({ enrollment });
  })
);

managerRouter.patch(
  '/training/enrollments/:id/schedule',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      centreId: z.string().uuid(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dailyStartTime: z.string().regex(/^\d{2}:\d{2}$/),
      dailyEndTime: z.string().regex(/^\d{2}:\d{2}$/),
      weeklyOffDay: z.number().int().min(0).max(6).optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await updateEnrollmentSchedule(req.auth!.userId, String(req.params.id), data);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/enrollments/:id/approve',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      centreId: z.string().uuid(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      dailyStartTime: z.string().regex(/^\d{2}:\d{2}$/),
      dailyEndTime: z.string().regex(/^\d{2}:\d{2}$/),
      weeklyOffDay: z.number().int().min(0).max(6).optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await approveTrainingEnrollment(req.auth!.userId, String(req.params.id), data);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/enrollments/:id/reject',
  asyncHandler(async (req, res) => {
    const schema = z.object({ reason: z.string().trim().min(3).max(500) });
    const data = schema.parse(req.body);
    const enrollment = await rejectTrainingEnrollment(req.auth!.userId, String(req.params.id), data.reason);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/enrollments/:id/attendance',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.nativeEnum(DailyAttendanceStatus),
      remarks: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await markTrainingAttendance(req.auth!.userId, String(req.params.id), data);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/attendance/bulk',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      entries: z
        .array(
          z.object({
            enrollmentId: z.string().uuid(),
            status: z.nativeEnum(DailyAttendanceStatus),
            remarks: z.string().trim().max(300).optional(),
          })
        )
        .min(1),
    });
    const data = schema.parse(req.body);
    const results = [];
    for (const entry of data.entries) {
      const updated = await markTrainingAttendance(req.auth!.userId, entry.enrollmentId, {
        attendanceDate: data.attendanceDate,
        status: entry.status,
        remarks: entry.remarks,
      });
      results.push(updated);
    }
    res.json({ updatedCount: results.length, enrollments: results });
  })
);

managerRouter.post(
  '/training/tests/:testId/grade',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      practicalMarks: z.number().int().min(0).max(50),
      theoryMarks: z.number().int().min(0).max(30),
      disciplineMarks: z.number().int().min(0).max(20),
      result: z.nativeEnum(TrainingTestResult),
      extraDaysAdded: z.number().int().min(0).max(21).optional(),
      adminNotes: z.string().trim().max(600).optional(),
      closeAsFailed: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const enrollment = await gradeTrainingTest(req.auth!.userId, String(req.params.testId), data);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/enrollments/:id/drop-out',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      reason: z.string().trim().min(3).max(500),
    });
    const data = schema.parse(req.body);
    const enrollment = await markRookieDroppedOut(req.auth!.userId, String(req.params.id), data.reason);
    res.json({ enrollment });
  })
);

managerRouter.post(
  '/training/enrollments/:id/promote-junior',
  asyncHandler(async (req, res) => {
    const enrollment = await promoteEnrollmentToJunior(req.auth!.userId, String(req.params.id));
    res.json({ enrollment });
  })
);

managerRouter.patch(
  '/training/skills/:skillId',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      isTrainingAvailable: z.boolean(),
      trainingDays: z.number().int().min(0).max(120),
      minAttendancePct: z.number().int().min(50).max(100),
      trainingUnavailableReason: z.string().trim().max(400).nullable().optional(),
    });
    const data = schema.parse(req.body);
    const skill = await updateSkillTrainingConfig(req.auth!.userId, String(req.params.skillId), data);
    res.json({ skill });
  })
);

managerRouter.post(
  '/training/videos',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      skillId: z.string().uuid().nullable().optional(),
      title: z.string().trim().min(3).max(200),
      description: z.string().trim().max(500).optional(),
      channelName: z.string().trim().max(120).optional(),
      youtubeUrl: z.string().trim().min(5).max(300),
      durationLabel: z.string().trim().max(20).optional(),
      sortOrder: z.number().int().min(0).max(999).optional(),
      isRequired: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const video = await createTrainingVideo(req.auth!.userId, data);
    res.status(201).json({ video });
  })
);

managerRouter.delete(
  '/training/videos/:videoId',
  asyncHandler(async (req, res) => {
    const result = await deleteTrainingVideo(req.auth!.userId, String(req.params.videoId));
    res.json(result);
  })
);

// ── Revenue Analytics (City-Scoped or ALL) ────────────────────────────────
managerRouter.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const analytics = await computePlatformRevenueAnalytics({ cityFilter: activeCityFilter });
    res.json(analytics);
  })
);

// ── Worker Withdrawal Requests (Manager Approval Queue) ───────────────────
managerRouter.get(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const withdrawals = await listAdminWithdrawals(scopeAll ? null : activeCityFilter);
    res.json({ withdrawals, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/withdrawals/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['COMPLETED', 'FAILED']),
      utrNumber: z.string().trim().max(80).optional(),
      failureReason: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const withdrawal = await updateWithdrawalStatusAdmin({
      withdrawalId: String(req.params.id),
      adminId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      status: data.status,
      utrNumber: data.utrNumber,
      failureReason: data.failureReason,
    });
    res.json({ isDemo: true, withdrawal });
  })
);

// ── Cancelled Bookings & Advance Refund Approvals ─────────────────────────
managerRouter.get(
  '/cancellations',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const cancellations = await listManagerCancellations(scopeAll ? null : activeCityFilter);
    res.json({ cancellations, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/cancellations/:bookingId/refund',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['APPROVE_REFUND', 'CLOSE_NO_REFUND']),
      refundAmount: z.number().int().min(0).optional(),
      note: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const cancellation = await processCancellationRefund({
      bookingId: String(req.params.bookingId),
      reviewerId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      action: data.action,
      refundAmount: data.refundAmount,
      note: data.note,
    });
    res.json({ cancellation });
  })
);


// ── Support Complaints (Shared with Admin, City-Scoped for Manager) ─────────
managerRouter.get(
  '/complaints',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = await getManagerCityScope(req);
    const complaints = await prisma.supportComplaint.findMany({
      where: activeCityFilter
        ? {
            OR: [
              { booking: { city: { equals: activeCityFilter, mode: 'insensitive' } } },
              { againstWorker: { city: { equals: activeCityFilter, mode: 'insensitive' } } },
              { reporter: { city: { equals: activeCityFilter, mode: 'insensitive' } } },
            ],
          }
        : undefined,
      include: {
        booking: { select: { id: true, bookingCode: true, city: true, service: { select: { name: true } } } },
        reporter: { select: { fullName: true, email: true, role: true, city: true } },
        againstWorker: { include: { user: { select: { fullName: true, city: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ complaints });
  })
);

managerRouter.patch(
  '/complaints/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED']),
      resolutionNote: z.string().trim().max(1000).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.supportComplaint.update({
      where: { id: String(req.params.id) },
      data: {
        status: data.status,
        ...(data.resolutionNote !== undefined ? { resolutionNote: data.resolutionNote } : {}),
        ...(data.status === 'RESOLVED' || data.status === 'CLOSED'
          ? { resolvedById: req.auth!.userId, resolvedAt: new Date() }
          : {}),
      },
    });
    await recordAdminAudit({
      adminId: req.auth!.userId,
      action: `COMPLAINT_${data.status}`,
      targetType: 'SupportComplaint',
      targetId: updated.id,
      note: data.resolutionNote,
    });
    res.json({ complaint: updated });
  })
);

// ── Coupons & Offers (Shared with Admin) ──────────────────────────────────
managerRouter.get(
  '/coupons',
  asyncHandler(async (_req, res) => {
    const coupons = await listAdminCoupons();
    res.json({ coupons });
  })
);

const validityDateSchema = z.string().refine(
  (v) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(v.trim()),
  'Must be YYYY-MM-DD or ISO date-time'
);

managerRouter.post(
  '/coupons',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      code: z.string().trim().min(3).max(32),
      description: z.string().trim().min(2).max(200),
      targetScope: z.nativeEnum(CouponTargetScope).default(CouponTargetScope.SERVICE),
      applicablePlans: z.array(z.nativeEnum(SubscriptionTier)).optional(),
      isPublicBanner: z.boolean().optional(),
      discountType: z.nativeEnum(CouponDiscountType),
      discountValue: z.number().int().min(1).max(100000),
      maxDiscountInr: z.number().int().min(0).max(100000).optional(),
      minOrderInr: z.number().int().min(0).max(100000).optional(),
      usageLimit: z.number().int().min(1).max(1000000).optional(),
      perUserLimit: z.number().int().min(1).max(100).optional(),
      validFrom: validityDateSchema,
      validUntil: validityDateSchema,
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const coupon = await createAdminCoupon(req.auth!.userId, data);
    res.status(201).json({ coupon });
  })
);

managerRouter.patch(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      description: z.string().trim().min(2).max(200).optional(),
      targetScope: z.nativeEnum(CouponTargetScope).optional(),
      applicablePlans: z.array(z.nativeEnum(SubscriptionTier)).optional(),
      isPublicBanner: z.boolean().optional(),
      discountType: z.nativeEnum(CouponDiscountType).optional(),
      discountValue: z.number().int().min(1).max(100000).optional(),
      maxDiscountInr: z.number().int().min(0).max(100000).optional(),
      minOrderInr: z.number().int().min(0).max(100000).optional(),
      usageLimit: z.number().int().min(1).max(1000000).optional(),
      perUserLimit: z.number().int().min(1).max(100).optional(),
      validFrom: validityDateSchema.optional(),
      validUntil: validityDateSchema.optional(),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const coupon = await updateAdminCoupon(req.auth!.userId, String(req.params.id), data);
    res.json({ coupon });
  })
);

managerRouter.delete(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const result = await deleteAdminCoupon(req.auth!.userId, String(req.params.id));
    res.json(result);
  })
);

// ── Revenue Analytics (City-Scoped or ALL) ────────────────────────────────
managerRouter.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const analytics = await computePlatformRevenueAnalytics({ cityFilter: activeCityFilter });
    res.json(analytics);
  })
);

// ── Worker Withdrawal Requests (Manager Approval Queue) ───────────────────
managerRouter.get(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const withdrawals = await listAdminWithdrawals(scopeAll ? null : activeCityFilter);
    res.json({ withdrawals, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/withdrawals/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['COMPLETED', 'FAILED']),
      utrNumber: z.string().trim().max(80).optional(),
      failureReason: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const withdrawal = await updateWithdrawalStatusAdmin({
      withdrawalId: String(req.params.id),
      adminId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      status: data.status,
      utrNumber: data.utrNumber,
      failureReason: data.failureReason,
    });
    res.json({ isDemo: true, withdrawal });
  })
);

// ── Cancelled Bookings & Advance Refund Approvals ─────────────────────────
managerRouter.get(
  '/cancellations',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const cancellations = await listManagerCancellations(scopeAll ? null : activeCityFilter);
    res.json({ cancellations, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/cancellations/:bookingId/refund',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['APPROVE_REFUND', 'CLOSE_NO_REFUND']),
      refundAmount: z.number().int().min(0).optional(),
      note: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const cancellation = await processCancellationRefund({
      bookingId: String(req.params.bookingId),
      reviewerId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      action: data.action,
      refundAmount: data.refundAmount,
      note: data.note,
    });
    res.json({ cancellation });
  })
);

// ── B2B Society & Enterprise Operations (Moved from Admin -> Manager) ─────
managerRouter.get(
  '/b2b/overview',
  asyncHandler(async (_req, res) => {
    const overview = await managerCache.getOrSet('b2b:overview', OVERVIEW_TTL_MS, () =>
      getAdminB2BOverview()
    );
    res.json(overview);
  })
);

managerRouter.patch(
  '/b2b/contracts/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['ACTIVE', 'PAUSED', 'CANCELLED', 'PENDING_APPROVAL']),
      monthlyValueInr: z.number().int().min(0).optional(),
      adminNote: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const contract = await reviewB2BContract(String(req.params.id), data);
    res.json({ contract });
  })
);

managerRouter.post(
  '/b2b/work-orders/:id/assign',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      workerProfileIds: z.array(z.string().min(1)).min(1),
      adminNotes: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const workOrder = await assignWorkersToWorkOrder(String(req.params.id), data);
    res.json({ workOrder });
  })
);

managerRouter.patch(
  '/b2b/work-orders/:id/status',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
      adminNotes: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const workOrder = await updateAdminB2BWorkOrderStatus(String(req.params.id), data);
    res.json({ workOrder });
  })
);

managerRouter.patch(
  '/b2b/support/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
      adminReply: z.string().trim().min(1).max(1000),
    });
    const data = schema.parse(req.body);
    const ticket = await replyAdminB2BSupportTicket(String(req.params.id), data);
    res.json({ ticket });
  })
);

managerRouter.patch(
  '/b2b/invoices/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['PAID', 'UNPAID', 'CANCELLED']),
      paymentMethod: z.string().trim().max(80).optional(),
    });
    const data = schema.parse(req.body);
    const invoice = await markAdminB2BInvoicePaid(String(req.params.id), data);
    res.json({ invoice });
  })
);

// ── Emergency Dispatch (Shared with Admin, City-Scoped for Manager) ────────
managerRouter.get(
  '/emergency-bookings',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = await getManagerCityScope(req);
    const bookings = await prisma.booking.findMany({
      where: {
        subStatus: { in: ['emergency_admin_dispatch', 'emergency_dispatched'] },
        ...(activeCityFilter
          ? {
              OR: [
                { city: { contains: activeCityFilter, mode: 'insensitive' } },
                { city: { equals: 'Local City', mode: 'insensitive' } },
                { city: { equals: 'Detected Area', mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        service: true,
        category: true,
        customer: { select: { id: true, fullName: true, phone: true, email: true, city: true } },
        assignedWorker: {
          include: { user: { select: { id: true, fullName: true, phone: true } } },
        },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({ bookings: bookings.map(withEmergencyMeta) });
  })
);

managerRouter.get(
  '/emergency-bookings/:id',
  asyncHandler(async (req, res) => {
    const bundle = await getBookingDispatchBundle(String(req.params.id));
    res.json(bundle);
  })
);

managerRouter.post(
  '/emergency-bookings/:id/dispatch-worker',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      workerProfileId: z.string().uuid(),
      forceAssign: z.boolean().optional(),
      note: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await adminDispatchEmergencyWorker({
      adminId: req.auth!.userId,
      bookingId: String(req.params.id),
      workerProfileId: data.workerProfileId,
      forceAssign: data.forceAssign,
      adminNote: data.note,
    });
    res.json({ booking: updated });
  })
);

// ── All Bookings Management (Shared with Admin, City-Scoped for Manager) ──
managerRouter.get(
  '/bookings',
  asyncHandler(async (req, res) => {
    const { assignedCity, activeCityFilter } = getManagerCityScope(req);
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status && req.query.status !== 'ALL'
        ? req.query.status.trim().toUpperCase()
        : undefined;
    const statusWhere =
      rawStatus === 'DONE'
        ? { status: { in: [BookingStatus.COMPLETED, BookingStatus.CLOSED] } }
        : rawStatus === 'ACTIVE'
        ? {
            status: {
              in: [
                BookingStatus.SEARCHING,
                BookingStatus.PENDING_WORKER_ACCEPTANCE,
                BookingStatus.AWAITING_PAYMENT,
                BookingStatus.CONFIRMED,
                BookingStatus.ACCEPTED,
                BookingStatus.EN_ROUTE,
                BookingStatus.ARRIVED,
                BookingStatus.OTP_VERIFIED,
                BookingStatus.IN_PROGRESS,
              ],
            },
          }
        : rawStatus
        ? { status: rawStatus as BookingStatus }
        : {};
    const bookingMode =
      typeof req.query.bookingMode === 'string' && req.query.bookingMode && req.query.bookingMode !== 'ALL'
        ? (req.query.bookingMode.trim().toUpperCase() as BookingMode)
        : undefined;
    const isEmergencyOnly = req.query.isEmergency === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const andConditions: Prisma.BookingWhereInput[] = [];
    if (activeCityFilter) {
      andConditions.push({
        OR: [
          { city: { contains: activeCityFilter, mode: 'insensitive' } },
          { city: { equals: 'Local City', mode: 'insensitive' } },
          { city: { equals: 'Detected Area', mode: 'insensitive' } },
        ],
      });
    }
    if (search) {
      andConditions.push({
        OR: [
          { bookingCode: { contains: search, mode: 'insensitive' } },
          { city: { contains: search, mode: 'insensitive' } },
          { service: { name: { contains: search, mode: 'insensitive' } } },
          { customer: { fullName: { contains: search, mode: 'insensitive' } } },
          { assignedWorker: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    }

    const bookings = await prisma.booking.findMany({
      where: {
        ...statusWhere,
        ...(bookingMode ? { bookingMode } : {}),
        ...(isEmergencyOnly ? { subStatus: { in: ['emergency_admin_dispatch', 'emergency_dispatched'] } } : {}),
        ...(andConditions.length > 0 ? { AND: andConditions } : {}),
      },
      include: {
        service: true,
        category: true,
        customer: { select: { id: true, fullName: true, phone: true, email: true, city: true } },
        assignedWorker: {
          include: { user: { select: { id: true, fullName: true, phone: true } } },
        },
        quotations: { orderBy: { version: 'desc' } },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({
      assignedCity,
      activeCityFilter,
      bookings: bookings.map(withEmergencyMeta),
    });
  })
);

managerRouter.get(
  '/bookings/:id',
  asyncHandler(async (req, res) => {
    const bundle = await getBookingDispatchBundle(String(req.params.id));
    res.json(bundle);
  })
);

managerRouter.post(
  '/bookings/:id/dispatch-worker',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      workerProfileId: z.string().uuid(),
      forceAssign: z.boolean().optional(),
      note: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await adminDispatchEmergencyWorker({
      adminId: req.auth!.userId,
      bookingId: String(req.params.id),
      workerProfileId: data.workerProfileId,
      forceAssign: data.forceAssign,
      adminNote: data.note,
    });
    res.json({ booking: updated });
  })
);

managerRouter.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  })
);

// ── Customer Service & Subscription-Wise Activity Ledger ──────────────────
managerRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const cacheKey = `activity:${activeCityFilter || 'ALL'}:${JSON.stringify(req.query)}`;
    const result = await managerCache.getOrSet(cacheKey, DASHBOARD_TTL_MS, () =>
      getActivityLedger({
        activeCityFilter,
        fromDate: typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate) ? new Date(`${req.query.fromDate}T00:00:00.000Z`) : undefined,
        toDate: typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate) ? new Date(`${req.query.toDate}T23:59:59.999Z`) : undefined,
        categorySlug: typeof req.query.categorySlug === 'string' && req.query.categorySlug && req.query.categorySlug !== 'ALL' ? req.query.categorySlug : undefined,
        subscriptionTier: typeof req.query.subscriptionTier === 'string' && req.query.subscriptionTier && req.query.subscriptionTier !== 'ALL' ? req.query.subscriptionTier.toUpperCase() : undefined,
        status: typeof req.query.status === 'string' && req.query.status && req.query.status !== 'ALL' ? req.query.status : undefined,
        paymentMethod: typeof req.query.paymentMethod === 'string' && req.query.paymentMethod && req.query.paymentMethod !== 'ALL' ? req.query.paymentMethod : undefined,
        bookingMode: typeof req.query.bookingMode === 'string' && req.query.bookingMode && req.query.bookingMode !== 'ALL' ? req.query.bookingMode : undefined,
        search: typeof req.query.search === 'string' ? req.query.search.trim() : '',
      })
    );
    res.json(result);
  })
);

// ── Revenue Analytics (City-Scoped or ALL) ────────────────────────────────
managerRouter.get(
  '/analytics',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const analytics = await computePlatformRevenueAnalytics({ cityFilter: activeCityFilter });
    res.json(analytics);
  })
);

// ── Worker Withdrawal Requests (Manager Approval Queue) ───────────────────
managerRouter.get(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const withdrawals = await listAdminWithdrawals(scopeAll ? null : activeCityFilter);
    res.json({ withdrawals, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/withdrawals/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['COMPLETED', 'FAILED']),
      utrNumber: z.string().trim().max(80).optional(),
      failureReason: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const withdrawal = await updateWithdrawalStatusAdmin({
      withdrawalId: String(req.params.id),
      adminId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      status: data.status,
      utrNumber: data.utrNumber,
      failureReason: data.failureReason,
    });
    res.json({ isDemo: true, withdrawal });
  })
);

// ── Cancelled Bookings & Advance Refund Approvals ─────────────────────────
managerRouter.get(
  '/cancellations',
  asyncHandler(async (req, res) => {
    const { activeCityFilter } = getManagerCityScope(req);
    const scopeAll = String(req.query.city || '').toUpperCase() === 'ALL';
    const cancellations = await listManagerCancellations(scopeAll ? null : activeCityFilter);
    res.json({ cancellations, activeCityFilter: scopeAll ? 'ALL' : activeCityFilter || 'ALL' });
  })
);

managerRouter.patch(
  '/cancellations/:bookingId/refund',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['APPROVE_REFUND', 'CLOSE_NO_REFUND']),
      refundAmount: z.number().int().min(0).optional(),
      note: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const cancellation = await processCancellationRefund({
      bookingId: String(req.params.bookingId),
      reviewerId: req.auth!.userId,
      reviewerRole: 'MANAGER',
      action: data.action,
      refundAmount: data.refundAmount,
      note: data.note,
    });
    res.json({ cancellation });
  })
);
