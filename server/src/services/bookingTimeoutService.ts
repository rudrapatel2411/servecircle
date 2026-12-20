import {
  AccountStatus,
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  NotificationPriority,
  Prisma,
  QuotationStatus,
  UserRole,
  WorkerRequestStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { getCommercialConfig, type CommercialConfig } from './configService.js';
import { haversineDistanceKm } from './geoService.js';
import { enqueueNotificationOutbox } from './outboxService.js';

export interface StageDeadlineInfo {
  label: string;
  expiresAt: string;
  maxMinutes: number;
  kind?: 'expiry' | 'escalation' | 'reminder';
}

const MIN_MS = 60_000;
const AVG_CITY_SPEED_KMH = 22;

export function resolveCategoryMaxDurationMin(
  booking: {
    service?: { slug?: string | null } | null;
    category?: { slug?: string | null } | null;
    workflowState?: unknown;
  },
  cfg: CommercialConfig
): number {
  const map = cfg.categoryMaxDurationHours || {};
  const svcSlug = booking.service?.slug?.toLowerCase() || '';
  const catSlug = booking.category?.slug?.toLowerCase() || '';
  const baseHours =
    (svcSlug && typeof map[svcSlug] === 'number' ? map[svcSlug] : undefined) ??
    (catSlug && typeof map[catSlug] === 'number' ? map[catSlug] : undefined) ??
    (typeof map.default === 'number' ? map.default : undefined) ??
    Math.round((cfg.inProgressMaxDurationMin || 480) / 60);

  const wf =
    booking.workflowState && typeof booking.workflowState === 'object'
      ? (booking.workflowState as Record<string, unknown>)
      : {};
  const extMin = typeof wf.durationExtensionMin === 'number' && wf.durationExtensionMin > 0 ? wf.durationExtensionMin : 0;

  return Math.max(60, Math.round(baseHours * 60 + extMin));
}

export function estimateTravelMinutes(
  distanceKm: number | null | undefined,
  wf?: Record<string, unknown>
): number {
  if (wf && typeof wf.revisedEtaMin === 'number' && wf.revisedEtaMin > 0) {
    return Math.round(wf.revisedEtaMin);
  }
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm >= 0) {
    return Math.max(10, Math.min(120, Math.round((distanceKm / AVG_CITY_SPEED_KMH) * 60)));
  }
  return 30;
}

export function computeAdvanceJourneyStartAt(booking: {
  scheduledStartAt?: Date | string | null;
  estimatedDistanceKm?: number | null;
  workflowState?: unknown;
}, cfg: CommercialConfig): Date | null {
  if (!booking.scheduledStartAt) return null;
  const slotMs = new Date(booking.scheduledStartAt).getTime();
  if (!Number.isFinite(slotMs)) return null;
  const wf =
    booking.workflowState && typeof booking.workflowState === 'object'
      ? (booking.workflowState as Record<string, unknown>)
      : {};
  const travelMin = estimateTravelMinutes(booking.estimatedDistanceKm, wf);
  const prepBuffer = cfg.advancePrepBufferMin ?? 30;
  return new Date(slotMs - (travelMin + prepBuffer) * MIN_MS);
}

/**
 * Single source of truth for stage deadlines shown on Customer, Worker & Admin UIs
 * and checked by the background scheduler.
 */
export function computeStageDeadline(
  booking: {
    status: BookingStatus;
    bookingMode: BookingMode;
    isEmergency?: boolean;
    createdAt: Date | string;
    updatedAt: Date | string;
    scheduledStartAt?: Date | string | null;
    assignedAt?: Date | string | null;
    acceptedAt?: Date | string | null;
    enRouteAt?: Date | string | null;
    arrivedAt?: Date | string | null;
    otpVerifiedAt?: Date | string | null;
    startedAt?: Date | string | null;
    estimatedDistanceKm?: number | null;
    workflowState?: unknown;
    service?: { slug?: string | null } | null;
    category?: { slug?: string | null } | null;
    matchingSession?: { deadlineAt?: Date | string | null } | null;
  },
  cfg: CommercialConfig
): StageDeadlineInfo | null {
  const toMs = (v?: Date | string | null) => (v ? new Date(v).getTime() : null);
  const wf =
    booking.workflowState && typeof booking.workflowState === 'object'
      ? (booking.workflowState as Record<string, unknown>)
      : {};

  if (booking.status === BookingStatus.SEARCHING) {
    if (booking.isEmergency) return null;
    const dl = toMs(booking.matchingSession?.deadlineAt);
    if (!dl) return null;
    const startMs = toMs(booking.createdAt) ?? dl;
    return {
      label: 'Worker search window',
      expiresAt: new Date(dl).toISOString(),
      maxMinutes: Math.max(1, Math.round((dl - startMs) / MIN_MS)),
      kind: 'expiry',
    };
  }

  if (booking.status === BookingStatus.PENDING_WORKER_ACCEPTANCE) {
    const base = toMs(booking.createdAt) ?? Date.now();
    return {
      label: 'Worker accept window',
      expiresAt: new Date(base + cfg.pendingAcceptanceTimeoutMin * MIN_MS).toISOString(),
      maxMinutes: cfg.pendingAcceptanceTimeoutMin,
      kind: 'expiry',
    };
  }

  if (booking.status === BookingStatus.AWAITING_PAYMENT) {
    const base = toMs(booking.acceptedAt) ?? toMs(booking.updatedAt) ?? toMs(booking.createdAt) ?? Date.now();
    return {
      label: 'Deposit payment window',
      expiresAt: new Date(base + cfg.awaitingPaymentTimeoutMin * MIN_MS).toISOString(),
      maxMinutes: cfg.awaitingPaymentTimeoutMin,
      kind: 'expiry',
    };
  }

  if (
    booking.status === BookingStatus.ACCEPTED ||
    booking.status === BookingStatus.CONFIRMED ||
    booking.status === BookingStatus.ASSIGNED
  ) {
    if (booking.bookingMode === BookingMode.ADVANCE && booking.scheduledStartAt) {
      const leaveBy = computeAdvanceJourneyStartAt(booking, cfg);
      if (leaveBy) {
        return {
          label: 'Expected journey start',
          expiresAt: leaveBy.toISOString(),
          maxMinutes: estimateTravelMinutes(booking.estimatedDistanceKm, wf) + (cfg.advancePrepBufferMin ?? 30),
          kind: 'reminder',
        };
      }
    }
    const base = toMs(booking.acceptedAt) ?? toMs(booking.assignedAt) ?? toMs(booking.updatedAt) ?? Date.now();
    const limit = cfg.fastAcceptedStartTimeoutMin ?? 30;
    return {
      label: 'Start journey SLA',
      expiresAt: new Date(base + limit * MIN_MS).toISOString(),
      maxMinutes: limit,
      kind: 'escalation',
    };
  }

  if (booking.status === BookingStatus.EN_ROUTE) {
    const base = toMs(booking.enRouteAt) ?? toMs(booking.updatedAt) ?? Date.now();
    const etaMin = estimateTravelMinutes(booking.estimatedDistanceKm, wf);
    const graceMin = cfg.enRouteEtaGraceMin ?? 30;
    const totalMin = etaMin + graceMin;
    return {
      label: `ETA + ${graceMin}m grace`,
      expiresAt: new Date(base + totalMin * MIN_MS).toISOString(),
      maxMinutes: totalMin,
      kind: 'escalation',
    };
  }

  if (booking.status === BookingStatus.ARRIVED || booking.status === BookingStatus.OTP_VERIFIED) {
    const base = toMs(booking.otpVerifiedAt) ?? toMs(booking.arrivedAt) ?? toMs(booking.updatedAt) ?? Date.now();
    const limit = cfg.arrivedStartTimeoutMin ?? 30;
    return {
      label: 'Start work SLA',
      expiresAt: new Date(base + limit * MIN_MS).toISOString(),
      maxMinutes: limit,
      kind: 'escalation',
    };
  }

  if (booking.status === BookingStatus.IN_PROGRESS) {
    const base = toMs(booking.startedAt) ?? toMs(booking.otpVerifiedAt) ?? toMs(booking.updatedAt) ?? Date.now();
    const maxMin = resolveCategoryMaxDurationMin(booking, cfg);
    return {
      label: 'Category duration limit',
      expiresAt: new Date(base + maxMin * MIN_MS).toISOString(),
      maxMinutes: maxMin,
      kind: 'escalation',
    };
  }

  return null;
}

async function expireBookingWithRelease(params: {
  bookingId: string;
  bookingCode: string;
  fromStatus: BookingStatus;
  subStatus: string;
  reason: string;
  customerId: string;
  assignedWorkerId: string | null;
  workerUserId: string | null;
  serviceName: string;
  bookingMode: BookingMode;
  now: Date;
}) {
  const { bookingId, bookingCode, fromStatus, subStatus, reason, now } = params;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.updateMany({
      where: { id: bookingId, status: fromStatus },
      data: {
        status: BookingStatus.CANCELLED,
        subStatus,
        cancelledAt: now,
        cancellationReason: reason,
      },
    });
    if (updated.count === 0) return false;

    if (params.assignedWorkerId && params.bookingMode === BookingMode.FAST) {
      await tx.workerProfile.updateMany({
        where: { id: params.assignedWorkerId, activeFastBookingId: bookingId },
        data: { isOccupied: false, activeFastBookingId: null },
      });
    }

    await tx.workerBookingRequest.updateMany({
      where: { bookingId, status: WorkerRequestStatus.PENDING },
      data: { status: WorkerRequestStatus.CANCELLED, respondedAt: now, responseNote: reason },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId,
        fromStatus,
        toStatus: BookingStatus.CANCELLED,
        actorRole: 'SYSTEM',
        note: reason,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: params.customerId,
        bookingId,
        eventType: 'booking:status_updated',
        room: `user:${params.customerId}`,
        priority: NotificationPriority.HIGH,
        title: `Booking Expired: ${params.serviceName}`,
        message: `${bookingCode}: ${reason}`,
        actionUrl: `/customer/live-tracking/${bookingId}`,
        payload: { bookingId, bookingCode, status: BookingStatus.CANCELLED, subStatus, reason },
        dedupeKey: `timeout_cust:${bookingId}:${subStatus}`,
      },
      tx
    );

    if (params.workerUserId && params.assignedWorkerId) {
      await enqueueNotificationOutbox(
        {
          userId: params.workerUserId,
          bookingId,
          eventType: 'booking:status_updated',
          room: `worker:${params.assignedWorkerId}`,
          priority: NotificationPriority.HIGH,
          title: `Job Expired: ${params.serviceName}`,
          message: `${bookingCode}: ${reason}`,
          actionUrl: '/worker/jobs',
          payload: { bookingId, bookingCode, status: BookingStatus.CANCELLED, subStatus, reason },
          dedupeKey: `timeout_worker:${bookingId}:${subStatus}`,
        },
        tx
      );
    }

    return true;
  });
}

async function notifyAdminEscalation(params: {
  bookingId: string;
  bookingCode: string;
  customerId: string;
  title: string;
  message: string;
  dedupeKey: string;
  priority?: NotificationPriority;
  eventType?: string;
}) {
  const admins = await prisma.user.findMany({
    where: { role: UserRole.ADMIN, accountStatus: AccountStatus.ACTIVE },
    select: { id: true },
    take: 10,
  });

  await enqueueNotificationOutbox({
    userId: admins[0]?.id ?? params.customerId,
    bookingId: params.bookingId,
    eventType: params.eventType || 'booking:escalation_alert',
    room: 'admin:ops',
    priority: params.priority ?? NotificationPriority.HIGH,
    title: params.title,
    message: params.message,
    actionUrl: `/admin/bookings?bookingId=${params.bookingId}`,
    payload: { bookingId: params.bookingId, bookingCode: params.bookingCode, message: params.message },
    dedupeKey: params.dedupeKey,
  });
}

/**
 * Idempotent background sweep for India booking timers, escalations, emergency SLA,
 * quotation expiry, and customer payment reminders.
 * Never blindly cancels active IN_PROGRESS work or unacknowledged emergency requests.
 */
export async function processBookingWorkflowTimeouts(now = new Date()) {
  const cfg = await getCommercialConfig();

  // Single lightweight probe so idle sweeps cost 1 micro-query instead of 10 remote round-trips
  const [probe] = await prisma.$queryRaw<Array<{ has_work: boolean }>>`
    SELECT (
      EXISTS(
        SELECT 1 FROM "booking_quotations"
        WHERE "status" = 'PENDING' AND "createdAt" <= ${new Date(now.getTime() - cfg.quotationExpiryMin * MIN_MS)}
      )
      OR EXISTS(
        SELECT 1 FROM "bookings"
        WHERE "status" IN (
          'PENDING_WORKER_ACCEPTANCE',
          'AWAITING_PAYMENT',
          'ACCEPTED',
          'CONFIRMED',
          'ASSIGNED',
          'EN_ROUTE',
          'ARRIVED',
          'OTP_VERIFIED',
          'IN_PROGRESS',
          'COMPLETED'
        )
        OR ("isEmergency" = true AND "status" = 'SEARCHING')
        OR ("subStatus" IN ('cancelled_visiting_fee', 'cancelled_arrival_fee') AND "paymentStatus" = 'UNPAID')
      )
    ) AS has_work
  `;

  if (probe && !probe.has_work) {
    return;
  }

  // 1. Extra-work quotation expiry (15 min, NO ₹199 penalty)
  const quoteCutoff = new Date(now.getTime() - cfg.quotationExpiryMin * MIN_MS);
  const staleQuotes = await prisma.bookingQuotation.findMany({
    where: { status: QuotationStatus.PENDING, createdAt: { lte: quoteCutoff } },
    include: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          customerId: true,
          assignedWorkerId: true,
          assignedWorker: { select: { userId: true } },
          service: { select: { name: true } },
        },
      },
    },
    take: 50,
  });

  for (const q of staleQuotes) {
    const res = await prisma.bookingQuotation.updateMany({
      where: { id: q.id, status: QuotationStatus.PENDING },
      data: {
        status: QuotationStatus.SUPERSEDED,
        decisionNote: `Auto-expired after ${cfg.quotationExpiryMin} min without customer response (no fee charged).`,
        decidedAt: now,
      },
    });
    if (res.count === 0) continue;

    if (q.booking.assignedWorker?.userId && q.booking.assignedWorkerId) {
      await enqueueNotificationOutbox({
        userId: q.booking.assignedWorker.userId,
        bookingId: q.bookingId,
        eventType: 'booking:quotation_updated',
        room: `worker:${q.booking.assignedWorkerId}`,
        priority: NotificationPriority.NORMAL,
        title: `Quotation Expired: ${q.booking.bookingCode}`,
        message: `Extra-work estimate for ${q.booking.service.name} expired after ${cfg.quotationExpiryMin} min (no ₹199 fee).`,
        actionUrl: '/worker/jobs',
        payload: { bookingId: q.bookingId, quotationId: q.id, status: QuotationStatus.SUPERSEDED },
        dedupeKey: `quote_timeout:${q.id}`,
      });
    }
  }

  // 2. ADVANCE worker acceptance fallback (15 min)
  const pendingAcceptCutoff = new Date(now.getTime() - cfg.pendingAcceptanceTimeoutMin * MIN_MS);
  const stalePending = await prisma.booking.findMany({
    where: {
      status: BookingStatus.PENDING_WORKER_ACCEPTANCE,
      createdAt: { lte: pendingAcceptCutoff },
      workerRequests: { none: { status: WorkerRequestStatus.PENDING, expiresAt: { gt: now } } },
    },
    select: { id: true, bookingCode: true, customerId: true },
    take: 30,
  });
  for (const b of stalePending) {
    const updated = await prisma.booking.updateMany({
      where: { id: b.id, status: BookingStatus.PENDING_WORKER_ACCEPTANCE },
      data: { status: BookingStatus.WORKER_REJECTED },
    });
    if (updated.count === 0) continue;
    await prisma.bookingStatusHistory.create({
      data: {
        bookingId: b.id,
        fromStatus: BookingStatus.PENDING_WORKER_ACCEPTANCE,
        toStatus: BookingStatus.WORKER_REJECTED,
        actorRole: 'SYSTEM',
        note: `No worker accepted within ${cfg.pendingAcceptanceTimeoutMin} min; ready for reassignment.`,
      },
    });
  }

  // 3. ADVANCE deposit payment timeout (20 min)
  const paymentCutoff = new Date(now.getTime() - cfg.awaitingPaymentTimeoutMin * MIN_MS);
  const unpaidDeposits = await prisma.booking.findMany({
    where: { status: BookingStatus.AWAITING_PAYMENT, updatedAt: { lte: paymentCutoff } },
    include: { service: { select: { name: true } }, assignedWorker: { select: { userId: true } } },
    take: 30,
  });
  for (const b of unpaidDeposits) {
    await expireBookingWithRelease({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      fromStatus: b.status,
      subStatus: 'expired_payment_timeout',
      reason: `Deposit payment not completed within ${cfg.awaitingPaymentTimeoutMin} min.`,
      customerId: b.customerId,
      assignedWorkerId: b.assignedWorkerId,
      workerUserId: b.assignedWorker?.userId ?? null,
      serviceName: b.service.name,
      bookingMode: b.bookingMode,
      now,
    });
  }

  // 4. FAST ACCEPTED progressive escalation (12m reminder, 20m escalation, 30m admin intervention)
  const acceptedRows = await prisma.booking.findMany({
    where: {
      bookingMode: BookingMode.FAST,
      status: { in: [BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, BookingStatus.ASSIGNED] },
      acceptedAt: { lte: new Date(now.getTime() - (cfg.acceptedStartReminderMin ?? 12) * MIN_MS) },
    },
    include: { service: { select: { name: true } }, assignedWorker: { select: { userId: true } } },
    take: 30,
  });

  for (const b of acceptedRows) {
    const startMs = (b.acceptedAt ?? b.assignedAt ?? b.createdAt).getTime();
    const elapsedMin = Math.floor((now.getTime() - startMs) / MIN_MS);

    if (elapsedMin >= (cfg.acceptedStartReminderMin ?? 12) && b.assignedWorker?.userId && b.assignedWorkerId) {
      await enqueueNotificationOutbox({
        userId: b.assignedWorker.userId,
        bookingId: b.id,
        eventType: 'booking:reminder',
        room: `worker:${b.assignedWorkerId}`,
        priority: NotificationPriority.HIGH,
        title: `Reminder: Start Journey (${b.bookingCode})`,
        message: `You accepted ${b.service.name} ${elapsedMin} min ago. Please start your journey.`,
        actionUrl: '/worker/jobs',
        payload: { bookingId: b.id, bookingCode: b.bookingCode, elapsedMin, kind: 'reminder' },
        dedupeKey: `fast_acc_rem12:${b.id}`,
      });
    }

    if (elapsedMin >= (cfg.acceptedStartEscalationMin ?? 20)) {
      await enqueueNotificationOutbox({
        userId: b.customerId,
        bookingId: b.id,
        eventType: 'booking:escalation_notice',
        room: `user:${b.customerId}`,
        priority: NotificationPriority.HIGH,
        title: `Worker Delayed: ${b.bookingCode}`,
        message: `Your worker has not started journey yet (${elapsedMin} min). Our ops team is monitoring and can reassign if needed.`,
        actionUrl: `/customer/live-tracking/${b.id}`,
        payload: { bookingId: b.id, bookingCode: b.bookingCode, elapsedMin, kind: 'escalation' },
        dedupeKey: `fast_acc_esc20:${b.id}`,
      });
    }

    if (elapsedMin >= (cfg.fastAcceptedStartTimeoutMin ?? 30)) {
      await notifyAdminEscalation({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        customerId: b.customerId,
        title: `Admin Intervention: FAST Worker No-Start (${b.bookingCode})`,
        message: `${b.service.name} accepted ${elapsedMin} min ago with no journey started.`,
        dedupeKey: `fast_acc_admin30:${b.id}`,
        priority: NotificationPriority.URGENT,
      });
    }
  }

  // 5. EN_ROUTE ETA + 30 min grace (never blindly cancels in traffic/rain!)
  const enRouteRows = await prisma.booking.findMany({
    where: {
      status: BookingStatus.EN_ROUTE,
      enRouteAt: { lte: new Date(now.getTime() - 20 * MIN_MS) },
    },
    include: { service: { select: { name: true, slug: true } }, assignedWorker: { select: { userId: true } } },
    take: 30,
  });

  for (const b of enRouteRows) {
    const dl = computeStageDeadline(b, cfg);
    if (!dl || now.getTime() < new Date(dl.expiresAt).getTime()) continue;
    await notifyAdminEscalation({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      customerId: b.customerId,
      title: `EN_ROUTE Grace Exceeded: ${b.bookingCode}`,
      message: `${b.service.name} exceeded ETA + ${cfg.enRouteEtaGraceMin} min grace. Review traffic/rain delay or reassign.`,
      dedupeKey: `enroute_grace:${b.id}`,
    });
  }

  // 6. ARRIVED warning at 15 min, Admin intervention at 30 min (no blind auto-cancel)
  const arrivedRows = await prisma.booking.findMany({
    where: {
      status: { in: [BookingStatus.ARRIVED, BookingStatus.OTP_VERIFIED] },
      arrivedAt: { lte: new Date(now.getTime() - (cfg.arrivedStartWarningMin ?? 15) * MIN_MS) },
    },
    include: { service: { select: { name: true } }, assignedWorker: { select: { userId: true } } },
    take: 30,
  });

  for (const b of arrivedRows) {
    const baseMs = (b.otpVerifiedAt ?? b.arrivedAt ?? b.updatedAt).getTime();
    const elapsedMin = Math.floor((now.getTime() - baseMs) / MIN_MS);
    if (elapsedMin >= (cfg.arrivedStartWarningMin ?? 15)) {
      await enqueueNotificationOutbox({
        userId: b.customerId,
        bookingId: b.id,
        eventType: 'booking:reminder',
        room: `user:${b.customerId}`,
        priority: NotificationPriority.HIGH,
        title: `Service Start Pending (${b.bookingCode})`,
        message: `Worker has been waiting ${elapsedMin} min after arrival. Please share Start OTP to begin work.`,
        actionUrl: `/customer/live-tracking/${b.id}`,
        payload: { bookingId: b.id, bookingCode: b.bookingCode, elapsedMin, kind: 'arrived_warning' },
        dedupeKey: `arrived_warn15:${b.id}`,
      });
    }
    if (elapsedMin >= (cfg.arrivedStartTimeoutMin ?? 30)) {
      await notifyAdminEscalation({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        customerId: b.customerId,
        title: `Admin Intervention: Arrived Start Delay (${b.bookingCode})`,
        message: `${b.service.name} has been waiting ${elapsedMin} min after arrival without starting.`,
        dedupeKey: `arrived_admin30:${b.id}`,
      });
    }
  }

  // 7. IN_PROGRESS category-based max duration (NEVER auto-cancels active work!)
  const inProgressRows = await prisma.booking.findMany({
    where: {
      status: BookingStatus.IN_PROGRESS,
      startedAt: { lte: new Date(now.getTime() - 180 * MIN_MS) },
    },
    include: {
      service: { select: { name: true, slug: true } },
      category: { select: { slug: true } },
      assignedWorker: { select: { userId: true } },
    },
    take: 40,
  });

  for (const b of inProgressRows) {
    const dl = computeStageDeadline(b, cfg);
    if (!dl || now.getTime() < new Date(dl.expiresAt).getTime()) continue;
    const hrs = Math.round((dl.maxMinutes / 60) * 10) / 10;
    await notifyAdminEscalation({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      customerId: b.customerId,
      title: `Duration Limit Reached (${hrs}h): ${b.bookingCode}`,
      message: `${b.service.name} reached its ${hrs}h category limit. Active service was NOT auto-cancelled — approve an extension or review.`,
      dedupeKey: `inprog_limit:${b.id}:${dl.maxMinutes}`,
    });
  }

  // 8. Emergency Admin Dispatch escalation (0m on create, 5m repeat, 10m senior, 15m+ repeat until acknowledged)
  const emergencyRows = await prisma.booking.findMany({
    where: {
      isEmergency: true,
      status: BookingStatus.SEARCHING,
    },
    include: { service: { select: { name: true } } },
    take: 30,
  });

  for (const b of emergencyRows) {
    const wf = (b.workflowState as Record<string, unknown> | null) || {};
    if (wf.emergencyAcknowledgedAt) continue;

    const elapsedMin = Math.floor((now.getTime() - b.createdAt.getTime()) / MIN_MS);
    if (elapsedMin < 5) continue;

    const bucket = elapsedMin >= 15 ? `15p_${Math.floor(elapsedMin / 5) * 5}` : elapsedMin >= 10 ? '10' : '5';
    const label =
      elapsedMin >= 15
        ? `CRITICAL (${elapsedMin}m): Unacknowledged Emergency`
        : elapsedMin >= 10
        ? `SENIOR ADMIN ESCALATION (${elapsedMin}m)`
        : `URGENT REPEAT (${elapsedMin}m)`;

    await notifyAdminEscalation({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      customerId: b.customerId,
      title: `${label}: ${b.bookingCode}`,
      message: `${b.service.name} emergency request has not been acknowledged for ${elapsedMin} min. Emergency requests are never auto-cancelled.`,
      dedupeKey: `emerg_esc:${b.id}:${bucket}`,
      priority: NotificationPriority.URGENT,
      eventType: 'booking:emergency_escalation',
    });

    const history = Array.isArray(wf.emergencyEscalations) ? wf.emergencyEscalations : [];
    if (!history.some((e: any) => e?.bucket === bucket)) {
      const nextWf = {
        ...wf,
        emergencyEscalations: [...history, { bucket, elapsedMin, at: now.toISOString() }],
      };
      await prisma.booking.update({
        where: { id: b.id },
        data: { workflowState: nextWf as Prisma.InputJsonValue },
      });
    }
  }

  // 9. COMPLETED unpaid reminder after 24h (keeps financial obligation separate from worker!)
  const completedCutoff = new Date(now.getTime() - cfg.completedPaymentReminderMin * MIN_MS);
  const overdueCompleted = await prisma.booking.findMany({
    where: {
      status: BookingStatus.COMPLETED,
      paymentStatus: { in: [BookingPaymentStatus.UNPAID, BookingPaymentStatus.DEPOSIT_PAID, BookingPaymentStatus.CASH_PENDING] },
      completedAt: { lte: completedCutoff },
      NOT: { subStatus: 'payment_overdue' },
    },
    select: { id: true, bookingCode: true, customerId: true, service: { select: { name: true } } },
    take: 30,
  });

  for (const b of overdueCompleted) {
    const updated = await prisma.booking.updateMany({
      where: { id: b.id, status: BookingStatus.COMPLETED, NOT: { subStatus: 'payment_overdue' } },
      data: { subStatus: 'payment_overdue' },
    });
    if (updated.count === 0) continue;

    await enqueueNotificationOutbox({
      userId: b.customerId,
      bookingId: b.id,
      eventType: 'booking:payment_overdue',
      room: `user:${b.customerId}`,
      priority: NotificationPriority.HIGH,
      title: `Payment Overdue: ${b.bookingCode}`,
      message: `Payment is pending for completed ${b.service.name}. Please settle it to clear booking restrictions & activate warranty.`,
      actionUrl: `/customer/live-tracking/${b.id}`,
      payload: { bookingId: b.id, bookingCode: b.bookingCode, subStatus: 'payment_overdue' },
      dedupeKey: `payment_overdue:${b.id}`,
    });
  }

  // 10. Pending ₹199 visiting/arrival fee reminders (24h, 3d, 6d)
  const feeBookings = await prisma.booking.findMany({
    where: {
      subStatus: { in: ['cancelled_visiting_fee', 'cancelled_arrival_fee'] },
      paymentStatus: BookingPaymentStatus.UNPAID,
      cancelledAt: { not: null },
    },
    select: { id: true, bookingCode: true, customerId: true, visitingFeeAmount: true, cancelledAt: true },
    take: 50,
  });

  const reminderHours = cfg.visitingFeeReminderHours?.length ? cfg.visitingFeeReminderHours : [24, 72, 144];
  for (const b of feeBookings) {
    if (!b.cancelledAt) continue;
    const ageHours = (now.getTime() - b.cancelledAt.getTime()) / (60 * MIN_MS);
    for (const h of reminderHours) {
      if (ageHours >= h) {
        const label = h >= 24 ? `${Math.round(h / 24)} day(s)` : `${h}h`;
        await enqueueNotificationOutbox({
          userId: b.customerId,
          bookingId: b.id,
          eventType: 'wallet:due_reminder',
          room: `user:${b.customerId}`,
          priority: h >= 144 ? NotificationPriority.URGENT : NotificationPriority.NORMAL,
          title: `Visiting Fee Due Reminder (${label})`,
          message: `₹${b.visitingFeeAmount || 199} visiting/arrival fee for ${b.bookingCode} is unpaid. Clear within 7 days to avoid booking restrictions.`,
          actionUrl: '/customer/wallet',
          payload: { bookingId: b.id, bookingCode: b.bookingCode, amount: b.visitingFeeAmount || 199, hours: h },
          dedupeKey: `vfee_rem:${b.id}:${h}h`,
        });
      }
    }
  }
}

export function computeWorkerDistanceKm(
  worker: { latitude: number | null; longitude: number | null },
  booking: { latitude: number; longitude: number }
): number | null {
  if (worker.latitude === null || worker.longitude === null) return null;
  return haversineDistanceKm(worker.latitude, worker.longitude, booking.latitude, booking.longitude);
}
