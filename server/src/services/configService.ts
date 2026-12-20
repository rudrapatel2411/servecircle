import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { recordAdminAudit } from './auditService.js';

const configCache = new TtlCache<unknown>(20);
const CONFIG_CACHE_TTL_MS = 60_000;

export interface MatchingConfig {
  stageRadiiKm: number[];
  stageDurationsSec: number[];
  maxDeadlineSec: number;
  requestExpirySec: number;
  presenceFreshnessSec: number;
  gpsStaleWarningSec: number;
  workerOfflineEscalationSec: number;
  maxLocationAccuracyM: number;
  workerMoveThresholdM: number;
  workerUpdateIntervalMs: number;
  schedulerTickMs: number;
  requireLiveSocket?: boolean;
  arrivedCancelStrikeThreshold: number;
  arrivedCancelWindowDays: number;
  cooldownMinutesLevel1: number;
  cooldownMinutesLevel2: number;
  priorityPenaltyPerStrike: number;
  isDemoDefault: boolean;
}

export interface CommercialConfig {
  defaultCommissionPct: number;
  advanceDepositPct: number;
  cancellationFeeGraceMin: number;
  cancellationFeePct: number;
  arrivalCancelFeeInr: number;
  arrivalFeeWorkerSharePct: number;
  defaultWarrantyDays: number;
  damageCoverMaxInr: number;
  servePointsCashbackPct: number;
  otpExpiryMin: number;
  otpResendCooldownSec: number;
  otpMaxAttempts: number;
  otpLockMinutes: number;
  cashDueLimitInr: number;
  awaitingPaymentTimeoutMin: number;
  pendingAcceptanceTimeoutMin: number;
  fastAcceptedStartTimeoutMin: number;
  acceptedStartReminderMin: number;
  acceptedStartEscalationMin: number;
  acceptedStartTimeoutMin: number;
  advancePrepBufferMin: number;
  enRouteEtaGraceMin: number;
  enRouteTimeoutMin: number;
  arrivedStartWarningMin: number;
  arrivedStartTimeoutMin: number;
  inProgressMaxDurationMin: number;
  categoryMaxDurationHours: Record<string, number>;
  quotationExpiryMin: number;
  completedPaymentReminderMin: number;
  visitingFeeReminderHours: number[];
  visitingFeeDueRestrictDays: number;
  emergencyEscalationIntervalsMin: number[];
  isDemoDefault: boolean;
}

export const DEFAULT_CATEGORY_MAX_DURATION_HOURS: Record<string, number> = {
  'home-repairs': 3,
  'ac-repair': 4,
  'appliance-install': 4,
  'chimney-service': 4,
  'geyser-repair': 4,
  'water-purifier': 4,
  'cleaning-hygiene': 5,
  'furniture-decor': 6,
  'carpenter-visit': 6,
  'painter-pro': 12,
  waterproofing: 12,
  'seasonal-festive': 12,
  'packers-movers': 18,
  default: 8,
};

export const DEFAULT_MATCHING_CONFIG: MatchingConfig = {
  stageRadiiKm: [4, 8, 15],
  stageDurationsSec: [60, 75, 105],
  maxDeadlineSec: 240,
  requestExpirySec: 60,
  presenceFreshnessSec: 120,
  gpsStaleWarningSec: 300,
  workerOfflineEscalationSec: 600,
  maxLocationAccuracyM: 5000,
  workerMoveThresholdM: 25,
  workerUpdateIntervalMs: 25000,
  schedulerTickMs: 2000,
  requireLiveSocket: true,
  arrivedCancelStrikeThreshold: 2,
  arrivedCancelWindowDays: 30,
  cooldownMinutesLevel1: 60,
  cooldownMinutesLevel2: 1440,
  priorityPenaltyPerStrike: 25,
  isDemoDefault: true,
};

export const DEFAULT_COMMERCIAL_CONFIG: CommercialConfig = {
  defaultCommissionPct: 25,
  advanceDepositPct: 20,
  cancellationFeeGraceMin: 5,
  cancellationFeePct: 10,
  arrivalCancelFeeInr: 199,
  arrivalFeeWorkerSharePct: 85,
  defaultWarrantyDays: 7,
  damageCoverMaxInr: 10000,
  servePointsCashbackPct: 5,
  otpExpiryMin: 15,
  otpResendCooldownSec: 60,
  otpMaxAttempts: 5,
  otpLockMinutes: 10,
  cashDueLimitInr: 5000,
  awaitingPaymentTimeoutMin: 20,
  pendingAcceptanceTimeoutMin: 15,
  fastAcceptedStartTimeoutMin: 30,
  acceptedStartReminderMin: 12,
  acceptedStartEscalationMin: 20,
  acceptedStartTimeoutMin: 30,
  advancePrepBufferMin: 30,
  enRouteEtaGraceMin: 30,
  enRouteTimeoutMin: 120,
  arrivedStartWarningMin: 15,
  arrivedStartTimeoutMin: 30,
  inProgressMaxDurationMin: 480,
  categoryMaxDurationHours: DEFAULT_CATEGORY_MAX_DURATION_HOURS,
  quotationExpiryMin: 15,
  completedPaymentReminderMin: 1440,
  visitingFeeReminderHours: [24, 72, 144],
  visitingFeeDueRestrictDays: 7,
  emergencyEscalationIntervalsMin: [5, 10, 15],
  isDemoDefault: true,
};

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function getPlatformConfig<T>(key: string, fallback: T, db: DbClient = prisma): Promise<T> {
  if (db === prisma) {
    const cached = configCache.get(key);
    if (cached !== undefined) {
      return cached as T;
    }
  }
  const row = await db.platformConfig.findUnique({ where: { key } });
  const merged =
    !row || !row.value || typeof row.value !== 'object'
      ? fallback
      : ({ ...fallback, ...(row.value as Record<string, unknown>) } as T);
  if (db === prisma) {
    configCache.set(key, merged, CONFIG_CACHE_TTL_MS);
  }
  return merged;
}

export async function getMatchingConfig(db: DbClient = prisma): Promise<MatchingConfig> {
  return getPlatformConfig<MatchingConfig>('matching_config', DEFAULT_MATCHING_CONFIG, db);
}

export async function getCommercialConfig(db: DbClient = prisma): Promise<CommercialConfig> {
  return getPlatformConfig<CommercialConfig>('commercial_config', DEFAULT_COMMERCIAL_CONFIG, db);
}

export async function updatePlatformConfig(
  key: string,
  value: Prisma.InputJsonValue,
  adminId: string,
  description?: string
) {
  const prev = await prisma.platformConfig.findUnique({ where: { key } });
  const updated = await prisma.platformConfig.upsert({
    where: { key },
    update: {
      value,
      ...(description ? { description } : {}),
      updatedById: adminId,
    },
    create: {
      key,
      value,
      description: description || `Configured by Admin`,
      isDemoSetting: true,
      updatedById: adminId,
    },
  });

  configCache.del(key);

  await recordAdminAudit({
    adminId,
    action: 'PLATFORM_CONFIG_UPDATED',
    targetType: 'PlatformConfig',
    targetId: key,
    previousState: prev?.value as Prisma.InputJsonValue | undefined,
    newState: value,
  });

  return updated;
}
