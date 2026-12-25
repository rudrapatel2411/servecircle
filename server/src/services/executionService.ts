import crypto from 'node:crypto';
import {
  AccountStatus,
  BookingMode,
  BookingPaymentStatus,
  BookingStatus,
  DemoPaymentMethod,
  DemoPaymentPurpose,
  DemoPaymentStatus,
  NotificationPriority,
  Prisma,
  QuotationStatus,
  QuotationType,
  SkillApprovalStatus,
  UserRole,
  WalletTransactionType,
  WorkerLevel,
} from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig, getMatchingConfig } from './configService.js';
import { deliverOutboxEntriesNow, enqueueNotificationOutbox, scheduleOutboxFlush } from './outboxService.js';
import { uploadImageToCloudinary } from './cloudinaryService.js';
import { auditProofPhotosWithAi } from './aiProofAuditService.js';
import { invalidateWorkerAccessCache } from './permissionService.js';
import { emitToRoom } from './realtime.js';
import { broadcastWorkerLocationToActiveBookings } from './presenceService.js';
import { JUNIOR_TO_SENIOR_JOB_THRESHOLD } from './subscriptionService.js';
import {
  chargeCompulsoryVisitingFee,
  getOrCreateCustomerWallet,
  invalidateCustomerWalletCache,
  VISITING_FEE_CANCEL_SUBSTATUSES,
} from './walletService.js';
import { activateWarrantyAndCashback } from './warrantyService.js';
import { invalidateWorkerEarningsCache } from './workerPayoutService.js';
import {
  computeQuoteFirstAdvanceAmount,
  isQuoteFirstBookingRecord,
} from './quoteFirstConfig.js';
import { invalidateAnalyticsCache } from './analyticsService.js';

function getOtpKey(): Buffer {
  return crypto.createHash('sha256').update(env.jwtSecret).digest();
}

function hashOtp(bookingId: string, otp: string): string {
  return crypto.createHmac('sha256', getOtpKey()).update(`${bookingId}:${otp}`).digest('hex');
}

function encryptOtp(otp: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getOtpKey(), iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOtpForCustomer(encrypted: string): string {
  const [ivHex, tagHex, dataHex] = encrypted.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getOtpKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return plain.toString('utf8');
}

async function assertAssignedWorkerOwnsBooking(
  workerUserId: string,
  bookingId: string,
  includeOtpRecord = false
) {
  const [profile, booking] = await Promise.all([
    prisma.workerProfile.findUnique({
      where: { userId: workerUserId },
      include: { user: { select: { id: true, fullName: true } } },
    }),
    prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        category: true,
        ...(includeOtpRecord ? { otpRecord: true } : {}),
      },
    }),
  ]);
  if (!profile) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  if (booking.assignedWorkerId !== profile.id) {
    throw new AppError(403, 'This booking is not assigned to you', 'FORBIDDEN');
  }
  return { profile, booking };
}

export async function transitionWorkerArrivalStage(params: {
  workerUserId: string;
  bookingId: string;
  stage: 'EN_ROUTE' | 'ARRIVED';
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
}) {
  const { profile, booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  const [commercialCfg, matchingCfg] = await Promise.all([getCommercialConfig(), getMatchingConfig()]);
  const now = new Date();

  const hasValidIncomingCoords =
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude) &&
    (typeof params.accuracyMeters !== 'number' || params.accuracyMeters <= (matchingCfg.maxLocationAccuracyM || 5000));

  let activeLat = profile.latitude;
  let activeLng = profile.longitude;
  let activeAccuracy = profile.locationAccuracyM;
  let activePermission = profile.locationPermissionState;

  const shouldWriteNewCoords = Boolean(hasValidIncomingCoords && profile.locationPermissionState !== 'denied');
  const shouldTouchPresence =
    !shouldWriteNewCoords &&
    profile.latitude != null &&
    profile.longitude != null &&
    profile.locationPermissionState !== 'denied' &&
    profile.locationPermissionState !== 'unavailable';

  if (shouldWriteNewCoords) {
    activeLat = params.latitude!;
    activeLng = params.longitude!;
    activeAccuracy = params.accuracyMeters ?? null;
    activePermission = 'granted';
  }

  const buildProfileUpdateOp = (tx: Prisma.TransactionClient) => {
    if (shouldWriteNewCoords) {
      return tx.workerProfile.update({
        where: { id: profile.id },
        data: {
          latitude: params.latitude,
          longitude: params.longitude,
          locationAccuracyM: params.accuracyMeters ?? null,
          locationUpdatedAt: now,
          locationPermissionState: 'granted',
          lastHeartbeatAt: now,
        },
      });
    }
    if (shouldTouchPresence) {
      return tx.workerProfile.update({
        where: { id: profile.id },
        data: { locationUpdatedAt: now, lastHeartbeatAt: now },
      });
    }
    return Promise.resolve(null);
  };

  const broadcastStageLocation = () => {
    if (
      activeLat != null &&
      activeLng != null &&
      activePermission !== 'denied' &&
      activePermission !== 'unavailable'
    ) {
      void broadcastWorkerLocationToActiveBookings(profile.id, {
        status: 'LIVE',
        latitude: activeLat,
        longitude: activeLng,
        accuracyMeters: activeAccuracy ?? null,
      }).catch(() => {});
    }
  };

  if (params.stage === 'EN_ROUTE') {
    if (isQuoteFirstBookingRecord(booking)) {
      const hasAdv =
        booking.depositPaid > 0 &&
        (booking.paymentStatus === BookingPaymentStatus.DEPOSIT_PAID ||
          booking.paymentStatus === BookingPaymentStatus.PAID);
      if (!hasAdv) {
        throw new AppError(
          409,
          'Cannot start trip/service before customer approves quotation and pays advance deposit.',
          'ADVANCE_PAYMENT_REQUIRED'
        );
      }
    }
    if (
      !([BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, BookingStatus.ASSIGNED] as BookingStatus[]).includes(
        booking.status
      )
    ) {
      throw new AppError(409, `Cannot mark En Route from status ${booking.status}`, 'INVALID_STATE');
    }
    const { booking: updated, outboxEntry } = await prisma.$transaction(async (tx) => {
      const [, b, , outboxEntry] = await Promise.all([
        buildProfileUpdateOp(tx),
        tx.booking.update({
          where: { id: booking.id },
          data: { status: BookingStatus.EN_ROUTE, enRouteAt: now },
        }),
        tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: BookingStatus.EN_ROUTE,
            actorId: params.workerUserId,
            actorRole: 'WORKER',
            note: `${profile.user.fullName} is on the way`,
          },
        }),
        enqueueNotificationOutbox(
          {
            userId: booking.customerId,
            bookingId: booking.id,
            eventType: 'booking:status_updated',
            room: `user:${booking.customerId}`,
            priority: NotificationPriority.NORMAL,
            title: 'Worker En Route',
            message: `${profile.user.fullName} is on the way for ${booking.service.name} (${booking.bookingCode}).`,
            payload: { bookingId: booking.id, status: BookingStatus.EN_ROUTE, enRouteAt: now.toISOString() },
            dedupeKey: `enroute:${booking.id}`,
          },
          tx
        ),
      ]);
      return { booking: b, outboxEntry };
    });
    void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
    broadcastStageLocation();
    return updated;
  }

  // ARRIVED -> Generate server-side OTP & notify customer (IMPORTANT priority)
  if (
    !(
      [BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, BookingStatus.ASSIGNED, BookingStatus.EN_ROUTE] as BookingStatus[]
    ).includes(booking.status)
  ) {
    throw new AppError(409, `Cannot mark Arrived from status ${booking.status}`, 'INVALID_STATE');
  }

  const otpPlain = String(crypto.randomInt(1000, 10000));
  const otpHash = hashOtp(booking.id, otpPlain);
  const otpEncrypted = encryptOtp(otpPlain);
  const expiresAt = new Date(now.getTime() + commercialCfg.otpExpiryMin * 60 * 1000);

  const { booking: updated, outboxEntry } = await prisma.$transaction(async (tx) => {
    const [, , b, , outboxEntry] = await Promise.all([
      buildProfileUpdateOp(tx),
      tx.bookingOtpRecord.upsert({
        where: { bookingId: booking.id },
        update: {
          otpHash,
          otpEncrypted,
          attempts: 0,
          maxAttempts: commercialCfg.otpMaxAttempts,
          lockedUntil: null,
          expiresAt,
          verifiedAt: null,
        },
        create: {
          bookingId: booking.id,
          otpHash,
          otpEncrypted,
          maxAttempts: commercialCfg.otpMaxAttempts,
          expiresAt,
        },
      }),
      tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.ARRIVED,
          arrivedAt: now,
          workerContactUnlocked: true,
          customerContactUnlocked: true,
        },
      }),
      tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: BookingStatus.ARRIVED,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: 'Worker arrived; Service OTP generated for customer verification',
        },
      }),
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:otp_ready',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: 'Worker Arrived — Share Service OTP',
          message: `${profile.user.fullName} has arrived for ${booking.service.name}. Open your booking to share the Service OTP (${otpPlain}) to begin work.`,
          actionUrl: '/customer/bookings',
          payload: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            status: BookingStatus.ARRIVED,
            arrivedAt: now.toISOString(),
            workerContactUnlocked: true,
            otpAvailable: true,
            otp: otpPlain,
            otpExpiresAt: expiresAt.toISOString(),
          },
          dedupeKey: `arrived_otp:${booking.id}`,
        },
        tx
      ),
    ]);

    return { booking: b, outboxEntry };
  });

  void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
  broadcastStageLocation();
  return updated;
}

export async function verifyBookingOtp(params: {
  workerUserId: string;
  bookingId: string;
  otp: string;
  autoStart?: boolean;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId, true);
  if (booking.status !== BookingStatus.ARRIVED) {
    throw new AppError(409, 'Worker must be ARRIVED before verifying Service OTP', 'INVALID_STATE');
  }

  const now = new Date();
  const record = (booking as typeof booking & { otpRecord?: Awaited<ReturnType<typeof prisma.bookingOtpRecord.findUnique>> }).otpRecord ?? null;
  if (!record) {
    throw new AppError(404, 'OTP record not found for this booking', 'OTP_NOT_FOUND');
  }
  if (record.verifiedAt) {
    throw new AppError(409, 'OTP has already been verified', 'OTP_ALREADY_VERIFIED');
  }
  if (record.lockedUntil && record.lockedUntil > now) {
    throw new AppError(429, 'Too many failed OTP attempts. Please try again later or ask customer to regenerate OTP.', 'OTP_LOCKED');
  }
  if (record.expiresAt <= now) {
    throw new AppError(400, 'Service OTP has expired. Customer can regenerate a fresh OTP.', 'OTP_EXPIRED');
  }

  const candidateHash = hashOtp(booking.id, params.otp.trim());
  const matches = crypto.timingSafeEqual(
    Buffer.from(candidateHash, 'hex'),
    Buffer.from(record.otpHash, 'hex')
  );

  if (!matches) {
    const commercialCfg = await getCommercialConfig();
    const lockMin = commercialCfg.otpLockMinutes ?? 10;
    const nextAttempts = record.attempts + 1;
    const lockedUntil = nextAttempts >= record.maxAttempts ? new Date(now.getTime() + lockMin * 60 * 1000) : null;
    await prisma.bookingOtpRecord.update({
      where: { id: record.id },
      data: {
        attempts: nextAttempts,
        ...(lockedUntil ? { lockedUntil } : {}),
      },
    });
    throw new AppError(
      400,
      lockedUntil
        ? `Maximum OTP attempts exceeded. Locked for ${lockMin} minutes.`
        : `Invalid Service OTP (${record.maxAttempts - nextAttempts} attempts remaining).`,
      lockedUntil ? 'OTP_LOCKED' : 'INVALID_OTP'
    );
  }

  const { booking: updated, outboxEntry } = await prisma.$transaction(async (tx) => {
    const targetStatus = params.autoStart ? BookingStatus.IN_PROGRESS : BookingStatus.OTP_VERIFIED;
    const [, b, , outboxEntry] = await Promise.all([
      tx.bookingOtpRecord.update({
        where: { id: record.id },
        data: { verifiedAt: now },
      }),
      tx.booking.update({
        where: { id: booking.id },
        data: {
          status: targetStatus,
          otpVerifiedAt: now,
          ...(params.autoStart ? { startedAt: now } : {}),
        },
      }),
      tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: BookingStatus.ARRIVED,
          toStatus: targetStatus,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: params.autoStart ? 'Service OTP verified & work started' : 'Service OTP verified on backend',
        },
      }),
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:status_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: params.autoStart ? 'Doorstep Entry Authorized!' : 'Service OTP Verified',
          message: params.autoStart
            ? `Doorstep entry authorized for ${booking.service.name} (${booking.bookingCode}). Service work has started.`
            : `OTP verified for ${booking.service.name} (${booking.bookingCode}). Service can now begin.`,
          payload: {
            bookingId: booking.id,
            status: targetStatus,
            otpVerifiedAt: now.toISOString(),
            ...(params.autoStart ? { startedAt: now.toISOString() } : {}),
          },
          dedupeKey: `otp_verified:${booking.id}`,
        },
        tx
      ),
    ]);

    return { booking: b, outboxEntry };
  });

  void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
  return updated;
}

export async function regenerateBookingOtp(customerId: string, bookingId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  if (booking.customerId !== customerId) throw new AppError(403, 'Forbidden', 'FORBIDDEN');
  if (booking.status !== BookingStatus.ARRIVED) {
    throw new AppError(409, 'OTP can only be regenerated while worker is ARRIVED', 'INVALID_STATE');
  }

  const cfg = await getCommercialConfig();
  const existingOtp = await prisma.bookingOtpRecord.findUnique({ where: { bookingId } });
  const cooldownSec = cfg.otpResendCooldownSec ?? 60;
  if (existingOtp && !existingOtp.verifiedAt) {
    const elapsedSec = Math.floor((Date.now() - existingOtp.updatedAt.getTime()) / 1000);
    if (elapsedSec < cooldownSec) {
      throw new AppError(
        429,
        `Please wait ${cooldownSec - elapsedSec}s before regenerating OTP.`,
        'OTP_RESEND_COOLDOWN'
      );
    }
  }
  const otpPlain = String(crypto.randomInt(1000, 10000));
  const expiresAt = new Date(Date.now() + cfg.otpExpiryMin * 60 * 1000);

  await prisma.bookingOtpRecord.upsert({
    where: { bookingId },
    update: {
      otpHash: hashOtp(bookingId, otpPlain),
      otpEncrypted: encryptOtp(otpPlain),
      attempts: 0,
      lockedUntil: null,
      expiresAt,
      verifiedAt: null,
    },
    create: {
      bookingId,
      otpHash: hashOtp(bookingId, otpPlain),
      otpEncrypted: encryptOtp(otpPlain),
      maxAttempts: cfg.otpMaxAttempts,
      expiresAt,
    },
  });

  return { otp: otpPlain, expiresAt: expiresAt.toISOString() };
}

export async function startBookingExecution(params: {
  workerUserId: string;
  bookingId: string;
  workflowState?: Record<string, unknown>;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (booking.status === BookingStatus.IN_PROGRESS) {
    if (params.workflowState) {
      return updateBookingWorkflowState({
        workerUserId: params.workerUserId,
        bookingId: params.bookingId,
        workflowState: params.workflowState,
      });
    }
    return booking;
  }
  if (booking.status !== BookingStatus.OTP_VERIFIED) {
    throw new AppError(
      403,
      'Service cannot start until customer Service OTP is verified',
      'OTP_VERIFICATION_REQUIRED'
    );
  }

  const now = new Date();
  const { booking: updated, outboxEntry } = await prisma.$transaction(async (tx) => {
    const mergedState = {
      ...((booking.workflowState as Record<string, unknown>) || {}),
      ...(params.workflowState || {}),
    };

    const [b, , outboxEntry] = await Promise.all([
      tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.IN_PROGRESS,
          startedAt: now,
          workflowState: mergedState as Prisma.InputJsonValue,
        },
      }),
      tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: BookingStatus.OTP_VERIFIED,
          toStatus: BookingStatus.IN_PROGRESS,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: 'Service work started',
        },
      }),
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:status_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.NORMAL,
          title: 'Service Started',
          message: `Work has started on ${booking.service.name} (${booking.bookingCode}).`,
          payload: {
            bookingId: booking.id,
            status: BookingStatus.IN_PROGRESS,
            startedAt: now.toISOString(),
          },
          dedupeKey: `started:${booking.id}`,
        },
        tx
      ),
    ]);

    return { booking: b, outboxEntry };
  });

  void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
  return updated;
}

export async function uploadBookingProof(params: {
  workerUserId: string;
  bookingId: string;
  stage: 'BEFORE_SERVICE' | 'AFTER_SERVICE' | 'INSPECTION' | 'EXTRA_WORK';
  imageUrl: string;
  caption?: string;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (
    !([BookingStatus.OTP_VERIFIED, BookingStatus.IN_PROGRESS, BookingStatus.COMPLETED] as BookingStatus[]).includes(
      booking.status
    )
  ) {
    throw new AppError(409, 'Photos can only be uploaded after OTP verification during service execution', 'INVALID_STATE');
  }

  if (params.stage === 'AFTER_SERVICE' && booking.status === BookingStatus.OTP_VERIFIED) {
    throw new AppError(
      400,
      'Start the doorstep service first before uploading the After-Service photo.',
      'START_SERVICE_FIRST'
    );
  }

  const wfCfg = (booking.service.workflowConfig as { requiresBeforePhoto?: boolean } | null) || {};
  if (params.stage === 'AFTER_SERVICE' && wfCfg.requiresBeforePhoto) {
    const hasBefore = await prisma.bookingProof.findFirst({
      where: { bookingId: booking.id, stage: 'BEFORE_SERVICE' },
      select: { id: true },
    });
    if (!hasBefore) {
      throw new AppError(
        400,
        'Upload the Before-Service photo before uploading the After-Service photo.',
        'BEFORE_PHOTO_REQUIRED'
      );
    }
  }

  const rawImg = params.imageUrl.trim();
  const normalizedImg = rawImg.startsWith('data:image/')
    ? rawImg.replace(/[\r\n\s]+/g, '')
    : rawImg;

  const isAllowedImage =
    /^https?:\/\/\S+$/i.test(normalizedImg) ||
    normalizedImg.startsWith('/') ||
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(normalizedImg);

  if (!isAllowedImage) {
    throw new AppError(400, 'Upload a valid JPG, PNG, WebP photo or image URL.', 'INVALID_PROOF_IMAGE');
  }

  const uploaded = await uploadImageToCloudinary(
    normalizedImg,
    `booking-proofs/${params.stage.toLowerCase()}`,
    `booking_${booking.id}_${params.stage.toLowerCase()}_${Date.now()}`
  );

  const proof = await prisma.bookingProof.create({
    data: {
      bookingId: booking.id,
      uploadedById: params.workerUserId,
      stage: params.stage,
      imageUrl: uploaded.url,
      caption: params.caption,
    },
  });

  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    proofStage: params.stage,
    proofId: proof.id,
  });
  emitToRoom(`user:${booking.customerId}`, 'booking:status_updated', {
    bookingId: booking.id,
    proofStage: params.stage,
    proofId: proof.id,
  });

  if (params.stage === 'AFTER_SERVICE') {
    const bookingId = booking.id;
    const customerId = booking.customerId;
    const assignedWorkerId = booking.assignedWorkerId;
    const serviceName = booking.service?.name || 'Service';
    const problemDescription = booking.problemDescription;
    setImmediate(async () => {
      try {
        const beforeProof = await prisma.bookingProof.findFirst({
          where: { bookingId, stage: 'BEFORE_SERVICE' },
          orderBy: { createdAt: 'desc' },
          select: { imageUrl: true },
        });
        const audit = await auditProofPhotosWithAi({
          serviceName,
          problemDescription,
          beforeImageUrl: beforeProof?.imageUrl || null,
          afterImageUrl: uploaded.url,
          caption: params.caption || null,
        });
        const latest = await prisma.booking.findUnique({
          where: { id: bookingId },
          select: { workflowState: true },
        });
        const existingWf =
          latest?.workflowState && typeof latest.workflowState === 'object' && !Array.isArray(latest.workflowState)
            ? (latest.workflowState as Record<string, unknown>)
            : {};
        const mergedWf = {
          ...existingWf,
          aiProofAudit: audit,
        };
        await prisma.booking.update({
          where: { id: bookingId },
          data: { workflowState: mergedWf as unknown as Prisma.InputJsonValue },
        });
        emitToRoom(`booking:${bookingId}`, 'booking:status_updated', {
          bookingId,
          aiProofAudit: audit,
          workflowState: mergedWf,
        });
        emitToRoom(`user:${customerId}`, 'booking:status_updated', {
          bookingId,
          aiProofAudit: audit,
          workflowState: mergedWf,
        });
        if (assignedWorkerId) {
          emitToRoom(`worker:${assignedWorkerId}`, 'booking:status_updated', {
            bookingId,
            aiProofAudit: audit,
            workflowState: mergedWf,
          });
        }
      } catch (err) {
        console.warn('[AiProofAudit] Async proof audit failed:', err instanceof Error ? err.message : err);
      }
    });
  }

  return proof;
}

export async function deleteBookingProof(params: {
  workerUserId: string;
  bookingId: string;
  proofId: string;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (!([BookingStatus.OTP_VERIFIED, BookingStatus.IN_PROGRESS] as BookingStatus[]).includes(booking.status)) {
    throw new AppError(409, 'Photos can only be changed while service is in progress.', 'INVALID_STATE');
  }

  const proof = await prisma.bookingProof.findUnique({ where: { id: params.proofId } });
  if (!proof || proof.bookingId !== booking.id) {
    throw new AppError(404, 'Proof photo not found on this booking.', 'NOT_FOUND');
  }

  await prisma.bookingProof.delete({ where: { id: proof.id } });

  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    proofRemovedId: proof.id,
  });
  emitToRoom(`user:${booking.customerId}`, 'booking:status_updated', {
    bookingId: booking.id,
    proofRemovedId: proof.id,
  });

  return { ok: true, deletedId: proof.id };
}

export async function updateBookingWorkflowState(params: {
  workerUserId: string;
  bookingId: string;
  workflowState: Record<string, unknown>;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  const merged = {
    ...((booking.workflowState as Record<string, unknown>) || {}),
    ...params.workflowState,
  };
  return prisma.booking.update({
    where: { id: booking.id },
    data: { workflowState: merged as Prisma.InputJsonValue },
  });
}

export async function submitExtraWorkQuotation(params: {
  workerUserId: string;
  bookingId: string;
  reason: string;
  notes?: string;
  quoteType?: 'INITIAL' | 'REVISION' | 'EXTRA_WORK';
  suggestedAdvancePct?: number;
  items: Array<{ label: string; category: 'PART' | 'LABOUR' | 'OTHER'; amount: number }>;
  evidenceUrls?: string[];
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  const isQF = isQuoteFirstBookingRecord(booking);

  if (params.items.length === 0) {
    throw new AppError(400, 'At least one itemized charge is required', 'INVALID_ITEMS');
  }

  const itemizedTotal = params.items.reduce((sum, item) => sum + Math.round(item.amount), 0);
  if (itemizedTotal <= 0) {
    throw new AppError(400, 'Quotation amount must be greater than zero', 'INVALID_AMOUNT');
  }

  if (isQF) {
    // Quote-First (Food, Travel, Events): editable anytime BEFORE service ends (COMPLETED/CLOSED/CANCELLED)!
    if (
      ([BookingStatus.COMPLETED, BookingStatus.CLOSED, BookingStatus.CANCELLED] as BookingStatus[]).includes(
        booking.status
      )
    ) {
      throw new AppError(
        409,
        `Quotation cannot be edited once service is ${booking.status}.`,
        'INVALID_STATE'
      );
    }

    const hasAdvancePaid =
      booking.depositPaid > 0 || booking.paymentStatus === BookingPaymentStatus.DEPOSIT_PAID || booking.paymentStatus === BookingPaymentStatus.PAID;
    const resolvedQuoteType: QuotationType =
      !hasAdvancePaid &&
      (booking.status === BookingStatus.PENDING_WORKER_ACCEPTANCE ||
        booking.status === BookingStatus.AWAITING_PAYMENT)
        ? QuotationType.INITIAL
        : QuotationType.REVISION;

    const { quote: created, outboxEntry } = await prisma.$transaction(async (tx) => {
      const [, prevCount] = await Promise.all([
        tx.bookingQuotation.updateMany({
          where: { bookingId: booking.id, status: QuotationStatus.PENDING },
          data: { status: QuotationStatus.SUPERSEDED },
        }),
        tx.bookingQuotation.count({ where: { bookingId: booking.id } }),
      ]);
      const previousTotal = booking.totalAmount;
      // For Quote-First, line items represent the FULL itemized scope total!
      const revisedTotal = itemizedTotal;
      const extraAmount = revisedTotal - previousTotal;
      const adv =
        resolvedQuoteType === QuotationType.INITIAL
          ? computeQuoteFirstAdvanceAmount(revisedTotal, params.suggestedAdvancePct ?? 30)
          : { pct: 0, amount: 0 };

      const created = await tx.bookingQuotation.create({
        data: {
          bookingId: booking.id,
          version: prevCount + 1,
          quoteType: resolvedQuoteType,
          reason: params.reason,
          notes: params.notes?.trim() || null,
          items: params.items as unknown as Prisma.InputJsonValue,
          originalAmount: booking.baseAmount + booking.requirementsDelta,
          previousTotal,
          extraAmount,
          revisedTotal,
          suggestedAdvancePct: adv.pct,
          suggestedAdvanceAmount: adv.amount,
          evidenceUrls: (params.evidenceUrls ?? []) as Prisma.InputJsonValue,
          status: QuotationStatus.PENDING,
          createdById: params.workerUserId,
        },
      });

      const title =
        resolvedQuoteType === QuotationType.INITIAL
          ? `Quotation v${created.version} Received: ₹${revisedTotal}`
          : `Updated Quotation v${created.version}: ₹${revisedTotal}`;
      const message =
        resolvedQuoteType === QuotationType.INITIAL
          ? `Your specialist sent an itemized quote for ${booking.service.name} (${booking.bookingCode}). Total: ₹${revisedTotal} (Advance ${adv.pct}% = ₹${adv.amount}). Review & approve to pay advance and start.`
          : `Updated quotation for ${booking.service.name} (${booking.bookingCode}): ₹${previousTotal} → ₹${revisedTotal} (${extraAmount >= 0 ? '+' : ''}₹${extraAmount}). Reason: ${params.reason}.`;

      const [, outboxEntry] = await Promise.all([
        resolvedQuoteType === QuotationType.INITIAL
          ? tx.booking.update({
              where: { id: booking.id },
              data: {
                subStatus: 'quote_sent_awaiting_approval',
                workerContactUnlocked: true,
                customerContactUnlocked: true,
              },
            })
          : Promise.resolve(null),
        enqueueNotificationOutbox(
          {
            userId: booking.customerId,
            bookingId: booking.id,
            eventType: 'booking:quote_received',
            room: `user:${booking.customerId}`,
            priority: NotificationPriority.HIGH,
            title,
            message,
            actionUrl: `/customer/live-tracking/${booking.id}`,
            payload: {
              bookingId: booking.id,
              quotationId: created.id,
              quoteType: resolvedQuoteType,
              version: created.version,
              previousTotal,
              extraAmount,
              revisedTotal,
              suggestedAdvancePct: adv.pct,
              suggestedAdvanceAmount: adv.amount,
              reason: params.reason,
            },
            dedupeKey: `quote_received:${created.id}`,
          },
          tx
        ),
      ]);

      return { quote: created, outboxEntry };
    });

    void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
    return created;
  }

  // Standard (non-quote-first) extra-work quotation flow (unchanged!)
  if (!([BookingStatus.OTP_VERIFIED, BookingStatus.IN_PROGRESS] as BookingStatus[]).includes(booking.status)) {
    throw new AppError(409, 'Extra-work quotations can only be submitted during active execution after OTP verification', 'INVALID_STATE');
  }

  const extraAmount = itemizedTotal;
  const { quote: created, outboxEntry } = await prisma.$transaction(async (tx) => {
    const [, prevCount] = await Promise.all([
      tx.bookingQuotation.updateMany({
        where: { bookingId: booking.id, status: QuotationStatus.PENDING },
        data: { status: QuotationStatus.SUPERSEDED },
      }),
      tx.bookingQuotation.count({ where: { bookingId: booking.id } }),
    ]);
    const originalAmount = booking.totalAmount - booking.extraWorkAmount;
    const revisedTotal = booking.totalAmount + extraAmount;

    const created = await tx.bookingQuotation.create({
      data: {
        bookingId: booking.id,
        version: prevCount + 1,
        quoteType: QuotationType.EXTRA_WORK,
        reason: params.reason,
        notes: params.notes?.trim() || null,
        items: params.items as unknown as Prisma.InputJsonValue,
        originalAmount,
        previousTotal: booking.totalAmount,
        extraAmount,
        revisedTotal,
        evidenceUrls: (params.evidenceUrls ?? []) as Prisma.InputJsonValue,
        status: QuotationStatus.PENDING,
        createdById: params.workerUserId,
      },
    });

    const outboxEntry = await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:quote_received',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.HIGH,
        title: 'Extra Work Approval Requested',
        message: `Additional ₹${extraAmount} requested for ${booking.service.name} (${params.reason}). Revised total: ₹${revisedTotal}. Approve or reject in your booking.`,
        actionUrl: `/customer/live-tracking/${booking.id}`,
        payload: {
          bookingId: booking.id,
          quotationId: created.id,
          quoteType: QuotationType.EXTRA_WORK,
          version: created.version,
          extraAmount,
          revisedTotal,
          reason: params.reason,
        },
        dedupeKey: `quote_received:${created.id}`,
      },
      tx
    );

    return { quote: created, outboxEntry };
  });

  void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
  return created;
}

export const PLATFORM_VISITING_FEE = 199;

export async function decideExtraWorkQuotation(params: {
  customerId: string;
  bookingId: string;
  quotationId: string;
  decision: 'APPROVED' | 'REJECTED';
  note?: string;
}) {
  const now = new Date();
  const decided = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${params.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: { assignedWorker: true, service: true, category: true },
    });
    if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.customerId !== params.customerId) throw new AppError(403, 'Forbidden', 'FORBIDDEN');

    const quote = await tx.bookingQuotation.findFirst({
      where: { id: params.quotationId, bookingId: booking.id },
    });
    if (!quote) throw new AppError(404, 'Quotation not found', 'NOT_FOUND');
    if (quote.status !== QuotationStatus.PENDING) {
      throw new AppError(409, `Quotation is already ${quote.status} and cannot be altered`, 'QUOTATION_IMMUTABLE');
    }

    const updatedQuote = await tx.bookingQuotation.update({
      where: { id: quote.id },
      data: {
        status: params.decision as QuotationStatus,
        decidedById: params.customerId,
        decisionNote: params.note,
        decidedAt: now,
      },
    });

    const isQF = isQuoteFirstBookingRecord(booking);

    // QUOTE-FIRST BRANCH (Food & Kitchen, Travel & Commute, Events Hub)
    if (isQF && (quote.quoteType === QuotationType.INITIAL || quote.quoteType === QuotationType.REVISION)) {
      if (params.decision === 'APPROVED') {
        if (quote.quoteType === QuotationType.INITIAL) {
          const advAmount =
            quote.suggestedAdvanceAmount > 0
              ? quote.suggestedAdvanceAmount
              : computeQuoteFirstAdvanceAmount(quote.revisedTotal, quote.suggestedAdvancePct || 30).amount;
          const nextBase = Math.max(0, quote.revisedTotal - booking.platformFee + booking.discountAmount);
          await tx.booking.update({
            where: { id: booking.id },
            data: {
              status: BookingStatus.AWAITING_PAYMENT,
              subStatus: 'quote_accepted_awaiting_advance',
              advanceApprovedAt: now,
              baseAmount: nextBase,
              requirementsDelta: 0,
              extraWorkAmount: 0,
              totalAmount: quote.revisedTotal,
              depositRequired: advAmount,
              workerContactUnlocked: true,
              customerContactUnlocked: true,
            },
          });

          await tx.bookingStatusHistory.create({
            data: {
              bookingId: booking.id,
              fromStatus: booking.status,
              toStatus: BookingStatus.AWAITING_PAYMENT,
              actorId: params.customerId,
              actorRole: 'CUSTOMER',
              note: `Quotation v${quote.version} approved (₹${quote.revisedTotal}); awaiting advance deposit ₹${advAmount}`,
            },
          });

          if (booking.assignedWorker) {
            await enqueueNotificationOutbox(
              {
                userId: booking.assignedWorker.userId,
                bookingId: booking.id,
                eventType: 'booking:quote_decided',
                room: `worker:${booking.assignedWorker.id}`,
                priority: NotificationPriority.HIGH,
                title: `Quotation v${quote.version} Approved! Awaiting Advance`,
                message: `Customer approved ₹${quote.revisedTotal} for ${booking.bookingCode}. Waiting for advance payment (₹${advAmount}) before you can start.`,
                payload: { bookingId: booking.id, quotationId: quote.id, decision: 'APPROVED', quoteType: 'INITIAL', depositRequired: advAmount },
                dedupeKey: `quote_decided:${quote.id}`,
              },
              tx
            );
          }
          return {
            quotation: updatedQuote,
            bookingCancelled: false,
            awaitingAdvance: true,
            depositRequired: advAmount,
            visitingFeeAmount: 0,
            walletPaid: 0,
            pendingDue: 0,
          };
        }

        // REVISION APPROVED -> update totalAmount cleanly while preserving depositPaid!
        const nextTotal = Math.max(booking.depositPaid, quote.revisedTotal);
        const deltaFromBase = nextTotal - (booking.baseAmount + booking.requirementsDelta + booking.platformFee - booking.discountAmount);
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            extraWorkAmount: Math.max(0, deltaFromBase),
            totalAmount: nextTotal,
          },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: booking.status,
            actorId: params.customerId,
            actorRole: 'CUSTOMER',
            note: `Revised quotation v${quote.version} approved: ₹${booking.totalAmount} → ₹${nextTotal}`,
          },
        });
        if (booking.assignedWorker) {
          await enqueueNotificationOutbox(
            {
              userId: booking.assignedWorker.userId,
              bookingId: booking.id,
              eventType: 'booking:quote_decided',
              room: `worker:${booking.assignedWorker.id}`,
              priority: NotificationPriority.HIGH,
              title: `Revised Quote v${quote.version} Approved`,
              message: `Customer approved revised total ₹${nextTotal} for ${booking.bookingCode}.`,
              payload: { bookingId: booking.id, quotationId: quote.id, decision: 'APPROVED', quoteType: 'REVISION', revisedTotal: nextTotal },
              dedupeKey: `quote_decided:${quote.id}`,
            },
            tx
          );
        }
        return {
          quotation: updatedQuote,
          bookingCancelled: false,
          visitingFeeAmount: 0,
          walletPaid: 0,
          pendingDue: 0,
        };
      }

      // REJECTED on Quote-First:
      // - If INITIAL (before advance paid): keep booking open for re-quote OR free cancel (no ₹199 fee!)
      // - If REVISION (addendum): reject only the revision — keep original agreed scope & advance active!
      if (quote.quoteType === QuotationType.INITIAL) {
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.PENDING_WORKER_ACCEPTANCE,
            subStatus: 'quote_revision_requested',
          },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: booking.status,
            toStatus: BookingStatus.PENDING_WORKER_ACCEPTANCE,
            actorId: params.customerId,
            actorRole: 'CUSTOMER',
            note: `Customer requested changes on initial quote v${quote.version}: ${params.note || 'No note'}`,
          },
        });
        if (booking.assignedWorker) {
          await enqueueNotificationOutbox(
            {
              userId: booking.assignedWorker.userId,
              bookingId: booking.id,
              eventType: 'booking:quote_decided',
              room: `worker:${booking.assignedWorker.id}`,
              priority: NotificationPriority.HIGH,
              title: `Quote Change Requested (${booking.bookingCode})`,
              message: `Customer declined quote v${quote.version}${params.note ? `: "${params.note}"` : ''}. Please call or send a revised quotation (₹0 penalty).`,
              payload: { bookingId: booking.id, quotationId: quote.id, decision: 'REJECTED', quoteType: 'INITIAL' },
              dedupeKey: `quote_decided:${quote.id}`,
            },
            tx
          );
        }
        return {
          quotation: updatedQuote,
          bookingCancelled: false,
          revisionRequested: true,
          visitingFeeAmount: 0,
          walletPaid: 0,
          pendingDue: 0,
        };
      }

      // REVISION declined -> keep previously agreed total & active booking intact!
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: booking.status,
          actorId: params.customerId,
          actorRole: 'CUSTOMER',
          note: `Revised quotation v${quote.version} declined — keeping agreed ₹${booking.totalAmount} scope intact`,
        },
      });
      if (booking.assignedWorker) {
        await enqueueNotificationOutbox(
          {
            userId: booking.assignedWorker.userId,
            bookingId: booking.id,
            eventType: 'booking:quote_decided',
            room: `worker:${booking.assignedWorker.id}`,
            priority: NotificationPriority.HIGH,
            title: `Revision v${quote.version} Declined`,
            message: `Customer declined revised quote for ${booking.bookingCode}${params.note ? `: "${params.note}"` : ''}. Original agreed total ₹${booking.totalAmount} stays active.`,
            payload: { bookingId: booking.id, quotationId: quote.id, decision: 'REJECTED', quoteType: 'REVISION' },
            dedupeKey: `quote_decided:${quote.id}`,
          },
          tx
        );
      }
      return {
        quotation: updatedQuote,
        bookingCancelled: false,
        visitingFeeAmount: 0,
        walletPaid: 0,
        pendingDue: 0,
      };
    }

    if (params.decision === 'APPROVED') {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          extraWorkAmount: booking.extraWorkAmount + quote.extraAmount,
          totalAmount: booking.totalAmount + quote.extraAmount,
        },
      });

      if (booking.assignedWorker) {
        await enqueueNotificationOutbox(
          {
            userId: booking.assignedWorker.userId,
            bookingId: booking.id,
            eventType: 'booking:quote_decided',
            room: `worker:${booking.assignedWorker.id}`,
            priority: NotificationPriority.HIGH,
            title: 'Extra Work Quote APPROVED',
            message: `Customer approved extra ₹${quote.extraAmount} (v${quote.version}). You may proceed with the approved extra work.`,
            payload: {
              bookingId: booking.id,
              quotationId: quote.id,
              decision: params.decision,
            },
            dedupeKey: `quote_decided:${quote.id}`,
          },
          tx
        );
      }

      return { quotation: updatedQuote, bookingCancelled: false, visitingFeeAmount: 0, walletPaid: 0, pendingDue: 0 };
    }

    // REJECTED -> Mandatory ₹199 Visiting Fee + Cancel booking (cancelled_visiting_fee) + 85% (₹169) worker credit
    const commercialCfg = await getCommercialConfig(tx);
    const feeInr = commercialCfg.arrivalCancelFeeInr ?? PLATFORM_VISITING_FEE;
    const workerSharePct = commercialCfg.arrivalFeeWorkerSharePct ?? 85;
    const feeResult = await chargeCompulsoryVisitingFee(tx, {
      booking,
      amountInr: feeInr,
      workerSharePct,
      descriptionPrefix: 'Platform Visiting Fee deducted (quotation declined)',
      paymentNote: `Mandatory ₹${feeInr} Platform Visiting Fee on extra-work quotation rejection`,
    });
    const { walletPaid, pendingDue: remainingDue, workerCredit: workerVisitingCredit } = feeResult;

    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.CANCELLED,
        subStatus: 'cancelled_visiting_fee',
        visitingFeeAmount: feeInr,
        totalAmount: feeInr,
        paymentStatus: remainingDue === 0 ? BookingPaymentStatus.PAID : BookingPaymentStatus.UNPAID,
        cancelledAt: now,
        cancellationReason: params.note || 'QUOTATION_REJECTED_VISITING_FEE',
      },
    });

    await tx.bookingCancellation.upsert({
      where: { bookingId: booking.id },
      update: {
        reason: params.note || 'Quotation declined — Platform Visiting Fee applied',
        cancellationFee: feeInr,
      },
      create: {
        bookingId: booking.id,
        cancelledById: params.customerId,
        cancelledByRole: 'CUSTOMER',
        reason: params.note || 'Quotation declined — Platform Visiting Fee applied',
        cancellationFee: feeInr,
        refundAmount: 0,
        refundStatus: 'NONE',
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.CANCELLED,
        actorId: params.customerId,
        actorRole: 'CUSTOMER',
        note: `Quotation v${quote.version} declined -> cancelled_visiting_fee (₹${feeInr} visiting fee)`,
      },
    });

    if (booking.assignedWorkerId && booking.assignedWorker) {

      if (booking.bookingMode === BookingMode.FAST) {
        await tx.workerProfile.updateMany({
          where: { id: booking.assignedWorkerId, activeFastBookingId: booking.id },
          data: { isOccupied: false, activeFastBookingId: null },
        });
      }

      await enqueueNotificationOutbox(
        {
          userId: booking.assignedWorker.userId,
          bookingId: booking.id,
          eventType: 'booking:quote_decided',
          room: `worker:${booking.assignedWorker.id}`,
          priority: NotificationPriority.HIGH,
          title: 'Quotation Declined — Visiting Fee Credited',
          message: `Customer declined quote v${quote.version} for ${booking.bookingCode}. Booking closed with ₹${PLATFORM_VISITING_FEE} visiting fee; ₹${workerVisitingCredit} (85%) credited to your earnings.`,
          payload: {
            bookingId: booking.id,
            quotationId: quote.id,
            decision: params.decision,
            subStatus: 'cancelled_visiting_fee',
            workerNetAmount: workerVisitingCredit,
          },
          dedupeKey: `quote_decided:${quote.id}`,
        },
        tx
      );
    }

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.HIGH,
        title: 'Booking Cancelled — ₹199 Visiting Fee Applied',
        message:
          remainingDue === 0
            ? `Quote declined for ${booking.bookingCode}. ₹${PLATFORM_VISITING_FEE} Platform Visiting Fee deducted from your wallet.`
            : `Quote declined for ${booking.bookingCode}. ₹${walletPaid} deducted from wallet; please pay remaining ₹${remainingDue} visiting fee.`,
        payload: {
          bookingId: booking.id,
          status: BookingStatus.CANCELLED,
          subStatus: 'cancelled_visiting_fee',
          visitingFeeAmount: PLATFORM_VISITING_FEE,
          walletPaid,
          pendingDue: remainingDue,
        },
        dedupeKey: `visiting_fee_cust:${quote.id}`,
      },
      tx
    );

    return {
      quotation: updatedQuote,
      bookingCancelled: true,
      visitingFeeAmount: PLATFORM_VISITING_FEE,
      walletPaid,
      pendingDue: remainingDue,
    };
  });

  scheduleOutboxFlush();
  invalidateAnalyticsCache();
  return decided;
}

/**
 * Starts execution for Quote-First verticals (Food & Kitchen, Travel & Commute, Events Hub).
 * HARD GUARD: Cannot start until initial quotation is approved AND advance payment is completed!
 * Does NOT require continuous GPS tracking (suitable for highways, catering kitchens, event venues).
 */
export async function startQuoteFirstBooking(params: {
  workerUserId: string;
  bookingId: string;
  notes?: string;
  workflowState?: Record<string, unknown>;
}) {
  const { profile, booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (!isQuoteFirstBookingRecord(booking)) {
    throw new AppError(400, 'Use standard OTP arrival flow for non-quote-first bookings.', 'NOT_QUOTE_FIRST');
  }
  if (
    booking.status === BookingStatus.IN_PROGRESS
  ) {
    return booking;
  }

  const hasAdvancePaid =
    booking.depositPaid > 0 &&
    (booking.paymentStatus === BookingPaymentStatus.DEPOSIT_PAID ||
      booking.paymentStatus === BookingPaymentStatus.PAID);

  if (!hasAdvancePaid || booking.status === BookingStatus.PENDING_WORKER_ACCEPTANCE || booking.status === BookingStatus.AWAITING_PAYMENT) {
    throw new AppError(
      409,
      'Cannot start service before customer approves the quotation and pays the advance deposit.',
      'ADVANCE_PAYMENT_REQUIRED'
    );
  }

  if (
    !(
      [BookingStatus.CONFIRMED, BookingStatus.ACCEPTED, BookingStatus.ASSIGNED, BookingStatus.EN_ROUTE, BookingStatus.ARRIVED, BookingStatus.OTP_VERIFIED] as BookingStatus[]
    ).includes(booking.status)
  ) {
    throw new AppError(409, `Cannot start booking from status ${booking.status}`, 'INVALID_STATE');
  }

  const now = new Date();
  const { booking: updated, outboxEntry } = await prisma.$transaction(async (tx) => {
    const mergedState = {
      ...((booking.workflowState as Record<string, unknown>) || {}),
      ...(params.workflowState || {}),
      ...(params.notes ? { startNotes: params.notes } : {}),
    };

    const [b, , outboxEntry] = await Promise.all([
      tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.IN_PROGRESS,
          subStatus: 'in_progress',
          startedAt: now,
          workerContactUnlocked: true,
          customerContactUnlocked: true,
          workflowState: mergedState as Prisma.InputJsonValue,
        },
      }),
      tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: BookingStatus.IN_PROGRESS,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: params.notes || `${profile.user.fullName} started service (advance verified; GPS lock waived)`,
        },
      }),
      enqueueNotificationOutbox(
        {
          userId: booking.customerId,
          bookingId: booking.id,
          eventType: 'booking:status_updated',
          room: `user:${booking.customerId}`,
          priority: NotificationPriority.HIGH,
          title: `Service Started: ${booking.service.name}`,
          message: `${profile.user.fullName} started your ${booking.service.name} (${booking.bookingCode}). You can still receive updated quotes if scope changes before completion.`,
          actionUrl: `/customer/live-tracking/${booking.id}`,
          payload: { bookingId: booking.id, status: BookingStatus.IN_PROGRESS, startedAt: now.toISOString() },
          dedupeKey: `qf_started:${booking.id}`,
        },
        tx
      ),
    ]);
    return { booking: b, outboxEntry };
  });

  void deliverOutboxEntriesNow([outboxEntry]).catch(() => scheduleOutboxFlush());
  invalidateAnalyticsCache();
  return updated;
}

export async function completeBookingExecution(params: {
  workerUserId: string;
  bookingId: string;
  completionNotes?: string;
  workflowState?: Record<string, unknown>;
}) {
  const { profile, booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (booking.status !== BookingStatus.IN_PROGRESS) {
    throw new AppError(409, `Booking must be IN_PROGRESS before completing (current: ${booking.status})`, 'INVALID_STATE');
  }

  const now = new Date();
  const commercialCfg = await getCommercialConfig();

  const { updatedBooking: completed, outboxEntries } = await prisma.$transaction(async (tx) => {
    const pendingQuote = await tx.bookingQuotation.findFirst({
      where: { bookingId: booking.id, status: QuotationStatus.PENDING },
    });
    if (pendingQuote) {
      throw new AppError(
        409,
        'Customer has a pending extra-work quotation. Wait for approval or rejection before completing.',
        'PENDING_QUOTATION_UNDECIDED'
      );
    }

    const mergedState = {
      ...((booking.workflowState as Record<string, unknown>) || {}),
      ...(params.workflowState || {}),
      completionNotes: params.completionNotes || undefined,
    };

    const balanceDue = Math.max(0, booking.totalAmount - booking.depositPaid);
    const alreadySettled = balanceDue === 0;
    const nextStatus = alreadySettled ? BookingStatus.CLOSED : BookingStatus.COMPLETED;
    const nextPaymentStatus = alreadySettled
      ? BookingPaymentStatus.PAID
      : booking.paymentStatus === BookingPaymentStatus.DEPOSIT_PAID
      ? BookingPaymentStatus.DEPOSIT_PAID
      : BookingPaymentStatus.UNPAID;

    const outboxEntries: Awaited<ReturnType<typeof enqueueNotificationOutbox>>[] = [];

    // Run primary updates, history, and staff recipient lookup in parallel
    const [updatedBooking, updatedWorker, , staffRecipients] = await Promise.all([
      tx.booking.update({
        where: { id: booking.id },
        data: {
          status: nextStatus,
          completedAt: now,
          subStatus: alreadySettled ? 'SETTLED' : 'PAYMENT_PENDING',
          ...(alreadySettled ? { closedAt: now } : {}),
          paymentStatus: nextPaymentStatus,
          workflowState: mergedState as Prisma.InputJsonValue,
        },
      }),
      tx.workerProfile.update({
        where: { id: profile.id },
        data: {
          ...(booking.bookingMode === BookingMode.FAST && profile.activeFastBookingId === booking.id
            ? { isOccupied: false, activeFastBookingId: null }
            : {}),
          completedBookingsCount: { increment: 1 },
        },
        select: { id: true, userId: true, completedBookingsCount: true },
      }),
      tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: BookingStatus.IN_PROGRESS,
          toStatus: nextStatus,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: alreadySettled
            ? params.completionNotes || 'Service completed and already fully paid; booking closed'
            : params.completionNotes || 'Service work finished; awaiting customer payment',
        },
      }),
      tx.user.findMany({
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
      }),
    ]);

    const followUpTasks: Promise<unknown>[] = [];

    // Auto-promote JUNIOR -> SENIOR across all active Junior skills once 10 total platform jobs are completed
    if (updatedWorker.completedBookingsCount >= JUNIOR_TO_SENIOR_JOB_THRESHOLD) {
      const juniorSkills = await tx.workerApprovedSkill.findMany({
        where: {
          workerProfileId: profile.id,
          approvalStatus: SkillApprovalStatus.ACTIVE,
          currentLevel: WorkerLevel.JUNIOR,
        },
        include: { skill: { select: { name: true } } },
      });

      if (juniorSkills.length > 0) {
        invalidateWorkerAccessCache(profile.userId);
        const skillNames = juniorSkills.map((s) => s.skill.name).join(', ');
        followUpTasks.push(
          tx.workerApprovedSkill.updateMany({
            where: { id: { in: juniorSkills.map((s) => s.id) } },
            data: { currentLevel: WorkerLevel.SENIOR },
          }),
          tx.workerLevelHistory.createMany({
            data: juniorSkills.map((s) => ({
              workerProfileId: profile.id,
              skillId: s.skillId,
              previousLevel: WorkerLevel.JUNIOR,
              newLevel: WorkerLevel.SENIOR,
              changedById: params.workerUserId,
              reason: `Auto-promoted to SENIOR after completing ${updatedWorker.completedBookingsCount} jobs on ServeCircle`,
            })),
          }),
          enqueueNotificationOutbox(
            {
              userId: profile.userId,
              bookingId: booking.id,
              eventType: 'worker:promoted_senior',
              room: `user:${profile.userId}`,
              priority: NotificationPriority.HIGH,
              title: '🎉 Promoted to Senior Pro!',
              message: `Congratulations! You completed ${updatedWorker.completedBookingsCount} jobs on ServeCircle. Your skill(s) (${skillNames}) are now SENIOR and eligible for all plans including PRO and ULTRA.`,
              actionUrl: '/worker/profile',
              payload: {
                newLevel: WorkerLevel.SENIOR,
                completedBookingsCount: updatedWorker.completedBookingsCount,
                promotedSkillIds: juniorSkills.map((s) => s.skillId),
              },
              dedupeKey: `auto_senior:${profile.id}:${updatedWorker.completedBookingsCount}`,
            },
            tx
          ).then((entry) => outboxEntries.push(entry))
        );
      }
    }

    if (alreadySettled) {
      const commissionPct =
        ((booking.subscriptionSnapshot as Record<string, unknown>)?.commissionPctDemo as number) ??
        commercialCfg.defaultCommissionPct;
      const commissionBase = booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount;
      const commissionAmt = Math.round((commissionBase * commissionPct) / 100);
      const workerServiceNet = Math.max(0, commissionBase - commissionAmt);
      const tipPassThrough = Math.max(0, booking.tipAmount || 0);
      const workerNet = workerServiceNet + tipPassThrough;
      const doneMsg = `Payment done & service completed for ${booking.service.name} (${booking.bookingCode}).`;

      followUpTasks.push(
        tx.workerEarningLedger.upsert({
          where: { bookingId: booking.id },
          update: {
            grossAmount: booking.totalAmount,
            platformCommissionPct: commissionPct,
            platformCommissionAmount: commissionAmt,
            passThroughAmount: tipPassThrough,
            workerNetAmount: workerNet,
            paymentMethod: DemoPaymentMethod.ONLINE_DEMO,
            status: 'CREDITED',
          },
          create: {
            bookingId: booking.id,
            workerProfileId: profile.id,
            grossAmount: booking.totalAmount,
            platformCommissionPct: commissionPct,
            platformCommissionAmount: commissionAmt,
            passThroughAmount: tipPassThrough,
            workerNetAmount: workerNet,
            paymentMethod: DemoPaymentMethod.ONLINE_DEMO,
            status: 'CREDITED',
            isDemo: true,
          },
        }),
        activateWarrantyAndCashback(tx, booking.id),
        enqueueNotificationOutbox(
          {
            userId: booking.customerId,
            bookingId: booking.id,
            eventType: 'booking:payment_updated',
            room: `user:${booking.customerId}`,
            priority: NotificationPriority.HIGH,
            title: 'Payment Done · Service Completed!',
            message: `${doneMsg} You can now submit an optional rating.`,
            actionUrl: `/customer/review/${booking.id}`,
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              status: BookingStatus.CLOSED,
              paymentStatus: BookingPaymentStatus.PAID,
              completedAt: now.toISOString(),
              closedAt: now.toISOString(),
              serviceDone: true,
              title: 'Payment Done · Service Completed!',
              message: `${doneMsg} You can now submit an optional rating.`,
            },
            dedupeKey: `payment_done_cust_complete:${booking.id}`,
          },
          tx
        ).then((entry) => outboxEntries.push(entry)),
        enqueueNotificationOutbox(
          {
            userId: profile.userId,
            bookingId: booking.id,
            eventType: 'booking:payment_updated',
            room: `worker:${profile.id}`,
            priority: NotificationPriority.HIGH,
            title: 'Payment Done · Service Completed!',
            message: `${doneMsg} Net credit: ₹${workerNet}.`,
            actionUrl: '/worker/jobs',
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              status: BookingStatus.CLOSED,
              paymentStatus: BookingPaymentStatus.PAID,
              workerNet,
              serviceDone: true,
              title: 'Payment Done · Service Completed!',
              message: `${doneMsg} Net credit: ₹${workerNet}.`,
            },
            dedupeKey: `payment_done_worker_complete:${booking.id}`,
          },
          tx
        ).then((entry) => outboxEntries.push(entry))
      );
    } else {
      const custMsg = `${profile.user.fullName} finished ${booking.service.name} (${booking.bookingCode}). Please complete payment of ₹${balanceDue} to mark the service Done.`;
      followUpTasks.push(
        enqueueNotificationOutbox(
          {
            userId: booking.customerId,
            bookingId: booking.id,
            eventType: 'booking:status_updated',
            room: `user:${booking.customerId}`,
            priority: NotificationPriority.HIGH,
            title: 'Work Finished — Complete Payment',
            message: custMsg,
            actionUrl: `/customer/live-tracking/${booking.id}`,
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              status: BookingStatus.COMPLETED,
              paymentStatus: nextPaymentStatus,
              completedAt: now.toISOString(),
              totalAmount: booking.totalAmount,
              balanceDue,
              title: 'Work Finished — Complete Payment',
              message: custMsg,
            },
            dedupeKey: `completed:${booking.id}`,
          },
          tx
        ).then((entry) => outboxEntries.push(entry))
      );
    }

    const staffTitle = `✅ Service Completed: ${booking.bookingCode}`;
    const staffMsg = `${profile.user.fullName} completed ${booking.service.name} for ${booking.city || 'customer'}.`;
    if (staffRecipients.length > 0) {
      followUpTasks.push(
        tx.notification.createMany({
          data: staffRecipients.map((s) => ({
            userId: s.id,
            bookingId: booking.id,
            type: 'SERVICE_COMPLETED',
            title: staffTitle,
            message: staffMsg,
            actionUrl: s.role === UserRole.MANAGER ? '/manager/bookings' : '/admin/bookings',
            metadata: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              serviceName: booking.service.name,
              workerName: profile.user.fullName,
              status: nextStatus,
            } as Prisma.InputJsonValue,
          })),
        })
      );
    }

    const firstAdmin = staffRecipients.find((s) => s.role === UserRole.ADMIN);
    const firstManager = staffRecipients.find((s) => s.role === UserRole.MANAGER);
    if (firstAdmin) {
      followUpTasks.push(
        enqueueNotificationOutbox(
          {
            userId: firstAdmin.id,
            bookingId: booking.id,
            eventType: 'notification:new',
            room: 'admin:ops',
            priority: NotificationPriority.NORMAL,
            title: staffTitle,
            message: staffMsg,
            actionUrl: '/admin/bookings',
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              title: staffTitle,
              message: staffMsg,
              status: nextStatus,
            },
            dedupeKey: `service_completed_admin:${booking.id}`,
            persistInApp: false,
          },
          tx
        ).then((entry) => outboxEntries.push(entry))
      );
    }
    if (firstManager) {
      followUpTasks.push(
        enqueueNotificationOutbox(
          {
            userId: firstManager.id,
            bookingId: booking.id,
            eventType: 'notification:new',
            room: 'manager:ops',
            priority: NotificationPriority.NORMAL,
            title: staffTitle,
            message: staffMsg,
            actionUrl: '/manager/bookings',
            payload: {
              bookingId: booking.id,
              bookingCode: booking.bookingCode,
              title: staffTitle,
              message: staffMsg,
              status: nextStatus,
            },
            dedupeKey: `service_completed_manager:${booking.id}`,
            persistInApp: false,
          },
          tx
        ).then((entry) => outboxEntries.push(entry))
      );
    }

    await Promise.all(followUpTasks);
    return { updatedBooking, outboxEntries };
  });

  invalidateWorkerEarningsCache(profile.id);
  invalidateCustomerWalletCache(booking.customerId);
  if (outboxEntries.length > 0) {
    void deliverOutboxEntriesNow(outboxEntries).catch(() => scheduleOutboxFlush());
  } else {
    scheduleOutboxFlush();
  }
  return completed;
}

export async function submitBookingReview(params: {
  customerId: string;
  bookingId: string;
  rating: number;
  comment?: string;
  tipAmount?: number;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: { assignedWorker: true },
  });
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  if (booking.customerId !== params.customerId) throw new AppError(403, 'Forbidden', 'FORBIDDEN');
  if (!([BookingStatus.COMPLETED, BookingStatus.CLOSED] as BookingStatus[]).includes(booking.status)) {
    throw new AppError(409, 'You can only review completed bookings', 'INVALID_STATE');
  }
  if (!booking.assignedWorkerId) {
    throw new AppError(400, 'No worker assigned to review', 'NO_WORKER');
  }

  const cleanTip = Math.max(0, Math.round(params.tipAmount ?? 0));

  return prisma.$transaction(async (tx) => {
    const existing = await tx.bookingReview.findUnique({ where: { bookingId: booking.id } });
    if (existing) {
      throw new AppError(409, 'Booking already reviewed', 'ALREADY_REVIEWED');
    }

    if (cleanTip > 0) {
      const baseWallet = await getOrCreateCustomerWallet(params.customerId, tx);
      await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${baseWallet.id} FOR UPDATE`;
      const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: baseWallet.id } });

      if (wallet.balance >= cleanTip) {
        const nextBal = wallet.balance - cleanTip;
        await tx.customerWallet.update({ where: { id: wallet.id }, data: { balance: nextBal } });
        await tx.walletTransaction.create({
          data: {
            walletId: wallet.id,
            bookingId: booking.id,
            type: WalletTransactionType.TIP,
            amount: -cleanTip,
            balanceAfter: nextBal,
            description: `Tip ₹${cleanTip} for ${booking.bookingCode}`,
            method: 'WALLET',
          },
        });
      }

      await tx.demoPayment.create({
        data: {
          bookingId: booking.id,
          customerId: params.customerId,
          purpose: DemoPaymentPurpose.TIP,
          method: wallet.balance >= cleanTip ? DemoPaymentMethod.WALLET_DEMO : DemoPaymentMethod.ONLINE_DEMO,
          amount: cleanTip,
          status: DemoPaymentStatus.SUCCEEDED,
          isDemo: true,
          referenceCode: `DEMO-TIP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          metadata: { note: '100% pass-through tip credited to worker' },
        },
      });

      await tx.booking.update({
        where: { id: booking.id },
        data: { tipAmount: booking.tipAmount + cleanTip },
      });

      const ledger = await tx.workerEarningLedger.findUnique({ where: { bookingId: booking.id } });
      if (ledger) {
        await tx.workerEarningLedger.update({
          where: { id: ledger.id },
          data: {
            passThroughAmount: ledger.passThroughAmount + cleanTip,
            workerNetAmount: ledger.workerNetAmount + cleanTip,
          },
        });
        invalidateWorkerEarningsCache(booking.assignedWorkerId!);
      }
      invalidateCustomerWalletCache(params.customerId);
    }

    const review = await tx.bookingReview.create({
      data: {
        bookingId: booking.id,
        customerId: params.customerId,
        workerProfileId: booking.assignedWorkerId!,
        rating: params.rating,
        comment: params.comment,
        tipAmount: cleanTip,
      },
    });

    const stats = await tx.bookingReview.aggregate({
      where: { workerProfileId: booking.assignedWorkerId!, isVisible: true },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await tx.workerProfile.update({
      where: { id: booking.assignedWorkerId! },
      data: {
        ratingAvg: Number((stats._avg.rating ?? params.rating).toFixed(2)),
        ratingCount: stats._count.rating,
      },
    });

    return review;
  });
}

export async function submitWorkerCustomerRating(params: {
  workerUserId: string;
  bookingId: string;
  rating: number;
  note?: string;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (!([BookingStatus.COMPLETED, BookingStatus.CLOSED] as BookingStatus[]).includes(booking.status)) {
    throw new AppError(409, 'You can only rate completed bookings', 'INVALID_STATE');
  }

  const existing = await prisma.bookingReview.findUnique({ where: { bookingId: booking.id } });
  if (existing) {
    return prisma.bookingReview.update({
      where: { id: existing.id },
      data: {
        workerToCustomerRating: params.rating,
        workerToCustomerNote: params.note,
        workerRatedAt: new Date(),
      },
    });
  }

  return prisma.bookingReview.create({
    data: {
      bookingId: booking.id,
      customerId: booking.customerId,
      workerProfileId: booking.assignedWorkerId!,
      rating: 5,
      isVisible: false,
      workerToCustomerRating: params.rating,
      workerToCustomerNote: params.note,
      workerRatedAt: new Date(),
    },
  });
}

export async function getBookingInvoiceData(params: {
  bookingId: string;
  requesterId: string;
  requesterRole: UserRole;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: {
      service: true,
      category: true,
      customer: { select: { id: true, fullName: true, email: true, phone: true } },
      assignedWorker: {
        include: { user: { select: { id: true, fullName: true } } },
      },
      quotations: { where: { status: QuotationStatus.APPROVED }, orderBy: { version: 'asc' } },
      payments: { orderBy: { createdAt: 'desc' } },
      review: true,
    },
  });

  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  const allowed =
    params.requesterRole === UserRole.ADMIN ||
    booking.customerId === params.requesterId ||
    booking.assignedWorker?.userId === params.requesterId;
  if (!allowed) throw new AppError(403, 'Forbidden', 'FORBIDDEN');

  const taxableSubtotal =
    booking.subStatus && VISITING_FEE_CANCEL_SUBSTATUSES.includes(booking.subStatus as (typeof VISITING_FEE_CANCEL_SUBSTATUSES)[number])
      ? booking.visitingFeeAmount || PLATFORM_VISITING_FEE
      : Math.max(0, booking.totalAmount - booking.platformFee);
  const gstAmount = Math.round(booking.platformFee * 0.18);

  return {
    invoiceNumber: `INV-${booking.bookingCode}`,
    issuedAt: (booking.completedAt || booking.closedAt || booking.updatedAt).toISOString(),
    bookingId: booking.id,
    bookingCode: booking.bookingCode,
    status: booking.status,
    subStatus: booking.subStatus,
    paymentStatus: booking.paymentStatus,
    preferredPaymentMode: booking.preferredPaymentMode,
    serviceName: booking.service.name,
    categoryName: booking.category.name,
    serviceTier: booking.serviceTier,
    address: booking.address,
    city: booking.city,
    customer: {
      fullName: booking.customer.fullName,
      email: booking.customer.email,
    },
    worker: booking.assignedWorker
      ? {
          workerCode: booking.assignedWorker.workerCode,
          fullName: booking.assignedWorker.user.fullName,
        }
      : null,
    lineItems: {
      baseAmount: booking.baseAmount,
      requirementsDelta: booking.requirementsDelta,
      extraWorkAmount: booking.extraWorkAmount,
      discountAmount: booking.discountAmount,
      platformFee: booking.platformFee,
      visitingFeeAmount: booking.visitingFeeAmount,
      tipAmount: booking.tipAmount,
      taxableSubtotal,
      gstIncludedInFee: gstAmount,
      grandTotal: booking.totalAmount + booking.tipAmount,
    },
    approvedQuotations: booking.quotations,
    payments: booking.payments,
  };
}
