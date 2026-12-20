import { Router } from 'express';
import { z } from 'zod';
import { BookingMode, SubscriptionTier, UserRole, WorkerLevel } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  evaluateServiceEligibility,
  expireCustomerSubscriptionNow,
  getActiveCustomerSubscription,
  switchCustomerSubscription,
} from '../services/subscriptionService.js';

export const subscriptionRouter = Router();
const plansCache = new TtlCache<any[]>(4);

subscriptionRouter.use(requireAuth);

subscriptionRouter.get(
  '/me',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const [active, plans] = await Promise.all([
      getActiveCustomerSubscription(req.auth!.userId),
      plansCache.getOrSet('active_plans', 5 * 60_000, () =>
        prisma.subscriptionPlan.findMany({
          where: { isActive: true },
          orderBy: { monthlyPriceInr: 'asc' },
        })
      ),
    ]);

    res.json({
      isDemo: true,
      activePlan: active.plan,
      subscription: active.subscription,
      expiredDuringCheck: active.expiredDuringCheck,
      plans,
    });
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
      activePlan: sub.plan,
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
