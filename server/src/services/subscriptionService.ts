import {
  BookingMode,
  Prisma,
  SubscriptionStatus,
  SubscriptionTier,
  WorkerLevel,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { TtlCache } from '../lib/ttlCache.js';
import { getCommercialConfig } from './configService.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const activeSubCache = new TtlCache<{
  plan: any;
  subscription: any;
  expiredDuringCheck: boolean;
}>(500);
const ACTIVE_SUB_TTL_MS = 30_000;

export function invalidateCustomerSubscriptionCache(userId?: string) {
  if (userId) activeSubCache.del(userId);
  else activeSubCache.clear();
}

export interface ResolvedPlanEntitlement {
  planCode: SubscriptionTier;
  planName: string;
  subscriptionId: string | null;
  subscriptionStatus: SubscriptionStatus | 'DEFAULT_FREE';
  expiresAt: string | null;
  expiredDuringCheck: boolean;
  canAccessService: boolean;
  accessDeniedReason: string | null;
  allowFast: boolean;
  fastDeniedReason: string | null;
  allowAdvance: boolean;
  advanceDeniedReason: string | null;
  ultraFastUnlocked: boolean;
  matchingPriority: number;
  allowSeniorPreference: boolean;
  allowJuniorWorkers: boolean;
  discountPct: number;
  platformFeePct: number;
  warrantyDays: number;
  supportTier: string;
  isDemoPlan: boolean;
}

export interface EvaluatedBookingQuote {
  service: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    categoryId: string;
    categorySlug: string;
    categoryName: string;
    requiredSkillId: string;
    requiredSkillName: string;
    basePrice: number;
    standardPrice: number;
    premiumPrice: number;
    defaultBookingMode: BookingMode;
    isAdvanceOriented: boolean;
    isEmergencyEligible: boolean;
    estimatedDurationMin: number;
    workflowKey: string;
    workflowConfig: unknown;
  };
  entitlement: ResolvedPlanEntitlement;
  pricing: {
    serviceTier: 'standard' | 'premium';
    baseAmount: number;
    requirementsDelta: number;
    discountAmount: number;
    platformFee: number;
    totalAmount: number;
    advanceDepositRequired: number;
    commissionPctDemo: number;
    isDemoPricing: boolean;
  };
  snapshot: Prisma.InputJsonValue;
}

/**
 * Reads customer's active subscription from PostgreSQL.
 * If an ACTIVE subscription row has passed expiresAt, lazily expires it and falls back to FREE.
 */
export async function getActiveCustomerSubscription(userId: string, db: DbClient = prisma) {
  const load = async () => {
    const now = new Date();
    const activeSub = await db.customerSubscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    if (activeSub && activeSub.expiresAt <= now) {
      await db.customerSubscription.update({
        where: { id: activeSub.id },
        data: { status: SubscriptionStatus.EXPIRED },
      });

      const freePlan = await db.subscriptionPlan.findUnique({
        where: { code: SubscriptionTier.FREE },
      });
      if (!freePlan) {
        throw new AppError(500, 'FREE subscription plan is not configured', 'PLAN_MISSING');
      }

      return {
        plan: freePlan,
        subscription: null,
        expiredDuringCheck: true,
      };
    }

    if (activeSub) {
      return {
        plan: activeSub.plan,
        subscription: activeSub,
        expiredDuringCheck: false,
      };
    }

    const freePlan = await db.subscriptionPlan.findUnique({
      where: { code: SubscriptionTier.FREE },
    });
    if (!freePlan) {
      throw new AppError(500, 'FREE subscription plan is not configured', 'PLAN_MISSING');
    }

    return {
      plan: freePlan,
      subscription: null,
      expiredDuringCheck: false,
    };
  };

  if (db !== prisma) {
    return load();
  }
  return activeSubCache.getOrSet(userId, ACTIVE_SUB_TTL_MS, load);
}

export async function evaluateServiceEligibility(
  params: {
    userId: string;
    serviceSlugOrId: string;
    serviceTier?: 'standard' | 'premium';
    requirementsDelta?: number;
    requestedMode?: BookingMode;
    preferredWorkerLevel?: WorkerLevel | null;
    isEmergency?: boolean;
  },
  db: DbClient = prisma
): Promise<EvaluatedBookingQuote> {
  const service = await db.serviceCatalogItem.findFirst({
    where: {
      isActive: true,
      OR: [{ slug: params.serviceSlugOrId }, { id: params.serviceSlugOrId }],
    },
    include: {
      category: true,
      requiredSkill: true,
    },
  });

  if (!service) {
    throw new AppError(404, `Service "${params.serviceSlugOrId}" not found or inactive`, 'SERVICE_NOT_FOUND');
  }

  const { plan, subscription, expiredDuringCheck } = await getActiveCustomerSubscription(params.userId, db);
  const commercialCfg = await getCommercialConfig(db);

  const override = await db.planServiceEntitlement.findUnique({
    where: {
      planId_serviceId: {
        planId: plan.id,
        serviceId: service.id,
      },
    },
  });

  const isEmergencyBypass = Boolean(params.isEmergency);
  const canAccessService = isEmergencyBypass ? true : override ? override.canAccessService : true;
  const allowFast = isEmergencyBypass
    ? true
    : canAccessService
    ? override
      ? override.allowFast
      : plan.defaultAllowFast && service.allowFast
    : false;
  const allowAdvance = canAccessService
    ? override
      ? override.allowAdvance
      : plan.defaultAllowAdvance && service.allowAdvance
    : false;

  const ultraFastUnlocked = Boolean(
    plan.code === SubscriptionTier.ULTRA &&
      service.isAdvanceOriented &&
      override?.ultraFastUnlocked &&
      allowFast
  );

  const matchingPriority = override?.matchingPriorityOverride ?? plan.matchingPriority;
  const allowSeniorPreference = override?.allowSeniorPreferenceOverride ?? plan.allowSeniorPreference;
  const allowJuniorWorkers = !allowSeniorPreference;
  const discountPct = override?.discountPctOverride ?? plan.discountPct;
  const platformFeePct = override?.platformFeePctOverride ?? plan.platformFeePct;
  const warrantyDays = override?.warrantyDaysOverride ?? plan.warrantyDays;

  let accessDeniedReason: string | null = null;
  if (!canAccessService) {
    accessDeniedReason =
      override?.notes ||
      `${service.name} is not included in the ${plan.name} plan. Upgrade your subscription to access this service.`;
  }

  let fastDeniedReason: string | null = null;
  if (!allowFast) {
    if (!canAccessService) {
      fastDeniedReason = accessDeniedReason;
    } else if (service.isAdvanceOriented) {
      fastDeniedReason =
        plan.code === SubscriptionTier.ULTRA
          ? `${service.name} requires advance scheduling and is not enabled for Ultra FAST dispatch.`
          : `${service.name} defaults to ADVANCE scheduling on ${plan.name}. Ultra members can use FAST where Ultra FAST entitlement is enabled.`;
    } else {
      fastDeniedReason = `FAST booking is not permitted for ${service.name} on the ${plan.name} plan.`;
    }
  }

  let advanceDeniedReason: string | null = null;
  if (!allowAdvance) {
    advanceDeniedReason = !canAccessService
      ? accessDeniedReason
      : `${service.name} is an immediate on-demand FAST service and is not available for ADVANCE scheduling.`;
  }

  const serviceTier = params.serviceTier === 'premium' ? 'premium' : 'standard';
  const baseAmount = serviceTier === 'premium' ? service.premiumPrice : service.standardPrice;
  const requirementsDelta = Math.max(0, Math.round(params.requirementsDelta || 0));
  const subtotal = baseAmount + requirementsDelta;
  const discountAmount = Math.round((subtotal * discountPct) / 100);
  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const platformFee = Math.round((discountedSubtotal * platformFeePct) / 100);
  const totalAmount = discountedSubtotal + platformFee;
  const advanceDepositRequired = Math.max(
    1,
    Math.round((totalAmount * commercialCfg.advanceDepositPct) / 100)
  );

  if (params.requestedMode && !canAccessService) {
    throw new AppError(
      403,
      accessDeniedReason || 'This service is not included in your current subscription plan.',
      'SERVICE_PLAN_RESTRICTED',
      {
        planCode: plan.code,
        requestedMode: params.requestedMode,
        canAccessService: false,
      }
    );
  }

  if (params.requestedMode === BookingMode.FAST && !allowFast) {
    throw new AppError(
      403,
      fastDeniedReason || 'FAST booking is not eligible for your current subscription plan.',
      expiredDuringCheck ? 'SUBSCRIPTION_EXPIRED_MODE_DENIED' : 'MODE_NOT_ELIGIBLE',
      {
        planCode: plan.code,
        requestedMode: BookingMode.FAST,
        allowFast,
        allowAdvance,
        expiredDuringCheck,
      }
    );
  }

  if (params.requestedMode === BookingMode.ADVANCE && !allowAdvance) {
    throw new AppError(
      403,
      advanceDeniedReason || 'ADVANCE booking is not eligible for your current subscription plan.',
      expiredDuringCheck ? 'SUBSCRIPTION_EXPIRED_MODE_DENIED' : 'MODE_NOT_ELIGIBLE',
      {
        planCode: plan.code,
        requestedMode: BookingMode.ADVANCE,
        allowFast,
        allowAdvance,
        expiredDuringCheck,
      }
    );
  }

  if (params.preferredWorkerLevel === WorkerLevel.SENIOR && !allowSeniorPreference) {
    throw new AppError(
      403,
      `Senior worker preference is available on Pro and Ultra plans (current plan: ${plan.name}).`,
      'SENIOR_PREFERENCE_NOT_ELIGIBLE'
    );
  }

  const entitlement: ResolvedPlanEntitlement = {
    planCode: plan.code,
    planName: plan.name,
    subscriptionId: subscription?.id ?? null,
    subscriptionStatus: subscription ? subscription.status : 'DEFAULT_FREE',
    expiresAt: subscription ? subscription.expiresAt.toISOString() : null,
    expiredDuringCheck,
    canAccessService,
    accessDeniedReason,
    allowFast,
    fastDeniedReason,
    allowAdvance,
    advanceDeniedReason,
    ultraFastUnlocked,
    matchingPriority,
    allowSeniorPreference,
    allowJuniorWorkers,
    discountPct,
    platformFeePct,
    warrantyDays,
    supportTier: plan.supportTier,
    isDemoPlan: plan.isDemoPlan,
  };

  const snapshot: Prisma.InputJsonValue = {
    capturedAt: new Date().toISOString(),
    planCode: entitlement.planCode,
    planName: entitlement.planName,
    subscriptionId: entitlement.subscriptionId,
    subscriptionExpiresAt: entitlement.expiresAt,
    allowFast,
    allowAdvance,
    ultraFastUnlocked,
    matchingPriority,
    allowSeniorPreference,
    allowJuniorWorkers,
    discountPct,
    platformFeePct,
    warrantyDays,
    supportTier: plan.supportTier,
    commissionPctDemo: commercialCfg.defaultCommissionPct,
    advanceDepositPctDemo: commercialCfg.advanceDepositPct,
    isDemo: true,
  };

  return {
    service: {
      id: service.id,
      slug: service.slug,
      name: service.name,
      description: service.description,
      categoryId: service.categoryId,
      categorySlug: service.category.slug,
      categoryName: service.category.name,
      requiredSkillId: service.requiredSkillId,
      requiredSkillName: service.requiredSkill.name,
      basePrice: service.basePrice,
      standardPrice: service.standardPrice,
      premiumPrice: service.premiumPrice,
      defaultBookingMode: service.defaultBookingMode,
      isAdvanceOriented: service.isAdvanceOriented,
      isEmergencyEligible: service.isEmergencyEligible,
      estimatedDurationMin: service.estimatedDurationMin,
      workflowKey: service.workflowKey,
      workflowConfig: service.workflowConfig,
    },
    entitlement,
    pricing: {
      serviceTier,
      baseAmount,
      requirementsDelta,
      discountAmount,
      platformFee,
      totalAmount,
      advanceDepositRequired,
      commissionPctDemo: commercialCfg.defaultCommissionPct,
      isDemoPricing: true,
    },
    snapshot,
  };
}

export async function switchCustomerSubscription(params: {
  userId: string;
  planCode: SubscriptionTier;
  durationDays?: number;
  switchReason?: string;
}) {
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { code: params.planCode },
  });
  if (!plan || !plan.isActive) {
    throw new AppError(404, `Subscription plan ${params.planCode} not found`, 'PLAN_NOT_FOUND');
  }

  const days = params.durationDays ?? plan.durationDays;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(async (tx) => {
    await tx.customerSubscription.updateMany({
      where: { userId: params.userId, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
    });

    return tx.customerSubscription.create({
      data: {
        userId: params.userId,
        planId: plan.id,
        status: SubscriptionStatus.ACTIVE,
        expiresAt,
        isDemo: true,
        switchReason: params.switchReason || `Demo plan switch to ${plan.name}`,
      },
      include: { plan: true },
    });
  });
  invalidateCustomerSubscriptionCache(params.userId);
  return created;
}

export const JUNIOR_TO_SENIOR_JOB_THRESHOLD = 10;

/**
 * Single source of truth for which worker levels can serve a booking based on
 * the customer's immutable subscriptionSnapshot (and optional preferredWorkerLevel).
 * - FREE & PLUS (allowSeniorPreference = false / allowJuniorWorkers = true): [JUNIOR, SENIOR]
 * - PRO & ULTRA (allowSeniorPreference = true / allowJuniorWorkers = false): [SENIOR]
 */
export function getAllowedWorkerLevelsFromSnapshot(
  subscriptionSnapshot: unknown,
  preferredWorkerLevel?: WorkerLevel | null
): WorkerLevel[] {
  if (preferredWorkerLevel === WorkerLevel.SENIOR) {
    return [WorkerLevel.SENIOR];
  }
  const snap =
    subscriptionSnapshot && typeof subscriptionSnapshot === 'object'
      ? (subscriptionSnapshot as Record<string, unknown>)
      : {};
  if (typeof snap.allowJuniorWorkers === 'boolean') {
    return snap.allowJuniorWorkers ? [WorkerLevel.JUNIOR, WorkerLevel.SENIOR] : [WorkerLevel.SENIOR];
  }
  if (typeof snap.allowSeniorPreference === 'boolean') {
    return snap.allowSeniorPreference ? [WorkerLevel.SENIOR] : [WorkerLevel.JUNIOR, WorkerLevel.SENIOR];
  }
  const planCode = String(snap.planCode || SubscriptionTier.FREE).toUpperCase();
  if (planCode === SubscriptionTier.PRO || planCode === SubscriptionTier.ULTRA) {
    return [WorkerLevel.SENIOR];
  }
  return [WorkerLevel.JUNIOR, WorkerLevel.SENIOR];
}

export async function expireCustomerSubscriptionNow(userId: string) {
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.customerSubscription.updateMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      data: {
        status: SubscriptionStatus.EXPIRED,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    return { expiredCount: updated.count };
  });
  invalidateCustomerSubscriptionCache(userId);
  return result;
}
