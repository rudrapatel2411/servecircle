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
  CouponTargetScope,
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
import {
  getAdminSubscriptionsOverview,
  invalidateSubscriptionConfigCaches,
  updateAdminSubscriptionPlan,
} from '../services/subscriptionService.js';
import { invalidateSubscriptionPlansCache } from './subscriptionRoutes.js';
import { invalidateCatalogRouteCache } from './catalogRoutes.js';
import { invalidateCatalogMapsCache } from '../lib/catalogLookup.js';
import {
  listAdminWithdrawals,
  listManagerCancellations,
  processCancellationRefund,
  updateWithdrawalStatusAdmin,
} from '../services/workerPayoutService.js';
import { computePlatformRevenueAnalytics } from '../services/analyticsService.js';
import { adminDispatchEmergencyWorker, getActivityLedger, getBookingDispatchBundle } from '../services/bookingService.js';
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
    const bundle = await getBookingDispatchBundle(String(req.params.id));
    res.json(bundle);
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

adminRouter.post(
  '/bookings/:id/acknowledge-emergency',
  asyncHandler(async (req, res) => {
    const bookingId = String(req.params.id);
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    const wf = (booking.workflowState as Record<string, unknown> | null) || {};
    const nowIso = new Date().toISOString();
    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        workflowState: {
          ...wf,
          emergencyAcknowledgedAt: wf.emergencyAcknowledgedAt || nowIso,
          emergencyAcknowledgedById: req.auth!.userId,
          ...(note ? { emergencyAckNote: note } : {}),
        },
      },
    });
    await prisma.bookingStatusHistory.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        note: `Emergency acknowledged by Admin${note ? `: ${note}` : ''} (separate from worker dispatch).`,
      },
    });
    res.json({ booking: withEmergencyMeta(updated) });
  })
);

adminRouter.post(
  '/bookings/:id/extend-duration',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      extraMinutes: z.number().int().min(15).max(1440),
      reason: z.string().trim().min(3).max(300),
    });
    const data = schema.parse(req.body);
    const bookingId = String(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    const wf = (booking.workflowState as Record<string, unknown> | null) || {};
    const prevExt = typeof wf.durationExtensionMin === 'number' ? wf.durationExtensionMin : 0;
    const nextExt = prevExt + data.extraMinutes;
    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        workflowState: {
          ...wf,
          durationExtensionMin: nextExt,
          lastExtensionReason: data.reason,
          lastExtensionApprovedAt: new Date().toISOString(),
          lastExtensionApprovedById: req.auth!.userId,
        },
      },
    });
    await prisma.bookingStatusHistory.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        note: `Duration extended by +${data.extraMinutes} min (total extension: ${nextExt} min). Reason: ${data.reason}`,
      },
    });
    res.json({ booking: updated, durationExtensionMin: nextExt });
  })
);

adminRouter.post(
  '/bookings/:id/revise-eta',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      revisedEtaMin: z.number().int().min(5).max(360),
      reason: z.string().trim().min(3).max(300).optional(),
    });
    const data = schema.parse(req.body);
    const bookingId = String(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    const wf = (booking.workflowState as Record<string, unknown> | null) || {};
    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        workflowState: {
          ...wf,
          revisedEtaMin: data.revisedEtaMin,
          revisedEtaReason: data.reason || 'Traffic / weather / route update',
          revisedEtaUpdatedAt: new Date().toISOString(),
        },
      },
    });
    await prisma.bookingStatusHistory.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actorId: req.auth!.userId,
        actorRole: 'ADMIN',
        note: `ETA revised to ${data.revisedEtaMin} min${data.reason ? ` (${data.reason})` : ''}.`,
      },
    });
    res.json({ booking: updated });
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
    invalidateCatalogRouteCache();
    invalidateCatalogMapsCache();
    invalidateSubscriptionConfigCaches();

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
    invalidateCatalogRouteCache();
    invalidateSubscriptionConfigCaches();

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
    const [payments, ledgers, withdrawals] = await Promise.all([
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
      listAdminWithdrawals(),
    ]);
    res.json({ isDemo: true, payments, ledgers, withdrawals });
  })
);

adminRouter.patch(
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
      reviewerRole: 'ADMIN',
      status: data.status,
      utrNumber: data.utrNumber,
      failureReason: data.failureReason,
    });
    res.json({ isDemo: true, withdrawal });
  })
);

adminRouter.get(
  '/cancellations',
  asyncHandler(async (_req, res) => {
    const cancellations = await listManagerCancellations(null);
    res.json({ cancellations });
  })
);

adminRouter.patch(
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
      reviewerRole: 'ADMIN',
      action: data.action,
      refundAmount: data.refundAmount,
      note: data.note,
    });
    res.json({ cancellation });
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
    const analytics = await computePlatformRevenueAnalytics({});
    res.json(analytics);
  })
);

adminRouter.post(
  '/notifications/broadcast',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(120),
      message: z.string().trim().min(2).max(1000),
      type: z.enum(['broadcast', 'promotion', 'alert', 'system']).default('broadcast'),
      audience: z.enum(['all', 'customers', 'workers', 'managers', 'b2b']).default('all'),
    });
    const data = schema.parse(req.body);

    const roleFilter =
      data.audience === 'customers'
        ? [UserRole.CUSTOMER]
        : data.audience === 'workers'
        ? [UserRole.WORKER]
        : data.audience === 'managers'
        ? [UserRole.MANAGER]
        : data.audience === 'b2b'
        ? [UserRole.B2B]
        : [UserRole.CUSTOMER, UserRole.WORKER, UserRole.MANAGER, UserRole.B2B];

    const users = await prisma.user.findMany({
      where: { role: { in: roleFilter } },
      select: { id: true, role: true },
    });

    const batchId = crypto.randomBytes(4).toString('hex');
    const priority = data.type === 'alert' ? NotificationPriority.HIGH : NotificationPriority.NORMAL;
    const payload = { title: data.title, message: data.message, type: data.type };

    if (users.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.notification.createMany({
          data: users.map((u) => ({
            userId: u.id,
            type: 'notification:new',
            title: data.title,
            message: data.message,
            category: data.type,
            priority,
            actionUrl: u.role === UserRole.MANAGER ? '/manager/notifications' : undefined,
          })),
        });

        await tx.notificationOutbox.createMany({
          data: users.map((u) => ({
            userId: u.id,
            eventType: 'notification:new',
            room: `user:${u.id}`,
            priority,
            payload,
            dedupeKey: `broadcast:${batchId}:${u.id}`,
          })),
          skipDuplicates: true,
        });
      });
    }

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

const validityDateSchema = z.string().refine(
  (v) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(v.trim()),
  'Must be YYYY-MM-DD or ISO date-time'
);

adminRouter.post(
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

adminRouter.patch(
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

// ── Admin Subscriptions Revenue, Subscribers & Plan Pricing ────────────────
adminRouter.get(
  '/subscriptions/overview',
  asyncHandler(async (_req, res) => {
    const overview = await getAdminSubscriptionsOverview();
    res.json(overview);
  })
);

adminRouter.patch(
  '/subscriptions/plans/:id',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      monthlyPriceInr: z.number().int().min(0).max(100000).optional(),
      sixMonthPriceInr: z.number().int().min(0).max(500000).optional(),
      yearlyPriceInr: z.number().int().min(0).max(1000000).optional(),
      discountPct: z.number().min(0).max(30).optional(),
      maxDiscountPerBookingInr: z.number().int().min(0).max(5000).optional(),
      monthlyDiscountCapInr: z.number().int().min(0).max(50000).optional(),
      minOrderForDiscountInr: z.number().int().min(0).max(10000).optional(),
      platformFeePct: z.number().min(0).max(20).optional(),
      platformFeeCapInr: z.number().int().min(0).max(1000).optional(),
      cashbackPct: z.number().min(0).max(10).optional(),
      cashbackCapInr: z.number().int().min(0).max(2000).optional(),
      warrantyDays: z.number().int().min(7).max(90).optional(),
    });
    const data = schema.parse(req.body);
    const plan = await updateAdminSubscriptionPlan(
      req.auth!.userId,
      String(req.params.id),
      data
    );
    invalidateSubscriptionPlansCache();
    res.json({ plan });
  })
);

adminRouter.delete(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const result = await deleteAdminCoupon(req.auth!.userId, String(req.params.id));
    res.json(result);
  })
);

// ── Customer Service & Subscription-Wise Activity Ledger (Admin) ──────────
adminRouter.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const result = await getActivityLedger({
      fromDate: typeof req.query.fromDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.fromDate) ? new Date(`${req.query.fromDate}T00:00:00.000Z`) : undefined,
      toDate: typeof req.query.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.toDate) ? new Date(`${req.query.toDate}T23:59:59.999Z`) : undefined,
      categorySlug: typeof req.query.categorySlug === 'string' && req.query.categorySlug && req.query.categorySlug !== 'ALL' ? req.query.categorySlug : undefined,
      subscriptionTier: typeof req.query.subscriptionTier === 'string' && req.query.subscriptionTier && req.query.subscriptionTier !== 'ALL' ? req.query.subscriptionTier.toUpperCase() : undefined,
      status: typeof req.query.status === 'string' && req.query.status && req.query.status !== 'ALL' ? req.query.status : undefined,
      paymentMethod: typeof req.query.paymentMethod === 'string' && req.query.paymentMethod && req.query.paymentMethod !== 'ALL' ? req.query.paymentMethod : undefined,
      bookingMode: typeof req.query.bookingMode === 'string' && req.query.bookingMode && req.query.bookingMode !== 'ALL' ? req.query.bookingMode : undefined,
      search: typeof req.query.search === 'string' ? req.query.search.trim() : '',
    });
    res.json(result);
  })
);

// ── Real PostgreSQL Analytics (Admin) ─────────────────────────────────────
adminRouter.get(
  '/analytics',
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalCustomers,
      activeWorkers,
      b2bPartners,
      recentBookings,
      allPaidBookingsAgg,
      b2bPaidAgg,
    ] = await Promise.all([
      prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
      prisma.workerProfile.count({ where: { isApprovedWorker: true } }),
      prisma.b2BOrganization.count(),
      prisma.booking.findMany({
        where: { createdAt: { gte: sixMonthsAgo }, status: { not: BookingStatus.CANCELLED } },
        select: {
          id: true,
          totalAmount: true,
          status: true,
          createdAt: true,
          service: { select: { name: true } },
        },
      }),
      prisma.booking.aggregate({
        where: { status: { in: [BookingStatus.COMPLETED, BookingStatus.CLOSED] } },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),
      prisma.b2BInvoice.aggregate({
        where: { status: 'PAID' },
        _sum: { totalAmountInr: true },
      }),
    ]);

    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const buckets: Array<{ key: string; month: string; revenue: number; bookings: number }> = [];
    const bucketMap = new Map<string, { key: string; month: string; revenue: number; bookings: number }>();

    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const entry = { key, month: monthLabels[d.getMonth()], revenue: 0, bookings: 0 };
      buckets.push(entry);
      bucketMap.set(key, entry);
    }

    const serviceMap = new Map<string, { name: string; count: number; revenue: number }>();
    for (const b of recentBookings) {
      const key = `${b.createdAt.getFullYear()}-${String(b.createdAt.getMonth() + 1).padStart(2, '0')}`;
      const bucket = bucketMap.get(key);
      if (bucket) {
        bucket.bookings += 1;
        bucket.revenue += b.totalAmount || 0;
      }
      const svcName = b.service?.name || 'Service';
      const svc = serviceMap.get(svcName) || { name: svcName, count: 0, revenue: 0 };
      svc.count += 1;
      svc.revenue += b.totalAmount || 0;
      serviceMap.set(svcName, svc);
    }

    const sortedServices = Array.from(serviceMap.values())
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
      .slice(0, 5);
    const maxCount = sortedServices[0]?.count || 1;
    const topServices = sortedServices.map((s) => ({
      ...s,
      pct: Math.max(8, Math.round((s.count / maxCount) * 100)),
    }));

    const totalRevenue = (allPaidBookingsAgg._sum.totalAmount || 0) + (b2bPaidAgg._sum.totalAmountInr || 0);
    const completedBookings = allPaidBookingsAgg._count.id || 0;

    res.json({
      kpis: {
        totalCustomers,
        activeWorkers,
        b2bPartners,
        totalRevenue,
        completedBookings,
      },
      monthlyData: buckets.map(({ month, revenue, bookings }) => ({ month, revenue, bookings })),
      topServices,
    });
  })
);

// ── Persistent Partners & NGOs Directory (stored in PlatformConfig) ───────
const PARTNERS_CONFIG_KEY = 'admin_partners_directory';
const DEFAULT_PARTNERS = [
  { id: 'pt-1', name: 'PM Kaushal Vikas Yojana', type: 'government', contact: 'District Officer', email: 'pmkvy@gov.in', phone: '1800-123-4567', desc: 'Skill development training for underprivileged youth.', partnership: 'training', status: 'active', city: 'Pan India', since: 'Jan 2025' },
  { id: 'pt-2', name: 'Seva Foundation', type: 'ngo', contact: 'Rohit Sharma', email: 'info@sevafoundation.org', phone: '9876512345', desc: 'NGO supporting women empowerment through home-based services.', partnership: 'social_impact', status: 'active', city: 'Bhavnagar', since: 'Jun 2025' },
  { id: 'pt-3', name: 'TechPark Offices', type: 'corporate', contact: 'Ankit Mehta', email: 'admin@techpark.co', phone: '9876598765', desc: 'Corporate office maintenance contract.', partnership: 'bulk_client', status: 'active', city: 'Bhavnagar', since: 'Jan 2026' },
  { id: 'pt-4', name: 'Green Valley Society', type: 'society', contact: 'Secretary', email: 'gv@society.com', phone: '9876600001', desc: 'Residential society with 200+ flats.', partnership: 'bulk_client', status: 'active', city: 'Bhavnagar', since: 'Mar 2026' },
  { id: 'pt-5', name: 'Skill India Foundation', type: 'ngo', contact: 'Meera Patel', email: 'contact@skillindia.org', phone: '9876500100', desc: 'Training and placement for ITI graduates.', partnership: 'training', status: 'pending', city: 'Gujarat', since: '' },
];

async function readPartnersList(): Promise<Array<Record<string, unknown>>> {
  const row = await prisma.platformConfig.findUnique({ where: { key: PARTNERS_CONFIG_KEY } });
  if (!row || !Array.isArray(row.value)) {
    await prisma.platformConfig.upsert({
      where: { key: PARTNERS_CONFIG_KEY },
      update: {},
      create: {
        key: PARTNERS_CONFIG_KEY,
        value: DEFAULT_PARTNERS as unknown as Prisma.InputJsonValue,
        description: 'Persistent Partners, NGOs & Corporate directory for Admin panel',
        isDemoSetting: false,
      },
    });
    return DEFAULT_PARTNERS;
  }
  return row.value as Array<Record<string, unknown>>;
}

adminRouter.get(
  '/partners',
  asyncHandler(async (_req, res) => {
    const partners = await readPartnersList();
    res.json({ partners });
  })
);

adminRouter.post(
  '/partners',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(160),
      type: z.enum(['ngo', 'government', 'corporate', 'society', 'other']).default('ngo'),
      contact: z.string().trim().max(120).optional().default(''),
      email: z.string().trim().max(160).optional().default(''),
      phone: z.string().trim().max(30).optional().default(''),
      desc: z.string().trim().max(500).optional().default(''),
      partnership: z.string().trim().max(60).optional().default('service_provider'),
      city: z.string().trim().max(80).optional().default(''),
    });
    const data = schema.parse(req.body);
    const current = await readPartnersList();
    const newPartner = {
      id: `pt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      ...data,
      status: 'pending',
      since: new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
    };
    const updated = [newPartner, ...current];
    await prisma.platformConfig.upsert({
      where: { key: PARTNERS_CONFIG_KEY },
      update: { value: updated as unknown as Prisma.InputJsonValue, updatedById: req.auth!.userId },
      create: {
        key: PARTNERS_CONFIG_KEY,
        value: updated as unknown as Prisma.InputJsonValue,
        description: 'Persistent Partners, NGOs & Corporate directory for Admin panel',
        isDemoSetting: false,
        updatedById: req.auth!.userId,
      },
    });
    res.status(201).json({ partner: newPartner, partners: updated });
  })
);

adminRouter.delete(
  '/partners/:id',
  asyncHandler(async (req, res) => {
    const targetId = String(req.params.id);
    const current = await readPartnersList();
    const updated = current.filter((p) => String(p.id) !== targetId);
    await prisma.platformConfig.upsert({
      where: { key: PARTNERS_CONFIG_KEY },
      update: { value: updated as unknown as Prisma.InputJsonValue, updatedById: req.auth!.userId },
      create: {
        key: PARTNERS_CONFIG_KEY,
        value: updated as unknown as Prisma.InputJsonValue,
        description: 'Persistent Partners, NGOs & Corporate directory for Admin panel',
        isDemoSetting: false,
        updatedById: req.auth!.userId,
      },
    });
    res.json({ ok: true, partners: updated });
  })
);
