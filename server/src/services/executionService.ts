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
  SkillApprovalStatus,
  UserRole,
  WalletTransactionType,
  WorkerLevel,
} from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { getCommercialConfig, getMatchingConfig } from './configService.js';
import { enqueueNotificationOutbox, flushNotificationOutbox } from './outboxService.js';
import { uploadImageToCloudinary } from './cloudinaryService.js';
import { invalidateWorkerAccessCache } from './permissionService.js';
import { emitToRoom } from './realtime.js';
import { broadcastWorkerLocationToActiveBookings } from './presenceService.js';
import { JUNIOR_TO_SENIOR_JOB_THRESHOLD } from './subscriptionService.js';
import {
  chargeCompulsoryVisitingFee,
  getOrCreateCustomerWallet,
  VISITING_FEE_CANCEL_SUBSTATUSES,
} from './walletService.js';
import { activateWarrantyAndCashback } from './warrantyService.js';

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

async function assertAssignedWorkerOwnsBooking(workerUserId: string, bookingId: string) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: workerUserId },
    include: { user: { select: { id: true, fullName: true } } },
  });
  if (!profile) throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { service: true, category: true },
  });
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

  if (hasValidIncomingCoords && profile.locationPermissionState !== 'denied') {
    const updatedProfile = await prisma.workerProfile.update({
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
    activeLat = updatedProfile.latitude;
    activeLng = updatedProfile.longitude;
    activeAccuracy = updatedProfile.locationAccuracyM;
    activePermission = updatedProfile.locationPermissionState;
  } else if (
    profile.latitude != null &&
    profile.longitude != null &&
    profile.locationPermissionState !== 'denied' &&
    profile.locationPermissionState !== 'unavailable'
  ) {
    // Refresh timestamp when worker actively updates travel/arrival stage with valid profile location
    await prisma.workerProfile.update({
      where: { id: profile.id },
      data: { locationUpdatedAt: now, lastHeartbeatAt: now },
    });
  }

  const broadcastStageLocation = async () => {
    if (
      activeLat != null &&
      activeLng != null &&
      activePermission !== 'denied' &&
      activePermission !== 'unavailable'
    ) {
      await broadcastWorkerLocationToActiveBookings(profile.id, {
        status: 'LIVE',
        latitude: activeLat,
        longitude: activeLng,
        accuracyMeters: activeAccuracy ?? null,
      }).catch(() => {});
    }
  };

  if (params.stage === 'EN_ROUTE') {
    if (
      !([BookingStatus.ACCEPTED, BookingStatus.CONFIRMED, BookingStatus.ASSIGNED] as BookingStatus[]).includes(
        booking.status
      )
    ) {
      throw new AppError(409, `Cannot mark En Route from status ${booking.status}`, 'INVALID_STATE');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id: booking.id },
        data: { status: BookingStatus.EN_ROUTE, enRouteAt: now },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: BookingStatus.EN_ROUTE,
          actorId: params.workerUserId,
          actorRole: 'WORKER',
          note: `${profile.user.fullName} is on the way`,
        },
      });
      await enqueueNotificationOutbox(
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
      );
      return b;
    });
    await flushNotificationOutbox();
    await broadcastStageLocation();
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

  const updated = await prisma.$transaction(async (tx) => {
    await tx.bookingOtpRecord.upsert({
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
    });

    const b = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.ARRIVED,
        arrivedAt: now,
        workerContactUnlocked: true,
        customerContactUnlocked: true,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: BookingStatus.ARRIVED,
        actorId: params.workerUserId,
        actorRole: 'WORKER',
        note: 'Worker arrived; Service OTP generated for customer verification',
      },
    });

    await enqueueNotificationOutbox(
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
          otpAvailable: true,
        },
        dedupeKey: `arrived_otp:${booking.id}`,
      },
      tx
    );

    return b;
  });

  await flushNotificationOutbox();
  await broadcastStageLocation();
  return updated;
}

export async function verifyBookingOtp(params: {
  workerUserId: string;
  bookingId: string;
  otp: string;
  autoStart?: boolean;
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (booking.status !== BookingStatus.ARRIVED) {
    throw new AppError(409, 'Worker must be ARRIVED before verifying Service OTP', 'INVALID_STATE');
  }

  const now = new Date();
  const record = await prisma.bookingOtpRecord.findUnique({ where: { bookingId: booking.id } });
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

  const updated = await prisma.$transaction(async (tx) => {
    await tx.bookingOtpRecord.update({
      where: { id: record.id },
      data: { verifiedAt: now },
    });

    const targetStatus = params.autoStart ? BookingStatus.IN_PROGRESS : BookingStatus.OTP_VERIFIED;

    const b = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: targetStatus,
        otpVerifiedAt: now,
        ...(params.autoStart ? { startedAt: now } : {}),
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: BookingStatus.ARRIVED,
        toStatus: targetStatus,
        actorId: params.workerUserId,
        actorRole: 'WORKER',
        note: params.autoStart ? 'Service OTP verified & work started' : 'Service OTP verified on backend',
      },
    });

    await enqueueNotificationOutbox(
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
        payload: { bookingId: booking.id, status: targetStatus },
        dedupeKey: `otp_verified:${booking.id}`,
      },
      tx
    );

    return b;
  });

  await flushNotificationOutbox();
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
  const updated = await prisma.$transaction(async (tx) => {
    const mergedState = {
      ...((booking.workflowState as Record<string, unknown>) || {}),
      ...(params.workflowState || {}),
    };

    const b = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.IN_PROGRESS,
        startedAt: now,
        workflowState: mergedState as Prisma.InputJsonValue,
      },
    });

    await tx.bookingStatusHistory.create({
      data: {
        bookingId: booking.id,
        fromStatus: BookingStatus.OTP_VERIFIED,
        toStatus: BookingStatus.IN_PROGRESS,
        actorId: params.workerUserId,
        actorRole: 'WORKER',
        note: 'Service work started',
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:status_updated',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.NORMAL,
        title: 'Service Started',
        message: `Work has started on ${booking.service.name} (${booking.bookingCode}).`,
        payload: { bookingId: booking.id, status: BookingStatus.IN_PROGRESS },
        dedupeKey: `started:${booking.id}`,
      },
      tx
    );

    return b;
  });

  await flushNotificationOutbox();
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
  items: Array<{ label: string; category: 'PART' | 'LABOUR' | 'OTHER'; amount: number }>;
  evidenceUrls?: string[];
}) {
  const { booking } = await assertAssignedWorkerOwnsBooking(params.workerUserId, params.bookingId);
  if (!([BookingStatus.OTP_VERIFIED, BookingStatus.IN_PROGRESS] as BookingStatus[]).includes(booking.status)) {
    throw new AppError(409, 'Extra-work quotations can only be submitted during active execution after OTP verification', 'INVALID_STATE');
  }
  if (params.items.length === 0) {
    throw new AppError(400, 'At least one itemized charge is required', 'INVALID_ITEMS');
  }

  const extraAmount = params.items.reduce((sum, item) => sum + Math.round(item.amount), 0);
  if (extraAmount <= 0) {
    throw new AppError(400, 'Extra work amount must be greater than zero', 'INVALID_AMOUNT');
  }

  const quote = await prisma.$transaction(async (tx) => {
    // Supersede any existing PENDING quote; approved quotes are immutable!
    await tx.bookingQuotation.updateMany({
      where: { bookingId: booking.id, status: QuotationStatus.PENDING },
      data: { status: QuotationStatus.SUPERSEDED },
    });

    const prevCount = await tx.bookingQuotation.count({ where: { bookingId: booking.id } });
    const originalAmount = booking.totalAmount - booking.extraWorkAmount;
    const revisedTotal = booking.totalAmount + extraAmount;

    const created = await tx.bookingQuotation.create({
      data: {
        bookingId: booking.id,
        version: prevCount + 1,
        reason: params.reason,
        items: params.items as unknown as Prisma.InputJsonValue,
        originalAmount,
        extraAmount,
        revisedTotal,
        evidenceUrls: (params.evidenceUrls ?? []) as Prisma.InputJsonValue,
        status: QuotationStatus.PENDING,
        createdById: params.workerUserId,
      },
    });

    await enqueueNotificationOutbox(
      {
        userId: booking.customerId,
        bookingId: booking.id,
        eventType: 'booking:quote_received',
        room: `user:${booking.customerId}`,
        priority: NotificationPriority.HIGH,
        title: 'Extra Work Approval Requested',
        message: `Additional ₹${extraAmount} requested for ${booking.service.name} (${params.reason}). Revised total: ₹${revisedTotal}. Approve or reject in your booking.`,
        actionUrl: '/customer/bookings',
        payload: {
          bookingId: booking.id,
          quotationId: created.id,
          version: created.version,
          extraAmount,
          revisedTotal,
          reason: params.reason,
        },
        dedupeKey: `quote_received:${created.id}`,
      },
      tx
    );

    return created;
  });

  await flushNotificationOutbox();
  return quote;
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
      include: { assignedWorker: true, service: true },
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

  await flushNotificationOutbox();
  return decided;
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

  const completed = await prisma.$transaction(async (tx) => {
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

    const wfCfg = (booking.service.workflowConfig as { requiresBeforePhoto?: boolean; requiresAfterPhoto?: boolean } | null) || {};
    // Photo proofs (BEFORE_SERVICE / AFTER_SERVICE) are optional and never block completion.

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

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: nextStatus,
        completedAt: now,
        subStatus: alreadySettled ? 'SETTLED' : 'PAYMENT_PENDING',
        ...(alreadySettled ? { closedAt: now } : {}),
        paymentStatus: nextPaymentStatus,
        workflowState: mergedState as Prisma.InputJsonValue,
      },
    });

    // Release FAST occupancy & increment total completed platform jobs
    const updatedWorker = await tx.workerProfile.update({
      where: { id: profile.id },
      data: {
        ...(booking.bookingMode === BookingMode.FAST && profile.activeFastBookingId === booking.id
          ? { isOccupied: false, activeFastBookingId: null }
          : {}),
        completedBookingsCount: { increment: 1 },
      },
      select: { id: true, userId: true, completedBookingsCount: true },
    });

    // Auto-promote JUNIOR -> SENIOR across all active Junior skills once 10 total platform jobs are completed
    let promotedSkillsCount = 0;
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
        promotedSkillsCount = juniorSkills.length;
        invalidateWorkerAccessCache(profile.userId);
        await tx.workerApprovedSkill.updateMany({
          where: { id: { in: juniorSkills.map((s) => s.id) } },
          data: { currentLevel: WorkerLevel.SENIOR },
        });

        await tx.workerLevelHistory.createMany({
          data: juniorSkills.map((s) => ({
            workerProfileId: profile.id,
            skillId: s.skillId,
            previousLevel: WorkerLevel.JUNIOR,
            newLevel: WorkerLevel.SENIOR,
            changedById: params.workerUserId,
            reason: `Auto-promoted to SENIOR after completing ${updatedWorker.completedBookingsCount} jobs on ServeCircle`,
          })),
        });

        const skillNames = juniorSkills.map((s) => s.skill.name).join(', ');
        await enqueueNotificationOutbox(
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
        );
      }
    }

    await tx.bookingStatusHistory.create({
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
    });

    if (alreadySettled) {
      const commissionPct =
        ((booking.subscriptionSnapshot as Record<string, unknown>)?.commissionPctDemo as number) ??
        commercialCfg.defaultCommissionPct;
      const commissionBase = booking.baseAmount + booking.requirementsDelta + booking.extraWorkAmount;
      const commissionAmt = Math.round((commissionBase * commissionPct) / 100);
      const workerNet = Math.max(0, commissionBase - commissionAmt);

      await tx.workerEarningLedger.upsert({
        where: { bookingId: booking.id },
        update: {
          grossAmount: booking.totalAmount,
          platformCommissionPct: commissionPct,
          platformCommissionAmount: commissionAmt,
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
          workerNetAmount: workerNet,
          paymentMethod: DemoPaymentMethod.ONLINE_DEMO,
          status: 'CREDITED',
          isDemo: true,
        },
      });

      await activateWarrantyAndCashback(tx, booking.id);

      const doneMsg = `Payment done & service completed for ${booking.service.name} (${booking.bookingCode}).`;
      await enqueueNotificationOutbox(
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
            serviceDone: true,
            title: 'Payment Done · Service Completed!',
            message: `${doneMsg} You can now submit an optional rating.`,
          },
          dedupeKey: `payment_done_cust_complete:${booking.id}`,
        },
        tx
      );

      await enqueueNotificationOutbox(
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
      );
    } else {
      const custMsg = `${profile.user.fullName} finished ${booking.service.name} (${booking.bookingCode}). Please complete payment of ₹${balanceDue} to mark the service Done.`;
      await enqueueNotificationOutbox(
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
            totalAmount: booking.totalAmount,
            balanceDue,
            title: 'Work Finished — Complete Payment',
            message: custMsg,
          },
          dedupeKey: `completed:${booking.id}`,
        },
        tx
      );
    }

    // Notify both Admin and matching-city Managers that the service is completed
    const staffRecipients = await tx.user.findMany({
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

    const staffTitle = `✅ Service Completed: ${booking.bookingCode}`;
    const staffMsg = `${profile.user.fullName} completed ${booking.service.name} for ${booking.city || 'customer'}.`;
    if (staffRecipients.length > 0) {
      await tx.notification.createMany({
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
      });
    }

    const firstAdmin = staffRecipients.find((s) => s.role === UserRole.ADMIN);
    const firstManager = staffRecipients.find((s) => s.role === UserRole.MANAGER);
    if (firstAdmin) {
      await enqueueNotificationOutbox(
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
      );
    }
    if (firstManager) {
      await enqueueNotificationOutbox(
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
      );
    }

    return updatedBooking;
  });

  await flushNotificationOutbox();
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
      }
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
