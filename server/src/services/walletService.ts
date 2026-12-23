import crypto from 'node:crypto';
import {
  BookingMode,
  DemoPaymentMethod,
  DemoPaymentPurpose,
  DemoPaymentStatus,
  Prisma,
  WalletTransactionType,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError } from '../lib/errors.js';
import { invalidateWorkerEarningsCache } from './workerPayoutService.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const walletSummaryCache = new TtlCache<unknown>(500);
const WALLET_CACHE_TTL_MS = 15_000;

export function invalidateCustomerWalletCache(userId?: string) {
  if (userId) {
    walletSummaryCache.del(userId);
  } else {
    walletSummaryCache.clear();
  }
}

export const VISITING_FEE_CANCEL_SUBSTATUSES = ['cancelled_visiting_fee', 'cancelled_arrival_fee'] as const;

export async function getOrCreateCustomerWallet(userId: string, db: DbClient = prisma) {
  const load = async () => {
    let wallet = await db.customerWallet.findUnique({
      where: { userId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    });

    if (!wallet) {
      wallet = await db.customerWallet.create({
        data: { userId, balance: 0, pendingDue: 0, servePoints: 0 },
        include: {
          transactions: {
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        },
      });
    }
    return wallet;
  };

  if (db === prisma) {
    return walletSummaryCache.getOrSet(userId, WALLET_CACHE_TTL_MS, load) as Promise<
      Awaited<ReturnType<typeof load>>
    >;
  }
  return load();
}

export async function topupCustomerWallet(params: {
  userId: string;
  amount: number;
  method?: string;
}) {
  const amt = Math.round(params.amount);
  if (amt < 10 || amt > 100000) {
    throw new AppError(400, 'Top-up amount must be between ₹10 and ₹1,00,000', 'INVALID_AMOUNT');
  }

  return prisma.$transaction(async (tx) => {
    const base = await getOrCreateCustomerWallet(params.userId, tx);
    await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${base.id} FOR UPDATE`;
    const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: base.id } });

    let nextBalance = wallet.balance + amt;
    let nextDue = wallet.pendingDue;
    let dueSettled = 0;

    if (nextDue > 0 && nextBalance > 0) {
      dueSettled = Math.min(nextBalance, nextDue);
      nextBalance -= dueSettled;
      nextDue -= dueSettled;
    }

    const updated = await tx.customerWallet.update({
      where: { id: wallet.id },
      data: {
        balance: nextBalance,
        pendingDue: nextDue,
      },
    });

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.TOPUP,
        amount: amt,
        balanceAfter: wallet.balance + amt,
        description: `Wallet top-up via ${params.method || 'UPI/Online'}`,
        method: params.method || 'ONLINE',
      },
    });

    if (dueSettled > 0) {
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          type: WalletTransactionType.VISITING_FEE,
          amount: -dueSettled,
          balanceAfter: nextBalance,
          description: `Auto-settled pending ₹${dueSettled} Platform Visiting Fee due`,
          method: 'WALLET',
        },
      });
    }

    const transactions = await tx.walletTransaction.findMany({
      where: { walletId: wallet.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    invalidateCustomerWalletCache(params.userId);
    return { wallet: updated, dueSettled, transactions };
  });
}

export async function redeemCustomerServePoints(params: {
  userId: string;
  points: number;
}) {
  const pts = Math.round(params.points);
  if (pts <= 0) {
    throw new AppError(400, 'Points to redeem must be greater than zero', 'INVALID_POINTS');
  }

  return prisma.$transaction(async (tx) => {
    const base = await getOrCreateCustomerWallet(params.userId, tx);
    await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${base.id} FOR UPDATE`;
    const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: base.id } });

    if (wallet.servePoints < pts) {
      throw new AppError(400, `Insufficient ServePoints (available: ${wallet.servePoints})`, 'INSUFFICIENT_POINTS');
    }

    const nextBalance = wallet.balance + pts;
    const updated = await tx.customerWallet.update({
      where: { id: wallet.id },
      data: {
        balance: nextBalance,
        servePoints: wallet.servePoints - pts,
      },
    });

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.POINTS_REDEEM,
        amount: pts,
        balanceAfter: nextBalance,
        description: `Redeemed ${pts} ServePoints for wallet cashback`,
        method: 'ServePoints',
      },
    });

    const transactions = await tx.walletTransaction.findMany({
      where: { walletId: wallet.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    invalidateCustomerWalletCache(params.userId);
    return { wallet: updated, transactions };
  });
}

export async function settlePendingVisitingFeeDue(
  params: {
    userId: string;
    method: 'WALLET_DEMO' | 'UPI_DEMO' | 'CARD_DEMO' | 'ONLINE_DEMO' | 'CASH_DEMO';
    bookingId?: string;
  },
  existingTx?: Prisma.TransactionClient
) {
  const run = async (tx: Prisma.TransactionClient) => {
    const base = await getOrCreateCustomerWallet(params.userId, tx);
    await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${base.id} FOR UPDATE`;
    const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: base.id } });

    if (wallet.pendingDue <= 0) {
      const transactions = await tx.walletTransaction.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return { wallet, settledAmount: 0, transactions };
    }

    const dueAmt = wallet.pendingDue;
    let nextBalance = wallet.balance;

    if (params.method === 'WALLET_DEMO') {
      if (wallet.balance < dueAmt) {
        throw new AppError(
          400,
          `Wallet balance ₹${wallet.balance} is less than pending visiting fee ₹${dueAmt}. Please use UPI/Card or top up your wallet.`,
          'INSUFFICIENT_WALLET_BALANCE'
        );
      }
      nextBalance -= dueAmt;
    }

    const updated = await tx.customerWallet.update({
      where: { id: wallet.id },
      data: {
        balance: nextBalance,
        pendingDue: 0,
      },
    });

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        bookingId: params.bookingId ?? null,
        type: WalletTransactionType.VISITING_FEE,
        amount: params.method === 'WALLET_DEMO' ? -dueAmt : 0,
        balanceAfter: nextBalance,
        description: `Settled ₹${dueAmt} Platform Visiting Fee via ${params.method.replace('_DEMO', '')}`,
        method: params.method.replace('_DEMO', ''),
      },
    });

    if (params.bookingId) {
      await tx.booking.updateMany({
        where: { id: params.bookingId, customerId: params.userId },
        data: { paymentStatus: 'PAID' },
      });
      await tx.demoPayment.updateMany({
        where: { bookingId: params.bookingId, purpose: 'VISITING_FEE', status: 'PENDING' },
        data: { status: 'SUCCEEDED', method: params.method },
      });
    } else {
      await tx.demoPayment.updateMany({
        where: { customerId: params.userId, purpose: 'VISITING_FEE', status: 'PENDING' },
        data: { status: 'SUCCEEDED', method: params.method },
      });
      await tx.booking.updateMany({
        where: {
          customerId: params.userId,
          subStatus: { in: [...VISITING_FEE_CANCEL_SUBSTATUSES] },
          paymentStatus: 'UNPAID',
        },
        data: { paymentStatus: 'PAID' },
      });
    }

    const transactions = await tx.walletTransaction.findMany({
      where: { walletId: wallet.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    invalidateCustomerWalletCache(params.userId);
    return { wallet: updated, settledAmount: dueAmt, transactions };
  };

  if (existingTx) return run(existingTx);
  return prisma.$transaction(run);
}

/**
 * Shared transactional helper to charge a compulsory Platform Visiting/Arrival Fee (default ₹199)
 * on quotation rejection or post-arrival customer cancellation, offsetting any already-paid deposit
 * first, then auto-debiting wallet balance, then adding any remainder to pendingDue, and crediting
 * the assigned worker's ledger (default 85% = ₹169).
 */
export async function chargeCompulsoryVisitingFee(
  tx: Prisma.TransactionClient,
  params: {
    booking: {
      id: string;
      bookingCode: string;
      customerId: string;
      assignedWorkerId: string | null;
      bookingMode: BookingMode;
    };
    amountInr?: number;
    workerSharePct?: number;
    alreadyPaidOffset?: number;
    descriptionPrefix: string;
    paymentNote: string;
  }
) {
  const feeAmount = params.amountInr ?? 199;
  const workerSharePct = params.workerSharePct ?? 85;
  const paidOffset = Math.min(feeAmount, Math.max(0, params.alreadyPaidOffset ?? 0));
  const netToCharge = Math.max(0, feeAmount - paidOffset);

  let walletPaid = 0;
  let remainingDue = 0;

  if (netToCharge > 0) {
    const baseWallet = await getOrCreateCustomerWallet(params.booking.customerId, tx);
    await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${baseWallet.id} FOR UPDATE`;
    const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: baseWallet.id } });

    walletPaid = Math.min(Math.max(0, wallet.balance), netToCharge);
    remainingDue = netToCharge - walletPaid;
    const nextWalletBalance = wallet.balance - walletPaid;
    const nextPendingDue = wallet.pendingDue + remainingDue;

    await tx.customerWallet.update({
      where: { id: wallet.id },
      data: {
        balance: nextWalletBalance,
        pendingDue: nextPendingDue,
      },
    });

    if (walletPaid > 0) {
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          bookingId: params.booking.id,
          type: WalletTransactionType.VISITING_FEE,
          amount: -walletPaid,
          balanceAfter: nextWalletBalance,
          description: `₹${walletPaid} ${params.descriptionPrefix} (${params.booking.bookingCode})`,
          method: 'WALLET',
        },
      });
    }

    const feePayRef = `DEMO-VF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    await tx.demoPayment.create({
      data: {
        bookingId: params.booking.id,
        customerId: params.booking.customerId,
        purpose: DemoPaymentPurpose.VISITING_FEE,
        method: remainingDue === 0 ? DemoPaymentMethod.WALLET_DEMO : DemoPaymentMethod.ONLINE_DEMO,
        amount: netToCharge,
        status: remainingDue === 0 ? DemoPaymentStatus.SUCCEEDED : DemoPaymentStatus.PENDING,
        isDemo: true,
        referenceCode: feePayRef,
        metadata: {
          walletPaid,
          pendingDue: remainingDue,
          alreadyPaidOffset: paidOffset,
          note: params.paymentNote,
        },
      },
    });
  }

  const workerCredit = Math.round((feeAmount * workerSharePct) / 100);
  const platformCut = feeAmount - workerCredit;
  const platformCutPct = Math.max(0, 100 - workerSharePct);

  if (params.booking.assignedWorkerId) {
    await tx.workerEarningLedger.upsert({
      where: { bookingId: params.booking.id },
      update: {
        grossAmount: feeAmount,
        platformCommissionPct: platformCutPct,
        platformCommissionAmount: platformCut,
        workerNetAmount: workerCredit,
        paymentMethod: remainingDue === 0 ? DemoPaymentMethod.WALLET_DEMO : DemoPaymentMethod.ONLINE_DEMO,
        status: 'CREDITED',
      },
      create: {
        bookingId: params.booking.id,
        workerProfileId: params.booking.assignedWorkerId,
        grossAmount: feeAmount,
        platformCommissionPct: platformCutPct,
        platformCommissionAmount: platformCut,
        workerNetAmount: workerCredit,
        paymentMethod: remainingDue === 0 ? DemoPaymentMethod.WALLET_DEMO : DemoPaymentMethod.ONLINE_DEMO,
        status: 'CREDITED',
        isDemo: true,
      },
    });
    invalidateWorkerEarningsCache(params.booking.assignedWorkerId);
  }
  invalidateCustomerWalletCache(params.booking.customerId);

  return {
    feeAmount,
    walletPaid,
    pendingDue: remainingDue,
    workerCredit,
    paidOffset,
  };
}
