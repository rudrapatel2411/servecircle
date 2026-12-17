import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  AccountStatus,
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  CouponDiscountType,
  DemoPaymentStatus,
  NotificationPriority,
  Prisma,
  SkillApprovalStatus,
  SubscriptionTier,
  UserRole,
  WorkerLevel,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { recordAdminAudit } from '../services/auditService.js';
import { getMatchingConfig, updatePlatformConfig } from '../services/configService.js';
import { evaluateWorkerFastEligibility } from '../services/presenceService.js';
import {
  listWarrantyClaimsForAdmin,
  resolveWarrantyClaim,
  waiveWorkerStrikesAndCooldown,
} from '../services/warrantyService.js';
import {
  createAdminCoupon,
  deleteAdminCoupon,
  listAdminCoupons,
  updateAdminCoupon,
} from '../services/couponService.js';
import { adminDispatchEmergencyWorker } from '../services/bookingService.js';
import { haversineDistanceKm } from '../services/geoService.js';
import { enqueueNotificationOutbox, flushNotificationOutbox } from '../services/outboxService.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole(UserRole.ADMIN));


// ── Manager Accounts (City-Scoped Assessment & Training Leads) ────────────
const createManagerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  phone: z.string().trim().min(10, 'Valid phone number is required').max(20),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100),
  city: z.string().trim().min(2, 'City is required').max(80),
});

const updateManagerSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  accountStatus: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(),
});

adminRouter.get(
  '/managers',
  asyncHandler(async (_req, res) => {
    const managers = await prisma.user.findMany({
      where: { role: UserRole.MANAGER },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        city: true,
        accountStatus: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ managers });
  })
);

adminRouter.post(
  '/managers',
  asyncHandler(async (req, res) => {
    const data = createManagerSchema.parse(req.body);
    const normalizedPhone = data.phone.replace(/\s+/g, '');

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email: data.email }, { phone: normalizedPhone }],
      },
    });
    if (existing) {
      throw new AppError(409, 'Email or phone is already registered to another account', 'DUPLICATE_ACCOUNT');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const manager = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName: data.fullName,
          email: data.email,
          phone: normalizedPhone,
          passwordHash,
          role: UserRole.MANAGER,
          accountStatus: AccountStatus.ACTIVE,
          city: data.city,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          city: true,
          accountStatus: true,
          createdAt: true,
        },
      });

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'CREATE_MANAGER',
          targetType: 'User',
          targetId: created.id,
          newState: { email: created.email, city: created.city },
        },
        tx
      );

      return created;
    });

    res.status(201).json({ manager });
  })
);

adminRouter.patch(
  '/managers/:id',
  asyncHandler(async (req, res) => {
    const data = updateManagerSchema.parse(req.body);
    const targetId = String(req.params.id);

    const existing = await prisma.user.findFirst({
      where: { id: targetId, role: UserRole.MANAGER },
    });
    if (!existing) {
      throw new AppError(404, 'Manager account not found', 'NOT_FOUND');
    }

    const manager = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: targetId },
        data: {
          ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
          ...(data.city !== undefined ? { city: data.city } : {}),
          ...(data.accountStatus !== undefined ? { accountStatus: data.accountStatus as AccountStatus } : {}),
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          city: true,
          accountStatus: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'UPDATE_MANAGER',
          targetType: 'User',
          targetId: updated.id,
          newState: data,
        },
        tx
      );

      return updated;
    });

    res.json({ manager });
  })
);


adminRouter.get(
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

adminRouter.patch(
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

// ── Bookings, Matching Diagnostics & Operational Controls ─────────────────
function withEmergencyMeta<T extends { subStatus?: string | null; workflowState?: unknown }>(b: T) {
  const wf = (b.workflowState as Record<string, unknown> | null) || {};
  const isEmergency =
    b.subStatus === 'emergency_admin_dispatch' ||
    b.subStatus === 'emergency_dispatched' ||
    Boolean(wf.isEmergency);
  return {
    ...b,
    isEmergency,
    emergencyScenario: typeof wf.emergencyScenario === 'string' ? wf.emergencyScenario : null,
  };
}

adminRouter.get(
  '/bookings',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const bookingMode = typeof req.query.bookingMode === 'string' && req.query.bookingMode ? req.query.bookingMode : undefined;
    const categorySlug = typeof req.query.categorySlug === 'string' && req.query.categorySlug ? req.query.categorySlug : undefined;
    const serviceSlug = typeof req.query.serviceSlug === 'string' && req.query.serviceSlug ? req.query.serviceSlug : undefined;
    const isEmergencyOnly = req.query.isEmergency === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const rawLimit = Number(req.query.limit);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : 100;
    const isSummary = req.query.summary === '1';

    const where = {
      ...(status ? { status: status as BookingStatus } : {}),
      ...(bookingMode ? { bookingMode: bookingMode as BookingMode } : {}),
      ...(isEmergencyOnly ? { subStatus: { in: ['emergency_admin_dispatch', 'emergency_dispatched'] } } : {}),
      ...(categorySlug ? { category: { slug: categorySlug } } : {}),
      ...(serviceSlug ? { service: { slug: serviceSlug } } : {}),
      ...(search
        ? {
            OR: [
              { bookingCode: { contains: search, mode: 'insensitive' as const } },
              { service: { name: { contains: search, mode: 'insensitive' as const } } },
              { customer: { fullName: { contains: search, mode: 'insensitive' as const } } },
              { assignedWorker: { user: { fullName: { contains: search, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
    };

    if (isSummary) {
      const bookings = await prisma.booking.findMany({
        where,
        select: {
          id: true,
          bookingCode: true,
          status: true,
          subStatus: true,
          createdAt: true,
          updatedAt: true,
          service: { select: { id: true, name: true } },
          customer: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take,
      });
      res.json({ bookings });
      return;
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        service: { select: { id: true, slug: true, name: true } },
        category: { select: { id: true, slug: true, name: true } },
        requiredSkill: { select: { id: true, name: true } },
        customer: { select: { id: true, fullName: true, email: true, phone: true } },
        assignedWorker: {
          include: { user: { select: { id: true, fullName: true, phone: true } } },
        },
        matchingSession: true,
        workerRequests: {
          include: {
            workerProfile: {
              include: { user: { select: { fullName: true } } },
            },
          },
        },
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take,
    });

    res.json({ bookings: bookings.map(withEmergencyMeta) });
  })
);

adminRouter.get(
  '/bookings/:id',
  asyncHandler(async (req, res) => {
    const bookingId = String(req.params.id);
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        category: true,
        requiredSkill: true,
        customer: { select: { id: true, fullName: true, email: true, phone: true, city: true } },
        assignedWorker: {
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true } },
            approvedSkills: { include: { skill: true } },
          },
        },
        matchingSession: true,
        workerRequests: {
          include: {
            workerProfile: {
              include: { user: { select: { id: true, fullName: true, phone: true } } },
            },
          },
          orderBy: { notifiedAt: 'asc' },
        },
        statusHistory: { orderBy: { createdAt: 'asc' } },
        quotations: { orderBy: { version: 'desc' } },
        proofs: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'desc' } },
        earningLedger: true,
        review: true,
        cancellation: true,
        complaints: true,
        otpRecord: {
          select: {
            attempts: true,
            maxAttempts: true,
            expiresAt: true,
            verifiedAt: true,
            lockedUntil: true,
          },
        },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

    // Compute live diagnostic & dispatch roster with full live operational details
    const matchingCfg = await getMatchingConfig();
    const now = new Date();
    const allWorkers = await prisma.workerProfile.findMany({
      where: {
        OR: [
          ...(booking.assignedWorkerId ? [{ id: booking.assignedWorkerId }] : []),
          {
            approvedSkills: {
              some: {
                approvalStatus: SkillApprovalStatus.ACTIVE,
                currentLevel: WorkerLevel.SENIOR,
              },
            },
          },
        ],
      },
      include: {
        user: { select: { id: true, fullName: true, phone: true, email: true, accountStatus: true } },
        approvedSkills: {
          include: { skill: { include: { category: { select: { id: true, name: true } } } } },
        },
      },
      take: 500,
    });

    const requestByWorkerId = new Map(booking.workerRequests.map((r) => [r.workerProfileId, r]));
    const workerDiagnostics = allWorkers
      .map((w) => {
        const reqRecord = requestByWorkerId.get(w.id);
        const evalRes = evaluateWorkerFastEligibility({
          worker: w,
          requiredSkillId: booking.requiredSkillId,
          targetLat: booking.latitude,
          targetLng: booking.longitude,
          maxRadiusKm: 15,
          now,
          requireLiveSocket: matchingCfg.requireLiveSocket !== false,
          maxLocationAccuracyM: matchingCfg.maxLocationAccuracyM ?? 5000,
        });
        const exactSkill = w.approvedSkills.find(
          (s) => s.skillId === booking.requiredSkillId && s.approvalStatus === SkillApprovalStatus.ACTIVE
        );
        const categorySkill = w.approvedSkills.find(
          (s) => s.skill?.categoryId === booking.categoryId && s.approvalStatus === SkillApprovalStatus.ACTIVE
        );
        const rawDistKm =
          evalRes.distanceKm ??
          (w.latitude != null && w.longitude != null
            ? haversineDistanceKm(w.latitude, w.longitude, booking.latitude, booking.longitude)
            : null);
        const etaMin = rawDistKm != null ? Math.max(2, Math.round((rawDistKm / 24) * 60)) : null;

        return {
          workerProfileId: w.id,
          userId: w.user.id,
          workerCode: w.workerCode,
          fullName: w.user.fullName,
          phone: w.user.phone,
          email: w.user.email,
          city: w.city,
          accountStatus: w.user.accountStatus,
          dutyStatus: w.dutyStatus,
          isReadyToGo: w.isReadyToGo,
          isOccupied: w.isOccupied,
          activeFastBookingId: w.activeFastBookingId,
          socketConnected: w.socketConnected,
          locationPermissionState: w.locationPermissionState,
          locationUpdatedAt: w.locationUpdatedAt,
          latitude: w.latitude,
          longitude: w.longitude,
          etaMin,
          ratingAvg: w.ratingAvg,
          completedBookingsCount: w.completedBookingsCount,
          hasExactSkill: Boolean(exactSkill),
          hasCategorySkill: Boolean(categorySkill),
          matchedSkillName: exactSkill?.skill?.name || categorySkill?.skill?.name || null,
          requestStatus: reqRecord?.status ?? 'NOT_NOTIFIED',
          distanceKm: rawDistKm,
          skillLevel: exactSkill?.currentLevel || categorySkill?.currentLevel || evalRes.skillLevel || null,
          eligibleNow: evalRes.eligible,
          eligible: evalRes.eligible,
          reasons: evalRes.reasons,
        };
      })
      .sort((a, b) => {
        if (a.hasExactSkill !== b.hasExactSkill) return a.hasExactSkill ? -1 : 1;
        if (a.hasCategorySkill !== b.hasCategorySkill) return a.hasCategorySkill ? -1 : 1;
        if (a.isOccupied !== b.isOccupied) return a.isOccupied ? 1 : -1;
        if (a.dutyStatus === 'online' && b.dutyStatus !== 'online') return -1;
        if (b.dutyStatus === 'online' && a.dutyStatus !== 'online') return 1;
        const da = a.distanceKm ?? 9999;
        const db = b.distanceKm ?? 9999;
        return da - db;
      });

    res.json({ booking: withEmergencyMeta(booking), workerDiagnostics });
  })
);

adminRouter.post(
  '/bookings/:id/dispatch-worker',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      workerProfileId: z.string().uuid(),
      forceAssign: z.boolean().optional(),
      adminNote: z.string().trim().max(300).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await adminDispatchEmergencyWorker({
      adminId: req.auth!.userId,
      bookingId: String(req.params.id),
      workerProfileId: body.workerProfileId,
      forceAssign: body.forceAssign,
      adminNote: body.adminNote,
    });
    await recordAdminAudit({
      adminId: req.auth!.userId,
      action: 'ADMIN_DIRECT_WORKER_DISPATCH',
      targetType: 'Booking',
      targetId: updated.id,
      newState: {
        assignedWorkerId: body.workerProfileId,
        forceAssign: Boolean(body.forceAssign),
        subStatus: updated.subStatus,
      },
    });
    res.json({ booking: withEmergencyMeta(updated) });
  })
);

// ── Platform, Catalog & Subscription Entitlement Configuration ────────────
adminRouter.get(
  '/configs',
  asyncHandler(async (_req, res) => {
    const configs = await prisma.platformConfig.findMany({ orderBy: { key: 'asc' } });
    res.json({ configs });
  })
);

adminRouter.put(
  '/configs/:key',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      value: z.record(z.string(), z.unknown()),
      description: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const updated = await updatePlatformConfig(
      String(req.params.key),
      data.value as Prisma.InputJsonValue,
      req.auth!.userId,
      data.description
    );
    res.json({ config: updated });
  })
);

adminRouter.get(
  '/catalog-config',
  asyncHandler(async (_req, res) => {
    const [plans, services, categories] = await Promise.all([
      prisma.subscriptionPlan.findMany({ orderBy: { monthlyPriceInr: 'asc' } }),
      prisma.serviceCatalogItem.findMany({
        include: {
          category: { select: { id: true, slug: true, name: true } },
          requiredSkill: { select: { id: true, name: true } },
          planEntitlements: {
            include: { plan: { select: { id: true, code: true, name: true } } },
          },
        },
        orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      }),
      prisma.serviceCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);
    res.json({ plans, services, categories });
  })
);

adminRouter.patch(
  '/catalog-config/services/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      defaultBookingMode: z.nativeEnum(BookingMode).optional(),
      allowFast: z.boolean().optional(),
      allowAdvance: z.boolean().optional(),
      isAdvanceOriented: z.boolean().optional(),
      standardPrice: z.number().int().min(1).optional(),
      premiumPrice: z.number().int().min(1).optional(),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const serviceId = String(req.params.id);
    const prev = await prisma.serviceCatalogItem.findUnique({ where: { id: serviceId } });
    if (!prev) throw new AppError(404, 'Service not found', 'SERVICE_NOT_FOUND');

    const updated = await prisma.serviceCatalogItem.update({
      where: { id: serviceId },
      data,
    });

    await recordAdminAudit({
      adminId: req.auth!.userId,
      action: 'SERVICE_CONFIG_UPDATED',
      targetType: 'ServiceCatalogItem',
      targetId: serviceId,
      previousState: { allowFast: prev.allowFast, allowAdvance: prev.allowAdvance, defaultBookingMode: prev.defaultBookingMode },
      newState: data as Prisma.InputJsonValue,
    });

    res.json({ service: updated });
  })
);

adminRouter.put(
  '/catalog-config/entitlements',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      planCode: z.nativeEnum(SubscriptionTier),
      serviceId: z.string().uuid(),
      canAccessService: z.boolean(),
      allowFast: z.boolean(),
      allowAdvance: z.boolean(),
      ultraFastUnlocked: z.boolean().default(false),
      notes: z.string().trim().max(300).optional(),
    });
    const data = schema.parse(req.body);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { code: data.planCode } });
    if (!plan) throw new AppError(404, 'Plan not found', 'PLAN_NOT_FOUND');

    const entitlement = await prisma.planServiceEntitlement.upsert({
      where: { planId_serviceId: { planId: plan.id, serviceId: data.serviceId } },
      update: {
        canAccessService: data.canAccessService,
        allowFast: data.allowFast,
        allowAdvance: data.allowAdvance,
        ultraFastUnlocked: data.ultraFastUnlocked,
        notes: data.notes,
      },
      create: {
        planId: plan.id,
        serviceId: data.serviceId,
        canAccessService: data.canAccessService,
        allowFast: data.allowFast,
        allowAdvance: data.allowAdvance,
        ultraFastUnlocked: data.ultraFastUnlocked,
        notes: data.notes,
      },
    });

    await recordAdminAudit({
      adminId: req.auth!.userId,
      action: 'PLAN_ENTITLEMENT_UPDATED',
      targetType: 'PlanServiceEntitlement',
      targetId: entitlement.id,
      newState: data as Prisma.InputJsonValue,
    });

    res.json({ entitlement });
  })
);

// ── Demo Payments, Refunds, Complaints, Reviews & Analytics ───────────────
adminRouter.get(
  '/payments',
  asyncHandler(async (_req, res) => {
    const [payments, ledgers] = await Promise.all([
      prisma.demoPayment.findMany({
        include: {
          booking: { select: { bookingCode: true, status: true, service: { select: { name: true } } } },
          customer: { select: { fullName: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.workerEarningLedger.findMany({
        include: {
          booking: { select: { bookingCode: true, service: { select: { name: true } } } },
          workerProfile: { include: { user: { select: { fullName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    res.json({ isDemo: true, payments, ledgers });
  })
);

adminRouter.post(
  '/payments/:id/refund',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      amount: z.number().int().min(1).optional(),
      reason: z.string().trim().min(3).max(300).default('Admin demo refund'),
    });
    const data = schema.parse(req.body || {});
    const paymentId = String(req.params.id);

    const payment = await prisma.demoPayment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new AppError(404, 'Payment record not found', 'NOT_FOUND');
    if (payment.status !== DemoPaymentStatus.SUCCEEDED) {
      throw new AppError(409, 'Only SUCCEEDED demo payments can be refunded', 'INVALID_STATE');
    }

    const refundAmount = data.amount && data.amount <= payment.amount ? data.amount : payment.amount;
    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.demoPayment.update({
        where: { id: payment.id },
        data: {
          status: DemoPaymentStatus.REFUNDED,
          refundedAt: new Date(),
          refundAmount,
        },
      });
      await tx.booking.update({
        where: { id: payment.bookingId },
        data: { paymentStatus: BookingPaymentStatus.REFUNDED },
      });
      await recordAdminAudit(
        {
          adminId: req.auth!.userId,
          action: 'DEMO_PAYMENT_REFUNDED',
          targetType: 'DemoPayment',
          targetId: payment.id,
          newState: { refundAmount, reason: data.reason },
        },
        tx
      );
      return p;
    });

    res.json({ isDemo: true, payment: updated });
  })
);

adminRouter.get(
  '/complaints',
  asyncHandler(async (_req, res) => {
    const complaints = await prisma.supportComplaint.findMany({
      include: {
        booking: { select: { id: true, bookingCode: true, service: { select: { name: true } } } },
        reporter: { select: { fullName: true, email: true, role: true } },
        againstWorker: { include: { user: { select: { fullName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ complaints });
  })
);

adminRouter.patch(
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

adminRouter.get(
  '/reviews',
  asyncHandler(async (_req, res) => {
    const reviews = await prisma.bookingReview.findMany({
      include: {
        booking: { select: { bookingCode: true, service: { select: { name: true } } } },
        customer: { select: { fullName: true } },
        workerProfile: { include: { user: { select: { fullName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ reviews });
  })
);

adminRouter.patch(
  '/reviews/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      isVisible: z.boolean(),
      moderationNote: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const review = await prisma.bookingReview.update({
      where: { id: String(req.params.id) },
      data: {
        isVisible: data.isVisible,
        moderatedById: req.auth!.userId,
        moderationNote: data.moderationNote,
      },
    });
    res.json({ review });
  })
);

adminRouter.get(
  '/analytics',
  asyncHandler(async (_req, res) => {
    const [
      totalBookings,
      completedBookings,
      searchingBookings,
      cancelledBookings,
      noWorkerBookings,
      onlineWorkers,
      approvedWorkers,
      openComplaints,
      totalCustomers,
      revenueAgg,
      recentBookings,
    ] = await Promise.all([
      prisma.booking.count(),
      prisma.booking.count({ where: { status: { in: [BookingStatus.COMPLETED, BookingStatus.CLOSED] } } }),
      prisma.booking.count({ where: { status: BookingStatus.SEARCHING } }),
      prisma.booking.count({ where: { status: BookingStatus.CANCELLED } }),
      prisma.booking.count({ where: { status: BookingStatus.NO_WORKER_FOUND } }),
      prisma.workerProfile.count({ where: { dutyStatus: 'online', isReadyToGo: true } }),
      prisma.workerProfile.count({ where: { isApprovedWorker: true } }),
      prisma.supportComplaint.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] } } }),
      prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
      prisma.demoPayment.aggregate({
        where: { status: DemoPaymentStatus.SUCCEEDED },
        _sum: { amount: true },
      }),
      prisma.booking.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
          service: { select: { name: true } },
          customer: { select: { fullName: true } },
          assignedWorker: { include: { user: { select: { fullName: true } } } },
        },
      }),
    ]);

    const successRate =
      totalBookings > 0 ? Math.round(((totalBookings - noWorkerBookings - cancelledBookings) / totalBookings) * 100) : 100;

    res.json({
      stats: {
        totalBookings,
        completedBookings,
        searchingBookings,
        cancelledBookings,
        noWorkerBookings,
        onlineWorkers,
        approvedWorkers,
        openComplaints,
        totalCustomers,
        demoRevenueInr: revenueAgg._sum.amount ?? 0,
        successRate,
      },
      recentBookings,
    });
  })
);

adminRouter.post(
  '/notifications/broadcast',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(120),
      message: z.string().trim().min(2).max(1000),
      type: z.enum(['broadcast', 'promotion', 'alert', 'system']).default('broadcast'),
      audience: z.enum(['all', 'customers', 'workers', 'b2b']).default('all'),
    });
    const data = schema.parse(req.body);

    const roleFilter =
      data.audience === 'customers'
        ? [UserRole.CUSTOMER]
        : data.audience === 'workers'
        ? [UserRole.WORKER]
        : data.audience === 'b2b'
        ? [UserRole.B2B]
        : [UserRole.CUSTOMER, UserRole.WORKER, UserRole.B2B];

    const users = await prisma.user.findMany({
      where: { role: { in: roleFilter } },
      select: { id: true },
    });

    const batchId = crypto.randomBytes(4).toString('hex');
    await prisma.$transaction(async (tx) => {
      for (const u of users) {
        await enqueueNotificationOutbox(
          {
            userId: u.id,
            eventType: 'notification:new',
            room: `user:${u.id}`,
            priority: data.type === 'alert' ? NotificationPriority.HIGH : NotificationPriority.NORMAL,
            title: data.title,
            message: data.message,
            category: data.type,
            payload: { title: data.title, message: data.message, type: data.type },
            dedupeKey: `broadcast:${batchId}:${u.id}`,
          },
          tx
        );
      }
    });

    await flushNotificationOutbox();
    res.status(201).json({ sentCount: users.length });
  })
);

adminRouter.get(
  '/warranty-claims',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const claims = await listWarrantyClaimsForAdmin(status);
    res.json({ claims });
  })
);

adminRouter.post(
  '/warranty-claims/:id/resolve',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['APPROVED', 'REWORK_ASSIGNED', 'SETTLED', 'REJECTED']),
      adminNote: z.string().trim().min(3).max(500),
    });
    const data = schema.parse(req.body);
    const claim = await resolveWarrantyClaim({
      claimId: String(req.params.id),
      adminId: req.auth!.userId,
      status: data.status,
      adminNote: data.adminNote,
    });
    res.json({ claim });
  })
);

adminRouter.post(
  '/workers/:workerProfileId/waive-strikes',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      note: z.string().trim().min(3).max(300).default('Cleared by Admin'),
    });
    const data = schema.parse(req.body || {});
    const worker = await waiveWorkerStrikesAndCooldown({
      workerProfileId: String(req.params.workerProfileId),
      adminId: req.auth!.userId,
      note: data.note,
    });
    res.json({ worker });
  })
);

// ============================================================================
// ADMIN B2B PORTAL OPERATIONS
// ============================================================================

// ── Rookie Training Academy & Operations ──────────────────────────────────
// ── Social-Media Promo Coupons (Admin-Only Management) ────────────────────

adminRouter.get(
  '/coupons',
  asyncHandler(async (_req, res) => {
    const coupons = await listAdminCoupons();
    res.json({ coupons });
  })
);

adminRouter.post(
  '/coupons',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      code: z.string().trim().min(3).max(32),
      description: z.string().trim().min(2).max(200),
      discountType: z.nativeEnum(CouponDiscountType),
      discountValue: z.number().int().min(1).max(100000),
      maxDiscountInr: z.number().int().min(0).max(100000).optional(),
      minOrderInr: z.number().int().min(0).max(100000).optional(),
      usageLimit: z.number().int().min(1).max(1000000).optional(),
      perUserLimit: z.number().int().min(1).max(100).optional(),
      validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const coupon = await createAdminCoupon(req.auth!.userId, data);
    res.status(201).json({ coupon });
  })
);

adminRouter.patch(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      description: z.string().trim().min(2).max(200).optional(),
      discountType: z.nativeEnum(CouponDiscountType).optional(),
      discountValue: z.number().int().min(1).max(100000).optional(),
      maxDiscountInr: z.number().int().min(0).max(100000).optional(),
      minOrderInr: z.number().int().min(0).max(100000).optional(),
      usageLimit: z.number().int().min(1).max(1000000).optional(),
      perUserLimit: z.number().int().min(1).max(100).optional(),
      validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const coupon = await updateAdminCoupon(req.auth!.userId, String(req.params.id), data);
    res.json({ coupon });
  })
);

adminRouter.delete(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const result = await deleteAdminCoupon(req.auth!.userId, String(req.params.id));
    res.json(result);
  })
);
