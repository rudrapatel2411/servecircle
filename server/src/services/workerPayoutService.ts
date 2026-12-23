import crypto from 'node:crypto';
import {
  AccountStatus,
  DemoPaymentMethod,
  DemoPaymentStatus,
  NotificationChannel,
  NotificationPriority,
  Prisma,
  UserRole,
  WalletTransactionType,
  WorkerWithdrawalStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig } from './configService.js';
import { emitToRoom } from './realtime.js';
import { recordAdminAudit } from './auditService.js';
import { getOrCreateCustomerWallet, invalidateCustomerWalletCache } from './walletService.js';
import { invalidateAnalyticsCache } from './analyticsService.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const workerEarningsCache = new TtlCache<unknown>(300);
const WORKER_EARNINGS_TTL_MS = 20_000;

export function invalidateWorkerEarningsCache(workerProfileId?: string) {
  if (workerProfileId) {
    workerEarningsCache.del(workerProfileId);
  } else {
    workerEarningsCache.clear();
  }
}

export function computeMaskedDestination(account: {
  payoutType: string;
  upiId?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  accountHolderName?: string | null;
}): string {
  if (account.payoutType === 'UPI') {
    return (account.upiId || '').trim() || 'UPI Account';
  }
  const acc = String(account.accountNumber || '').replace(/\s+/g, '');
  const last4 = acc.length >= 4 ? acc.slice(-4) : acc;
  const ifsc = String(account.ifscCode || '').trim().toUpperCase();
  return `Bank ****${last4}${ifsc ? ` · ${ifsc}` : ''}`;
}

function generateWithdrawalCode(): string {
  return `WD-DEMO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function generateDemoUtr(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const numPart = crypto.randomInt(10000000, 99999999);
  return `UTRDEMO${datePart}${numPart}`;
}

function computeCashSettlementSplit(entry: {
  paymentMethod: DemoPaymentMethod;
  workerNetAmount: number;
  cashCollectedByWorker: number;
}) {
  if (entry.paymentMethod !== DemoPaymentMethod.CASH_DEMO) {
    return {
      digitalCredit: Math.max(0, entry.workerNetAmount),
      cashDue: 0,
      netWalletImpact: Math.max(0, entry.workerNetAmount),
    };
  }
  const delta = entry.workerNetAmount - entry.cashCollectedByWorker;
  if (delta >= 0) {
    return {
      digitalCredit: delta,
      cashDue: 0,
      netWalletImpact: delta,
    };
  }
  return {
    digitalCredit: 0,
    cashDue: Math.abs(delta),
    netWalletImpact: delta,
  };
}

export async function computeWorkerEarningsSummary(
  workerProfileId: string,
  options?: { db?: DbClient; bypassCache?: boolean }
) {
  const db = options?.db ?? prisma;
  const useCache = db === prisma && !options?.bypassCache;

  const loader = async () => {
    const [entries, b2bCompleted, payoutAccount, withdrawals, commercialCfg] = await Promise.all([
      db.workerEarningLedger.findMany({
        where: { workerProfileId },
        include: {
          booking: {
            select: {
              id: true,
              bookingCode: true,
              completedAt: true,
              closedAt: true,
              subStatus: true,
              paymentStatus: true,
              discountAmount: true,
              platformFee: true,
              tipAmount: true,
              service: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      db.b2BWorkOrderAssignment.findMany({
        where: { workerProfileId, status: 'COMPLETED', payoutInr: { gt: 0 } },
        include: {
          workOrder: {
            select: {
              orderCode: true,
              serviceName: true,
              basePriceInr: true,
              workersRequired: true,
              completedAt: true,
              orgNameSnapshot: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      db.workerPayoutAccount.findUnique({ where: { workerProfileId } }),
      db.workerWithdrawal.findMany({
        where: { workerProfileId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      getCommercialConfig(db),
    ]);

    const defaultCommissionPct = Number(commercialCfg.defaultCommissionPct ?? 25);

    let grossEarnings = 0;
    let totalCommission = 0;
    let totalTips = 0;
    let totalTakeHome = 0;
    let onlineCredited = 0;
    let codCashInHand = 0;
    let codLiability = 0;

    const normalizedServiceEntries = entries.map((e) => {
      const split = computeCashSettlementSplit(e);
      grossEarnings += e.grossAmount;
      totalCommission += e.platformCommissionAmount;
      totalTips += e.passThroughAmount;
      totalTakeHome += e.workerNetAmount;
      onlineCredited += split.digitalCredit;
      codCashInHand += e.cashCollectedByWorker;
      codLiability += split.cashDue;

      const isVisitingFee =
        e.booking?.subStatus === 'cancelled_visiting_fee' ||
        e.booking?.subStatus === 'cancelled_arrival_fee';

      return {
        ...e,
        source: isVisitingFee ? 'VISITING_FEE' : 'SERVICE',
        netWalletImpact: split.netWalletImpact,
        computedCashDue: split.cashDue,
        computedDigitalCredit: split.digitalCredit,
      };
    });

    let b2bTotalTakeHome = 0;
    const normalizedB2BEntries = b2bCompleted.map((a) => {
      const wo = a.workOrder;
      const crewCount = Math.max(1, wo?.workersRequired || 1);
      const grossShare = Math.max(a.payoutInr, Math.round((wo?.basePriceInr || a.payoutInr) / crewCount));
      const commAmt = Math.max(0, grossShare - a.payoutInr);
      const commPct = grossShare > 0 ? Math.round((commAmt / grossShare) * 100) : defaultCommissionPct;

      grossEarnings += grossShare;
      totalCommission += commAmt;
      totalTakeHome += a.payoutInr;
      onlineCredited += a.payoutInr;
      b2bTotalTakeHome += a.payoutInr;

      return {
        id: `b2b-${a.id}`,
        source: 'B2B',
        bookingId: null,
        workerProfileId,
        grossAmount: grossShare,
        platformCommissionPct: commPct,
        platformCommissionAmount: commAmt,
        passThroughAmount: 0,
        workerNetAmount: a.payoutInr,
        paymentMethod: 'ONLINE_DEMO' as DemoPaymentMethod,
        cashCollectedByWorker: 0,
        cashDueToPlatform: 0,
        netWalletImpact: a.payoutInr,
        computedCashDue: 0,
        computedDigitalCredit: a.payoutInr,
        status: 'CREDITED',
        isDemo: true,
        createdAt: wo?.completedAt || a.updatedAt,
        booking: {
          bookingCode: wo?.orderCode || 'B2B',
          completedAt: wo?.completedAt || a.updatedAt,
          paymentStatus: 'PAID',
          service: { name: `${wo?.serviceName || 'B2B Work Order'} (${wo?.orgNameSnapshot || 'Enterprise'})` },
        },
      };
    });

    const totalWithdrawnCompleted = withdrawals
      .filter((w) => w.status === WorkerWithdrawalStatus.COMPLETED)
      .reduce((sum, w) => sum + w.amount, 0);

    const totalWithdrawnPending = withdrawals
      .filter(
        (w) =>
          w.status === WorkerWithdrawalStatus.PENDING ||
          w.status === WorkerWithdrawalStatus.PROCESSING
      )
      .reduce((sum, w) => sum + w.amount, 0);

    const totalWithdrawnOrHeld = totalWithdrawnCompleted + totalWithdrawnPending;
    const netDigitalEarnings = Math.max(0, onlineCredited - codLiability);
    const availableBalance = Math.max(0, netDigitalEarnings - totalWithdrawnOrHeld);

    const combinedEntries = [...normalizedServiceEntries, ...normalizedB2BEntries].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return {
      isDemo: true,
      defaultCommissionPct,
      totalEarnings: totalTakeHome,
      grossEarnings,
      totalCommission,
      totalTips,
      b2bTotalTakeHome,
      totalTakeHome,
      onlineCredited,
      codCashInHand,
      codLiability,
      netDigitalEarnings,
      totalWithdrawnCompleted,
      totalWithdrawnPending,
      totalWithdrawnOrHeld,
      availableBalance,
      entries: combinedEntries,
      payoutAccount,
      withdrawals,
    };
  };

  if (useCache) {
    return workerEarningsCache.getOrSet(workerProfileId, WORKER_EARNINGS_TTL_MS, loader);
  }
  return loader();
}

export async function saveWorkerPayoutAccount(
  workerUserId: string,
  input: {
    payoutType: 'UPI' | 'BANK_ACCOUNT';
    upiId?: string;
    accountNumber?: string;
    ifscCode?: string;
    accountHolderName?: string;
  }
) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: workerUserId },
    select: { id: true },
  });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  }

  let dataToSave: {
    payoutType: 'UPI' | 'BANK_ACCOUNT';
    upiId: string | null;
    accountNumber: string | null;
    ifscCode: string | null;
    accountHolderName: string | null;
    isVerified: boolean;
  };

  if (input.payoutType === 'UPI') {
    const cleanUpi = (input.upiId || '').trim().toLowerCase();
    if (!/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(cleanUpi)) {
      throw new AppError(
        400,
        'Enter a valid UPI ID (example: name@oksbi or 9876543210@paytm).',
        'INVALID_UPI_ID'
      );
    }
    dataToSave = {
      payoutType: 'UPI',
      upiId: cleanUpi,
      accountNumber: null,
      ifscCode: null,
      accountHolderName: (input.accountHolderName || '').trim() || null,
      isVerified: true,
    };
  } else {
    const cleanHolder = (input.accountHolderName || '').trim();
    const cleanAcc = (input.accountNumber || '').replace(/\s+/g, '');
    const cleanIfsc = (input.ifscCode || '').trim().toUpperCase();

    if (cleanHolder.length < 2) {
      throw new AppError(400, 'Account holder name is required.', 'INVALID_HOLDER_NAME');
    }
    if (!/^\d{9,18}$/.test(cleanAcc)) {
      throw new AppError(400, 'Bank account number must be 9 to 18 digits.', 'INVALID_ACCOUNT_NUMBER');
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      throw new AppError(400, 'Enter a valid 11-character IFSC code (e.g., HDFC0001234).', 'INVALID_IFSC');
    }
    dataToSave = {
      payoutType: 'BANK_ACCOUNT',
      upiId: null,
      accountNumber: cleanAcc,
      ifscCode: cleanIfsc,
      accountHolderName: cleanHolder,
      isVerified: true,
    };
  }

  const saved = await prisma.workerPayoutAccount.upsert({
    where: { workerProfileId: profile.id },
    update: dataToSave,
    create: { workerProfileId: profile.id, ...dataToSave },
  });

  invalidateWorkerEarningsCache(profile.id);
  return saved;
}

export async function requestWorkerWithdrawal(
  workerUserId: string,
  input: {
    amount: number;
    simulateOutcome?: 'SUCCESS' | 'PROCESSING' | 'FAIL';
    notes?: string;
    failureReason?: string;
  }
) {
  const requestedAmount = Math.round(input.amount);
  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new AppError(400, 'Withdrawal amount must be greater than ₹0.', 'INVALID_AMOUNT');
  }

  const result = await prisma.$transaction(async (tx) => {
    const profileRow = await tx.workerProfile.findUnique({
      where: { userId: workerUserId },
      select: { id: true, userId: true, city: true, workerCode: true, user: { select: { fullName: true } } },
    });
    if (!profileRow) {
      throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
    }

    // Lock WorkerProfile row so concurrent double-clicks cannot double-withdraw funds
    await tx.$queryRaw`SELECT "id" FROM "worker_profiles" WHERE "id" = ${profileRow.id} FOR UPDATE`;

    const summary = await computeWorkerEarningsSummary(profileRow.id, {
      db: tx,
      bypassCache: true,
    });

    if (!summary.payoutAccount) {
      throw new AppError(
        400,
        'Please link your UPI ID or Bank Account before requesting a withdrawal.',
        'PAYOUT_ACCOUNT_REQUIRED'
      );
    }

    if (summary.availableBalance <= 0) {
      throw new AppError(
        400,
        'No withdrawable balance available right now. Complete an online service or wait for earnings credit.',
        'INSUFFICIENT_BALANCE'
      );
    }

    if (requestedAmount > summary.availableBalance) {
      throw new AppError(
        400,
        `Requested amount (₹${requestedAmount}) exceeds your available balance (₹${summary.availableBalance}).`,
        'INSUFFICIENT_BALANCE'
      );
    }

    // Minimum ₹100 withdrawal (unless the worker's entire balance is below ₹100)
    if (requestedAmount < 100 && requestedAmount !== summary.availableBalance) {
      throw new AppError(
        400,
        'Minimum withdrawal is ₹100 (or withdraw your exact full balance if under ₹100).',
        'MINIMUM_WITHDRAWAL'
      );
    }

    const destinationMasked = computeMaskedDestination(summary.payoutAccount);
    const withdrawalCode = generateWithdrawalCode();

    // ALWAYS submit as PENDING — balance is reserved until Manager (or Admin) approves!
    const withdrawal = await tx.workerWithdrawal.create({
      data: {
        withdrawalCode,
        workerProfileId: profileRow.id,
        amount: requestedAmount,
        payoutType: summary.payoutAccount.payoutType,
        destinationMasked,
        destinationDetails: {
          payoutType: summary.payoutAccount.payoutType,
          upiId: summary.payoutAccount.upiId,
          accountNumberLast4: summary.payoutAccount.accountNumber
            ? summary.payoutAccount.accountNumber.slice(-4)
            : null,
          ifscCode: summary.payoutAccount.ifscCode,
          accountHolderName: summary.payoutAccount.accountHolderName,
        } as Prisma.InputJsonValue,
        status: WorkerWithdrawalStatus.PENDING,
        simulateOutcome: 'PENDING_MANAGER_APPROVAL',
        utrNumber: null,
        failureReason: null,
        notes: input.notes?.trim() || `Withdrawal request to ${destinationMasked}`,
        processedAt: null,
        isDemo: true,
      },
    });

    const nextAvailableBalance = Math.max(0, summary.availableBalance - requestedAmount);

    const title = `Withdrawal Request Sent: ₹${requestedAmount}`;
    const message = `Request ${withdrawalCode} for ₹${requestedAmount} to ${destinationMasked} has been sent to Manager for approval. Funds are safely held until approved.`;

    await tx.notification.create({
      data: {
        userId: workerUserId,
        type: 'WORKER_WITHDRAWAL',
        title,
        message,
        channel: NotificationChannel.IN_APP,
        priority: NotificationPriority.NORMAL,
        actionUrl: '/worker/earnings',
        metadata: {
          withdrawalId: withdrawal.id,
          withdrawalCode,
          amount: requestedAmount,
          status: WorkerWithdrawalStatus.PENDING,
          isDemo: true,
        },
      },
    });

    // Notify Managers (city-scoped or global fallback) & Admins
    const staffRecipients = await tx.user.findMany({
      where: {
        accountStatus: AccountStatus.ACTIVE,
        OR: [
          { role: UserRole.ADMIN },
          {
            role: UserRole.MANAGER,
            ...(profileRow.city
              ? {
                  OR: [
                    { city: null },
                    { city: '' },
                    { city: { equals: profileRow.city, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
        ],
      },
      select: { id: true, role: true },
    });

    if (staffRecipients.length > 0) {
      await tx.notification.createMany({
        data: staffRecipients.map((s) => ({
          userId: s.id,
          type: 'WORKER_WITHDRAWAL_REQUESTED',
          title: `Withdrawal Request: ₹${requestedAmount} (${profileRow.user.fullName})`,
          message: `${withdrawalCode} · ${profileRow.workerCode} requested ₹${requestedAmount} to ${destinationMasked}. Review & approve to release payout.`,
          channel: NotificationChannel.IN_APP,
          priority: NotificationPriority.HIGH,
          actionUrl: s.role === UserRole.MANAGER ? '/manager/payouts' : '/admin/bookings',
          metadata: {
            withdrawalId: withdrawal.id,
            withdrawalCode,
            amount: requestedAmount,
            workerName: profileRow.user.fullName,
            city: profileRow.city,
          },
        })),
      });
    }

    return {
      workerProfileId: profileRow.id,
      workerName: profileRow.user.fullName,
      city: profileRow.city,
      withdrawal,
      nextAvailableBalance,
      title,
      message,
    };
  });

  invalidateWorkerEarningsCache(result.workerProfileId);
  invalidateAnalyticsCache();

  emitToRoom(`worker:${result.workerProfileId}`, 'worker:withdrawal_updated', {
    withdrawal: result.withdrawal,
    availableBalance: result.nextAvailableBalance,
    title: result.title,
    message: result.message,
  });
  emitToRoom(`user:${workerUserId}`, 'worker:withdrawal_updated', {
    withdrawal: result.withdrawal,
    availableBalance: result.nextAvailableBalance,
    title: result.title,
    message: result.message,
  });
  emitToRoom('manager:ops', 'worker:withdrawal_requested', {
    withdrawal: result.withdrawal,
    workerName: result.workerName,
    city: result.city,
  });
  emitToRoom('admin:ops', 'worker:withdrawal_requested', {
    withdrawal: result.withdrawal,
    workerName: result.workerName,
    city: result.city,
  });

  return {
    withdrawal: result.withdrawal,
    availableBalance: result.nextAvailableBalance,
    message: result.message,
    isDemo: true,
  };
}

export async function listWorkerWithdrawals(workerUserId: string) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: workerUserId },
    select: { id: true },
  });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  }
  return prisma.workerWithdrawal.findMany({
    where: { workerProfileId: profile.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
}

export async function listAdminWithdrawals(cityFilter?: string | null) {
  return prisma.workerWithdrawal.findMany({
    where: cityFilter
      ? {
          workerProfile: {
            OR: [
              { city: { equals: cityFilter, mode: 'insensitive' } },
              { user: { city: { equals: cityFilter, mode: 'insensitive' } } },
            ],
          },
        }
      : undefined,
    include: {
      workerProfile: {
        select: {
          workerCode: true,
          city: true,
          user: { select: { fullName: true, email: true, phone: true } },
        },
      },
      reviewedBy: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 150,
  });
}

export async function updateWithdrawalStatusAdmin(params: {
  withdrawalId: string;
  adminId: string;
  reviewerRole?: string;
  status: 'COMPLETED' | 'FAILED';
  utrNumber?: string;
  failureReason?: string;
}) {
  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.workerWithdrawal.findUnique({
      where: { id: params.withdrawalId },
      include: { workerProfile: { select: { id: true, userId: true } } },
    });
    if (!existing) throw new AppError(404, 'Withdrawal not found', 'NOT_FOUND');
    if (existing.status === WorkerWithdrawalStatus.COMPLETED || existing.status === WorkerWithdrawalStatus.FAILED) {
      throw new AppError(409, `Withdrawal is already ${existing.status}`, 'INVALID_STATE');
    }

    const reviewerLabel = params.reviewerRole === 'MANAGER' ? 'Manager' : 'Admin';
    const nextUtr =
      params.status === 'COMPLETED'
        ? params.utrNumber?.trim() || existing.utrNumber || generateDemoUtr()
        : null;
    const nextFailReason =
      params.status === 'FAILED'
        ? params.failureReason?.trim() || `Rejected during ${reviewerLabel.toLowerCase()} payout review`
        : null;

    const row = await tx.workerWithdrawal.update({
      where: { id: existing.id },
      data: {
        status: params.status as WorkerWithdrawalStatus,
        processedAt: params.status === 'COMPLETED' ? now : null,
        utrNumber: nextUtr,
        failureReason: nextFailReason,
        reviewedById: params.adminId,
        reviewedAt: now,
        reviewNote: params.status === 'COMPLETED' ? `Approved by ${reviewerLabel}` : nextFailReason,
      },
    });

    await recordAdminAudit(
      {
        adminId: params.adminId,
        action: `WITHDRAWAL_${params.status}`,
        targetType: 'WorkerWithdrawal',
        targetId: row.id,
        previousState: { status: existing.status },
        newState: { status: params.status, utrNumber: nextUtr, amount: existing.amount },
        note: nextFailReason || `Approved by ${reviewerLabel}`,
      },
      tx
    );

    await tx.notification.create({
      data: {
        userId: existing.workerProfile.userId,
        type: 'WORKER_WITHDRAWAL',
        title: `Withdrawal ${params.status === 'COMPLETED' ? 'Approved & Settled' : 'Rejected'}: ₹${existing.amount}`,
        message:
          params.status === 'COMPLETED'
            ? `${reviewerLabel} approved your withdrawal ${existing.withdrawalCode} of ₹${existing.amount} to ${existing.destinationMasked}. UTR: ${nextUtr}.`
            : `${reviewerLabel} rejected withdrawal ${existing.withdrawalCode} (${nextFailReason}). ₹${existing.amount} is restored to your available balance.`,
        actionUrl: '/worker/earnings',
        metadata: { withdrawalId: row.id, status: row.status, reviewerId: params.adminId, utrNumber: nextUtr },
      },
    });

    return { row, workerProfileId: existing.workerProfile.id, userId: existing.workerProfile.userId };
  });

  invalidateWorkerEarningsCache(updated.workerProfileId);
  invalidateAnalyticsCache();
  emitToRoom(`worker:${updated.workerProfileId}`, 'worker:withdrawal_updated', {
    withdrawal: updated.row,
  });
  emitToRoom(`user:${updated.userId}`, 'worker:withdrawal_updated', {
    withdrawal: updated.row,
  });
  emitToRoom('manager:ops', 'worker:withdrawal_updated', { withdrawal: updated.row });
  emitToRoom('admin:ops', 'worker:withdrawal_updated', { withdrawal: updated.row });

  return updated.row;
}

export async function listManagerCancellations(cityFilter?: string | null) {
  return prisma.bookingCancellation.findMany({
    where: cityFilter
      ? {
          booking: {
            OR: [
              { city: { contains: cityFilter, mode: 'insensitive' } },
              { city: { equals: 'Local City', mode: 'insensitive' } },
              { city: { equals: 'Detected Area', mode: 'insensitive' } },
            ],
          },
        }
      : undefined,
    include: {
      cancelledBy: { select: { id: true, fullName: true, role: true, phone: true } },
      booking: {
        select: {
          id: true,
          bookingCode: true,
          city: true,
          status: true,
          subStatus: true,
          isQuoteFirst: true,
          totalAmount: true,
          depositPaid: true,
          paymentStatus: true,
          scheduledStartAt: true,
          service: { select: { name: true, slug: true } },
          category: { select: { name: true, slug: true } },
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          assignedWorker: { select: { workerCode: true, user: { select: { fullName: true, phone: true } } } },
          payments: { select: { id: true, amount: true, method: true, purpose: true, status: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 150,
  });
}

export async function processCancellationRefund(params: {
  bookingId: string;
  reviewerId: string;
  reviewerRole: string;
  action: 'APPROVE_REFUND' | 'CLOSE_NO_REFUND';
  refundAmount?: number;
  note?: string;
}) {
  const now = new Date();
  const res = await prisma.$transaction(async (tx) => {
    const cancellation = await tx.bookingCancellation.findUnique({
      where: { bookingId: params.bookingId },
      include: {
        booking: {
          include: {
            service: true,
            payments: { where: { status: DemoPaymentStatus.SUCCEEDED } },
          },
        },
      },
    });
    if (!cancellation) {
      throw new AppError(404, 'Cancellation record not found', 'NOT_FOUND');
    }
    if (
      cancellation.refundStatus === 'REFUNDED_TO_WALLET' ||
      cancellation.refundStatus === 'NO_REFUND_CLOSED'
    ) {
      throw new AppError(409, `Refund case already finalized (${cancellation.refundStatus})`, 'ALREADY_PROCESSED');
    }

    const paidTotal = cancellation.booking.payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const amountToRefund =
      params.action === 'APPROVE_REFUND'
        ? Math.min(
            paidTotal > 0 ? paidTotal : cancellation.refundAmount,
            Math.max(0, Math.round(params.refundAmount ?? cancellation.refundAmount))
          )
        : 0;

    if (params.action === 'APPROVE_REFUND' && amountToRefund > 0) {
      const wallet = await getOrCreateCustomerWallet(cancellation.booking.customerId, tx);
      await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${wallet.id} FOR UPDATE`;
      const freshWallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: wallet.id } });
      const nextBal = freshWallet.balance + amountToRefund;

      await tx.customerWallet.update({
        where: { id: wallet.id },
        data: { balance: nextBal },
      });
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          bookingId: cancellation.bookingId,
          type: WalletTransactionType.REFUND,
          amount: amountToRefund,
          balanceAfter: nextBal,
          description: `Refund approved for cancelled booking ${cancellation.booking.bookingCode} (${cancellation.booking.service.name})`,
          method: 'WALLET',
        },
      });

      if (cancellation.booking.payments.length > 0) {
        await tx.demoPayment.updateMany({
          where: { id: { in: cancellation.booking.payments.map((p) => p.id) } },
          data: {
            status: DemoPaymentStatus.REFUNDED,
            refundedAt: now,
            refundAmount: amountToRefund,
          },
        });
      }

      await tx.booking.update({
        where: { id: cancellation.bookingId },
        data: { paymentStatus: 'REFUNDED', subStatus: 'refunded_to_wallet' },
      });
    } else {
      await tx.booking.update({
        where: { id: cancellation.bookingId },
        data: { subStatus: 'cancelled_closed' },
      });
    }

    const updatedCancel = await tx.bookingCancellation.update({
      where: { id: cancellation.id },
      data: {
        refundAmount: amountToRefund,
        refundStatus: params.action === 'APPROVE_REFUND' && amountToRefund > 0 ? 'REFUNDED_TO_WALLET' : 'NO_REFUND_CLOSED',
        refundReviewedById: params.reviewerId,
        refundReviewedAt: now,
        refundNote: params.note?.trim() || (params.action === 'APPROVE_REFUND' ? `Approved by ${params.reviewerRole}` : 'Closed without refund'),
      },
    });

    await tx.notification.create({
      data: {
        userId: cancellation.booking.customerId,
        bookingId: cancellation.bookingId,
        type: 'BOOKING_REFUND',
        title:
          amountToRefund > 0
            ? `Refund Credited: ₹${amountToRefund}`
            : `Cancellation Review Closed: ${cancellation.booking.bookingCode}`,
        message:
          amountToRefund > 0
            ? `Manager approved a refund of ₹${amountToRefund} for ${cancellation.booking.bookingCode}. Added to your ServeCircle Wallet.`
            : `Your cancellation case for ${cancellation.booking.bookingCode} was reviewed and closed (${updatedCancel.refundNote}).`,
        actionUrl: '/customer/wallet',
        metadata: { bookingId: cancellation.bookingId, refundAmount: amountToRefund },
      },
    });

    await recordAdminAudit(
      {
        adminId: params.reviewerId,
        action: params.action === 'APPROVE_REFUND' ? 'REFUND_APPROVED' : 'REFUND_CLOSED_NONE',
        targetType: 'BookingCancellation',
        targetId: cancellation.id,
        newState: { refundAmount: amountToRefund, refundStatus: updatedCancel.refundStatus, note: updatedCancel.refundNote },
      },
      tx
    );

    return { updatedCancel, customerId: cancellation.booking.customerId };
  });

  invalidateCustomerWalletCache(res.customerId);
  invalidateAnalyticsCache();
  emitToRoom(`user:${res.customerId}`, 'booking:payment_updated', {
    bookingId: params.bookingId,
    refundStatus: res.updatedCancel.refundStatus,
    refundAmount: res.updatedCancel.refundAmount,
  });

  return res.updatedCancel;
}
