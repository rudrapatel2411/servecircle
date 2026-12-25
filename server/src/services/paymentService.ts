import crypto from 'node:crypto';
import {
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  DemoPaymentMethod,
  DemoPaymentPurpose,
  DemoPaymentStatus,
  NotificationPriority,
  WalletTransactionType,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig } from './configService.js';
import { deliverOutboxEntriesNow, enqueueNotificationOutbox, scheduleOutboxFlush } from './outboxService.js';
import {
  getOrCreateCustomerWallet,
  invalidateCustomerWalletCache,
  settlePendingVisitingFeeDue,
  VISITING_FEE_CANCEL_SUBSTATUSES,
} from './walletService.js';
import { activateWarrantyAndCashback } from './warrantyService.js';
import { redeemCouponInTx } from './couponService.js';
import { invalidateWorkerEarningsCache } from './workerPayoutService.js';
import { invalidateAnalyticsCache } from './analyticsService.js';

function genPaymentRef(): string {
  return `DEMO-PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Processes a clearly marked DEMO payment for ADVANCE confirmation deposit or COMPLETED final settlement.
 * Failed ADVANCE payment never falsely confirms the booking or unlocks worker contact!
 */
export async function processDemoPayment(params: {
  customerId: string;
  bookingId: string;
  method: DemoPaymentMethod;
  simulateOutcome: 'SUCCESS' | 'FAIL';
  failureReason?: string;
  couponCode?: string;
}) {
  const commercialCfg = await getCommercialConfig();
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${params.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        service: true,
        assignedWorker: {
          include: { user: { select: { id: true, fullName: true, phone: true } } },
        },
      },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.customerId !== params.customerId) throw new AppError(403, 'Forbidden', 'FORBIDDEN');

    let purpose: DemoPaymentPurpose;
    let amountToCharge = 0;

    if (
      booking.subStatus &&
      VISITING_FEE_CANCEL_SUBSTATUSES.includes(booking.subStatus as (typeof VISITING_FEE_CANCEL_SUBSTATUSES)[number]) &&
      booking.paymentStatus === BookingPaymentStatus.UNPAID
    ) {
      purpose = DemoPaymentPurpose.VISITING_FEE;
      amountToCharge = booking.visitingFeeAmount || 199;
    } else if (booking.bookingMode === BookingMode.ADVANCE && booking.status === BookingStatus.AWAITING_PAYMENT) {
      purpose = DemoPaymentPurpose.ADVANCE_DEPOSIT;
      amountToCharge = booking.depositRequired > 0 ? booking.depositRequired : booking.totalAmount;
    } else if (([BookingStatus.COMPLETED, BookingStatus.CLOSED] as BookingStatus[]).includes(booking.status)) {
      purpose = DemoPaymentPurpose.FINAL_SETTLEMENT;
      amountToCharge = Math.max(0, booking.totalAmount - booking.depositPaid);
    } else {
      throw new AppError(
        409,
        `Payment is not expected while booking is in ${booking.status} state`,
        'PAYMENT_NOT_ELIGIBLE'
      );
    }

    if (amountToCharge <= 0 && purpose === DemoPaymentPurpose.FINAL_SETTLEMENT) {
      // Already fully covered by deposit; finalize ledger & close
      const commissionPct =
        ((booking.subscriptionSnapshot as Record<string, unknown>)?.commissionPctDemo as number) ??
        commercialCfg.defaultCommissionPct;
      const commissionBase = booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount;
      const commissionAmt = Math.round((commissionBase * commissionPct) / 100);
      const workerServiceNet = Math.max(0, commissionBase - commissionAmt);
      const tipPassThrough = Math.max(0, booking.tipAmount || 0);
      const workerNet = workerServiceNet + tipPassThrough;

      if (booking.assignedWorkerId) {
        await tx.workerEarningLedger.upsert({
          where: { bookingId: booking.id },
          update: {
            grossAmount: booking.totalAmount,
            platformCommissionPct: commissionPct,
            platformCommissionAmount: commissionAmt,
            passThroughAmount: tipPassThrough,
            workerNetAmount: workerNet,
            status: 'CREDITED',
          },
          create: {
            bookingId: booking.id,
            workerProfileId: booking.assignedWorkerId,
            grossAmount: booking.totalAmount,
            platformCommissionPct: commissionPct,
            platformCommissionAmount: commissionAmt,
            passThroughAmount: tipPassThrough,
            workerNetAmount: workerNet,
            paymentMethod: DemoPaymentMethod.ONLINE_DEMO,
            status: 'CREDITED',
            isDemo: true,
          },
        });
      }

      const closed = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CLOSED,
          subStatus: 'SETTLED',
          paymentStatus: BookingPaymentStatus.PAID,
          closedAt: now,
        },
      });
      await activateWarrantyAndCashback(tx, booking.id);

      const custDoneTitle = 'Payment Done · Service Completed!';
      const custDoneMsg = `Payment settled for ${booking.service.name} (${booking.bookingCode}). Service is now Done! You can submit an optional rating.`;
      await enqueueNotificationOutbox(
        {
          userId: params.customerId,
          bookingId: booking.id,
          eventType: 'booking:payment_updated',
          room: `user:${params.customerId}`,
          priority: NotificationPriority.HIGH,
          title: custDoneTitle,
          message: custDoneMsg,
          actionUrl: `/customer/review/${booking.id}`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.CLOSED,
            paymentStatus: BookingPaymentStatus.PAID,
            amountPaid: 0,
            serviceDone: true,
            title: custDoneTitle,
            message: custDoneMsg,
          },
          dedupeKey: `zero_bal_cust:${booking.id}`,
        },
        tx
      );

      if (booking.assignedWorker) {
        const wDoneTitle = 'Payment Done · Service Completed!';
        const wDoneMsg = `Payment settled for ${booking.service.name} (${booking.bookingCode}). Service is now Done! Net credit: ₹${workerNet}.`;
        await enqueueNotificationOutbox(
          {
            userId: booking.assignedWorker.userId,
            bookingId: booking.id,
            eventType: 'booking:payment_updated',
            room: `worker:${booking.assignedWorker.id}`,
            priority: NotificationPriority.HIGH,
            title: wDoneTitle,
            message: wDoneMsg,
            actionUrl: '/worker/jobs',
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              status: BookingStatus.CLOSED,
              paymentStatus: BookingPaymentStatus.PAID,
              workerNet,
              serviceDone: true,
              title: wDoneTitle,
              message: wDoneMsg,
            },
            dedupeKey: `zero_bal_worker:${booking.id}`,
          },
          tx
        );
      }

      return { payment: null, booking: closed, message: 'Payment settled & service completed.' };
    }

    if (
      params.couponCode &&
      params.simulateOutcome !== 'FAIL' &&
      purpose === DemoPaymentPurpose.FINAL_SETTLEMENT
    ) {
      const redeemed = await redeemCouponInTx(tx, {
        code: params.couponCode,
        customerId: params.customerId,
        bookingId: booking.id,
      });
      amountToCharge = redeemed.finalPayableAmount;
      booking.totalAmount = redeemed.nextTotalAmount;
    }

    // Simulated failure: MUST NOT confirm ADVANCE booking or mark PAID!
    if (params.simulateOutcome === 'FAIL') {
      const failedPay = await tx.demoPayment.create({
        data: {
          bookingId: booking.id,
          customerId: params.customerId,
          purpose,
          method: params.method,
          amount: amountToCharge,
          status: DemoPaymentStatus.FAILED,
          isDemo: true,
          referenceCode: genPaymentRef(),
          failureReason: params.failureReason || 'Simulated demo payment failure',
          metadata: { note: 'DEMO ONLY - No real transaction attempted' },
        },
      });

      const updatedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: { paymentStatus: BookingPaymentStatus.FAILED },
      });

      await enqueueNotificationOutbox(
        {
          userId: params.customerId,
          bookingId: booking.id,
          eventType: 'booking:payment_updated',
          room: `user:${params.customerId}`,
          priority: NotificationPriority.HIGH,
          title: 'Demo Payment Failed',
          message:
            purpose === DemoPaymentPurpose.ADVANCE_DEPOSIT
              ? `Demo payment failed for ${booking.bookingCode}. Your ADVANCE booking is NOT confirmed yet. Please retry demo payment.`
              : `Demo settlement payment failed for ${booking.bookingCode}. Please retry.`,
          payload: {
            bookingId: booking.id,
            paymentId: failedPay.id,
            status: updatedBooking.status,
            paymentStatus: BookingPaymentStatus.FAILED,
            isDemo: true,
          },
          dedupeKey: `pay_fail:${failedPay.id}`,
        },
        tx
      );

      return { payment: failedPay, booking: updatedBooking, message: 'Simulated demo payment failed.' };
    }

    // Simulated SUCCESS
    if (purpose === DemoPaymentPurpose.ADVANCE_DEPOSIT && params.method === DemoPaymentMethod.CASH_DEMO) {
      throw new AppError(
        400,
        'ADVANCE confirmation deposit requires Online Demo checkout before unlocking worker contact.',
        'ADVANCE_REQUIRES_ONLINE_DEMO'
      );
    }

    // If settling unpaid ₹199 visiting fee on cancelled_visiting_fee booking
    if (purpose === DemoPaymentPurpose.VISITING_FEE) {
      const settled = await settlePendingVisitingFeeDue(
        {
          userId: params.customerId,
          method: params.method,
          bookingId: booking.id,
        },
        tx
      );
      const updatedBooking = await tx.booking.findUnique({ where: { id: booking.id } });
      return {
        payment: null,
        booking: updatedBooking,
        wallet: settled.wallet,
        message: 'Platform Visiting Fee settled successfully.',
      };
    }

    // Debit customer wallet if paying via WALLET_DEMO
    if (params.method === DemoPaymentMethod.WALLET_DEMO && amountToCharge > 0) {
      const baseWallet = await getOrCreateCustomerWallet(params.customerId, tx);
      await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${baseWallet.id} FOR UPDATE`;
      const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: baseWallet.id } });
      if (wallet.balance < amountToCharge) {
        throw new AppError(
          400,
          `Insufficient wallet balance (available ₹${wallet.balance}, required ₹${amountToCharge}). Top up wallet or pay via UPI/Card.`,
          'INSUFFICIENT_WALLET_BALANCE'
        );
      }
      const nextWalletBal = wallet.balance - amountToCharge;
      await tx.customerWallet.update({
        where: { id: wallet.id },
        data: { balance: nextWalletBal },
      });
      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          bookingId: booking.id,
          type: WalletTransactionType.BOOKING_PAYMENT,
          amount: -amountToCharge,
          balanceAfter: nextWalletBal,
          description: `Paid ₹${amountToCharge} for ${booking.service.name} (${booking.bookingCode})`,
          method: 'WALLET',
        },
      });
    }

    const paymentStatusToSave =
      params.method === DemoPaymentMethod.CASH_DEMO
        ? DemoPaymentStatus.PENDING
        : DemoPaymentStatus.SUCCEEDED;

    // Avoid stacking duplicate PENDING CASH_DEMO rows when customer taps Cash repeatedly
    const existingPendingCash =
      params.method === DemoPaymentMethod.CASH_DEMO
        ? await tx.demoPayment.findFirst({
            where: {
              bookingId: booking.id,
              purpose,
              method: DemoPaymentMethod.CASH_DEMO,
              status: DemoPaymentStatus.PENDING,
            },
            orderBy: { createdAt: 'desc' },
          })
        : null;

    const payment = existingPendingCash
      ? await tx.demoPayment.update({
          where: { id: existingPendingCash.id },
          data: { amount: amountToCharge },
        })
      : await tx.demoPayment.create({
          data: {
            bookingId: booking.id,
            customerId: params.customerId,
            purpose,
            method: params.method,
            amount: amountToCharge,
            status: paymentStatusToSave,
            isDemo: true,
            referenceCode: genPaymentRef(),
            metadata: {
              note:
                params.method === DemoPaymentMethod.CASH_DEMO
                  ? 'DEMO CASH - Worker collects cash on site and records collection'
                  : 'DEMO ONLINE - Simulated success (no real money charged)',
            },
          },
        });

    if (purpose === DemoPaymentPurpose.ADVANCE_DEPOSIT) {
      const nextDepositPaid = booking.depositPaid + amountToCharge;
      const nextPayStatus =
        nextDepositPaid >= booking.totalAmount
          ? BookingPaymentStatus.PAID
          : BookingPaymentStatus.DEPOSIT_PAID;

      const updatedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CONFIRMED,
          subStatus: booking.isQuoteFirst ? 'advance_paid_ready' : undefined,
          depositPaid: nextDepositPaid,
          paymentStatus: nextPayStatus,
          workerContactUnlocked: true,
          customerContactUnlocked: true,
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: BookingStatus.AWAITING_PAYMENT,
          toStatus: BookingStatus.CONFIRMED,
          actorId: params.customerId,
          actorRole: 'CUSTOMER',
          note: `Demo ADVANCE deposit ₹${amountToCharge} succeeded; booking CONFIRMED & worker contact unlocked`,
        },
      });

      const outboxEntries: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] = [];
      const [custEntry] = await Promise.all([
        enqueueNotificationOutbox(
          {
            userId: params.customerId,
            bookingId: booking.id,
            eventType: 'booking:status_updated',
            room: `user:${params.customerId}`,
            priority: NotificationPriority.HIGH,
            title: 'ADVANCE Booking Confirmed!',
            message: `Demo payment ₹${amountToCharge} succeeded. ${booking.assignedWorker?.user.fullName || 'Your pro'} is confirmed for ${booking.scheduledStartAt?.toLocaleString('en-IN')}. Contact details unlocked.`,
            actionUrl: '/customer/bookings',
            payload: {
              bookingId: booking.id,
              status: BookingStatus.CONFIRMED,
              workerContactUnlocked: true,
              workerPhone: booking.assignedWorker?.user.phone ?? null,
            },
            dedupeKey: `adv_confirmed_cust:${booking.id}`,
          },
          tx
        ),
        booking.assignedWorker
          ? enqueueNotificationOutbox(
              {
                userId: booking.assignedWorker.userId,
                bookingId: booking.id,
                eventType: 'booking:status_updated',
                room: `worker:${booking.assignedWorker.id}`,
                priority: NotificationPriority.HIGH,
                title: 'Scheduled Booking Confirmed!',
                message: `Customer completed demo payment for ${booking.service.name} (${booking.bookingCode}) on ${booking.scheduledStartAt?.toLocaleString('en-IN')}.`,
                actionUrl: '/worker/schedule',
                payload: { bookingId: booking.id, status: BookingStatus.CONFIRMED },
                dedupeKey: `adv_confirmed_worker:${booking.id}`,
              },
              tx
            ).then((e) => outboxEntries.push(e))
          : Promise.resolve(null),
      ]);
      outboxEntries.push(custEntry);

      return { payment, booking: updatedBooking, message: 'ADVANCE booking confirmed (Demo payment).', outboxEntries };
    }

    // FINAL_SETTLEMENT on COMPLETED booking
    if (params.method === DemoPaymentMethod.CASH_DEMO) {
      const [updatedBooking, workerOutbox] = await Promise.all([
        tx.booking.update({
          where: { id: booking.id },
          data: { paymentStatus: BookingPaymentStatus.CASH_PENDING },
        }),
        booking.assignedWorker
          ? enqueueNotificationOutbox(
              {
                userId: booking.assignedWorker.userId,
                bookingId: booking.id,
                eventType: 'booking:payment_updated',
                room: `worker:${booking.assignedWorker.id}`,
                priority: NotificationPriority.HIGH,
                title: 'Customer Selected Cash Payment',
                message: `Collect ₹${amountToCharge} cash for ${booking.bookingCode} and confirm collection to finish the service.`,
                actionUrl: '/worker/jobs',
                payload: {
                  bookingId: booking.id,
                  bookingCode: booking.bookingCode,
                  status: booking.status,
                  paymentStatus: BookingPaymentStatus.CASH_PENDING,
                  amount: amountToCharge,
                  serviceDone: false,
                  title: 'Customer Selected Cash Payment',
                  message: `Collect ₹${amountToCharge} cash for ${booking.bookingCode} and confirm collection to finish the service.`,
                },
                dedupeKey: `cash_pending:${payment.id}`,
              },
              tx
            )
          : Promise.resolve(null),
      ]);
      return {
        payment,
        booking: updatedBooking,
        message: 'Cash demo payment selected; awaiting worker collection confirmation.',
        outboxEntries: workerOutbox ? [workerOutbox] : [],
      };
    }

    // ONLINE_DEMO final settlement -> mark PAID, create WorkerEarningLedger, close booking
    // Supersede any stale PENDING CASH_DEMO attempts for this booking
    await tx.demoPayment.updateMany({
      where: {
        bookingId: booking.id,
        purpose: DemoPaymentPurpose.FINAL_SETTLEMENT,
        method: DemoPaymentMethod.CASH_DEMO,
        status: DemoPaymentStatus.PENDING,
      },
      data: {
        status: DemoPaymentStatus.FAILED,
        failureReason: `Superseded by ${params.method.replace('_DEMO', '')} online settlement`,
      },
    });

    const commissionPct =
      ((booking.subscriptionSnapshot as Record<string, unknown>)?.commissionPctDemo as number) ??
      commercialCfg.defaultCommissionPct;
    const gross = booking.totalAmount;
    const commissionBase = booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount;
    const commissionAmt = Math.round((commissionBase * commissionPct) / 100);
    const workerServiceNet = Math.max(0, commissionBase - commissionAmt);
    const tipPassThrough = Math.max(0, booking.tipAmount || 0);
    const workerNet = workerServiceNet + tipPassThrough;

    const onlineCreditedMethods: DemoPaymentMethod[] = [
      DemoPaymentMethod.ONLINE_DEMO,
      DemoPaymentMethod.WALLET_DEMO,
      DemoPaymentMethod.UPI_DEMO,
      DemoPaymentMethod.CARD_DEMO,
    ];

    if (booking.assignedWorkerId) {
      await tx.workerEarningLedger.upsert({
        where: { bookingId: booking.id },
        update: {
          grossAmount: gross,
          platformCommissionPct: commissionPct,
          platformCommissionAmount: commissionAmt,
          passThroughAmount: tipPassThrough,
          workerNetAmount: workerNet,
          paymentMethod: onlineCreditedMethods.includes(params.method) ? params.method : DemoPaymentMethod.ONLINE_DEMO,
          cashCollectedByWorker: 0,
          cashDueToPlatform: 0,
          status: 'CREDITED',
        },
        create: {
          bookingId: booking.id,
          workerProfileId: booking.assignedWorkerId,
          grossAmount: gross,
          platformCommissionPct: commissionPct,
          platformCommissionAmount: commissionAmt,
          passThroughAmount: tipPassThrough,
          workerNetAmount: workerNet,
          paymentMethod: onlineCreditedMethods.includes(params.method) ? params.method : DemoPaymentMethod.ONLINE_DEMO,
          status: 'CREDITED',
          isDemo: true,
        },
      });
    }

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.CLOSED,
        subStatus: 'SETTLED',
        paymentStatus: BookingPaymentStatus.PAID,
        depositPaid: booking.totalAmount,
        closedAt: now,
      },
    });

    await activateWarrantyAndCashback(tx, booking.id);

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.CLOSED,
        actorId: params.customerId,
        actorRole: 'CUSTOMER',
        note: `Demo final payment ₹${amountToCharge} succeeded; booking CLOSED`,
      },
    });

    const custDoneTitle = 'Payment Done · Service Completed!';
    const custDoneMsg = `Payment of ₹${amountToCharge} confirmed for ${booking.service.name} (${booking.bookingCode}). Service is now Done! You can submit an optional rating.`;
    const workerDoneTitle = 'Payment Done · Service Completed!';
    const workerDoneMsg = `Customer completed payment of ₹${amountToCharge} for ${booking.service.name} (${booking.bookingCode}). Service is now Done! Net credit: ₹${workerNet}.`;

    const outboxEntries: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] = [];
    const [custOutbox] = await Promise.all([
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:payment_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: custDoneTitle,
          message: custDoneMsg,
          actionUrl: `/customer/review/${booking.id}`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.CLOSED,
            paymentStatus: BookingPaymentStatus.PAID,
            amountPaid: amountToCharge,
            serviceDone: true,
            title: custDoneTitle,
            message: custDoneMsg,
          },
          dedupeKey: `online_settled_cust:${payment.id}`,
        },
        tx
      ),
      booking.assignedWorker
        ? enqueueNotificationOutbox(
            {
              userId: booking.assignedWorker.userId,
              bookingId: booking.id,
              eventType: 'booking:payment_updated',
              room: `worker:${booking.assignedWorker.id}`,
              priority: NotificationPriority.HIGH,
              title: workerDoneTitle,
              message: workerDoneMsg,
              actionUrl: '/worker/jobs',
              payload: {
                bookingId: booking.id,
                bookingCode: booking.bookingCode,
                status: BookingStatus.CLOSED,
                paymentStatus: BookingPaymentStatus.PAID,
                amountPaid: amountToCharge,
                workerNet,
                serviceDone: true,
                title: workerDoneTitle,
                message: workerDoneMsg,
              },
              dedupeKey: `online_settled:${payment.id}`,
            },
            tx
          ).then((e) => outboxEntries.push(e))
        : Promise.resolve(null),
    ]);
    outboxEntries.push(custOutbox);

    return { payment, booking: updatedBooking, message: 'Payment done! Service is now completed.', outboxEntries };
  });

  invalidateCustomerWalletCache(params.customerId);
  invalidateAnalyticsCache();
  if (result.booking?.assignedWorkerId) {
    invalidateWorkerEarningsCache(result.booking.assignedWorkerId);
  }
  const outboxList = (result as { outboxEntries?: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] }).outboxEntries || [];
  if (outboxList.length > 0) {
    void deliverOutboxEntriesNow(outboxList).catch(() => scheduleOutboxFlush());
  } else {
    scheduleOutboxFlush();
  }
  return {
    payment: result.payment,
    booking: result.booking,
    message: result.message,
  };
}

export async function confirmCashDemoCollected(workerUserId: string, bookingId: string) {
  const commercialCfg = await getCommercialConfig();
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const worker = await tx.workerProfile.findUnique({ where: { userId: workerUserId } });
    if (!worker) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { service: true },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.assignedWorkerId !== worker.id) throw new AppError(403, 'Forbidden', 'FORBIDDEN');
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new AppError(409, 'Booking must be COMPLETED before collecting cash', 'INVALID_STATE');
    }

    const cashDueFromCustomer = Math.max(0, booking.totalAmount - booking.depositPaid);
    const commissionPct =
      ((booking.subscriptionSnapshot as Record<string, unknown>)?.commissionPctDemo as number) ??
      commercialCfg.defaultCommissionPct;
    const commissionBase = booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount;
    const commissionAmt = Math.round((commissionBase * commissionPct) / 100);
    const workerServiceNet = Math.max(0, commissionBase - commissionAmt);
    const tipPassThrough = Math.max(0, booking.tipAmount || 0);
    const workerNet = workerServiceNet + tipPassThrough;
    // Exact cash reconciliation:
    // Positive delta => worker holds cash exceeding their service net (net commission + platform fee - online deposit - platform-funded discount).
    // Negative delta => platform owes worker the shortfall digitally (e.g., big coupon or advance online deposit).
    const cashDueToPlatform = Math.max(0, cashDueFromCustomer - workerServiceNet);

    const updatedCashRows = await tx.demoPayment.updateMany({
      where: { bookingId: booking.id, method: DemoPaymentMethod.CASH_DEMO, status: DemoPaymentStatus.PENDING },
      data: { status: DemoPaymentStatus.SUCCEEDED },
    });

    if (updatedCashRows.count === 0 && cashDueFromCustomer > 0) {
      await tx.demoPayment.create({
        data: {
          bookingId: booking.id,
          customerId: booking.customerId,
          purpose: DemoPaymentPurpose.FINAL_SETTLEMENT,
          method: DemoPaymentMethod.CASH_DEMO,
          amount: cashDueFromCustomer,
          status: DemoPaymentStatus.SUCCEEDED,
          isDemo: true,
          referenceCode: genPaymentRef(),
          metadata: { note: 'DEMO CASH collected by worker' },
        },
      });
    }

    await tx.workerEarningLedger.upsert({
      where: { bookingId: booking.id },
      update: {
        grossAmount: booking.totalAmount,
        platformCommissionPct: commissionPct,
        platformCommissionAmount: commissionAmt,
        passThroughAmount: tipPassThrough,
        workerNetAmount: workerNet,
        paymentMethod: DemoPaymentMethod.CASH_DEMO,
        cashCollectedByWorker: cashDueFromCustomer,
        cashDueToPlatform,
        status: cashDueToPlatform > 0 ? 'CASH_DUE_RECORDED' : 'CREDITED',
      },
      create: {
        bookingId: booking.id,
        workerProfileId: worker.id,
        grossAmount: booking.totalAmount,
        platformCommissionPct: commissionPct,
        platformCommissionAmount: commissionAmt,
        passThroughAmount: tipPassThrough,
        workerNetAmount: workerNet,
        paymentMethod: DemoPaymentMethod.CASH_DEMO,
        cashCollectedByWorker: cashDueFromCustomer,
        cashDueToPlatform,
        status: cashDueToPlatform > 0 ? 'CASH_DUE_RECORDED' : 'CREDITED',
        isDemo: true,
      },
    });

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.CLOSED,
        subStatus: 'SETTLED',
        paymentStatus: BookingPaymentStatus.CASH_COLLECTED,
        depositPaid: booking.totalAmount,
        closedAt: now,
      },
    });

    await activateWarrantyAndCashback(tx, booking.id);

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: BookingStatus.COMPLETED,
        toStatus: BookingStatus.CLOSED,
        actorId: workerUserId,
        actorRole: 'WORKER',
        note: `Demo cash ₹${cashDueFromCustomer} recorded as collected; net platform due ₹${cashDueToPlatform}`,
      },
    });

    const custCashTitle = 'Payment Done · Service Completed!';
    const custCashMsg = `Cash payment ₹${cashDueFromCustomer} confirmed for ${booking.service.name} (${booking.bookingCode}). Service is now Done! You can submit an optional rating.`;
    const workerCashTitle = 'Payment Done · Service Completed!';
    const workerCashMsg = `Cash payment ₹${cashDueFromCustomer} confirmed for ${booking.service.name} (${booking.bookingCode}). Service is now Done! Net earning: ₹${workerNet}.`;

    const [custOutbox, workerOutbox] = await Promise.all([
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:payment_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: custCashTitle,
          message: custCashMsg,
          actionUrl: `/customer/review/${booking.id}`,
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.CLOSED,
            paymentStatus: BookingPaymentStatus.CASH_COLLECTED,
            amountPaid: cashDueFromCustomer,
            serviceDone: true,
            title: custCashTitle,
            message: custCashMsg,
          },
          dedupeKey: `cash_collected:${booking.id}`,
        },
        tx
      ),
      enqueueNotificationOutbox(
        {
          userId: workerUserId,
          bookingId: booking.id,
          eventType: 'booking:payment_updated',
          room: `worker:${worker.id}`,
          priority: NotificationPriority.HIGH,
          title: workerCashTitle,
          message: workerCashMsg,
          actionUrl: '/worker/jobs',
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.CLOSED,
            paymentStatus: BookingPaymentStatus.CASH_COLLECTED,
            amountPaid: cashDueFromCustomer,
            workerNet,
            serviceDone: true,
            title: workerCashTitle,
            message: workerCashMsg,
          },
          dedupeKey: `cash_collected_worker:${booking.id}`,
        },
        tx
      ),
    ]);

    return { updated, outboxEntries: [custOutbox, workerOutbox] };
  });

  invalidateCustomerWalletCache(result.updated.customerId);
  invalidateAnalyticsCache();
  if (result.updated.assignedWorkerId) {
    invalidateWorkerEarningsCache(result.updated.assignedWorkerId);
  }
  void deliverOutboxEntriesNow(result.outboxEntries).catch(() => scheduleOutboxFlush());
  return result.updated;
}
