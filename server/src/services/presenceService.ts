import {
  AccountStatus,
  BookingMode,
  BookingStatus,
  Prisma,
  SkillApprovalStatus,
  WorkerLevel,
  WorkerRequestStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { getMatchingConfig } from './configService.js';
import { buildArrivalDistanceNote, computeBoundingBox, haversineDistanceKm } from './geoService.js';
import { emitToRoom, isRoomConnected } from './realtime.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface EligibilityCheckResult {
  eligible: boolean;
  reasons: string[];
  distanceKm: number | null;
  skillLevel: WorkerLevel | null;
}

/**
 * Evaluates all backend eligibility conditions for a worker on a FAST request for a specific skill.
 * Used both at dispatch time and inside the atomic acceptance transaction, plus Admin diagnostics.
 */
export function evaluateWorkerFastEligibility(params: {
  worker: {
    id: string;
    city: string;
    isApprovedWorker: boolean;
    dutyStatus: string;
    isReadyToGo: boolean;
    isOccupied: boolean;
    activeFastBookingId: string | null;
    latitude: number | null;
    longitude: number | null;
    locationAccuracyM?: number | null;
    locationPermissionState?: string | null;
    presenceExpiresAt: Date | null;
    socketConnected: boolean;
    cooldownUntil?: Date | null;
    matchingPriorityPenalty?: number;
    user: { accountStatus: AccountStatus };
    approvedSkills: Array<{
      skillId: string;
      currentLevel: WorkerLevel;
      approvalStatus: SkillApprovalStatus;
    }>;
  };
  requiredSkillId: string;
  allowedLevels?: WorkerLevel[];
  targetLat: number;
  targetLng: number;
  maxRadiusKm: number;
  now: Date;
  requireLiveSocket: boolean;
  maxLocationAccuracyM?: number;
}): EligibilityCheckResult {
  const { worker, requiredSkillId, targetLat, targetLng, maxRadiusKm, now, requireLiveSocket } = params;
  const maxAccuracyM = params.maxLocationAccuracyM ?? 5000;
  const allowedLevels =
    params.allowedLevels && params.allowedLevels.length > 0
      ? params.allowedLevels
      : [WorkerLevel.JUNIOR, WorkerLevel.SENIOR];
  const reasons: string[] = [];

  if (worker.user.accountStatus !== AccountStatus.ACTIVE) {
    reasons.push(`Account status is ${worker.user.accountStatus}`);
  }
  if (!worker.isApprovedWorker) {
    reasons.push('Worker profile not approved');
  }
  if (worker.dutyStatus !== 'online') {
    reasons.push(`Duty status is "${worker.dutyStatus}" (must be online)`);
  }
  if (!worker.isReadyToGo) {
    reasons.push('Worker is not marked Ready-to-go');
  }
  if (worker.isOccupied || worker.activeFastBookingId) {
    reasons.push('Worker is occupied with another active FAST booking');
  }
  if (worker.cooldownUntil && worker.cooldownUntil > now) {
    reasons.push(`Worker is on cancellation cooldown until ${worker.cooldownUntil.toLocaleTimeString('en-IN')}`);
  }

  const freshPresence = Boolean(worker.presenceExpiresAt && worker.presenceExpiresAt > now);
  if (!freshPresence) {
    reasons.push('Worker location/presence heartbeat expired');
  }

  const liveSocket = worker.socketConnected || isRoomConnected(`worker:${worker.id}`);
  if (requireLiveSocket && !liveSocket) {
    reasons.push('Worker is not reachable on active real-time Socket.IO channel');
  }

  const matchingSkill = worker.approvedSkills.find(
    (s) => s.skillId === requiredSkillId && s.approvalStatus === SkillApprovalStatus.ACTIVE
  );
  if (!matchingSkill) {
    reasons.push('Worker does not hold an ACTIVE approved record for the required skill');
  } else if (!allowedLevels.includes(matchingSkill.currentLevel)) {
    reasons.push(
      `Skill level is ${matchingSkill.currentLevel} (this subscription allows ${allowedLevels.join(' / ')} only)`
    );
  }

  if (
    worker.locationPermissionState === 'denied' ||
    worker.locationPermissionState === 'unavailable'
  ) {
    reasons.push(`Worker GPS permission/state is ${worker.locationPermissionState}`);
  }
  if (
    typeof worker.locationAccuracyM === 'number' &&
    worker.locationAccuracyM > maxAccuracyM
  ) {
    reasons.push(`Worker GPS accuracy (${Math.round(worker.locationAccuracyM)}m) exceeds threshold (${maxAccuracyM}m)`);
  }

  let distanceKm: number | null = null;
  if (worker.latitude === null || worker.longitude === null) {
    reasons.push('Worker has no valid GPS coordinates');
  } else {
    distanceKm = haversineDistanceKm(worker.latitude, worker.longitude, targetLat, targetLng);
    if (distanceKm > maxRadiusKm) {
      reasons.push(`Distance ${distanceKm.toFixed(2)} km exceeds stage radius ${maxRadiusKm} km`);
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    distanceKm,
    skillLevel: matchingSkill?.currentLevel ?? null,
  };
}

export async function updateWorkerDutyStatus(params: {
  userId: string;
  dutyStatus: 'online' | 'offline' | 'paused';
  isReadyToGo?: boolean;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  locationPermissionState?: string;
}) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: params.userId },
    include: {
      user: true,
      approvedSkills: {
        where: {
          approvalStatus: SkillApprovalStatus.ACTIVE,
          currentLevel: { in: [WorkerLevel.JUNIOR, WorkerLevel.SENIOR] },
        },
        select: { id: true, currentLevel: true },
      },
    },
  });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  }
  if (profile.user.accountStatus !== AccountStatus.ACTIVE) {
    throw new AppError(403, 'Worker account is suspended or inactive', 'ACCOUNT_DISABLED');
  }
  if (params.dutyStatus !== 'offline' && profile.approvedSkills.length === 0) {
    throw new AppError(
      403,
      'Duty ON/OFF is locked for Rookies. Complete your training and get promoted to Junior first.',
      'JUNIOR_OR_SENIOR_REQUIRED'
    );
  }

  const config = await getMatchingConfig();
  const now = new Date();

  if (params.dutyStatus === 'online' && profile.cooldownUntil && profile.cooldownUntil > now) {
    const minsLeft = Math.max(1, Math.ceil((profile.cooldownUntil.getTime() - now.getTime()) / 60000));
    throw new AppError(
      403,
      `You are on a temporary cancellation cooldown (${minsLeft} min remaining) due to post-arrival cancellation without OTP.`,
      'WORKER_ON_COOLDOWN'
    );
  }

  if (
    params.locationPermissionState === 'denied' ||
    params.locationPermissionState === 'unavailable'
  ) {
    await prisma.workerProfile.update({
      where: { id: profile.id },
      data: {
        dutyStatus: 'offline',
        isReadyToGo: false,
        presenceExpiresAt: null,
        locationPermissionState: params.locationPermissionState,
      },
    });
    throw new AppError(
      403,
      'Location permission is required to go online and receive nearby FAST requests.',
      'LOCATION_PERMISSION_REQUIRED'
    );
  }

  const hasFreshCoords =
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude);

  if (params.dutyStatus === 'online' && !hasFreshCoords) {
    throw new AppError(
      400,
      'Actual GPS coordinates are required to go online. Enable location access and try again.',
      'LOCATION_REQUIRED'
    );
  }

  const coarseAccuracy =
    typeof params.accuracyMeters === 'number' &&
    params.accuracyMeters > (config.maxLocationAccuracyM || 5000);

  if (
    params.dutyStatus === 'online' &&
    coarseAccuracy &&
    params.isReadyToGo !== false
  ) {
    throw new AppError(
      400,
      `GPS accuracy (${Math.round(params.accuracyMeters!)}m) is too coarse for FAST matching. Move to an open area or enable high-accuracy GPS.`,
      'INACCURATE_LOCATION'
    );
  }

  const nextReadyToGo =
    params.dutyStatus === 'online' ? (!coarseAccuracy && (params.isReadyToGo ?? true)) : false;

  const updated = await prisma.workerProfile.update({
    where: { id: profile.id },
    data: {
      dutyStatus: params.dutyStatus,
      isReadyToGo: nextReadyToGo,
      ...(params.dutyStatus === 'online'
        ? {
            latitude: params.latitude,
            longitude: params.longitude,
            locationAccuracyM: params.accuracyMeters ?? profile.locationAccuracyM,
            locationUpdatedAt: now,
            locationPermissionState: params.locationPermissionState || 'granted',
            lastHeartbeatAt: now,
            presenceExpiresAt: new Date(now.getTime() + config.presenceFreshnessSec * 1000),
          }
        : {
            presenceExpiresAt: params.dutyStatus === 'offline' ? null : profile.presenceExpiresAt,
            ...(params.locationPermissionState ? { locationPermissionState: params.locationPermissionState } : {}),
          }),
    },
  });

  return updated;
}

export async function broadcastWorkerLocationToActiveBookings(
  workerProfileId: string,
  coords: {
    latitude: number | null;
    longitude: number | null;
    accuracyMeters?: number | null;
    status: 'LIVE' | 'UNAVAILABLE';
  }
) {
  const activeBookings = await prisma.booking.findMany({
    where: {
      assignedWorkerId: workerProfileId,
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
    select: {
      id: true,
      customerId: true,
      status: true,
      latitude: true,
      longitude: true,
    },
  });

  const nowIso = new Date().toISOString();
  const doorstepStatuses: BookingStatus[] = [
    BookingStatus.ARRIVED,
    BookingStatus.OTP_VERIFIED,
    BookingStatus.IN_PROGRESS,
  ];

  for (const b of activeBookings) {
    const rawDistKm =
      coords.status === 'LIVE' && coords.latitude !== null && coords.longitude !== null
        ? haversineDistanceKm(coords.latitude, coords.longitude, b.latitude, b.longitude)
        : null;
    const lockAtDoorstep =
      coords.status === 'LIVE' &&
      doorstepStatuses.includes(b.status) &&
      (rawDistKm === null || rawDistKm > 0.15);

    const emitLat = lockAtDoorstep ? b.latitude : coords.status === 'LIVE' ? coords.latitude : null;
    const emitLng = lockAtDoorstep ? b.longitude : coords.status === 'LIVE' ? coords.longitude : null;
    const distanceKm = lockAtDoorstep ? 0 : rawDistKm;

    emitToRoom(`user:${b.customerId}`, 'booking:worker_location', {
      bookingId: b.id,
      status: coords.status,
      latitude: emitLat,
      longitude: emitLng,
      accuracyM: coords.accuracyMeters ?? null,
      distanceKm,
      arrivalNote: lockAtDoorstep
        ? 'Arrived at doorstep'
        : distanceKm !== null
        ? buildArrivalDistanceNote(distanceKm)
        : 'Location temporarily unavailable',
      updatedAt: nowIso,
    });
  }
}

export async function recordWorkerHeartbeat(params: {
  userId: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  isReadyToGo?: boolean;
  locationPermissionState?: string;
}) {
  const profile = await prisma.workerProfile.findUnique({ where: { userId: params.userId } });
  if (!profile) {
    throw new AppError(404, 'Worker profile not found', 'PROFILE_NOT_FOUND');
  }

  const config = await getMatchingConfig();
  const now = new Date();

  if (
    params.locationPermissionState === 'denied' ||
    params.locationPermissionState === 'unavailable'
  ) {
    const updated = await prisma.workerProfile.update({
      where: { id: profile.id },
      data: {
        isReadyToGo: false,
        presenceExpiresAt: null,
        locationPermissionState: params.locationPermissionState,
        lastHeartbeatAt: now,
      },
    });
    await broadcastWorkerLocationToActiveBookings(profile.id, {
      status: 'UNAVAILABLE',
      latitude: null,
      longitude: null,
    });
    return updated;
  }

  const maxAccuracyM = config.maxLocationAccuracyM || 5000;
  const hasCoords =
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude);

  const coarseAccuracy =
    typeof params.accuracyMeters === 'number' &&
    params.accuracyMeters > maxAccuracyM;

  const hasPriorAccurateFix =
    profile.latitude !== null &&
    profile.longitude !== null &&
    (profile.locationAccuracyM === null || profile.locationAccuracyM <= maxAccuracyM) &&
    profile.locationPermissionState !== 'denied' &&
    profile.locationPermissionState !== 'unavailable';

  // Preserve an existing accurate GPS fix against a single transient coarse Wi-Fi ping
  const shouldWriteCoords = hasCoords && (!coarseAccuracy || !hasPriorAccurateFix);
  const canKeepPresenceFresh =
    profile.dutyStatus === 'online' &&
    (hasCoords ? !coarseAccuracy || hasPriorAccurateFix : hasPriorAccurateFix && profile.isReadyToGo);

  const nextReadyToGo =
    profile.dutyStatus !== 'online'
      ? false
      : typeof params.isReadyToGo === 'boolean'
        ? coarseAccuracy && !hasPriorAccurateFix
          ? false
          : params.isReadyToGo
        : hasCoords && !coarseAccuracy
          ? true
          : coarseAccuracy && !hasPriorAccurateFix
            ? false
            : profile.isReadyToGo;

  const updated = await prisma.workerProfile.update({
    where: { id: profile.id },
    data: {
      lastHeartbeatAt: now,
      presenceExpiresAt: canKeepPresenceFresh
        ? new Date(now.getTime() + config.presenceFreshnessSec * 1000)
        : profile.dutyStatus === 'online' && coarseAccuracy && !hasPriorAccurateFix
          ? null
          : profile.presenceExpiresAt,
      ...(profile.dutyStatus === 'online' ? { isReadyToGo: nextReadyToGo } : {}),
      ...(params.locationPermissionState ? { locationPermissionState: params.locationPermissionState } : {}),
      ...(shouldWriteCoords
        ? {
            latitude: params.latitude,
            longitude: params.longitude,
            locationAccuracyM: params.accuracyMeters ?? null,
            locationUpdatedAt: now,
            ...(params.locationPermissionState ? {} : { locationPermissionState: 'granted' }),
          }
        : {}),
    },
  });

  if (hasCoords && !coarseAccuracy) {
    await broadcastWorkerLocationToActiveBookings(profile.id, {
      status: 'LIVE',
      latitude: params.latitude!,
      longitude: params.longitude!,
      accuracyMeters: params.accuracyMeters ?? null,
    });
  }

  return updated;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getIstDayAndHHMM(date: Date): { dayOfWeek: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return {
    dayOfWeek: WEEKDAY_INDEX[weekday] ?? date.getDay(),
    hhmm: `${hour}:${minute}`,
  };
}

export async function findEligibleAdvanceWorkers(
  params: {
    requiredSkillId: string;
    allowedLevels?: WorkerLevel[];
    city: string;
    scheduledStartAt: Date;
    scheduledEndAt: Date;
    preferredWorkerId?: string;
    targetLat?: number;
    targetLng?: number;
  },
  db: DbClient = prisma
) {
  const allowedLevels =
    params.allowedLevels && params.allowedLevels.length > 0
      ? params.allowedLevels
      : [WorkerLevel.JUNIOR, WorkerLevel.SENIOR];
  const startIst = getIstDayAndHHMM(params.scheduledStartAt);
  const endIst = getIstDayAndHHMM(params.scheduledEndAt);
  const dayOfWeek = startIst.dayOfWeek;
  const startHHMM = startIst.hhmm;
  const endHHMM = endIst.hhmm;

  const candidates = await db.workerProfile.findMany({
    where: {
      ...(params.preferredWorkerId ? { id: params.preferredWorkerId } : {}),
      isApprovedWorker: true,
      user: { accountStatus: AccountStatus.ACTIVE },
      approvedSkills: {
        some: {
          skillId: params.requiredSkillId,
          approvalStatus: SkillApprovalStatus.ACTIVE,
          currentLevel: { in: allowedLevels },
        },
      },
    },
    include: {
      user: { select: { id: true, fullName: true, accountStatus: true, city: true } },
      approvedSkills: {
        where: { skillId: params.requiredSkillId, approvalStatus: SkillApprovalStatus.ACTIVE },
      },
      availabilitySlots: true,
      leaves: {
        where: {
          startDate: { lte: params.scheduledEndAt },
          endDate: { gte: params.scheduledStartAt },
        },
      },
      assignedBookings: {
        where: {
          status: {
            in: [
              BookingStatus.PENDING_WORKER_ACCEPTANCE,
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
          scheduledStartAt: { lt: params.scheduledEndAt },
          scheduledEndAt: { gt: params.scheduledStartAt },
        },
        select: { id: true },
      },
      bookingRequests: {
        where: {
          bookingMode: BookingMode.ADVANCE,
          status: WorkerRequestStatus.PENDING,
          expiresAt: { gt: new Date() },
          booking: {
            status: BookingStatus.PENDING_WORKER_ACCEPTANCE,
            scheduledStartAt: { lt: params.scheduledEndAt },
            scheduledEndAt: { gt: params.scheduledStartAt },
          },
        },
        select: { id: true },
      },
    },
  });

  const eligible: Array<{
    workerProfileId: string;
    userId: string;
    fullName: string;
    city: string;
    ratingAvg: number;
    completedBookingsCount: number;
    distanceKm: number | null;
    isSenior: boolean;
  }> = [];

  for (const w of candidates) {
    if (w.cooldownUntil && w.cooldownUntil > new Date()) continue;
    if (w.leaves.length > 0) continue;
    if (w.assignedBookings.length > 0 || w.bookingRequests.length > 0) continue;

    // If worker configured weekly availability slots, enforce matching day & shift window
    if (w.availabilitySlots.length > 0) {
      const slot = w.availabilitySlots.find((s) => s.dayOfWeek === dayOfWeek && s.isActive);
      if (!slot) continue;
      if (startHHMM < slot.startTime || endHHMM > slot.endTime) continue;
    }

    const distanceKm =
      params.targetLat !== undefined &&
      params.targetLng !== undefined &&
      w.latitude !== null &&
      w.longitude !== null
        ? haversineDistanceKm(w.latitude, w.longitude, params.targetLat, params.targetLng)
        : null;

    // Filter out workers in clearly unrelated cities (> 50 km away) if coordinates are known
    if (distanceKm !== null && distanceKm > 50) continue;
    if (distanceKm === null && w.city.trim().toLowerCase() !== params.city.trim().toLowerCase()) continue;

    eligible.push({
      workerProfileId: w.id,
      userId: w.userId,
      fullName: w.user.fullName,
      city: w.city,
      ratingAvg: w.ratingAvg,
      completedBookingsCount: w.completedBookingsCount,
      distanceKm,
      isSenior: w.approvedSkills.some((s) => s.currentLevel === WorkerLevel.SENIOR),
    });
  }

  eligible.sort((a, b) => {
    if (a.isSenior !== b.isSenior) return a.isSenior ? -1 : 1;
    if (b.ratingAvg !== a.ratingAvg) return b.ratingAvg - a.ratingAvg;
    if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    return b.completedBookingsCount - a.completedBookingsCount;
  });

  return eligible;
}

export async function queryBoundingBoxSeniorWorkers(
  params: {
    requiredSkillId: string;
    allowedLevels?: WorkerLevel[];
    targetLat: number;
    targetLng: number;
    radiusKm: number;
    excludeWorkerIds: string[];
    now: Date;
  },
  db: DbClient = prisma
) {
  const allowedLevels =
    params.allowedLevels && params.allowedLevels.length > 0
      ? params.allowedLevels
      : [WorkerLevel.JUNIOR, WorkerLevel.SENIOR];
  const box = computeBoundingBox(params.targetLat, params.targetLng, params.radiusKm);
  return db.workerProfile.findMany({
    where: {
      isApprovedWorker: true,
      dutyStatus: 'online',
      isReadyToGo: true,
      isOccupied: false,
      activeFastBookingId: null,
      presenceExpiresAt: { gt: params.now },
      latitude: { gte: box.minLat, lte: box.maxLat },
      longitude: { gte: box.minLng, lte: box.maxLng },
      ...(params.excludeWorkerIds.length > 0 ? { id: { notIn: params.excludeWorkerIds } } : {}),
      user: { accountStatus: AccountStatus.ACTIVE },
      approvedSkills: {
        some: {
          skillId: params.requiredSkillId,
          approvalStatus: SkillApprovalStatus.ACTIVE,
          currentLevel: { in: allowedLevels },
        },
      },
    },
    include: {
      user: { select: { id: true, fullName: true, accountStatus: true } },
      approvedSkills: {
        where: { skillId: params.requiredSkillId, approvalStatus: SkillApprovalStatus.ACTIVE },
      },
    },
  });
}
