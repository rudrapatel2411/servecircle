import crypto from 'node:crypto';
import {
  AccountStatus,
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  DemoPaymentStatus,
  MatchingSessionStatus,
  NotificationPriority,
  Prisma,
  SkillApprovalStatus,
  SubscriptionTier,
  UserRole,
  WorkerLevel,
  WorkerRequestStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig, getMatchingConfig, type MatchingConfig } from './configService.js';
import { buildArrivalDistanceNote, forwardGeocodeAddress, haversineDistanceKm } from './geoService.js';
import { isWorkerLiveLocationFresh } from './locationFreshness.js';
import { createFastMatchingSession, dispatchMatchingStage } from './matchingService.js';
import { deliverOutboxEntriesNow, enqueueNotificationOutbox, scheduleOutboxFlush } from './outboxService.js';
import { evaluateWorkerFastEligibility, findEligibleAdvanceWorkers } from './presenceService.js';
import { emitToRoom } from './realtime.js';
import {
  evaluateServiceEligibility,
  getAllowedWorkerLevelsFromSnapshot,
  invalidateCustomerSubscriptionCache,
} from './subscriptionService.js';
import { chargeCompulsoryVisitingFee, invalidateCustomerWalletCache } from './walletService.js';
import { enrichPetBookingRequirements } from './petService.js';
import {
  computeFairCancellationRefund,
  isQuoteFirstBookingRecord,
  isQuoteFirstService,
} from './quoteFirstConfig.js';
import { invalidateAnalyticsCache } from './analyticsService.js';

function generateBookingCode(): string {
  const yr = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SC-BK-${yr}-${suffix}`;
}

export interface CreateBookingInput {
  serviceSlugOrId: string;
  bookingMode: BookingMode;
  isEmergency?: boolean;
  emergencyScenario?: string;
  serviceTier?: 'standard' | 'premium';
  preferredPaymentMode?: string;
  city: string;
  address: string;
  landmark?: string;
  contactName?: string;
  contactPhone?: string;
  addressComponents?: Record<string, unknown>;
  addressConfirmed?: boolean;
  latitude?: number;
  longitude?: number;
  problemDescription: string;
  serviceRequirements?: Record<string, unknown>;
  requirementsDelta?: number;
  scheduledStartAt?: string;
  preferredWorkerLevel?: WorkerLevel | null;
  preferredWorkerId?: string;
  idempotencyKey?: string;
  matchingOverrides?: Partial<MatchingConfig>;
}

export async function createBooking(
  customerId: string,
  input: CreateBookingInput,
  options?: { asyncDispatch?: boolean }
) {
  if (input.idempotencyKey) {
    const existing = await prisma.booking.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        service: true,
        category: true,
        requiredSkill: true,
        matchingSession: true,
      },
    });
    if (existing) {
      if (existing.customerId !== customerId) {
        throw new AppError(409, 'Idempotency key already used', 'IDEMPOTENCY_CONFLICT');
      }
      return { booking: existing, deduplicated: true };
    }
  }

  const isEmergency = Boolean(input.isEmergency);
  const effectiveMode = isEmergency ? BookingMode.FAST : input.bookingMode;

  const duesPromise = !isEmergency
    ? Promise.all([
        prisma.customerWallet.findUnique({ where: { userId: customerId } }),
        prisma.booking.findMany({
          where: {
            customerId,
            status: BookingStatus.COMPLETED,
            paymentStatus: {
              in: [
                BookingPaymentStatus.UNPAID,
                BookingPaymentStatus.DEPOSIT_PAID,
                BookingPaymentStatus.CASH_PENDING,
              ],
            },
          },
          select: { bookingCode: true, totalAmount: true, depositPaid: true },
          take: 10,
        }),
      ])
    : Promise.resolve([null, []] as const);

  // Run dues check, eligibility evaluation, customer lookup, and pet enrichment in parallel!
  const [[wallet, unpaidCompleted], evaluation, customerUser] = await Promise.all([
    duesPromise,
    evaluateServiceEligibility({
      userId: customerId,
      serviceSlugOrId: input.serviceSlugOrId,
      serviceTier: input.serviceTier,
      requirementsDelta: input.requirementsDelta,
      requestedMode: effectiveMode,
      preferredWorkerLevel: input.preferredWorkerLevel,
      isEmergency,
    }),
    prisma.user.findUnique({
      where: { id: customerId },
      select: { id: true, fullName: true, phone: true },
    }),
  ]);

  if (!isEmergency) {
    const visitingDue = wallet?.pendingDue ?? 0;
    const unpaidCompletedTotal = unpaidCompleted.reduce(
      (sum, b) => sum + Math.max(0, b.totalAmount - b.depositPaid),
      0
    );

    if (visitingDue > 0 || unpaidCompletedTotal > 0) {
      const parts: string[] = [];
      if (visitingDue > 0) parts.push(`₹${visitingDue} visiting/arrival fee`);
      if (unpaidCompletedTotal > 0) {
        parts.push(
          `₹${unpaidCompletedTotal} unpaid completed service (${unpaidCompleted.map((b) => b.bookingCode).join(', ')})`
        );
      }
      throw new AppError(
        402,
        `You have outstanding dues: ${parts.join(' + ')}. Please clear all pending dues in your Wallet/Bookings before creating a new booking.`,
        visitingDue > 0 ? 'VISITING_FEE_DUE' : 'PAYMENT_PENDING_DUE'
      );
    }
  }

  if (!evaluation.entitlement.canAccessService) {
    throw new AppError(
      403,
      evaluation.entitlement.accessDeniedReason || 'Service is not available on your current subscription plan.',
      'SERVICE_PLAN_RESTRICTED'
    );
  }

  if (input.addressConfirmed === false) {
    throw new AppError(
      400,
      'You must explicitly confirm your service address before creating a booking.',
      'ADDRESS_NOT_CONFIRMED'
    );
  }

  let latitude =
    typeof input.latitude === 'number' && Number.isFinite(input.latitude)
      ? input.latitude
      : null;
  let longitude =
    typeof input.longitude === 'number' && Number.isFinite(input.longitude)
      ? input.longitude
      : null;

  if (latitude === null || longitude === null) {
    const query = [input.address, input.city].filter(Boolean).join(', ');
    const resolved = await forwardGeocodeAddress(query, 1).catch(() => []);
    if (resolved.length > 0) {
      latitude = resolved[0].latitude;
      longitude = resolved[0].longitude;
    }
  }

  if (latitude === null || longitude === null) {
    throw new AppError(
      400,
      'Could not resolve exact coordinates for this address. Please select your GPS location or place a pin on the map.',
      'ADDRESS_COORDINATES_REQUIRED'
    );
  }

  const isQuoteFirst =
    !isEmergency &&
    isQuoteFirstService({
      serviceSlug: evaluation.service.slug,
      categorySlug: evaluation.service.categorySlug,
      workflowKey: evaluation.service.workflowKey,
    });
  const effectiveBookingMode = isQuoteFirst ? BookingMode.ADVANCE : effectiveMode;

  let scheduledStart: Date | null = null;
  let scheduledEnd: Date | null = null;
  let advanceTargetWorker: {
    workerProfileId: string;
    userId: string;
    fullName: string;
    distanceKm: number | null;
  } | null = null;

  if (!isEmergency && effectiveBookingMode === BookingMode.ADVANCE) {
    if (!input.scheduledStartAt) {
      if (isQuoteFirst) {
        // Default Quote-First bookings to tomorrow at 10:00 AM IST if user didn't pick a specific hour
        scheduledStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
      } else {
        throw new AppError(400, 'Future date and time are required for ADVANCE bookings', 'MISSING_SCHEDULE_TIME');
      }
    } else {
      scheduledStart = new Date(input.scheduledStartAt);
    }
    if (Number.isNaN(scheduledStart.getTime()) || scheduledStart.getTime() <= Date.now() + 5 * 60 * 1000) {
      if (isQuoteFirst) {
        scheduledStart = new Date(Date.now() + 2 * 60 * 60 * 1000);
      } else {
        throw new AppError(400, 'ADVANCE appointment must be scheduled in the future', 'INVALID_SCHEDULE_TIME');
      }
    }
    scheduledEnd = new Date(
      scheduledStart.getTime() + evaluation.service.estimatedDurationMin * 60 * 1000
    );

    const allowedLevels = getAllowedWorkerLevelsFromSnapshot(
      evaluation.snapshot,
      input.preferredWorkerLevel
    );
    let eligibleAdvance = await findEligibleAdvanceWorkers({
      requiredSkillId: evaluation.service.requiredSkillId,
      allowedLevels,
      city: input.city,
      scheduledStartAt: scheduledStart,
      scheduledEndAt: scheduledEnd,
      preferredWorkerId: input.preferredWorkerId,
      targetLat: latitude,
      targetLng: longitude,
    });

    // For Quote-First verticals (Food/Travel/Events), also check any active specialist for that category/skill in ANY city if local city has none,
    // so customers across Gujarat/India don't hit a dead end when requesting a custom quote.
    if (eligibleAdvance.length === 0 && isQuoteFirst) {
      const fallbackSkillWorkers = await prisma.workerProfile.findMany({
        where: {
          isApprovedWorker: true,
          user: { accountStatus: AccountStatus.ACTIVE },
          approvedSkills: {
            some: {
              OR: [
                { skillId: evaluation.service.requiredSkillId },
                { skill: { categoryId: evaluation.service.categoryId } },
              ],
              approvalStatus: SkillApprovalStatus.ACTIVE,
            },
          },
        },
        include: { user: { select: { id: true, fullName: true } } },
        orderBy: [{ ratingAvg: 'desc' }, { completedBookingsCount: 'desc' }],
        take: 1,
      });
      if (fallbackSkillWorkers.length > 0) {
        const fw = fallbackSkillWorkers[0];
        eligibleAdvance = [
          {
            workerProfileId: fw.id,
            userId: fw.userId,
            fullName: fw.user.fullName,
            city: fw.city,
            ratingAvg: fw.ratingAvg,
            completedBookingsCount: fw.completedBookingsCount,
            distanceKm: null,
            isSenior: true,
          },
        ];
      }
    }

    if (eligibleAdvance.length === 0 && !isQuoteFirst) {
      throw new AppError(
        409,
        `No verified ${evaluation.service.requiredSkillName} specialist (${allowedLevels.join(' / ')}) is available for that time slot in ${input.city}. Please pick another slot.`,
        'NO_ADVANCE_SLOT_WORKER'
      );
    }
    advanceTargetWorker = eligibleAdvance[0] || null;
  }

  const initialStatus =
    effectiveBookingMode === BookingMode.FAST
      ? BookingStatus.SEARCHING
      : BookingStatus.PENDING_WORKER_ACCEPTANCE;

  let adminsForEmergency: Array<{ id: string }> = [];
  let managersForEmergency: Array<{ id: string }> = [];
  if (isEmergency) {
    [adminsForEmergency, managersForEmergency] = await Promise.all([
      prisma.user.findMany({
        where: { role: UserRole.ADMIN },
        select: { id: true },
        take: 5,
      }),
      prisma.user.findMany({
        where: {
          role: UserRole.MANAGER,
          accountStatus: AccountStatus.ACTIVE,
          ...(input.city
            ? {
                OR: [
                  { city: null },
                  { city: '' },
                  { city: { contains: input.city, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        select: { id: true },
      }),
    ]);
    if (managersForEmergency.length === 0) {
      managersForEmergency = await prisma.user.findMany({
        where: { role: UserRole.MANAGER, accountStatus: AccountStatus.ACTIVE },
        select: { id: true },
      });
    }
  }

  const resolvedContactName =
    input.contactName?.trim() ||
    (typeof input.addressComponents?.contactName === 'string' ? input.addressComponents.contactName.trim() : '') ||
    customerUser?.fullName ||
    '';
  const resolvedContactPhone =
    input.contactPhone?.replace(/\s+/g, '') ||
    (typeof input.addressComponents?.contactPhone === 'string'
      ? input.addressComponents.contactPhone.replace(/\s+/g, '')
      : '') ||
    customerUser?.phone ||
    '';

  if (resolvedContactName.length < 2) {
    throw new AppError(400, 'Customer contact name is required to place an order.', 'CONTACT_NAME_REQUIRED');
  }
  if (!/^[0-9+\-]{10,15}$/.test(resolvedContactPhone)) {
    throw new AppError(400, 'Valid 10-digit customer phone number is required to place an order.', 'CONTACT_PHONE_REQUIRED');
  }

  const resolvedServiceRequirements = await enrichPetBookingRequirements(
    customerId,
    input.serviceRequirements,
    evaluation.service.categorySlug
  );

  const created = await prisma.$transaction(async (tx) => {
    const mergedAddressComponents = {
      ...(input.addressComponents ?? {
        formattedAddress: input.address,
        city: input.city,
        landmark: input.landmark || null,
        confirmedAt: new Date().toISOString(),
      }),
      contactName: resolvedContactName,
      contactPhone: resolvedContactPhone,
    };

    const [booking] = await Promise.all([
      tx.booking.create({
        data: {
          bookingCode: generateBookingCode(),
          idempotencyKey: input.idempotencyKey || undefined,
          customerId,
          serviceId: evaluation.service.id,
          categoryId: evaluation.service.categoryId,
          requiredSkillId: evaluation.service.requiredSkillId,
          bookingMode: effectiveBookingMode,
          isQuoteFirst,
          serviceTier: evaluation.pricing.serviceTier,
          preferredPaymentMode: input.preferredPaymentMode || 'UPI_DEMO',
          status: initialStatus,
          ...(isEmergency
            ? { subStatus: 'emergency_admin_dispatch' }
            : isQuoteFirst
            ? { subStatus: advanceTargetWorker ? 'quote_requested' : 'quote_requested_unassigned' }
            : {}),
          paymentStatus: BookingPaymentStatus.UNPAID,
          city: input.city,
          address: input.address,
          landmark: input.landmark,
          addressComponents: mergedAddressComponents as Prisma.InputJsonValue,
          locationConfirmed: true,
          latitude,
          longitude,
          problemDescription: input.problemDescription,
          serviceRequirements: resolvedServiceRequirements as Prisma.InputJsonValue,
          workflowState: {
            workflowKey: evaluation.service.workflowKey,
            isQuoteFirst,
            completedSteps: [],
            ...(isEmergency
              ? {
                  isEmergency: true,
                  emergencyScenario: input.emergencyScenario || evaluation.service.name,
                }
              : {}),
          } as Prisma.InputJsonValue,
          scheduledDate: scheduledStart,
          scheduledStartAt: scheduledStart,
          scheduledEndAt: scheduledEnd,
          preferredWorkerLevel: input.preferredWorkerLevel ?? null,
          preferredWorkerId: advanceTargetWorker?.workerProfileId ?? input.preferredWorkerId ?? null,
          ...(isQuoteFirst && advanceTargetWorker
            ? {
                assignedWorkerId: advanceTargetWorker.workerProfileId,
                assignedAt: new Date(),
                workerContactUnlocked: true,
                customerContactUnlocked: true,
              }
            : {
                workerContactUnlocked: false,
                customerContactUnlocked: false,
              }),
          subscriptionSnapshot: evaluation.snapshot,
          baseAmount: evaluation.pricing.baseAmount,
          requirementsDelta: evaluation.pricing.requirementsDelta,
          discountAmount: evaluation.pricing.discountAmount,
          platformFee: evaluation.pricing.platformFee,
          totalAmount: evaluation.pricing.totalAmount,
          depositRequired: isQuoteFirst
            ? 0
            : effectiveBookingMode === BookingMode.ADVANCE
            ? evaluation.pricing.advanceDepositRequired
            : 0,
        },
        include: {
          service: true,
          category: true,
          requiredSkill: true,
          assignedWorker: {
            include: {
              user: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
      }),
      customerUser && !customerUser.phone && resolvedContactPhone
        ? tx.user.update({
            where: { id: customerUser.id },
            data: { phone: resolvedContactPhone },
          })
        : Promise.resolve(null),
    ]);

    const historyPromise = tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: null,
        toStatus: initialStatus,
        actorId: customerId,
        actorRole: 'CUSTOMER',
        note: isEmergency
          ? `Emergency priority request submitted (${input.emergencyScenario || booking.service.name}) — routed directly to Admin Hub`
          : effectiveMode === BookingMode.FAST
          ? evaluation.entitlement.ultraFastUnlocked
            ? 'FAST booking created under Ultra FAST entitlement'
            : 'FAST booking created; progressive radius matching initiated'
          : `ADVANCE booking created for ${scheduledStart?.toISOString()}`,
      },
    });

    if (isEmergency) {
      const targetAdminUserId = adminsForEmergency[0]?.id ?? customerId;
      const emergencyPayload = {
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        serviceId: booking.serviceId,
        serviceName: booking.service.name,
        emergencyScenario: input.emergencyScenario || booking.service.name,
        city: booking.city,
        address: booking.address,
        latitude: booking.latitude,
        longitude: booking.longitude,
        isEmergency: true,
      };
      const targetManagerUserId = managersForEmergency[0]?.id ?? targetAdminUserId;
      const [, adminOutbox, managerOutbox] = await Promise.all([
        historyPromise,
        enqueueNotificationOutbox(
          {
            userId: targetAdminUserId,
            bookingId: booking.id,
            eventType: 'booking:emergency_request',
            room: 'admin:ops',
            priority: NotificationPriority.HIGH,
            title: `🚨 EMERGENCY DISPATCH: ${input.emergencyScenario || booking.service.name}`,
            message: `${booking.bookingCode} · ${booking.city} (${booking.address}) — Assign nearest specialist now!`,
            actionUrl: '/admin/bookings',
            payload: emergencyPayload,
            dedupeKey: `emergency_admin:${booking.id}`,
            persistInApp: adminsForEmergency.length > 0,
          },
          tx
        ),
        enqueueNotificationOutbox(
          {
            userId: targetManagerUserId,
            bookingId: booking.id,
            eventType: 'booking:emergency_request',
            room: 'manager:ops',
            priority: NotificationPriority.HIGH,
            title: `🚨 EMERGENCY DISPATCH: ${input.emergencyScenario || booking.service.name}`,
            message: `${booking.bookingCode} · ${booking.city} (${booking.address}) — Call & dispatch a related worker!`,
            actionUrl: '/manager/emergency',
            payload: emergencyPayload,
            dedupeKey: `emergency_manager:${booking.id}`,
            persistInApp: false,
          },
          tx
        ),
        managersForEmergency.length > 0
          ? tx.notification.createMany({
              data: managersForEmergency.map((m) => ({
                userId: m.id,
                type: 'EMERGENCY_DISPATCH_REQUEST',
                title: `🚨 EMERGENCY: ${input.emergencyScenario || booking.service.name}`,
                message: `${booking.bookingCode} · ${booking.city} (${booking.address}) — Call & send nearest worker!`,
                actionUrl: `/manager/emergency?bookingId=${encodeURIComponent(booking.id)}`,
                metadata: emergencyPayload as any,
              })),
            })
          : Promise.resolve(null),
      ]);
      return { booking, matchingSessionId: null, outboxEntries: [adminOutbox, managerOutbox] };
    }

    if (effectiveBookingMode === BookingMode.FAST) {
      const [, session] = await Promise.all([
        historyPromise,
        createFastMatchingSession(booking.id, tx, input.matchingOverrides),
      ]);
      return { booking, matchingSession: session, matchingSessionId: session.id, outboxEntries: [] };
    }

    // ADVANCE / QUOTE_FIRST mode: send request to chosen eligible worker
    const outboxEntries: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] = [];
    const postBookingTasks: Promise<unknown>[] = [historyPromise];

    if (advanceTargetWorker) {
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const commissionPct = evaluation.pricing.commissionPctDemo;
      const estEarning = Math.max(
        1,
        Math.round((booking.baseAmount + booking.requirementsDelta) * (1 - commissionPct / 100))
      );

      postBookingTasks.push(
        (async () => {
          const req = await tx.workerBookingRequest.create({
            data: {
              bookingId: booking.id,
              workerProfileId: advanceTargetWorker.workerProfileId,
              bookingMode: BookingMode.ADVANCE,
              stageNumber: 1,
              radiusKm: 0,
              distanceKm: advanceTargetWorker.distanceKm,
              estimatedEarning: estEarning,
              status: WorkerRequestStatus.PENDING,
              expiresAt,
            },
          });

          const outboxRow = await enqueueNotificationOutbox(
            {
              userId: advanceTargetWorker.userId,
              bookingId: booking.id,
              eventType: 'booking:advance_request',
              room: `worker:${advanceTargetWorker.workerProfileId}`,
              priority: NotificationPriority.HIGH,
              title: isQuoteFirst
                ? `New Quote Request: ${booking.service.name}`
                : `New Scheduled ADVANCE Request: ${booking.service.name}`,
              message: isQuoteFirst
                ? `${booking.city} · Call customer (${resolvedContactPhone}) & send itemized quotation + advance %`
                : `${booking.city} · ${scheduledStart?.toLocaleString('en-IN')} · Est. ₹${estEarning}`,
              category: booking.category.name,
              actionUrl:
                evaluation.service.categorySlug === 'food-kitchen'
                  ? '/worker/food-kitchen'
                  : evaluation.service.categorySlug === 'travel-commute'
                  ? '/worker/travel-commute'
                  : evaluation.service.categorySlug === 'events-hub'
                  ? '/worker/events'
                  : '/worker/schedule',
              expiresAt,
              payload: {
                requestId: req.id,
                bookingId: booking.id,
                bookingCode: booking.bookingCode,
                bookingMode: BookingMode.ADVANCE,
                isQuoteFirst,
                categorySlug: evaluation.service.categorySlug,
                serviceName: booking.service.name,
                scheduledStartAt: scheduledStart?.toISOString(),
                scheduledEndAt: scheduledEnd?.toISOString(),
                estimatedEarning: estEarning,
              },
              dedupeKey: `advance_req:${booking.id}:${advanceTargetWorker.workerProfileId}`,
            },
            tx
          );
          outboxEntries.push(outboxRow);
        })()
      );
    }

    if (isQuoteFirst) {
      // Also notify manager:ops & admin:ops so Admin/Manager sees every Food/Travel/Event request immediately
      postBookingTasks.push(
        emitQuoteFirstStaffAlert(
          tx,
          booking,
          evaluation.service.name,
          advanceTargetWorker ? 'QUOTE_REQUESTED' : 'UNASSIGNED_QUOTE_REQUEST'
        )
      );
    }

    await Promise.all(postBookingTasks);
    return { booking, matchingSessionId: null, outboxEntries };
  });

  invalidateCustomerSubscriptionCache(customerId);
  invalidateAnalyticsCache();

  if (options?.asyncDispatch) {
    if (created.matchingSessionId) {
      const sid = created.matchingSessionId;
      setImmediate(() => {
        dispatchMatchingStage(sid).catch((err) => {
          console.warn('[BookingCreate] Async stage 1 dispatch error (scheduler will retry):', err instanceof Error ? err.message : err);
        });
      });
    } else if (created.outboxEntries.length > 0) {
      void deliverOutboxEntriesNow(created.outboxEntries).catch(() => scheduleOutboxFlush());
    } else {
      scheduleOutboxFlush();
    }
    return {
      booking: {
        ...created.booking,
        matchingSession: (created as { matchingSession?: unknown }).matchingSession ?? null,
        workerRequests: [],
        statusHistory: [],
      },
      deduplicated: false,
    };
  }

  if (created.matchingSessionId) {
    await dispatchMatchingStage(created.matchingSessionId);
  } else if (created.outboxEntries.length > 0) {
    void deliverOutboxEntriesNow(created.outboxEntries).catch(() => scheduleOutboxFlush());
  } else {
    scheduleOutboxFlush();
  }

  const fullBooking = await prisma.booking.findUnique({
    where: { id: created.booking.id },
    include: {
      service: true,
      category: true,
      requiredSkill: true,
      matchingSession: true,
      workerRequests: {
        include: {
          workerProfile: {
            include: { user: { select: { fullName: true } } },
          },
        },
      },
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
  });

  return { booking: fullBooking, deduplicated: false };
}

/**
 * Atomic FAST acceptance decided by PostgreSQL transaction + row locks + partial unique index.
 * Strictly enforces global lock order: Booking -> WorkerProfile -> WorkerBookingRequest.
 */
export async function acceptFastBookingRequest(workerUserId: string, bookingId: string) {
  const now = new Date();
  const matchingCfg = await getMatchingConfig();

  const result = await prisma.$transaction(async (tx) => {
    // 1. Lock Booking row first
    const lockedBookings = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "bookings" WHERE "id" = ${bookingId} FOR UPDATE
    `;
    if (lockedBookings.length === 0) {
      throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    }

    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { service: true, category: true, matchingSession: true },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

    if (booking.bookingMode !== BookingMode.FAST) {
      throw new AppError(400, 'Use ADVANCE response endpoint for scheduled bookings', 'INVALID_BOOKING_MODE');
    }
    if (booking.status === BookingStatus.CANCELLED) {
      throw new AppError(409, 'This booking was cancelled by the customer', 'BOOKING_CANCELLED');
    }
    if (booking.status === BookingStatus.NO_WORKER_FOUND) {
      throw new AppError(409, 'Matching window for this booking has expired', 'REQUEST_EXPIRED');
    }
    if (booking.status !== BookingStatus.SEARCHING || booking.assignedWorkerId) {
      throw new AppError(409, 'Already Assigned to another professional', 'ALREADY_ASSIGNED');
    }

    // 2. Lock WorkerProfile row
    const workerRow = await tx.workerProfile.findUnique({
      where: { userId: workerUserId },
      select: { id: true },
    });
    if (!workerRow) {
      throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
    }

    await tx.$queryRaw`SELECT "id" FROM "worker_profiles" WHERE "id" = ${workerRow.id} FOR UPDATE`;

    const worker = await tx.workerProfile.findUnique({
      where: { id: workerRow.id },
      include: {
        user: { select: { id: true, fullName: true, phone: true, accountStatus: true } },
        approvedSkills: {
          where: { skillId: booking.requiredSkillId, approvalStatus: SkillApprovalStatus.ACTIVE },
        },
      },
    });
    if (!worker) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

    // Check occupied condition explicitly inside transaction
    if (worker.isOccupied || worker.activeFastBookingId) {
      throw new AppError(
        409,
        'You are already occupied with another active FAST job. Complete it before accepting a new one.',
        'WORKER_OCCUPIED'
      );
    }

    // 3. Lock WorkerBookingRequest row
    const workerRequest = await tx.workerBookingRequest.findUnique({
      where: { bookingId_workerProfileId: { bookingId: booking.id, workerProfileId: worker.id } },
    });
    if (!workerRequest) {
      throw new AppError(403, 'You were not dispatched a request for this booking', 'REQUEST_NOT_FOUND');
    }
    if (workerRequest.status !== WorkerRequestStatus.PENDING) {
      throw new AppError(
        409,
        workerRequest.status === WorkerRequestStatus.SUPERSEDED
          ? 'Already Assigned to another worker'
          : `Request is no longer active (${workerRequest.status})`,
        workerRequest.status === WorkerRequestStatus.EXPIRED ? 'REQUEST_EXPIRED' : 'ALREADY_ASSIGNED'
      );
    }
    if (workerRequest.expiresAt <= now) {
      await tx.workerBookingRequest.update({
        where: { id: workerRequest.id },
        data: { status: WorkerRequestStatus.EXPIRED, respondedAt: now },
      });
      throw new AppError(409, 'Request Expired', 'REQUEST_EXPIRED');
    }

    // Revalidate worker eligibility inside acceptance transaction
    const allowedLevels = getAllowedWorkerLevelsFromSnapshot(
      booking.subscriptionSnapshot,
      booking.preferredWorkerLevel
    );
    const check = evaluateWorkerFastEligibility({
      worker,
      requiredSkillId: booking.requiredSkillId,
      allowedLevels,
      targetLat: booking.latitude,
      targetLng: booking.longitude,
      maxRadiusKm: 15,
      now,
      requireLiveSocket: false, // Worker actively calling Accept endpoint proves HTTP reachability at accept instant
      maxLocationAccuracyM: matchingCfg.maxLocationAccuracyM ?? 5000,
    });

    if (!check.eligible) {
      throw new AppError(
        403,
        `Worker is no longer eligible to accept this job: ${check.reasons.join('; ')}`,
        'WORKER_NOT_ELIGIBLE'
      );
    }

    // Check matching config presence freshness even if socket flag was skipped
    if (!worker.presenceExpiresAt || worker.presenceExpiresAt <= now) {
      throw new AppError(409, 'Your presence/location heartbeat expired. Go Online again.', 'PRESENCE_STALE');
    }
    void matchingCfg;

    // 4. Atomic assignment + occupancy lock (parallelized independent writes)
    const distanceKm = check.distanceKm ?? workerRequest.distanceKm ?? null;
    const arrivalNote = buildArrivalDistanceNote(distanceKm);
    const outboxEntries: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] = [];

    const [, updatedBooking, losingRequests] = await Promise.all([
      tx.workerProfile.update({
        where: { id: worker.id },
        data: {
          isOccupied: true,
          activeFastBookingId: booking.id,
        },
      }),
      tx.booking.update({
        where: { id: booking.id },
        data: {
          assignedWorkerId: worker.id,
          status: BookingStatus.ACCEPTED,
          assignedAt: now,
          acceptedAt: now,
          workerContactUnlocked: true,
          customerContactUnlocked: true,
          estimatedDistanceKm: distanceKm,
          estimatedArrivalNote: arrivalNote,
        },
        include: {
          service: true,
          category: true,
          requiredSkill: true,
          customer: { select: { id: true, fullName: true, phone: true } },
          assignedWorker: {
            include: { user: { select: { id: true, fullName: true, phone: true } } },
          },
        },
      }),
      tx.workerBookingRequest.findMany({
        where: {
          bookingId: booking.id,
          id: { not: workerRequest.id },
          status: WorkerRequestStatus.PENDING,
        },
        include: { workerProfile: true },
      }),
      booking.matchingSession
        ? tx.matchingSession.update({
            where: { id: booking.matchingSession.id },
            data: {
              status: MatchingSessionStatus.MATCHED,
              endedAt: now,
              endReason: `Accepted by worker ${worker.workerCode}`,
            },
          })
        : Promise.resolve(null),
      tx.workerBookingRequest.update({
        where: { id: workerRequest.id },
        data: {
          status: WorkerRequestStatus.ACCEPTED,
          respondedAt: now,
        },
      }),
      tx.bookingStatusHistory.createMany({
        data: [
          {
            bookingId: booking.id,
            fromStatus: BookingStatus.SEARCHING,
            toStatus: BookingStatus.ASSIGNED,
            actorId: workerUserId,
            actorRole: 'WORKER',
            note: `Assigned to ${worker.user.fullName} (${worker.workerCode})`,
          },
          {
            bookingId: booking.id,
            fromStatus: BookingStatus.ASSIGNED,
            toStatus: BookingStatus.ACCEPTED,
            actorId: workerUserId,
            actorRole: 'WORKER',
            note: 'Worker accepted FAST request atomically',
          },
        ],
      }),
    ]);

    const postTasks: Promise<unknown>[] = [
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:status_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: 'Professional Assigned!',
          message: `${worker.user.fullName} accepted your ${booking.service.name} request (${booking.bookingCode}).`,
          actionUrl: '/customer/bookings',
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.ACCEPTED,
            acceptedAt: now.toISOString(),
            workerContactUnlocked: true,
            worker: {
              id: worker.id,
              name: worker.user.fullName,
              phone: worker.user.phone,
              workerCode: worker.workerCode,
              ratingAvg: worker.ratingAvg,
              completedBookingsCount: worker.completedBookingsCount,
              user: {
                id: worker.user.id,
                fullName: worker.user.fullName,
                phone: worker.user.phone,
              },
            },
            estimatedDistanceKm: distanceKm,
            estimatedArrivalNote: updatedBooking.estimatedArrivalNote,
          },
          dedupeKey: `fast_assigned_cust:${booking.id}`,
        },
        tx
      ).then((entry) => outboxEntries.push(entry)),
    ];

    if (losingRequests.length > 0) {
      postTasks.push(
        tx.workerBookingRequest.updateMany({
          where: { id: { in: losingRequests.map((r) => r.id) } },
          data: {
            status: WorkerRequestStatus.SUPERSEDED,
            respondedAt: now,
            responseNote: 'Already assigned to another worker',
          },
        })
      );

      for (const losing of losingRequests) {
        postTasks.push(
          enqueueNotificationOutbox(
            {
              userId: losing.workerProfile.userId,
              bookingId: booking.id,
              eventType: 'booking:request_removed',
              room: `worker:${losing.workerProfileId}`,
              priority: NotificationPriority.NORMAL,
              title: 'Request No Longer Available',
              message: `${booking.service.name} (${booking.bookingCode}) was already assigned to another worker.`,
              payload: {
                requestId: losing.id,
                bookingId: booking.id,
                reason: 'ALREADY_ASSIGNED',
              },
              dedupeKey: `fast_superseded:${losing.id}`,
              persistInApp: false,
            },
            tx
          ).then((entry) => outboxEntries.push(entry))
        );
      }
    }

    await Promise.all(postTasks);
    return { updatedBooking, outboxEntries };
  });

  if (result.outboxEntries.length > 0) {
    void deliverOutboxEntriesNow(result.outboxEntries).catch(() => scheduleOutboxFlush());
  } else {
    scheduleOutboxFlush();
  }
  const acceptedBooking = result.updatedBooking;
  const acceptedLocationUpdatedAt = acceptedBooking.assignedWorker?.locationUpdatedAt;
  if (
    acceptedBooking.assignedWorker &&
    acceptedBooking.assignedWorker.latitude != null &&
    acceptedBooking.assignedWorker.longitude != null &&
    acceptedBooking.assignedWorker.locationPermissionState !== 'denied' &&
    acceptedBooking.assignedWorker.locationPermissionState !== 'unavailable' &&
    isWorkerLiveLocationFresh(acceptedLocationUpdatedAt)
  ) {
    const distanceKm = haversineDistanceKm(
      acceptedBooking.assignedWorker.latitude,
      acceptedBooking.assignedWorker.longitude,
      acceptedBooking.latitude,
      acceptedBooking.longitude
    );
    emitToRoom(`user:${acceptedBooking.customerId}`, 'booking:worker_location', {
      bookingId: acceptedBooking.id,
      status: 'LIVE',
      latitude: acceptedBooking.assignedWorker.latitude,
      longitude: acceptedBooking.assignedWorker.longitude,
      accuracyM: acceptedBooking.assignedWorker.locationAccuracyM ?? null,
      distanceKm,
      arrivalNote: buildArrivalDistanceNote(distanceKm),
      updatedAt: acceptedLocationUpdatedAt.toISOString(),
    });
  }
  return acceptedBooking;
}

export async function ignoreFastBookingRequest(workerUserId: string, bookingId: string) {
  const profile = await prisma.workerProfile.findUnique({ where: { userId: workerUserId } });
  if (!profile) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

  const updated = await prisma.workerBookingRequest.updateMany({
    where: {
      bookingId,
      workerProfileId: profile.id,
      status: WorkerRequestStatus.PENDING,
    },
    data: {
      status: WorkerRequestStatus.IGNORED,
      respondedAt: new Date(),
      responseNote: 'Ignored by worker (no penalty)',
    },
  });

  if (updated.count === 0) {
    throw new AppError(404, 'No pending request found to ignore', 'REQUEST_NOT_FOUND');
  }
  return { ok: true };
}

export async function respondAdvanceBookingRequest(params: {
  workerUserId: string;
  bookingId: string;
  decision: 'ACCEPT' | 'REJECT';
  reason?: string;
}) {
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${params.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: { service: true, category: true },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.bookingMode !== BookingMode.ADVANCE) {
      throw new AppError(400, 'Not an ADVANCE booking', 'INVALID_BOOKING_MODE');
    }
    if (booking.status !== BookingStatus.PENDING_WORKER_ACCEPTANCE) {
      throw new AppError(409, `Booking is already in ${booking.status} state`, 'INVALID_STATE');
    }

    const worker = await tx.workerProfile.findUnique({
      where: { userId: params.workerUserId },
      include: {
        user: { select: { id: true, fullName: true, accountStatus: true } },
        approvedSkills: {
          where: { skillId: booking.requiredSkillId, approvalStatus: SkillApprovalStatus.ACTIVE },
        },
      },
    });
    if (!worker) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

    const req = await tx.workerBookingRequest.findUnique({
      where: { bookingId_workerProfileId: { bookingId: booking.id, workerProfileId: worker.id } },
    });
    if (!req || req.status !== WorkerRequestStatus.PENDING) {
      throw new AppError(404, 'Pending ADVANCE request not found for you', 'REQUEST_NOT_FOUND');
    }

    if (params.decision === 'REJECT') {
      await tx.workerBookingRequest.update({
        where: { id: req.id },
        data: {
          status: WorkerRequestStatus.REJECTED,
          respondedAt: now,
          responseNote: params.reason || 'Worker unavailable for slot',
        },
      });
      const b = await tx.booking.update({
        where: { id: booking.id },
        data: { status: BookingStatus.WORKER_REJECTED },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: BookingStatus.PENDING_WORKER_ACCEPTANCE,
          toStatus: BookingStatus.WORKER_REJECTED,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: params.reason || 'Worker declined ADVANCE request',
        },
      });
      await enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:status_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: 'Scheduled Pro Unavailable',
          message: `${worker.user.fullName} declined the ${booking.service.name} slot. You can assign another pro, reschedule, or cancel.`,
          actionUrl: '/customer/bookings',
          payload: { bookingId: booking.id, status: BookingStatus.WORKER_REJECTED },
          dedupeKey: `adv_rejected:${booking.id}:${req.id}`,
        },
        tx
      );
      return b;
    }

    // ACCEPT path: verify allowed skill level for plan & check schedule conflict inside TX
    const allowedLevels = getAllowedWorkerLevelsFromSnapshot(
      booking.subscriptionSnapshot,
      booking.preferredWorkerLevel
    );
    const hasRequiredSkill = worker.approvedSkills.some((s) => allowedLevels.includes(s.currentLevel));
    if (!hasRequiredSkill || worker.user.accountStatus !== AccountStatus.ACTIVE || !worker.isApprovedWorker) {
      throw new AppError(
        403,
        `This booking requires an approved ${allowedLevels.join(' / ')} worker for this skill`,
        'WORKER_NOT_ELIGIBLE'
      );
    }

    if (booking.scheduledStartAt && booking.scheduledEndAt) {
      const conflict = await tx.booking.findFirst({
        where: {
          id: { not: booking.id },
          assignedWorkerId: worker.id,
          status: {
            in: [
              BookingStatus.AWAITING_PAYMENT,
              BookingStatus.CONFIRMED,
              BookingStatus.ASSIGNED,
              BookingStatus.ACCEPTED,
              BookingStatus.EN_ROUTE,
              BookingStatus.ARRIVED,
              BookingStatus.OTP_VERIFIED,
              BookingStatus.IN_PROGRESS,
            ],
          },
          scheduledStartAt: { lt: booking.scheduledEndAt },
          scheduledEndAt: { gt: booking.scheduledStartAt },
        },
      });
      if (conflict) {
        throw new AppError(409, 'You already have an overlapping scheduled booking in this time slot', 'SCHEDULE_CONFLICT');
      }
    }

    const isQF = isQuoteFirstBookingRecord(booking);

    await tx.workerBookingRequest.update({
      where: { id: req.id },
      data: { status: WorkerRequestStatus.ACCEPTED, respondedAt: now },
    });

    // For Quote-First verticals (Food/Travel/Events): unlock phone numbers immediately for coordination
    // and stay in PENDING_WORKER_ACCEPTANCE until worker sends Quotation v1 and customer approves it!
    const b = await tx.booking.update({
      where: { id: booking.id },
      data: isQF
        ? {
            assignedWorkerId: worker.id,
            status: BookingStatus.PENDING_WORKER_ACCEPTANCE,
            subStatus: 'worker_assigned_quoting',
            assignedAt: now,
            acceptedAt: now,
            workerContactUnlocked: true,
            customerContactUnlocked: true,
          }
        : {
            assignedWorkerId: worker.id,
            status: BookingStatus.AWAITING_PAYMENT,
            assignedAt: now,
            acceptedAt: now,
            workerContactUnlocked: false,
            customerContactUnlocked: false,
          },
      include: { service: true },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: BookingStatus.PENDING_WORKER_ACCEPTANCE,
        toStatus: b.status,
        actorId: params.workerUserId,
        actorRole: 'WORKER',
        note: isQF
          ? `Specialist accepted quote request; phones unlocked to coordinate & prepare Quotation v1`
          : `Worker accepted ADVANCE slot; awaiting customer demo payment (₹${booking.depositRequired})`,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.HIGH,
        title: isQF
          ? 'Specialist Accepted — Preparing Quotation!'
          : 'Worker Accepted! Complete Demo Payment to Confirm',
        message: isQF
          ? `${worker.user.fullName} accepted your ${booking.service.name} request (${booking.bookingCode}). Phone numbers are now unlocked so you can talk & receive your itemized quotation.`
          : `${worker.user.fullName} accepted your ${booking.service.name} booking (${booking.bookingCode}). Complete demo payment (₹${booking.depositRequired}) to confirm & unlock contact details.`,
        actionUrl: `/customer/live-tracking/${booking.id}`,
        payload: {
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          status: b.status,
          subStatus: b.subStatus,
          workerContactUnlocked: isQF,
          depositRequired: booking.depositRequired,
        },
        dedupeKey: `adv_accepted_pay:${booking.id}:${req.id}`,
      },
      tx
    );

    return b;
  });

  scheduleOutboxFlush();
  return updated;
}

export async function reassignOrRescheduleAdvanceBooking(params: {
  bookingId: string;
  actorId: string;
  actorRole: string;
  scheduledStartAt?: string;
  targetWorkerId?: string;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: { service: true, category: true },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.bookingMode !== BookingMode.ADVANCE) {
      throw new AppError(400, 'Reassignment/rescheduling here applies to ADVANCE bookings', 'INVALID_BOOKING_MODE');
    }
    if (
      params.actorRole === 'CUSTOMER' &&
      booking.customerId !== params.actorId
    ) {
      throw new AppError(403, 'Forbidden', 'FORBIDDEN');
    }

    const start = params.scheduledStartAt
      ? new Date(params.scheduledStartAt)
      : booking.scheduledStartAt;
    if (!start || start.getTime() <= Date.now() + 5 * 60 * 1000) {
      throw new AppError(400, 'Valid future schedule time is required', 'INVALID_SCHEDULE_TIME');
    }
    const end = new Date(start.getTime() + booking.service.estimatedDurationMin * 60 * 1000);

    const previouslyAsked = await tx.workerBookingRequest.findMany({
      where: { bookingId: booking.id },
      select: { workerProfileId: true },
    });
    const excludeSet = new Set(previouslyAsked.map((p) => p.workerProfileId));

    const allowedLevels = getAllowedWorkerLevelsFromSnapshot(
      booking.subscriptionSnapshot,
      booking.preferredWorkerLevel
    );
    const candidates = await findEligibleAdvanceWorkers(
      {
        requiredSkillId: booking.requiredSkillId,
        allowedLevels,
        city: booking.city,
        scheduledStartAt: start,
        scheduledEndAt: end,
        preferredWorkerId: params.targetWorkerId,
        targetLat: booking.latitude,
        targetLng: booking.longitude,
      },
      tx
    );

    const chosen =
      candidates.find((c) => !excludeSet.has(c.workerProfileId)) || candidates[0];
    if (!chosen) {
      throw new AppError(409, 'No available worker found for the selected slot', 'NO_ADVANCE_SLOT_WORKER');
    }

    await tx.workerBookingRequest.updateMany({
      where: { bookingId: booking.id, status: WorkerRequestStatus.PENDING },
      data: { status: WorkerRequestStatus.SUPERSEDED, respondedAt: new Date() },
    });

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const req = await tx.workerBookingRequest.upsert({
      where: {
        bookingId_workerProfileId: { bookingId: booking.id, workerProfileId: chosen.workerProfileId },
      },
      update: {
        status: WorkerRequestStatus.PENDING,
        notifiedAt: new Date(),
        expiresAt,
        respondedAt: null,
      },
      create: {
        bookingId: booking.id,
        workerProfileId: chosen.workerProfileId,
        bookingMode: BookingMode.ADVANCE,
        stageNumber: 1,
        radiusKm: 0,
        distanceKm: chosen.distanceKm,
        estimatedEarning: Math.round((booking.baseAmount + booking.requirementsDelta) * 0.85),
        status: WorkerRequestStatus.PENDING,
        expiresAt,
      },
    });

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        assignedWorkerId: null,
        status: BookingStatus.PENDING_WORKER_ACCEPTANCE,
        scheduledDate: start,
        scheduledStartAt: start,
        scheduledEndAt: end,
        preferredWorkerId: chosen.workerProfileId,
        workerContactUnlocked: false,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.PENDING_WORKER_ACCEPTANCE,
        actorId: params.actorId,
        actorRole: params.actorRole,
        note: `Reassigned/rescheduled ADVANCE booking to ${chosen.fullName}`,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: chosen.userId,
        bookingId: booking.id,
        eventType: 'booking:advance_request',
        room: `worker:${chosen.workerProfileId}`,
        priority: NotificationPriority.HIGH,
        title: `New Scheduled ADVANCE Request: ${booking.service.name}`,
        message: `${booking.city} · ${start.toLocaleString('en-IN')}`,
        payload: { requestId: req.id, bookingId: booking.id, bookingCode: booking.bookingCode },
        dedupeKey: `adv_reassign:${booking.id}:${chosen.workerProfileId}:${Date.now()}`,
      },
      tx
    );

    return updatedBooking;
  });

  scheduleOutboxFlush();
  return result;
}

export async function cancelBooking(params: {
  bookingId: string;
  actorId: string;
  actorRole: string;
  reason: string;
}) {
  const commercialCfg = await getCommercialConfig();
  const matchingCfg = await getMatchingConfig();
  const now = new Date();

  const cancelled = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${params.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        service: true,
        category: true,
        matchingSession: true,
        assignedWorker: true,
        payments: { where: { status: DemoPaymentStatus.SUCCEEDED } },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

    if ((params.actorRole === 'CUSTOMER' || params.actorRole === 'B2B') && booking.customerId !== params.actorId) {
      throw new AppError(403, 'You can only cancel your own bookings', 'FORBIDDEN');
    }
    if (params.actorRole === 'WORKER' && booking.assignedWorker?.userId !== params.actorId) {
      throw new AppError(403, 'You can only cancel bookings assigned to you', 'FORBIDDEN');
    }
    if (
      ([BookingStatus.COMPLETED, BookingStatus.CLOSED, BookingStatus.CANCELLED] as BookingStatus[]).includes(
        booking.status
      )
    ) {
      throw new AppError(409, `Booking cannot be cancelled in ${booking.status} state`, 'INVALID_STATE');
    }
    if (booking.status === BookingStatus.IN_PROGRESS && params.actorRole !== 'ADMIN') {
      throw new AppError(
        409,
        'Service is already IN_PROGRESS after OTP verification. Complete the job or raise a support/quotation action.',
        'INVALID_STATE'
      );
    }

    // Stop active FAST matching session immediately
    if (booking.matchingSession && booking.matchingSession.status === MatchingSessionStatus.ACTIVE) {
      await tx.matchingSession.update({
        where: { id: booking.matchingSession.id },
        data: {
          status: MatchingSessionStatus.CANCELLED,
          endedAt: now,
          endReason: `Cancelled by ${params.actorRole}: ${params.reason}`,
        },
      });
    }

    // Release FAST occupancy if a worker was assigned
    if (booking.assignedWorkerId && booking.bookingMode === BookingMode.FAST) {
      await tx.workerProfile.updateMany({
        where: { id: booking.assignedWorkerId, activeFastBookingId: booking.id },
        data: { isOccupied: false, activeFastBookingId: null },
      });
    }

    // Close all pending worker requests & push popup removal events
    const pendingReqs = await tx.workerBookingRequest.findMany({
      where: { bookingId: booking.id, status: WorkerRequestStatus.PENDING },
      include: { workerProfile: true },
    });
    if (pendingReqs.length > 0) {
      await tx.workerBookingRequest.updateMany({
        where: { id: { in: pendingReqs.map((r) => r.id) } },
        data: {
          status: WorkerRequestStatus.CANCELLED,
          respondedAt: now,
          responseNote: 'Booking cancelled',
        },
      });
      for (const r of pendingReqs) {
        await enqueueNotificationOutbox(
          {
            userId: r.workerProfile.userId,
            bookingId: booking.id,
            eventType: 'booking:request_removed',
            room: `worker:${r.workerProfileId}`,
            priority: NotificationPriority.NORMAL,
            title: 'Booking Cancelled',
            message: `Customer cancelled ${booking.service.name} (${booking.bookingCode}).`,
            payload: { requestId: r.id, bookingId: booking.id, reason: 'CANCELLED' },
            dedupeKey: `cancel_rm:${r.id}`,
            persistInApp: false,
          },
          tx
        );
      }
    }

    // Worker ARRIVED-stage cancellation without OTP -> automatic strike, priority penalty, and cooldown
    let workerStrikeApplied = false;
    let workerCooldownUntil: Date | null = null;
    if (
      params.actorRole === 'WORKER' &&
      booking.assignedWorkerId &&
      booking.status === BookingStatus.ARRIVED &&
      !booking.otpVerifiedAt
    ) {
      const windowStart = new Date(now.getTime() - (matchingCfg.arrivedCancelWindowDays || 30) * 86400000);
      const expiresAt = new Date(now.getTime() + (matchingCfg.arrivedCancelWindowDays || 30) * 86400000);

      await tx.workerStrikeLog.create({
        data: {
          workerProfileId: booking.assignedWorkerId,
          bookingId: booking.id,
          strikeType: 'ARRIVED_CANCEL_NO_OTP',
          points: 1,
          reason: `Cancelled at ARRIVED stage without Service OTP: ${params.reason}`,
          expiresAt,
        },
      });

      const activeStrikes = await tx.workerStrikeLog.count({
        where: {
          workerProfileId: booking.assignedWorkerId,
          waivedAt: null,
          expiresAt: { gt: now },
          createdAt: { gte: windowStart },
        },
      });

      const threshold = matchingCfg.arrivedCancelStrikeThreshold || 2;
      const penaltyPerStrike = matchingCfg.priorityPenaltyPerStrike || 25;
      const priorityPenalty = activeStrikes * penaltyPerStrike;

      if (activeStrikes >= threshold) {
        const cooldownMin =
          activeStrikes > threshold
            ? matchingCfg.cooldownMinutesLevel2 || 1440
            : matchingCfg.cooldownMinutesLevel1 || 60;
        workerCooldownUntil = new Date(now.getTime() + cooldownMin * 60 * 1000);
      }

      await tx.workerProfile.update({
        where: { id: booking.assignedWorkerId },
        data: {
          arrivedCancelStrikes: activeStrikes,
          matchingPriorityPenalty: priorityPenalty,
          lastStrikeAt: now,
          ...(workerCooldownUntil
            ? {
                cooldownUntil: workerCooldownUntil,
                isReadyToGo: false,
                dutyStatus: 'offline',
                presenceExpiresAt: null,
              }
            : {}),
        },
      });
      workerStrikeApplied = true;
    }

    // Notify assigned worker if already assigned
    if (booking.assignedWorkerId) {
      const assignedW = booking.assignedWorker || (await tx.workerProfile.findUnique({ where: { id: booking.assignedWorkerId } }));
      if (assignedW) {
        const isCustomerArrivalCancel =
          (params.actorRole === 'CUSTOMER' || params.actorRole === 'B2B') &&
          booking.status === BookingStatus.ARRIVED &&
          !booking.otpVerifiedAt &&
          !booking.isEmergency;
        const workerArrivalShare = Math.round(
          ((commercialCfg.arrivalCancelFeeInr || 199) * (commercialCfg.arrivalFeeWorkerSharePct || 85)) / 100
        );
        await enqueueNotificationOutbox(
          {
            userId: assignedW.userId,
            bookingId: booking.id,
            eventType: workerCooldownUntil ? 'worker:cooldown_applied' : 'booking:status_updated',
            room: `worker:${assignedW.id}`,
            priority: NotificationPriority.HIGH,
            title: workerStrikeApplied
              ? workerCooldownUntil
                ? 'Arrival Cancellation Strike & Cooldown Applied'
                : 'Arrival Cancellation Strike Recorded'
              : isCustomerArrivalCancel
              ? `Booking Cancelled After Arrival — ₹${workerArrivalShare} Credited`
              : 'Assigned Booking Cancelled',
            message: workerStrikeApplied
              ? `You cancelled ${booking.bookingCode} after ARRIVED without OTP. Priority penalty applied.${workerCooldownUntil ? ` Cooldown active until ${workerCooldownUntil.toLocaleTimeString('en-IN')}.` : ''}`
              : isCustomerArrivalCancel
              ? `Customer cancelled ${booking.bookingCode} after you arrived. ₹${workerArrivalShare} (85% of ₹${commercialCfg.arrivalCancelFeeInr || 199} arrival fee) credited to your earnings.`
              : `Booking ${booking.bookingCode} (${booking.service.name}) was cancelled. Reason: ${params.reason}`,
            payload: {
              bookingId: booking.id,
              status: BookingStatus.CANCELLED,
              workerStrikeApplied,
              cooldownUntil: workerCooldownUntil?.toISOString() ?? null,
            },
            dedupeKey: `cancel_worker:${booking.id}`,
          },
          tx
        );
      }
    }

    // Compulsory ₹199 Arrival Fee if CUSTOMER/B2B cancels after worker has ARRIVED (non-emergency, before OTP)
    const paidTotal = booking.payments.reduce((acc, p) => acc + p.amount, 0);
    const isCustomerArrivalCancel =
      (params.actorRole === 'CUSTOMER' || params.actorRole === 'B2B') &&
      booking.status === BookingStatus.ARRIVED &&
      !booking.otpVerifiedAt &&
      !booking.isEmergency;

    const isQF = isQuoteFirstBookingRecord(booking);
    let cancellationFee = 0;
    let refundAmount = 0;
    let walletPaid = 0;
    let pendingDue = 0;
    let arrivalSubStatus: string | undefined;
    let refundStatus = 'NONE';
    let refundPolicyNote = '';

    if (isQF && paidTotal === 0) {
      // Quote-First before advance payment: ₹0 free cancellation!
      cancellationFee = 0;
      refundAmount = 0;
      refundStatus = 'NONE';
      refundPolicyNote = 'Free cancellation before advance payment';
    } else if (isQF && paidTotal > 0) {
      // Advance paid on Food/Travel/Events: queue for Manager approval & wallet refund!
      const fair = computeFairCancellationRefund({
        actorRole: params.actorRole,
        paidAmount: paidTotal,
        scheduledStartAt: booking.scheduledStartAt,
        now,
      });
      cancellationFee = fair.cancellationFee;
      refundAmount = fair.suggestedRefund;
      refundStatus = 'PENDING_MANAGER_REVIEW';
      refundPolicyNote = fair.policyNote;
    } else if (isCustomerArrivalCancel) {
      const feeTarget = commercialCfg.arrivalCancelFeeInr ?? 199;
      const workerSharePct = commercialCfg.arrivalFeeWorkerSharePct ?? 85;
      const feeRes = await chargeCompulsoryVisitingFee(tx, {
        booking,
        amountInr: feeTarget,
        workerSharePct,
        alreadyPaidOffset: paidTotal,
        descriptionPrefix: 'Platform Arrival Fee deducted (cancelled after worker arrival)',
        paymentNote: `Compulsory ₹${feeTarget} Platform Arrival Fee on post-arrival customer cancellation`,
      });
      cancellationFee = feeRes.feeAmount;
      walletPaid = feeRes.walletPaid;
      pendingDue = feeRes.pendingDue;
      refundAmount = Math.max(0, paidTotal - feeTarget);
      refundStatus = refundAmount > 0 ? 'PENDING_MANAGER_REVIEW' : 'NONE';
      arrivalSubStatus = 'cancelled_arrival_fee';
    } else {
      const withinGrace =
        booking.status === BookingStatus.SEARCHING ||
        booking.status === BookingStatus.PENDING_WORKER_ACCEPTANCE ||
        (booking.acceptedAt &&
          now.getTime() - booking.acceptedAt.getTime() <= commercialCfg.cancellationFeeGraceMin * 60 * 1000);

      cancellationFee =
        params.actorRole === 'CUSTOMER' && !withinGrace && paidTotal > 0
          ? Math.round((paidTotal * commercialCfg.cancellationFeePct) / 100)
          : 0;
      refundAmount = Math.max(0, paidTotal - cancellationFee);
      refundStatus = refundAmount > 0 ? 'PENDING_MANAGER_REVIEW' : 'NONE';
    }

    await tx.bookingCancellation.create({
      data: {
        bookingId: booking.id,
        cancelledById: params.actorId,
        cancelledByRole: params.actorRole,
        reason: refundPolicyNote ? `${params.reason} · ${refundPolicyNote}` : params.reason,
        cancellationFee,
        refundAmount,
        refundStatus,
      },
    });

    if (refundStatus === 'PENDING_MANAGER_REVIEW') {
      const reviewers = await tx.user.findMany({
        where: {
          accountStatus: AccountStatus.ACTIVE,
          role: { in: [UserRole.MANAGER, UserRole.ADMIN] },
        },
        select: { id: true, role: true },
      });
      if (reviewers.length > 0) {
        await tx.notification.createMany({
          data: reviewers.map((rv) => ({
            userId: rv.id,
            bookingId: booking.id,
            type: 'REFUND_REVIEW_REQUESTED',
            title: `Refund Approval Needed: ${booking.bookingCode}`,
            message: `Cancelled booking (${booking.service.name}) had ₹${paidTotal} paid. Suggested wallet refund: ₹${refundAmount}.`,
            actionUrl: rv.role === UserRole.MANAGER ? '/manager/payouts' : '/admin/bookings',
            metadata: { bookingId: booking.id, bookingCode: booking.bookingCode, refundAmount, paidTotal },
          })),
        });
      }
    }

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.CANCELLED,
        ...(arrivalSubStatus
          ? {
              subStatus: arrivalSubStatus,
              visitingFeeAmount: cancellationFee,
              totalAmount: cancellationFee,
              paymentStatus: pendingDue === 0 ? BookingPaymentStatus.PAID : BookingPaymentStatus.UNPAID,
            }
          : refundStatus === 'PENDING_MANAGER_REVIEW'
          ? { subStatus: 'refund_pending_manager' }
          : {}),
        cancelledAt: now,
        cancellationReason: params.reason,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.CANCELLED,
        actorId: params.actorId,
        actorRole: params.actorRole,
        note: arrivalSubStatus
          ? `${params.reason} -> cancelled_arrival_fee (₹${cancellationFee} arrival fee)`
          : params.reason,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: `user:${booking.customerId}`,
        priority: arrivalSubStatus ? NotificationPriority.HIGH : NotificationPriority.NORMAL,
        title: arrivalSubStatus ? `Booking Cancelled — ₹${cancellationFee} Arrival Fee Applied` : 'Booking Cancelled',
        message: arrivalSubStatus
          ? pendingDue === 0
            ? `Booking ${booking.bookingCode} cancelled after worker arrival. ₹${cancellationFee} arrival fee settled.`
            : `Booking ${booking.bookingCode} cancelled after worker arrival. ₹${walletPaid} deducted from wallet; please pay remaining ₹${pendingDue} arrival fee.`
          : `Booking ${booking.bookingCode} cancelled.${refundAmount > 0 ? ` Demo refund: ₹${refundAmount}.` : ''}`,
        payload: {
          bookingId: booking.id,
          status: BookingStatus.CANCELLED,
          subStatus: arrivalSubStatus ?? null,
          visitingFeeAmount: arrivalSubStatus ? cancellationFee : 0,
          pendingDue,
          refundAmount,
        },
        dedupeKey: `cancel_cust:${booking.id}`,
      },
      tx
    );

    return {
      booking: updated,
      cancellationFee,
      walletPaid,
      pendingDue,
      refundAmount,
      workerStrikeApplied,
      workerCooldownUntil,
    };
  });

  invalidateCustomerSubscriptionCache(cancelled.booking.customerId);
  invalidateCustomerWalletCache(cancelled.booking.customerId);
  scheduleOutboxFlush();
  return cancelled;
}

/**
 * Admin Direct Emergency Dispatch: assigns any verified worker to a customer's emergency
 * (or searching) booking immediately, unlocking contacts for both sides and notifying in real time.
 */
export async function adminDispatchEmergencyWorker(params: {
  adminId: string;
  bookingId: string;
  workerProfileId: string;
  forceAssign?: boolean;
  adminNote?: string;
}) {
  const now = new Date();
  const matchingCfg = await getMatchingConfig();

  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "bookings" WHERE "id" = ${params.bookingId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    }

    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        service: true,
        category: true,
        matchingSession: true,
        customer: { select: { id: true, fullName: true, phone: true } },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

    if (
      ([BookingStatus.COMPLETED, BookingStatus.CLOSED, BookingStatus.CANCELLED] as BookingStatus[]).includes(
        booking.status
      )
    ) {
      throw new AppError(409, `Cannot dispatch worker for ${booking.status} booking`, 'INVALID_STATE');
    }

    await tx.$queryRaw`
      SELECT "id" FROM "worker_profiles" WHERE "id" = ${params.workerProfileId} FOR UPDATE
    `;

    const worker = await tx.workerProfile.findUnique({
      where: { id: params.workerProfileId },
      include: {
        user: { select: { id: true, fullName: true, phone: true, accountStatus: true } },
      },
    });
    if (!worker) throw new AppError(404, 'Worker profile not found', 'WORKER_NOT_FOUND');

    if (worker.user.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError(409, `Worker account is ${worker.user.accountStatus}`, 'WORKER_INACTIVE');
    }

    if (
      (worker.isOccupied || worker.activeFastBookingId) &&
      worker.activeFastBookingId !== booking.id &&
      !params.forceAssign
    ) {
      throw new AppError(
        409,
        `${worker.user.fullName} is currently occupied on another active job. Enable Force Dispatch if urgent.`,
        'WORKER_OCCUPIED'
      );
    }

    // If re-assigning from a previous worker, release old worker's occupancy on this booking
    if (booking.assignedWorkerId && booking.assignedWorkerId !== worker.id) {
      await tx.workerProfile.updateMany({
        where: { id: booking.assignedWorkerId, activeFastBookingId: booking.id },
        data: { isOccupied: false, activeFastBookingId: null },
      });
    }

    const distanceKm =
      worker.latitude != null && worker.longitude != null
        ? haversineDistanceKm(worker.latitude, worker.longitude, booking.latitude, booking.longitude)
        : null;

    const commissionPct =
      (booking.subscriptionSnapshot as any)?.commissionPctDemo ?? 25;
    const estEarning = Math.max(
      1,
      Math.round((booking.baseAmount + booking.requirementsDelta) * (1 - commissionPct / 100))
    );

    const prevWf = (booking.workflowState as Record<string, unknown> | null) || {};
    const isEmergency =
      booking.subStatus === 'emergency_admin_dispatch' ||
      booking.subStatus === 'emergency_dispatched' ||
      Boolean(prevWf.isEmergency);

    const existingActiveFast = await tx.booking.findFirst({
      where: {
        id: { not: booking.id },
        assignedWorkerId: worker.id,
        bookingMode: BookingMode.FAST,
        status: {
          in: [
            BookingStatus.ACCEPTED,
            BookingStatus.CONFIRMED,
            BookingStatus.EN_ROUTE,
            BookingStatus.ARRIVED,
            BookingStatus.OTP_VERIFIED,
            BookingStatus.IN_PROGRESS,
          ],
        },
      },
      select: { id: true },
    });

    if (existingActiveFast && !params.forceAssign) {
      throw new AppError(
        409,
        `${worker.user.fullName} is currently occupied on another active job. Enable Force Dispatch if urgent.`,
        'WORKER_OCCUPIED'
      );
    }

    await tx.workerProfile.update({
      where: { id: worker.id },
      data: {
        isOccupied: true,
        activeFastBookingId: booking.id,
      },
    });

    const savedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        assignedWorkerId: worker.id,
        ...(existingActiveFast && params.forceAssign ? { bookingMode: BookingMode.ADVANCE } : {}),
        status: BookingStatus.ACCEPTED,
        subStatus: isEmergency ? 'emergency_dispatched' : 'admin_dispatched',
        assignedAt: now,
        acceptedAt: now,
        workerContactUnlocked: true,
        customerContactUnlocked: true,
        estimatedDistanceKm: distanceKm,
        estimatedArrivalNote: buildArrivalDistanceNote(distanceKm),
        workflowState: {
          ...prevWf,
          isEmergency,
          dispatchedByAdminId: params.adminId,
          dispatchedAt: now.toISOString(),
        } as Prisma.InputJsonValue,
      },
      include: {
        service: true,
        category: true,
        requiredSkill: true,
        customer: { select: { id: true, fullName: true, phone: true } },
        assignedWorker: {
          include: { user: { select: { id: true, fullName: true, phone: true } } },
        },
      },
    });

    if (booking.matchingSession) {
      await tx.matchingSession.update({
        where: { id: booking.matchingSession.id },
        data: {
          status: MatchingSessionStatus.MATCHED,
          endedAt: now,
          endReason: `Admin directly dispatched ${worker.workerCode}`,
        },
      });
    }

    // Supersede any open requests on other workers and log an ACCEPTED request for the dispatched worker
    await tx.workerBookingRequest.updateMany({
      where: {
        bookingId: booking.id,
        workerProfileId: { not: worker.id },
        status: WorkerRequestStatus.PENDING,
      },
      data: {
        status: WorkerRequestStatus.SUPERSEDED,
        respondedAt: now,
        responseNote: 'Admin directly dispatched another specialist',
      },
    });

    await tx.workerBookingRequest.upsert({
      where: {
        bookingId_workerProfileId: {
          bookingId: booking.id,
          workerProfileId: worker.id,
        },
      },
      update: {
        status: WorkerRequestStatus.ACCEPTED,
        distanceKm,
        estimatedEarning: estEarning,
        respondedAt: now,
        responseNote: params.adminNote || 'Dispatched directly by Admin Operations',
      },
      create: {
        bookingId: booking.id,
        workerProfileId: worker.id,
        bookingMode: booking.bookingMode,
        stageNumber: 1,
        radiusKm: 0,
        distanceKm,
        estimatedEarning: estEarning,
        status: WorkerRequestStatus.ACCEPTED,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        respondedAt: now,
        responseNote: params.adminNote || 'Dispatched directly by Admin Operations',
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.ACCEPTED,
        actorId: params.adminId,
        actorRole: 'ADMIN',
        note: `Admin directly dispatched ${worker.user.fullName} (${worker.workerCode})${params.adminNote ? ` — ${params.adminNote}` : ''}`,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: worker.user.id,
        bookingId: booking.id,
        eventType: 'booking:emergency_assigned',
        room: `worker:${worker.id}`,
        priority: NotificationPriority.HIGH,
        title: `${isEmergency ? '🚨 EMERGENCY' : '⚡ ADMIN'} DISPATCH: ${booking.service.name}`,
        message: `Dispatched to ${booking.customer.fullName} (${booking.address}). Phone: ${booking.customer.phone}. Start Journey now!`,
        actionUrl: isEmergency ? '/worker/emergency' : '/worker/jobs',
        payload: {
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          serviceName: booking.service.name,
          isEmergency,
          customerName: booking.customer.fullName,
          customerPhone: booking.customer.phone,
          address: booking.address,
          distanceKm,
        },
        dedupeKey: `admin_dispatch_worker:${booking.id}:${worker.id}:${now.getTime()}`,
      },
      tx
    );

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.HIGH,
        title: `${isEmergency ? '🚨 Emergency Specialist Dispatched!' : 'Specialist Assigned by Admin!'}`,
        message: `${worker.user.fullName} (${worker.user.phone || worker.workerCode}) has been dispatched to your location for ${booking.service.name}.`,
        actionUrl: `/customer/live-tracking/${booking.id}`,
        payload: {
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          status: BookingStatus.ACCEPTED,
          isEmergency,
          worker: {
            id: worker.id,
            name: worker.user.fullName,
            phone: worker.user.phone,
            workerCode: worker.workerCode,
            ratingAvg: worker.ratingAvg,
          },
          estimatedDistanceKm: distanceKm,
          estimatedArrivalNote: savedBooking.estimatedArrivalNote,
        },
        dedupeKey: `admin_dispatch_cust:${booking.id}:${worker.id}:${now.getTime()}`,
      },
      tx
    );

    await enqueueNotificationOutbox(
      {
        userId: params.adminId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: 'admin:ops',
        priority: NotificationPriority.NORMAL,
        title: 'Admin Dispatch Confirmed',
        message: `${worker.user.fullName} dispatched for ${booking.bookingCode}`,
        payload: {
          bookingId: booking.id,
          status: BookingStatus.ACCEPTED,
          isEmergency,
        },
        dedupeKey: `admin_dispatch_ops:${booking.id}:${now.getTime()}`,
        persistInApp: false,
      },
      tx
    );

    void matchingCfg;
    return savedBooking;
  });

  scheduleOutboxFlush();

  const dispatchLocationUpdatedAt = updated.assignedWorker?.locationUpdatedAt;
  if (
    updated.assignedWorker &&
    updated.assignedWorker.latitude != null &&
    updated.assignedWorker.longitude != null &&
    updated.assignedWorker.locationPermissionState !== 'denied' &&
    updated.assignedWorker.locationPermissionState !== 'unavailable' &&
    isWorkerLiveLocationFresh(dispatchLocationUpdatedAt)
  ) {
    const distanceKm = haversineDistanceKm(
      updated.assignedWorker.latitude,
      updated.assignedWorker.longitude,
      updated.latitude,
      updated.longitude
    );
    const locPayload = {
      bookingId: updated.id,
      status: 'LIVE',
      latitude: updated.assignedWorker.latitude,
      longitude: updated.assignedWorker.longitude,
      accuracyM: updated.assignedWorker.locationAccuracyM ?? null,
      distanceKm,
      arrivalNote: buildArrivalDistanceNote(distanceKm),
      updatedAt: dispatchLocationUpdatedAt.toISOString(),
    };
    emitToRoom(`booking:${updated.id}`, 'booking:worker_location', locPayload);
    emitToRoom(`user:${updated.customerId}`, 'booking:worker_location', locPayload);
  }

  return updated;
}

export function withEmergencyMeta<T extends { subStatus?: string | null; workflowState?: unknown }>(b: T) {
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

export async function getBookingDispatchBundle(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      service: true,
      category: true,
      requiredSkill: true,
      customer: { select: { id: true, fullName: true, email: true, phone: true, city: true, avatarUrl: true } },
      assignedWorker: {
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true, avatarUrl: true } },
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

  const matchingCfg = await getMatchingConfig();
  const now = new Date();
  const allowedLevels = getAllowedWorkerLevelsFromSnapshot(
    booking.subscriptionSnapshot,
    booking.preferredWorkerLevel
  );

  const allWorkers = await prisma.workerProfile.findMany({
    where: {
      OR: [
        ...(booking.assignedWorkerId ? [{ id: booking.assignedWorkerId }] : []),
        {
          approvedSkills: {
            some: {
              approvalStatus: SkillApprovalStatus.ACTIVE,
              currentLevel: { in: [WorkerLevel.JUNIOR, WorkerLevel.SENIOR] },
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
        allowedLevels,
        targetLat: booking.latitude,
        targetLng: booking.longitude,
        maxRadiusKm: 15,
        now,
        requireLiveSocket: matchingCfg.requireLiveSocket !== false,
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
        allowedLevels,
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

  return { booking: withEmergencyMeta(booking), workerDiagnostics };
}

async function emitQuoteFirstStaffAlert(
  tx: Prisma.TransactionClient,
  booking: { id: string; bookingCode: string; city: string; categoryId: string },
  serviceName: string,
  eventTag: 'QUOTE_REQUESTED' | 'UNASSIGNED_QUOTE_REQUEST'
) {
  const staff = await tx.user.findMany({
    where: {
      accountStatus: AccountStatus.ACTIVE,
      OR: [
        { role: UserRole.ADMIN },
        {
          role: UserRole.MANAGER,
          ...(booking.city
            ? {
                OR: [
                  { city: null },
                  { city: '' },
                  { city: { contains: booking.city, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
      ],
    },
    select: { id: true, role: true },
  });
  if (staff.length > 0) {
    await tx.notification.createMany({
      data: staff.map((s) => ({
        userId: s.id,
        bookingId: booking.id,
        type: eventTag,
        title:
          eventTag === 'UNASSIGNED_QUOTE_REQUEST'
            ? `Unassigned Quote Request: ${booking.bookingCode}`
            : `New Quote-First Booking: ${booking.bookingCode}`,
        message: `${serviceName} in ${booking.city} (${booking.bookingCode}). ${
          eventTag === 'UNASSIGNED_QUOTE_REQUEST'
            ? 'Please assign a verified specialist right away.'
            : 'Phone numbers unlocked for coordination & quotation.'
        }`,
        actionUrl: s.role === UserRole.MANAGER ? '/manager/bookings' : '/admin/bookings',
        metadata: { bookingId: booking.id, bookingCode: booking.bookingCode, eventTag },
      })),
    });
  }
}

const activityCategoriesCache = new TtlCache<Array<{ id: string; name: string; slug: string }>>(10);
const ACTIVITY_CATEGORIES_TTL_MS = 5 * 60_000;

export async function getActivityLedger(params: {
  activeCityFilter?: string | null;
  fromDate?: Date;
  toDate?: Date;
  categorySlug?: string;
  subscriptionTier?: string;
  status?: string;
  paymentMethod?: string;
  bookingMode?: string;
  search?: string;
}) {
  const { activeCityFilter, fromDate, toDate, categorySlug, subscriptionTier, status, paymentMethod, bookingMode, search } = params;

  const where: Prisma.BookingWhereInput = {
    ...(activeCityFilter
      ? {
          OR: [
            { city: { contains: activeCityFilter, mode: 'insensitive' } },
            { city: { equals: 'Local City', mode: 'insensitive' } },
            { city: { equals: 'Detected Area', mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(fromDate || toDate
      ? {
          createdAt: {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
          },
        }
      : {}),
    ...(categorySlug ? { category: { slug: categorySlug } } : {}),
    ...(status ? { status: status as BookingStatus } : {}),
    ...(bookingMode === 'EMERGENCY'
      ? { subStatus: { in: ['emergency_admin_dispatch', 'emergency_dispatched'] } }
      : bookingMode && bookingMode !== 'ALL'
      ? { bookingMode: bookingMode as BookingMode }
      : {}),
    ...(search
      ? {
          OR: [
            { bookingCode: { contains: search, mode: 'insensitive' } },
            { service: { name: { contains: search, mode: 'insensitive' } } },
            { category: { name: { contains: search, mode: 'insensitive' } } },
            { customer: { fullName: { contains: search, mode: 'insensitive' } } },
            { customer: { phone: { contains: search, mode: 'insensitive' } } },
            { customer: { email: { contains: search, mode: 'insensitive' } } },
            { assignedWorker: { workerCode: { contains: search, mode: 'insensitive' } } },
            { assignedWorker: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [bookings, categories] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: {
        service: { select: { id: true, name: true, slug: true } },
        category: { select: { id: true, name: true, slug: true } },
        customer: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            city: true,
            customerSubscriptions: {
              where: { status: 'ACTIVE' },
              include: { plan: { select: { code: true, name: true } } },
              take: 1,
            },
          },
        },
        assignedWorker: {
          select: {
            id: true,
            workerCode: true,
            user: { select: { id: true, fullName: true, phone: true } },
          },
        },
        quotations: {
          select: { id: true, version: true, extraAmount: true, reason: true, status: true, createdAt: true },
          orderBy: { version: 'desc' },
        },
        payments: {
          select: { id: true, method: true, purpose: true, amount: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
        cancellation: { select: { reason: true, cancelledByRole: true } },
        review: { select: { rating: true, comment: true } },
        earningLedger: {
          select: {
            grossAmount: true,
            platformCommissionPct: true,
            platformCommissionAmount: true,
            passThroughAmount: true,
            workerNetAmount: true,
            cashCollectedByWorker: true,
            cashDueToPlatform: true,
            paymentMethod: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    }),
    activityCategoriesCache.getOrSet('active', ACTIVITY_CATEGORIES_TTL_MS, () =>
      prisma.serviceCategory.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true },
        orderBy: { sortOrder: 'asc' },
      })
    ),
  ]);

  const enriched = bookings.map((b) => {
    const snap = (b.subscriptionSnapshot as Record<string, any> | null) || {};
    const planCode = String(
      snap.planCode || b.customer?.customerSubscriptions?.[0]?.plan?.code || 'FREE'
    ).toUpperCase();
    const planName = String(
      snap.planName || b.customer?.customerSubscriptions?.[0]?.plan?.name || planCode
    );
    const withMeta = withEmergencyMeta(b);
    const commissionPct = b.earningLedger?.platformCommissionPct ?? Number(snap.commissionPctDemo ?? 25);
    const baseWorkAmount = Number(b.baseAmount || 0) + Number(b.requirementsDelta || 0);
    const ledgerSettled = Boolean(b.earningLedger);
    const commissionAmount = b.earningLedger?.platformCommissionAmount ?? 0;
    const companyProfit = commissionAmount + Number(b.platformFee || 0);
    const workerPayout = b.earningLedger?.workerNetAmount ?? 0;
    const successPayment = (b.payments || []).find((p) => p.status === DemoPaymentStatus.SUCCEEDED) || (b.payments || [])[0];
    const resolvedPayMethod = String(
      successPayment?.method || b.preferredPaymentMode || b.earningLedger?.paymentMethod || 'CASH_DEMO'
    );
    const payMethodLabelMap: Record<string, string> = {
      UPI_DEMO: 'UPI',
      CARD_DEMO: 'Card',
      WALLET_DEMO: 'Wallet',
      CASH_DEMO: 'Cash',
      ONLINE_DEMO: 'Online',
    };
    const paymentMethodLabel = payMethodLabelMap[resolvedPayMethod] || resolvedPayMethod;

    return {
      id: b.id,
      bookingCode: b.bookingCode,
      createdAt: b.createdAt,
      scheduledStartAt: b.scheduledStartAt,
      completedAt: b.completedAt,
      status: b.status,
      bookingMode: b.bookingMode,
      isEmergency: withMeta.isEmergency,
      emergencyScenario: withMeta.emergencyScenario,
      city: b.city,
      address: b.address,
      totalAmount: b.totalAmount,
      paymentStatus: b.paymentStatus,
      paymentMethod: resolvedPayMethod,
      paymentMethodLabel,
      payments: b.payments || [],
      cancellation: b.cancellation || null,
      subscriptionTier: planCode,
      subscriptionName: planName,
      service: b.service,
      category: b.category,
      customer: b.customer
        ? {
            id: b.customer.id,
            fullName: b.customer.fullName,
            phone: b.customer.phone,
            email: b.customer.email,
            city: b.customer.city,
          }
        : null,
      assignedWorker: b.assignedWorker,
      quotations: b.quotations || [],
      review: b.review,
      earningLedger: b.earningLedger,
      financials: {
        baseWorkAmount,
        discountAmount: Number(b.discountAmount || 0),
        couponCode: b.couponCode || null,
        extraWorkAmount: Number(b.extraWorkAmount || 0),
        platformFee: Number(b.platformFee || 0),
        visitingFeeAmount: Number(b.visitingFeeAmount || 0),
        tipAmount: Number(b.tipAmount || 0),
        totalAmount: Number(b.totalAmount || 0),
        commissionPct,
        commissionAmount,
        companyProfit,
        workerPayout,
        passThroughAmount: b.earningLedger?.passThroughAmount ?? 0,
        cashCollectedByWorker: b.earningLedger?.cashCollectedByWorker ?? 0,
        cashDueToPlatform: b.earningLedger?.cashDueToPlatform ?? 0,
        ledgerSettled,
      },
    };
  });

  const subscriptionBreakdown = ['FREE', 'PLUS', 'PRO', 'ULTRA'].map((tier) => {
    const items = enriched.filter((x) => x.subscriptionTier === tier);
    return {
      tier,
      count: items.length,
      completedCount: items.filter((x) => x.status === 'COMPLETED' || x.status === 'CLOSED').length,
      revenueInr: items.reduce((s, x) => s + Number(x.totalAmount || 0), 0),
      profitInr: items.reduce((s, x) => s + Number(x.financials.companyProfit || 0), 0),
    };
  });

  let activities = subscriptionTier
    ? enriched.filter((x) => x.subscriptionTier === subscriptionTier)
    : enriched;
  if (paymentMethod && paymentMethod !== 'ALL') {
    activities = activities.filter((x) => x.paymentMethod === paymentMethod);
  }

  const summary = {
    totalCount: activities.length,
    completedCount: activities.filter((x) => x.status === 'COMPLETED' || x.status === 'CLOSED').length,
    activeCount: activities.filter((x) =>
      ['SEARCHING', 'ACCEPTED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(x.status)
    ).length,
    cancelledCount: activities.filter((x) => x.status === 'CANCELLED' || x.status === 'NO_WORKER_FOUND').length,
    totalRevenueInr: activities.reduce((s, x) => s + Number(x.totalAmount || 0), 0),
    totalDiscountsInr: activities.reduce((s, x) => s + Number(x.financials.discountAmount || 0), 0),
    totalExtraWorkInr: activities.reduce((s, x) => s + Number(x.financials.extraWorkAmount || 0), 0),
    totalCompanyProfitInr: activities.reduce((s, x) => s + Number(x.financials.companyProfit || 0), 0),
    totalWorkerPayoutInr: activities.reduce((s, x) => s + Number(x.financials.workerPayout || 0), 0),
  };

  return { activities, summary, subscriptionBreakdown, categories };
}
