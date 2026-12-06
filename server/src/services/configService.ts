import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { recordAdminAudit } from './auditService.js';

export interface MatchingConfig {
  stageRadiiKm: number[];
  stageDurationsSec: number[];
  maxDeadlineSec: number;
  requestExpirySec: number;
  presenceFreshnessSec: number;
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
  otpMaxAttempts: number;
  cashDueLimitInr: number;
  isDemoDefault: boolean;
}

export const DEFAULT_MATCHING_CONFIG: MatchingConfig = {
  stageRadiiKm: [4, 8, 15],
  stageDurationsSec: [45, 45, 60],
  maxDeadlineSec: 150,
  requestExpirySec: 60,
  presenceFreshnessSec: 120,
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
  otpMaxAttempts: 5,
  cashDueLimitInr: 5000,
  isDemoDefault: true,
};

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function getPlatformConfig<T>(key: string, fallback: T, db: DbClient = prisma): Promise<T> {
  const row = await db.platformConfig.findUnique({ where: { key } });
  if (!row || !row.value || typeof row.value !== 'object') {
    return fallback;
  }
  return { ...fallback, ...(row.value as Record<string, unknown>) } as T;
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
