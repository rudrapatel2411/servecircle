import crypto from 'node:crypto';
import {
  BookingMode,
  BookingStatus,
  Prisma,
  SubscriptionBillingCycle,
  SubscriptionStatus,
  SubscriptionTier,
  WalletTransactionType,
  WorkerLevel,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { TtlCache } from '../lib/ttlCache.js';
import { getCommercialConfig } from './configService.js';
import { getOrCreateCustomerWallet } from './walletService.js';
import {
  MAX_SUBSCRIPTION_COUPON_PCT,
  redeemSubscriptionCouponInTx,
} from './couponService.js';
import { recordAdminAudit } from './auditService.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const activeSubCache = new TtlCache<{
  plan: any;
  subscription: any;
  expiredDuringCheck: boolean;
  daysRemaining: number | null;
  totalDurationDays: number | null;
  progressPct: number;
  isExpiringSoon: boolean;
  monthlySavingsUsedInr: number;
}>(500);
const ACTIVE_SUB_TTL_MS = 30_000;
const serviceBySlugCache = new TtlCache<any>(250);
const planByCodeCache = new TtlCache<any>(16);
const entitlementCache = new TtlCache<any>(400);
const CATALOG_META_TTL_MS = 5 * 60_000;
const ENTITLEMENT_TTL_MS = 2 * 60_000;

export function invalidateCustomerSubscriptionCache(userId?: string) {
  if (userId) activeSubCache.del(userId);
  else activeSubCache.clear();
}

export function invalidateSubscriptionConfigCaches() {
  serviceBySlugCache.clear();
  planByCodeCache.clear();
  entitlementCache.clear();
  activeSubCache.clear();
}

export const BILLING_CYCLE_META: Record<
  SubscriptionBillingCycle,
  { months: number; label: string; shortLabel: string; maxCouponPct: number }
> = {
  MONTHLY: {
    months: 1,
    label: '1 Month',
    shortLabel: '1M',
    maxCouponPct: MAX_SUBSCRIPTION_COUPON_PCT.MONTHLY,
  },
  HALF_YEARLY: {
    months: 6,
    label: '6 Months',
    shortLabel: '6M',
    maxCouponPct: MAX_SUBSCRIPTION_COUPON_PCT.HALF_YEARLY,
  },
  YEARLY: {
    months: 12,
    label: '1 Year',
    shortLabel: '1Y',
    maxCouponPct: MAX_SUBSCRIPTION_COUPON_PCT.YEARLY,
  },
};

/** Real calendar-month addition with safe end-of-month clamping (e.g., Jan 31 + 1m -> Feb 28/29). */
export function addCalendarMonths(baseDate: Date, months: number): Date {
  const result = new Date(baseDate.getTime());
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const daysInTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(originalDay, daysInTargetMonth));
  return result;
}

export function computeDaysRemaining(expiresAt: Date | null): number | null {
  if (!expiresAt) return null;
  const diffMs = expiresAt.getTime() - Date.now();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 86_400_000);
}

export function getPlanPriceForCycle(
  plan: {
    code: SubscriptionTier;
    monthlyPriceInr: number;
    sixMonthPriceInr?: number;
    yearlyPriceInr?: number;
  },
  cycle: SubscriptionBillingCycle
) {
  const meta = BILLING_CYCLE_META[cycle];
  if (plan.code === SubscriptionTier.FREE || plan.monthlyPriceInr <= 0) {
    return {
      cycle,
      label: meta.label,
      months: meta.months,
      amountInr: 0,
      monthlyEquivalentInr: 0,
      compareAtInr: 0,
      savingsInr: 0,
      savingsPct: 0,
      maxCouponPct: 0,
    };
  }
  const sixMonth =
    plan.sixMonthPriceInr && plan.sixMonthPriceInr > 0
      ? plan.sixMonthPriceInr
      : Math.round(plan.monthlyPriceInr * 6 * 0.84);
  const yearly =
    plan.yearlyPriceInr && plan.yearlyPriceInr > 0
      ? plan.yearlyPriceInr
      : Math.round(plan.monthlyPriceInr * 12 * 0.72);
  const amountInr =
    cycle === SubscriptionBillingCycle.YEARLY
      ? yearly
      : cycle === SubscriptionBillingCycle.HALF_YEARLY
      ? sixMonth
      : plan.monthlyPriceInr;
  const compareAtInr = plan.monthlyPriceInr * meta.months;
  const savingsInr = Math.max(0, compareAtInr - amountInr);
  const savingsPct = compareAtInr > 0 ? Math.round((savingsInr / compareAtInr) * 100) : 0;
  return {
    cycle,
    label: meta.label,
    months: meta.months,
    amountInr,
    monthlyEquivalentInr: Math.round(amountInr / meta.months),
    compareAtInr,
    savingsInr,
    savingsPct,
    maxCouponPct: meta.maxCouponPct,
  };
}

export function decoratePlanWithCyclePricing<
  T extends {
    code: SubscriptionTier;
    monthlyPriceInr: number;
    sixMonthPriceInr?: number;
    yearlyPriceInr?: number;
    perks?: unknown;
  }
>(plan: T) {
  return {
    ...plan,
    benefitsJson: Array.isArray(plan.perks) ? plan.perks : [],
    cyclePricing: {
      MONTHLY: getPlanPriceForCycle(plan, SubscriptionBillingCycle.MONTHLY),
      HALF_YEARLY: getPlanPriceForCycle(plan, SubscriptionBillingCycle.HALF_YEARLY),
      YEARLY: getPlanPriceForCycle(plan, SubscriptionBillingCycle.YEARLY),
    },
  };
}

function generateSubPaymentRef(): string {
  const yr = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SC-SUB-${yr}-${suffix}`;
}

export interface ResolvedPlanEntitlement {
  planCode: SubscriptionTier;
  planName: string;
  subscriptionId: string | null;
  subscriptionStatus: SubscriptionStatus | 'DEFAULT_FREE';
  expiresAt: string | null;
  daysRemaining: number | null;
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
  maxDiscountPerBookingInr: number;
  monthlyDiscountCapInr: number;
  monthlySavingsUsedInr: number;
  minOrderForDiscountInr: number;
  platformFeePct: number;
  platformFeeCapInr: number;
  cashbackPct: number;
  cashbackCapInr: number;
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

async function getMonthlySavingsUsedInr(userId: string, db: DbClient = prisma): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const agg = await db.booking.aggregate({
    where: {
      customerId: userId,
      status: { not: BookingStatus.CANCELLED },
      createdAt: { gte: monthStart },
    },
    _sum: { discountAmount: true },
  });
  return Math.max(0, agg._sum.discountAmount ?? 0);
}

/**
 * Reads customer's active subscription from PostgreSQL.
 * If an ACTIVE subscription row has passed expiresAt, lazily expires it and falls back to FREE.
 */
export async function getActiveCustomerSubscription(userId: string, db: DbClient = prisma) {
  const load = async () => {
    const now = new Date();
    const [activeSub, monthlySavingsUsedInr] = await Promise.all([
      db.customerSubscription.findFirst({
        where: { userId, status: SubscriptionStatus.ACTIVE },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      }),
      getMonthlySavingsUsedInr(userId, db),
    ]);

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
        plan: decoratePlanWithCyclePricing(freePlan),
        subscription: null,
        expiredDuringCheck: true,
        daysRemaining: null,
        totalDurationDays: null,
        progressPct: 0,
        isExpiringSoon: false,
        monthlySavingsUsedInr,
      };
    }

    if (activeSub) {
      const isFree = activeSub.plan.code === SubscriptionTier.FREE;
      const daysRemaining = isFree ? null : computeDaysRemaining(activeSub.expiresAt);
      const totalMs = Math.max(1, activeSub.expiresAt.getTime() - activeSub.startedAt.getTime());
      const elapsedMs = Math.max(0, Math.min(totalMs, now.getTime() - activeSub.startedAt.getTime()));
      const totalDurationDays = isFree ? null : Math.max(1, Math.round(totalMs / 86_400_000));
      const progressPct = isFree ? 0 : Math.min(100, Math.round((elapsedMs / totalMs) * 100));

      return {
        plan: decoratePlanWithCyclePricing(activeSub.plan),
        subscription: {
          ...activeSub,
          daysRemaining,
          totalDurationDays,
          progressPct,
        },
        expiredDuringCheck: false,
        daysRemaining,
        totalDurationDays,
        progressPct,
        isExpiringSoon: daysRemaining !== null && daysRemaining <= 7,
        monthlySavingsUsedInr,
      };
    }

    const freePlan =
      db === prisma
        ? await planByCodeCache.getOrSet(SubscriptionTier.FREE, CATALOG_META_TTL_MS, () =>
            db.subscriptionPlan.findUnique({ where: { code: SubscriptionTier.FREE } })
          )
        : await db.subscriptionPlan.findUnique({ where: { code: SubscriptionTier.FREE } });
    if (!freePlan) {
      throw new AppError(500, 'FREE subscription plan is not configured', 'PLAN_MISSING');
    }

    return {
      plan: decoratePlanWithCyclePricing(freePlan),
      subscription: null,
      expiredDuringCheck: false,
      daysRemaining: null,
      totalDurationDays: null,
      progressPct: 0,
      isExpiringSoon: false,
      monthlySavingsUsedInr,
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
  const loadService = () =>
    db.serviceCatalogItem.findFirst({
      where: {
        isActive: true,
        OR: [{ slug: params.serviceSlugOrId }, { id: params.serviceSlugOrId }],
      },
      include: {
        category: true,
        requiredSkill: true,
      },
    });

  const [service, activeSub, commercialCfg] = await Promise.all([
    db === prisma
      ? serviceBySlugCache.getOrSet(params.serviceSlugOrId, CATALOG_META_TTL_MS, loadService)
      : loadService(),
    getActiveCustomerSubscription(params.userId, db),
    getCommercialConfig(db),
  ]);

  if (!service) {
    throw new AppError(
      404,
      `Service "${params.serviceSlugOrId}" not found or inactive`,
      'SERVICE_NOT_FOUND'
    );
  }

  const {
    plan,
    subscription,
    expiredDuringCheck,
    daysRemaining,
    monthlySavingsUsedInr,
  } = activeSub;

  const entKey = `${plan.id}:${service.id}`;
  const loadOverride = () =>
    db.planServiceEntitlement.findUnique({
      where: {
        planId_serviceId: {
          planId: plan.id,
          serviceId: service.id,
        },
      },
    });
  const override =
    db === prisma
      ? await entitlementCache.getOrSet(entKey, ENTITLEMENT_TTL_MS, loadOverride)
      : await loadOverride();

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
  const maxDiscountPerBookingInr = plan.maxDiscountPerBookingInr ?? 0;
  const monthlyDiscountCapInr = plan.monthlyDiscountCapInr ?? 0;
  const minOrderForDiscountInr = plan.minOrderForDiscountInr ?? 299;
  const platformFeeCapInr = plan.platformFeeCapInr ?? 0;
  const cashbackPct = plan.cashbackPct ?? commercialCfg.servePointsCashbackPct ?? 1;
  const cashbackCapInr = plan.cashbackCapInr ?? 50;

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

  // Loss-proof plan discount: min order threshold + per-booking cap + monthly cap
  let discountAmount = 0;
  if (discountPct > 0 && subtotal >= minOrderForDiscountInr) {
    discountAmount = Math.round((subtotal * discountPct) / 100);
    if (maxDiscountPerBookingInr > 0) {
      discountAmount = Math.min(discountAmount, maxDiscountPerBookingInr);
    }
    if (monthlyDiscountCapInr > 0) {
      const remainingMonthlyAllowance = Math.max(0, monthlyDiscountCapInr - monthlySavingsUsedInr);
      discountAmount = Math.min(discountAmount, remainingMonthlyAllowance);
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  let platformFee = Math.round((discountedSubtotal * platformFeePct) / 100);
  if (platformFeeCapInr > 0) {
    platformFee = Math.min(platformFee, platformFeeCapInr);
  }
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
    daysRemaining,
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
    maxDiscountPerBookingInr,
    monthlyDiscountCapInr,
    monthlySavingsUsedInr,
    minOrderForDiscountInr,
    platformFeePct,
    platformFeeCapInr,
    cashbackPct,
    cashbackCapInr,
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
    maxDiscountPerBookingInr,
    monthlyDiscountCapInr,
    minOrderForDiscountInr,
    platformFeePct,
    platformFeeCapInr,
    cashbackPct,
    cashbackCapInr,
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

/**
 * Full Demo Checkout for paid plans (1 Month, 6 Months, 1 Year) with:
 * - Offer code validation & race-safe redemption
 * - Wallet / UPI / Card demo payment methods
 * - Simulated SUCCESS / FAIL outcome (FAIL logs receipt without activating plan!)
 * - Smart renewal stacking (extending same active plan preserves remaining days!)
 */
export async function checkoutCustomerSubscription(params: {
  userId: string;
  planCode: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  method: 'WALLET_DEMO' | 'UPI_DEMO' | 'CARD_DEMO';
  simulateOutcome?: 'SUCCESS' | 'FAIL';
  couponCode?: string;
  failureReason?: string;
}) {
  if (params.planCode === SubscriptionTier.FREE) {
    const sub = await switchCustomerSubscription({
      userId: params.userId,
      planCode: SubscriptionTier.FREE,
      switchReason: 'Switched back to Free plan',
    });
    return {
      success: true,
      isFreeSwitch: true,
      subscription: sub,
      activePlan: decoratePlanWithCyclePricing(sub.plan),
      payment: null,
      message: 'Switched to Free plan.',
    };
  }

  const plan = await prisma.subscriptionPlan.findUnique({ where: { code: params.planCode } });
  if (!plan || !plan.isActive) {
    throw new AppError(404, `Subscription plan ${params.planCode} not found`, 'PLAN_NOT_FOUND');
  }

  const pricing = getPlanPriceForCycle(plan, params.billingCycle);
  const transactionRef = generateSubPaymentRef();
  const outcome = params.simulateOutcome === 'FAIL' ? 'FAIL' : 'SUCCESS';
  const normalizedCode = params.couponCode?.trim().toUpperCase() || '';

  if (outcome === 'FAIL') {
    const failedPayment = await prisma.subscriptionPayment.create({
      data: {
        userId: params.userId,
        planId: plan.id,
        billingCycle: params.billingCycle,
        originalAmountInr: pricing.amountInr,
        discountAmountInr: 0,
        paidAmountInr: pricing.amountInr,
        couponCode: normalizedCode || null,
        method: params.method,
        status: 'FAILED',
        failureReason:
          params.failureReason?.trim() ||
          `Simulated ${params.method.replace('_DEMO', '')} demo payment failure`,
        transactionRef,
        isDemo: true,
      },
      include: { plan: { select: { code: true, name: true } } },
    });

    return {
      success: false,
      status: 'FAILED',
      payment: failedPayment,
      message: 'Demo payment failed. Your current plan was not changed and no amount was deducted.',
    };
  }

  const result = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const currentActive = await tx.customerSubscription.findFirst({
      where: {
        userId: params.userId,
        status: SubscriptionStatus.ACTIVE,
        expiresAt: { gt: now },
      },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });

    const isSamePlanRenewal = currentActive && currentActive.plan.code === plan.code;
    const baseStart = isSamePlanRenewal ? currentActive.expiresAt : now;
    const expiresAt = addCalendarMonths(baseStart, pricing.months);

    // Cancel previous active subscription row cleanly
    await tx.customerSubscription.updateMany({
      where: { userId: params.userId, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.CANCELLED, cancelledAt: now },
    });

    // Create new subscription row first (so coupon redemption can link subscriptionId)
    const sub = await tx.customerSubscription.create({
      data: {
        userId: params.userId,
        planId: plan.id,
        status: SubscriptionStatus.ACTIVE,
        billingCycle: params.billingCycle,
        originalAmountInr: pricing.amountInr,
        discountAmountInr: 0,
        paidAmountInr: pricing.amountInr,
        paymentMethod: params.method,
        paymentStatus: 'PAID',
        paymentRef: transactionRef,
        startedAt: now,
        expiresAt,
        isDemo: true,
        switchReason: isSamePlanRenewal
          ? `Renewed ${plan.name} (${pricing.label}) — remaining days preserved`
          : `Purchased ${plan.name} (${pricing.label}) via ${params.method.replace('_DEMO', '')}`,
      },
      include: { plan: true },
    });

    let discountAmountInr = 0;
    let appliedCouponCode: string | null = null;
    if (normalizedCode) {
      const redeemed = await redeemSubscriptionCouponInTx(tx, {
        code: normalizedCode,
        customerId: params.userId,
        subscriptionId: sub.id,
        planCode: plan.code,
        billingCycle: params.billingCycle,
        baseAmountInr: pricing.amountInr,
      });
      discountAmountInr = redeemed.discountAmount;
      appliedCouponCode = redeemed.couponCode;
    }

    const finalPaidAmount = Math.max(1, pricing.amountInr - discountAmountInr);

    if (params.method === 'WALLET_DEMO') {
      const baseWallet = await getOrCreateCustomerWallet(params.userId, tx);
      await tx.$queryRaw`SELECT "id" FROM "customer_wallets" WHERE "id" = ${baseWallet.id} FOR UPDATE`;
      const wallet = await tx.customerWallet.findUniqueOrThrow({ where: { id: baseWallet.id } });
      if (wallet.balance < finalPaidAmount) {
        throw new AppError(
          400,
          `Insufficient wallet balance (Available: ₹${wallet.balance}, Required: ₹${finalPaidAmount}). Please top up or choose UPI/Card.`,
          'INSUFFICIENT_WALLET_BALANCE'
        );
      }

      const nextBalance = wallet.balance - finalPaidAmount;
      await tx.customerWallet.update({
        where: { id: wallet.id },
        data: { balance: nextBalance },
      });

      await tx.walletTransaction.create({
        data: {
          walletId: wallet.id,
          type: WalletTransactionType.SUBSCRIPTION_PAYMENT,
          amount: -finalPaidAmount,
          balanceAfter: nextBalance,
          description: `${plan.name} Membership (${pricing.label})${appliedCouponCode ? ` · Offer ${appliedCouponCode}` : ''}`,
          method: 'WALLET_DEMO',
        },
      });
    }

    const updatedSub = await tx.customerSubscription.update({
      where: { id: sub.id },
      data: {
        discountAmountInr,
        paidAmountInr: finalPaidAmount,
        couponCode: appliedCouponCode,
      },
      include: { plan: true },
    });

    const payment = await tx.subscriptionPayment.create({
      data: {
        userId: params.userId,
        planId: plan.id,
        subscriptionId: updatedSub.id,
        billingCycle: params.billingCycle,
        originalAmountInr: pricing.amountInr,
        discountAmountInr,
        paidAmountInr: finalPaidAmount,
        couponCode: appliedCouponCode,
        method: params.method,
        status: 'SUCCESS',
        transactionRef,
        isDemo: true,
      },
      include: { plan: { select: { code: true, name: true } } },
    });

    await tx.notification.create({
      data: {
        userId: params.userId,
        type: 'SUBSCRIPTION_ACTIVATED',
        title: `${plan.name} Plan ${isSamePlanRenewal ? 'Renewed' : 'Activated'}!`,
        message: `Your ${plan.name} (${pricing.label}) membership is active until ${expiresAt.toLocaleDateString('en-IN')}. Paid ₹${finalPaidAmount}${appliedCouponCode ? ` with offer ${appliedCouponCode}` : ''}.`,
        actionUrl: '/customer/subscriptions',
      },
    });

    return {
      subscription: updatedSub,
      payment,
      isSamePlanRenewal,
      daysRemaining: computeDaysRemaining(expiresAt),
    };
  });

  invalidateCustomerSubscriptionCache(params.userId);

  return {
    success: true,
    status: 'SUCCESS',
    subscription: {
      ...result.subscription,
      daysRemaining: result.daysRemaining,
    },
    activePlan: decoratePlanWithCyclePricing(result.subscription.plan),
    payment: result.payment,
    isRenewal: result.isSamePlanRenewal,
    daysRemaining: result.daysRemaining,
    message: result.isSamePlanRenewal
      ? `${plan.name} plan renewed! Valid until ${result.subscription.expiresAt.toLocaleDateString('en-IN')}.`
      : `${plan.name} (${pricing.label}) activated until ${result.subscription.expiresAt.toLocaleDateString('en-IN')}!`,
  };
}

export async function getCustomerSubscriptionHistory(userId: string) {
  const [payments, subscriptions] = await Promise.all([
    prisma.subscriptionPayment.findMany({
      where: { userId },
      include: { plan: { select: { code: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.customerSubscription.findMany({
      where: { userId },
      include: { plan: { select: { code: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  ]);
  return { payments, subscriptions };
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
        paymentMethod: params.planCode === SubscriptionTier.FREE ? 'FREE' : 'DEMO_SWITCH',
        paymentStatus: params.planCode === SubscriptionTier.FREE ? 'FREE' : 'PAID',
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

// ── Admin Subscriptions Overview & Plan Pricing Editor ──────────────────────

export async function getAdminSubscriptionsOverview() {
  const [plans, activeSubs, paymentAgg, recentPayments] = await Promise.all([
    prisma.subscriptionPlan.findMany({ orderBy: { monthlyPriceInr: 'asc' } }),
    prisma.customerSubscription.groupBy({
      by: ['planId'],
      where: { status: SubscriptionStatus.ACTIVE, expiresAt: { gt: new Date() } },
      _count: { _all: true },
    }),
    prisma.subscriptionPayment.aggregate({
      where: { status: 'SUCCESS' },
      _sum: { paidAmountInr: true, discountAmountInr: true },
      _count: { _all: true },
    }),
    prisma.subscriptionPayment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 25,
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        plan: { select: { code: true, name: true } },
      },
    }),
  ]);

  const activeCountByPlan = new Map(activeSubs.map((s) => [s.planId, s._count._all]));
  return {
    plans: plans.map((p) => ({
      ...decoratePlanWithCyclePricing(p),
      activeSubscribers: activeCountByPlan.get(p.id) ?? 0,
    })),
    summary: {
      totalPaidRevenueInr: paymentAgg._sum.paidAmountInr ?? 0,
      totalOfferDiscountInr: paymentAgg._sum.discountAmountInr ?? 0,
      successfulOrdersCount: paymentAgg._count._all ?? 0,
    },
    recentPayments,
  };
}

export async function updateAdminSubscriptionPlan(
  adminId: string,
  planId: string,
  input: {
    monthlyPriceInr?: number;
    sixMonthPriceInr?: number;
    yearlyPriceInr?: number;
    discountPct?: number;
    maxDiscountPerBookingInr?: number;
    monthlyDiscountCapInr?: number;
    minOrderForDiscountInr?: number;
    platformFeePct?: number;
    platformFeeCapInr?: number;
    cashbackPct?: number;
    cashbackCapInr?: number;
    warrantyDays?: number;
  }
) {
  const existing = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!existing) throw new AppError(404, 'Subscription plan not found', 'PLAN_NOT_FOUND');

  const updated = await prisma.subscriptionPlan.update({
    where: { id: planId },
    data: input,
  });

  invalidateSubscriptionConfigCaches();
  await recordAdminAudit({
    adminId,
    action: 'SUBSCRIPTION_PLAN_UPDATED',
    targetType: 'SubscriptionPlan',
    targetId: updated.id,
    newState: input as Prisma.InputJsonValue,
  });

  return decoratePlanWithCyclePricing(updated);
}
