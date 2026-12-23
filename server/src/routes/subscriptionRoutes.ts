import { Router } from 'express';
import { z } from 'zod';
import {
  BookingMode,
  SubscriptionBillingCycle,
  SubscriptionTier,
  UserRole,
  WorkerLevel,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { asyncHandler, AppError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  checkoutCustomerSubscription,
  decoratePlanWithCyclePricing,
  evaluateServiceEligibility,
  expireCustomerSubscriptionNow,
  getActiveCustomerSubscription,
  getCustomerSubscriptionHistory,
  getPlanPriceForCycle,
  switchCustomerSubscription,
} from '../services/subscriptionService.js';
import {
  listPublicSubscriptionOffers,
  validateCouponForSubscription,
} from '../services/couponService.js';
import { getOrCreateCustomerWallet } from '../services/walletService.js';

export const subscriptionRouter = Router();
const plansCache = new TtlCache<any[]>(4);

export function invalidateSubscriptionPlansCache() {
  plansCache.clear();
}

subscriptionRouter.use(requireAuth);

subscriptionRouter.get(
  '/me',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const [active, plans, publicOffers, wallet] = await Promise.all([
      getActiveCustomerSubscription(req.auth!.userId),
      plansCache.getOrSet('active_plans_v2', 5 * 60_000, async () => {
        const rows = await prisma.subscriptionPlan.findMany({
          where: { isActive: true },
          orderBy: { monthlyPriceInr: 'asc' },
        });
        return rows.map(decoratePlanWithCyclePricing);
      }),
      listPublicSubscriptionOffers(),
      getOrCreateCustomerWallet(req.auth!.userId),
    ]);

    res.json({
      isDemo: true,
      activePlan: active.plan,
      subscription: active.subscription,
      daysRemaining: active.daysRemaining,
      totalDurationDays: active.totalDurationDays,
      progressPct: active.progressPct,
      isExpiringSoon: active.isExpiringSoon,
      monthlySavingsUsedInr: active.monthlySavingsUsedInr,
      expiredDuringCheck: active.expiredDuringCheck,
      plans,
      publicOffers,
      walletBalanceInr: wallet.balance,
    });
  })
);

subscriptionRouter.get(
  '/history',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const history = await getCustomerSubscriptionHistory(req.auth!.userId);
    res.json(history);
  })
);

const validateOfferSchema = z.object({
  code: z.string().trim().min(1).max(40),
  planCode: z.nativeEnum(SubscriptionTier),
  billingCycle: z.nativeEnum(SubscriptionBillingCycle),
});

subscriptionRouter.post(
  '/validate-offer',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = validateOfferSchema.parse(req.body);
    const plan = await prisma.subscriptionPlan.findUnique({
      where: { code: data.planCode },
    });
    if (!plan || !plan.isActive) {
      throw new AppError(404, `Plan ${data.planCode} not found`, 'PLAN_NOT_FOUND');
    }
    const pricing = getPlanPriceForCycle(plan, data.billingCycle);
    const result = await validateCouponForSubscription({
      code: data.code,
      customerId: req.auth!.userId,
      planCode: data.planCode,
      billingCycle: data.billingCycle,
      baseAmountInr: pricing.amountInr,
    });
    res.json(result);
  })
);

const checkoutSchema = z.object({
  planCode: z.nativeEnum(SubscriptionTier),
  billingCycle: z.nativeEnum(SubscriptionBillingCycle).default(SubscriptionBillingCycle.MONTHLY),
  method: z.enum(['WALLET_DEMO', 'UPI_DEMO', 'CARD_DEMO']).default('UPI_DEMO'),
  simulateOutcome: z.enum(['SUCCESS', 'FAIL']).default('SUCCESS'),
  couponCode: z.string().trim().max(40).optional(),
  failureReason: z.string().trim().max(300).optional(),
});

subscriptionRouter.post(
  '/checkout',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = checkoutSchema.parse(req.body);
    const result = await checkoutCustomerSubscription({
      userId: req.auth!.userId,
      planCode: data.planCode,
      billingCycle: data.billingCycle,
      method: data.method,
      simulateOutcome: data.simulateOutcome,
      couponCode: data.couponCode,
      failureReason: data.failureReason,
    });
    res.json({ isDemo: true, ...result });
  })
);

const switchSchema = z.object({
  planCode: z.nativeEnum(SubscriptionTier),
  durationDays: z.number().int().min(1).max(3650).optional(),
  switchReason: z.string().trim().max(200).optional(),
});

subscriptionRouter.post(
  '/switch',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = switchSchema.parse(req.body);
    const sub = await switchCustomerSubscription({
      userId: req.auth!.userId,
      planCode: data.planCode,
      durationDays: data.durationDays,
      switchReason: data.switchReason,
    });
    res.json({
      isDemo: true,
      message: `Switched to ${sub.plan.name} (Demo Subscription)`,
      subscription: sub,
      activePlan: decoratePlanWithCyclePricing(sub.plan),
    });
  })
);

subscriptionRouter.post(
  '/expire-demo',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const result = await expireCustomerSubscriptionNow(req.auth!.userId);
    const active = await getActiveCustomerSubscription(req.auth!.userId);
    res.json({
      isDemo: true,
      ...result,
      activePlan: active.plan,
    });
  })
);

const evaluateSchema = z.object({
  serviceSlugOrId: z.string().min(1),
  serviceTier: z.enum(['standard', 'premium']).optional(),
  requirementsDelta: z.number().min(0).max(100000).optional(),
  requestedMode: z.nativeEnum(BookingMode).optional(),
  preferredWorkerLevel: z.nativeEnum(WorkerLevel).nullable().optional(),
  isEmergency: z.boolean().optional(),
});

subscriptionRouter.post(
  '/evaluate',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = evaluateSchema.parse(req.body);
    const evaluation = await evaluateServiceEligibility({
      userId: req.auth!.userId,
      serviceSlugOrId: data.serviceSlugOrId,
      serviceTier: data.serviceTier,
      requirementsDelta: data.requirementsDelta,
      requestedMode: data.requestedMode,
      preferredWorkerLevel: data.preferredWorkerLevel,
      isEmergency: data.isEmergency,
    });
    res.json(evaluation);
  })
);
