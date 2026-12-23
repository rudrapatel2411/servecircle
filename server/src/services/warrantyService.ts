import crypto from 'node:crypto';
import { NotificationPriority, Prisma, UserRole, WalletTransactionType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig } from './configService.js';
import { enqueueNotificationOutbox, scheduleOutboxFlush } from './outboxService.js';
import { getOrCreateCustomerWallet, invalidateCustomerWalletCache, VISITING_FEE_CANCEL_SUBSTATUSES } from './walletService.js';

function generateClaimCode(): string {
  const yr = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SC-CLM-${yr}-${suffix}`;
}

/**
 * Idempotently activates 7–15 Day Rework Warranty + Damage Cover + ServePoints Cashback
 * ONLY on genuinely completed & in-app settled bookings (otpVerifiedAt !== null).
 */
export async function activateWarrantyAndCashback(
  tx: Prisma.TransactionClient,
  bookingId: string
) {
  const existing = await tx.serviceWarranty.findUnique({ where: { bookingId } });
  if (existing) {
    return { warranty: existing, pointsAwarded: 0, alreadyActivated: true };
  }

  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: { service: true },
  });
  if (!booking) return null;

  // Guard: Only genuinely executed in-app jobs get warranty & ServePoints
  if (!booking.otpVerifiedAt) return null;
  if (
    booking.subStatus &&
    VISITING_FEE_CANCEL_SUBSTATUSES.includes(booking.subStatus as (typeof VISITING_FEE_CANCEL_SUBSTATUSES)[number])
  ) {
    return null;
  }

  const commercialCfg = await getCommercialConfig(tx);
  const snap = (booking.subscriptionSnapshot as Record<string, unknown>) || {};
  const snapWarrantyDays = Number(snap.warrantyDays || 0);
  // Honor plan-level workmanship warranty (7d FREE / 15d PLUS / 30d PRO / 45d ULTRA, max 90d)
  const warrantyDays = Math.max(7, Math.min(90, snapWarrantyDays || commercialCfg.defaultWarrantyDays || 7));
  const damageCoverLimitInr = commercialCfg.damageCoverMaxInr ?? 10000;
  const cashbackPct =
    typeof snap.cashbackPct === 'number'
      ? snap.cashbackPct
      : commercialCfg.servePointsCashbackPct ?? 1;
  const cashbackCapInr =
    typeof snap.cashbackCapInr === 'number' ? snap.cashbackCapInr : 0;

  // Calculate ServePoints on post-discount net service bill (prevents loss on discounted jobs)
  const eligibleAmount = Math.max(
    0,
    booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount - booking.discountAmount
  );
  const rawPoints = Math.max(0, Math.round((eligibleAmount * cashbackPct) / 100));
  const pointsAwarded = cashbackCapInr > 0 ? Math.min(rawPoints, cashbackCapInr) : rawPoints;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + warrantyDays * 86400000);

  const warranty = await tx.serviceWarranty.create({
    data: {
      bookingId: booking.id,
      customerId: booking.customerId,
      workerProfileId: booking.assignedWorkerId,
      status: 'ACTIVE',
      warrantyDays,
      damageCoverLimitInr,
      cashbackPointsAwarded: pointsAwarded,
      startsAt: now,
      expiresAt,
    },
  });

  if (pointsAwarded > 0) {
    const baseWallet = await getOrCreateCustomerWallet(booking.customerId, tx);
    await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${baseWallet.id} FOR UPDATE`;
    const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: baseWallet.id } });

    await tx.customerWallet.update({
      where: { id: wallet.id },
      data: { servePoints: wallet.servePoints + pointsAwarded },
    });
    invalidateCustomerWalletCache(booking.customerId);

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        bookingId: booking.id,
        type: WalletTransactionType.CASHBACK_EARNED,
        amount: 0,
        pointsDelta: pointsAwarded,
        balanceAfter: wallet.balance,
        description: `Earned ${pointsAwarded} ServePoints (${cashbackPct}% cashback) on ${booking.service.name} (${booking.bookingCode})`,
        method: 'SERVEPOINTS',
      },
    });
  }

  await enqueueNotificationOutbox(
    {
      userId: booking.customerId,
      bookingId: booking.id,
      eventType: 'booking:warranty_activated',
      room: `user:${booking.customerId}`,
      priority: NotificationPriority.NORMAL,
      title: `${warrantyDays}-Day Warranty & ${pointsAwarded} ServePoints Unlocked!`,
      message: `In-app payment confirmed for ${booking.bookingCode}. You are protected with ${warrantyDays}-Day Rework Warranty + ₹${damageCoverLimitInr.toLocaleString('en-IN')} Damage Cover and earned ${pointsAwarded} ServePoints.`,
      payload: {
        bookingId: booking.id,
        warrantyId: warranty.id,
        warrantyDays,
        damageCoverLimitInr,
        pointsAwarded,
        expiresAt: expiresAt.toISOString(),
      },
      dedupeKey: `warranty_act:${booking.id}`,
    },
    tx
  );

  return { warranty, pointsAwarded, alreadyActivated: false };
}

export async function getBookingWarranty(params: {
  bookingId: string;
  requesterId: string;
  requesterRole: UserRole;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    select: { id: true, customerId: true, assignedWorker: { select: { userId: true } } },
  });
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

  const allowed =
    params.requesterRole === UserRole.ADMIN ||
    booking.customerId === params.requesterId ||
    booking.assignedWorker?.userId === params.requesterId;
  if (!allowed) throw new AppError(403, 'Forbidden', 'FORBIDDEN');

  const warranty = await prisma.serviceWarranty.findUnique({
    where: { bookingId: params.bookingId },
    include: {
      claims: { orderBy: { createdAt: 'desc' } },
    },
  });
  return warranty;
}

export async function createWarrantyClaim(params: {
  bookingId: string;
  customerId: string;
  claimType: 'REWORK' | 'DAMAGE_COVER';
  description: string;
  claimedAmountInr?: number;
  evidenceUrls?: string[];
}) {
  const now = new Date();
  const claim = await prisma.$transaction(async (tx) => {
    const warranty = await tx.serviceWarranty.findUnique({
      where: { bookingId: params.bookingId },
      include: { booking: { include: { service: true } } },
    });
    if (!warranty) {
      throw new AppError(
        404,
        'No active warranty found for this booking. Only completed & in-app paid jobs include warranty protection.',
        'WARRANTY_NOT_FOUND'
      );
    }
    if (warranty.customerId !== params.customerId) {
      throw new AppError(403, 'Forbidden', 'FORBIDDEN');
    }
    if (warranty.status !== 'ACTIVE' || warranty.expiresAt <= now) {
      throw new AppError(409, 'Service warranty has expired or is no longer active', 'WARRANTY_EXPIRED');
    }

    const claimedAmt =
      params.claimType === 'DAMAGE_COVER'
        ? Math.min(warranty.damageCoverLimitInr, Math.max(0, params.claimedAmountInr ?? 0))
        : 0;

    const created = await tx.warrantyClaim.create({
      data: {
        claimCode: generateClaimCode(),
        warrantyId: warranty.id,
        bookingId: warranty.bookingId,
        customerId: params.customerId,
        claimType: params.claimType,
        description: params.description,
        claimedAmountInr: claimedAmt,
        evidenceUrls: params.evidenceUrls ?? [],
        status: 'OPEN',
      },
    });

    await tx.serviceWarranty.update({
      where: { id: warranty.id },
      data: { claimCount: { increment: 1 } },
    });

    await enqueueNotificationOutbox(
      {
        userId: params.customerId,
        bookingId: warranty.bookingId,
        eventType: 'warranty:claim_created',
        room: 'admin:ops',
        priority: NotificationPriority.HIGH,
        title: `New ${params.claimType === 'REWORK' ? 'Free Rework' : 'Damage Cover'} Warranty Claim`,
        message: `${created.claimCode} raised on ${warranty.booking.bookingCode} (${warranty.booking.service.name}).`,
        payload: {
          claimId: created.id,
          claimCode: created.claimCode,
          bookingId: warranty.bookingId,
          claimType: params.claimType,
        },
        dedupeKey: `wclaim_new:${created.id}`,
      },
      tx
    );

    return created;
  });

  scheduleOutboxFlush();
  return claim;
}

export async function listWarrantyClaimsForAdmin(status?: string) {
  return prisma.warrantyClaim.findMany({
    where: status ? { status } : undefined,
    include: {
      warranty: {
        include: {
          booking: {
            select: { id: true, bookingCode: true, totalAmount: true, service: { select: { name: true } } },
          },
          workerProfile: {
            select: { id: true, workerCode: true, user: { select: { fullName: true } } },
          },
        },
      },
      customer: { select: { id: true, fullName: true, phone: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
}

export async function resolveWarrantyClaim(params: {
  claimId: string;
  adminId: string;
  status: 'APPROVED' | 'REWORK_ASSIGNED' | 'SETTLED' | 'REJECTED';
  adminNote: string;
}) {
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const claim = await tx.warrantyClaim.findUnique({ where: { id: params.claimId } });
    if (!claim) throw new AppError(404, 'Warranty claim not found', 'CLAIM_NOT_FOUND');

    const res = await tx.warrantyClaim.update({
      where: { id: claim.id },
      data: {
        status: params.status,
        adminNote: params.adminNote,
        resolvedById: params.adminId,
        resolvedAt: now,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: claim.customerId,
        bookingId: claim.bookingId,
        eventType: 'warranty:claim_updated',
        room: `user:${claim.customerId}`,
        priority: NotificationPriority.HIGH,
        title: `Warranty Claim ${params.status}`,
        message: `Your warranty claim ${claim.claimCode} was updated to ${params.status}: ${params.adminNote}`,
        payload: { claimId: claim.id, status: params.status },
        dedupeKey: `wclaim_res:${claim.id}:${params.status}`,
      },
      tx
    );

    return res;
  });

  scheduleOutboxFlush();
  return updated;
}

export async function waiveWorkerStrikesAndCooldown(params: {
  workerProfileId: string;
  adminId: string;
  note: string;
}) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const worker = await tx.workerProfile.findUnique({ where: { id: params.workerProfileId } });
    if (!worker) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

    await tx.workerStrikeLog.updateMany({
      where: { workerProfileId: worker.id, waivedAt: null },
      data: {
        waivedAt: now,
        waivedByAdminId: params.adminId,
        waiveNote: params.note,
      },
    });

    return tx.workerProfile.update({
      where: { id: worker.id },
      data: {
        arrivedCancelStrikes: 0,
        matchingPriorityPenalty: 0,
        cooldownUntil: null,
      },
    });
  });
}
