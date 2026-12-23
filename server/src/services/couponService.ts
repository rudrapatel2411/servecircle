import {
  CouponDiscountType,
  CouponTargetScope,
  Prisma,
  SubscriptionBillingCycle,
  SubscriptionTier,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError } from '../lib/errors.js';
import { recordAdminAudit } from './auditService.js';

const publicOffersCache = new TtlCache<unknown[]>(10);
const PUBLIC_OFFERS_TTL_MS = 60_000;

export function invalidatePublicOffersCache() {
  publicOffersCache.clear();
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/** Hard loss-proof cap on subscription promo coupons by billing cycle */
export const MAX_SUBSCRIPTION_COUPON_PCT: Record<SubscriptionBillingCycle, number> = {
  MONTHLY: 25,
  HALF_YEARLY: 15,
  YEARLY: 10,
};

/** Combined ceiling (subscription discount + service coupon) as % of gross service subtotal */
export const MAX_COMBINED_SERVICE_DISCOUNT_PCT = 18;

/**
 * Parses either a date-only string ("YYYY-MM-DD") or a full ISO / datetime-local string.
 * Date-only inputs expand to start-of-day (00:00:00.000Z) or end-of-day (23:59:59.999Z).
 */
export function parseValidityBoundary(d: Date | string, boundary: 'start' | 'end'): Date {
  if (d instanceof Date) return d;
  const trimmed = d.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(
      boundary === 'start' ? `${trimmed}T00:00:00.000Z` : `${trimmed}T23:59:59.999Z`
    );
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, `Invalid date/time value: ${trimmed}`, 'INVALID_DATE');
  }
  return parsed;
}

function formatDateIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatDateTimeInput(d: Date): string {
  // Returns YYYY-MM-DDTHH:mm in UTC for clean round-tripping
  return d.toISOString().slice(0, 16);
}

function computeOfferStatus(coupon: {
  isActive: boolean;
  validFrom: Date;
  validUntil: Date;
  usedCount: number;
  usageLimit: number;
}): 'LIVE' | 'SCHEDULED' | 'EXPIRED' | 'PAUSED' | 'EXHAUSTED' {
  if (!coupon.isActive) return 'PAUSED';
  if (coupon.usedCount >= coupon.usageLimit) return 'EXHAUSTED';
  const now = new Date();
  if (now < coupon.validFrom) return 'SCHEDULED';
  if (now > coupon.validUntil) return 'EXPIRED';
  return 'LIVE';
}

function decorateCoupon<
  T extends {
    validFrom: Date;
    validUntil: Date;
    isActive: boolean;
    usedCount: number;
    usageLimit: number;
  }
>(c: T) {
  return {
    ...c,
    validFromIso: formatDateIso(c.validFrom),
    validUntilIso: formatDateIso(c.validUntil),
    validFromDateTime: formatDateTimeInput(c.validFrom),
    validUntilDateTime: formatDateTimeInput(c.validUntil),
    statusLabel: computeOfferStatus(c),
  };
}

function computeRawDiscount(
  coupon: {
    discountType: CouponDiscountType;
    discountValue: number;
    maxDiscountInr: number;
  },
  baseAmount: number
): number {
  if (baseAmount <= 0) return 0;
  let rawDiscount = 0;
  if (coupon.discountType === CouponDiscountType.PERCENTAGE) {
    rawDiscount = Math.floor((baseAmount * coupon.discountValue) / 100);
    if (coupon.maxDiscountInr > 0) {
      rawDiscount = Math.min(rawDiscount, coupon.maxDiscountInr);
    }
  } else {
    rawDiscount = coupon.discountValue;
  }
  return Math.max(0, rawDiscount);
}

// ── Service Booking Coupon Validation (Best-of-Two / 18% Cap) ───────────────

async function validateCouponCore(
  db: DbClient,
  params: { code: string; customerId: string; bookingId: string }
) {
  const normalizedCode = params.code.trim().toUpperCase();
  if (!normalizedCode) {
    throw new AppError(400, 'Please enter a coupon code.', 'COUPON_REQUIRED');
  }

  const booking = await db.booking.findUnique({
    where: { id: params.bookingId },
    include: { couponRedemption: true },
  });
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  if (booking.customerId !== params.customerId) throw new AppError(403, 'Forbidden', 'FORBIDDEN');

  if (booking.couponCode || booking.couponRedemption) {
    throw new AppError(
      409,
      `Coupon ${booking.couponCode} is already applied to this booking.`,
      'COUPON_ALREADY_APPLIED'
    );
  }

  const coupon = await db.coupon.findUnique({
    where: { code: normalizedCode },
  });
  if (!coupon || !coupon.isActive) {
    throw new AppError(400, 'Invalid or inactive promo code.', 'INVALID_COUPON');
  }

  if (coupon.targetScope === CouponTargetScope.SUBSCRIPTION) {
    throw new AppError(
      400,
      `${coupon.code} is valid only for Subscription plans, not service bookings.`,
      'COUPON_WRONG_SCOPE'
    );
  }

  const now = new Date();
  if (now < coupon.validFrom || now > coupon.validUntil) {
    throw new AppError(
      400,
      'This promo code has expired or is not active yet.',
      'COUPON_EXPIRED'
    );
  }

  if (coupon.usedCount >= coupon.usageLimit) {
    throw new AppError(
      400,
      'This promo code has reached its maximum usage limit.',
      'COUPON_LIMIT_REACHED'
    );
  }

  const userRedemptions = await db.couponRedemption.count({
    where: { couponId: coupon.id, customerId: params.customerId },
  });
  if (userRedemptions >= coupon.perUserLimit) {
    throw new AppError(
      400,
      `You have already used this promo code (${coupon.perUserLimit}x per user limit).`,
      'COUPON_USER_LIMIT_REACHED'
    );
  }

  const grossSubtotal = Math.max(0, booking.baseAmount + booking.requirementsDelta);
  const payableNow = Math.max(0, booking.totalAmount - booking.depositPaid);
  if (grossSubtotal < coupon.minOrderInr) {
    throw new AppError(
      400,
      `Minimum order value of ₹${coupon.minOrderInr} is required to use ${coupon.code}.`,
      'COUPON_MIN_ORDER_NOT_MET'
    );
  }

  // Best-of-Two & Combined 18% Cap (prevents blind stacking with subscription discount)
  const planDiscountAlready = Math.max(0, booking.discountAmount || 0);
  const rawCouponOffer = computeRawDiscount(coupon, grossSubtotal);
  const maxAllowedTotalDiscount = Math.round(
    (grossSubtotal * MAX_COMBINED_SERVICE_DISCOUNT_PCT) / 100
  );
  const effectiveCouponOffer = Math.min(rawCouponOffer, maxAllowedTotalDiscount);

  if (planDiscountAlready > 0 && planDiscountAlready >= effectiveCouponOffer) {
    throw new AppError(
      400,
      `Your active subscription plan already saves ₹${planDiscountAlready} on this booking, which is equal to or better than ${coupon.code} (₹${effectiveCouponOffer}). Best-of-Two rule applies.`,
      'PLAN_DISCOUNT_BETTER'
    );
  }

  const incrementalDiscount = Math.max(
    0,
    Math.min(effectiveCouponOffer - planDiscountAlready, payableNow)
  );
  if (incrementalDiscount <= 0) {
    throw new AppError(
      400,
      'No remaining payable balance to apply this coupon.',
      'COUPON_NO_DISCOUNT'
    );
  }

  return {
    coupon,
    booking,
    originalAmount: payableNow,
    discountAmount: incrementalDiscount,
    finalAmount: Math.max(0, payableNow - incrementalDiscount),
    planDiscountReplacedInr: planDiscountAlready,
    bestOfTwoApplied: planDiscountAlready > 0,
  };
}

export async function validateCouponForBooking(params: {
  code: string;
  customerId: string;
  bookingId: string;
}) {
  const res = await validateCouponCore(prisma, params);
  return {
    valid: true,
    couponCode: res.coupon.code,
    description: res.coupon.description,
    discountType: res.coupon.discountType,
    discountValue: res.coupon.discountValue,
    originalAmount: res.originalAmount,
    discountAmount: res.discountAmount,
    finalPayableAmount: res.finalAmount,
    bestOfTwoApplied: res.bestOfTwoApplied,
    maxCombinedDiscountPct: MAX_COMBINED_SERVICE_DISCOUNT_PCT,
  };
}

export async function redeemCouponInTx(
  tx: Prisma.TransactionClient,
  params: { code: string; customerId: string; bookingId: string }
) {
  const res = await validateCouponCore(tx, params);

  // Race-safe atomic increment respecting usageLimit
  const updated = await tx.coupon.updateMany({
    where: {
      id: res.coupon.id,
      isActive: true,
      usedCount: { lt: res.coupon.usageLimit },
    },
    data: {
      usedCount: { increment: 1 },
    },
  });

  if (updated.count === 0) {
    throw new AppError(
      400,
      'This promo code has just reached its usage limit.',
      'COUPON_LIMIT_REACHED'
    );
  }

  const nextTotalAmount = Math.max(0, res.booking.totalAmount - res.discountAmount);
  await tx.booking.update({
    where: { id: res.booking.id },
    data: {
      couponCode: res.coupon.code,
      discountAmount: res.booking.discountAmount + res.discountAmount,
      totalAmount: nextTotalAmount,
    },
  });

  await tx.couponRedemption.create({
    data: {
      couponId: res.coupon.id,
      bookingId: res.booking.id,
      customerId: params.customerId,
      discountAmountInr: res.discountAmount,
      originalAmountInr: res.originalAmount,
      finalAmountInr: res.finalAmount,
    },
  });

  return {
    couponCode: res.coupon.code,
    discountAmount: res.discountAmount,
    finalPayableAmount: res.finalAmount,
    nextTotalAmount,
  };
}

// ── Subscription Offer Validation & Redemption (Loss-Proof Cycle Caps) ─────

async function validateSubscriptionCouponCore(
  db: DbClient,
  params: {
    code: string;
    customerId: string;
    planCode: SubscriptionTier;
    billingCycle: SubscriptionBillingCycle;
    baseAmountInr: number;
  }
) {
  const normalizedCode = params.code.trim().toUpperCase();
  if (!normalizedCode) {
    throw new AppError(400, 'Please enter an offer code.', 'COUPON_REQUIRED');
  }
  if (params.planCode === SubscriptionTier.FREE) {
    throw new AppError(400, 'Offers apply only to paid subscription plans.', 'FREE_PLAN_NO_OFFER');
  }

  const coupon = await db.coupon.findUnique({ where: { code: normalizedCode } });
  if (!coupon || !coupon.isActive) {
    throw new AppError(400, 'Invalid or inactive subscription offer code.', 'INVALID_COUPON');
  }

  if (coupon.targetScope === CouponTargetScope.SERVICE) {
    throw new AppError(
      400,
      `${coupon.code} is valid only for service bookings, not subscription plans.`,
      'COUPON_WRONG_SCOPE'
    );
  }

  if (
    coupon.applicablePlans.length > 0 &&
    !coupon.applicablePlans.includes(params.planCode)
  ) {
    throw new AppError(
      400,
      `${coupon.code} applies only to: ${coupon.applicablePlans.join(', ')} plan(s).`,
      'COUPON_PLAN_NOT_ELIGIBLE'
    );
  }

  const now = new Date();
  if (now < coupon.validFrom) {
    throw new AppError(
      400,
      `Offer ${coupon.code} starts on ${coupon.validFrom.toLocaleString('en-IN')}.`,
      'COUPON_NOT_STARTED'
    );
  }
  if (now > coupon.validUntil) {
    throw new AppError(400, `Offer ${coupon.code} has expired.`, 'COUPON_EXPIRED');
  }

  if (coupon.usedCount >= coupon.usageLimit) {
    throw new AppError(
      400,
      'This offer has reached its maximum usage limit.',
      'COUPON_LIMIT_REACHED'
    );
  }

  const userRedemptions = await db.couponRedemption.count({
    where: { couponId: coupon.id, customerId: params.customerId },
  });
  if (userRedemptions >= coupon.perUserLimit) {
    throw new AppError(
      400,
      `You have already used ${coupon.code} (${coupon.perUserLimit}x per user limit).`,
      'COUPON_USER_LIMIT_REACHED'
    );
  }

  if (params.baseAmountInr < coupon.minOrderInr) {
    throw new AppError(
      400,
      `Minimum plan amount of ₹${coupon.minOrderInr} is required for ${coupon.code}.`,
      'COUPON_MIN_ORDER_NOT_MET'
    );
  }

  const rawDiscount = computeRawDiscount(coupon, params.baseAmountInr);
  const maxPct = MAX_SUBSCRIPTION_COUPON_PCT[params.billingCycle] ?? 15;
  const maxCapByCycle = Math.floor((params.baseAmountInr * maxPct) / 100);
  const discountAmount = Math.max(0, Math.min(rawDiscount, maxCapByCycle, params.baseAmountInr - 1));
  const capApplied = rawDiscount > maxCapByCycle;

  if (discountAmount <= 0) {
    throw new AppError(400, 'This offer yields ₹0 discount for this plan.', 'COUPON_NO_DISCOUNT');
  }

  return {
    coupon,
    originalAmount: params.baseAmountInr,
    discountAmount,
    finalAmount: Math.max(1, params.baseAmountInr - discountAmount),
    maxCouponPctForCycle: maxPct,
    capApplied,
  };
}

export async function validateCouponForSubscription(params: {
  code: string;
  customerId: string;
  planCode: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  baseAmountInr: number;
}) {
  const res = await validateSubscriptionCouponCore(prisma, params);
  return {
    valid: true,
    couponCode: res.coupon.code,
    description: res.coupon.description,
    discountType: res.coupon.discountType,
    discountValue: res.coupon.discountValue,
    applicablePlans: res.coupon.applicablePlans,
    validUntil: res.coupon.validUntil.toISOString(),
    originalAmount: res.originalAmount,
    discountAmount: res.discountAmount,
    finalPayableAmount: res.finalAmount,
    maxCouponPctForCycle: res.maxCouponPctForCycle,
    capApplied: res.capApplied,
  };
}

export async function redeemSubscriptionCouponInTx(
  tx: Prisma.TransactionClient,
  params: {
    code: string;
    customerId: string;
    subscriptionId: string;
    planCode: SubscriptionTier;
    billingCycle: SubscriptionBillingCycle;
    baseAmountInr: number;
  }
) {
  const res = await validateSubscriptionCouponCore(tx, params);

  const updated = await tx.coupon.updateMany({
    where: {
      id: res.coupon.id,
      isActive: true,
      usedCount: { lt: res.coupon.usageLimit },
    },
    data: { usedCount: { increment: 1 } },
  });
  if (updated.count === 0) {
    throw new AppError(
      400,
      'This offer has just reached its maximum usage limit.',
      'COUPON_LIMIT_REACHED'
    );
  }

  await tx.couponRedemption.create({
    data: {
      couponId: res.coupon.id,
      subscriptionId: params.subscriptionId,
      customerId: params.customerId,
      discountAmountInr: res.discountAmount,
      originalAmountInr: res.originalAmount,
      finalAmountInr: res.finalAmount,
    },
  });

  return {
    couponCode: res.coupon.code,
    discountAmount: res.discountAmount,
    finalPayableAmount: res.finalAmount,
    capApplied: res.capApplied,
  };
}

/** Returns ONLY explicitly published public subscription banners (never leaks private codes) */
export async function listPublicSubscriptionOffers() {
  return publicOffersCache.getOrSet('sub_offers', PUBLIC_OFFERS_TTL_MS, async () => {
    const now = new Date();
    const offers = await prisma.coupon.findMany({
      where: {
        isActive: true,
        isPublicBanner: true,
        targetScope: { in: [CouponTargetScope.SUBSCRIPTION, CouponTargetScope.ALL] },
        validFrom: { lte: now },
        validUntil: { gte: now },
      },
      orderBy: { validUntil: 'asc' },
      select: {
        id: true,
        code: true,
        description: true,
        targetScope: true,
        applicablePlans: true,
        discountType: true,
        discountValue: true,
        maxDiscountInr: true,
        minOrderInr: true,
        usageLimit: true,
        usedCount: true,
        validUntil: true,
      },
    });

    return offers
      .filter((o) => o.usedCount < o.usageLimit)
      .map((o) => ({
        id: o.id,
        code: o.code,
        description: o.description,
        applicablePlans: o.applicablePlans,
        discountType: o.discountType,
        discountValue: o.discountValue,
        maxDiscountInr: o.maxDiscountInr,
        minOrderInr: o.minOrderInr,
        validUntil: o.validUntil.toISOString(),
      }));
  });
}

// ── Admin & Manager Shared Coupon CRUD ──────────────────────────────────────

export async function listAdminCoupons() {
  const coupons = await prisma.coupon.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    include: {
      _count: { select: { redemptions: true } },
    },
  });

  return coupons.map(decorateCoupon);
}

export async function createAdminCoupon(
  adminId: string,
  input: {
    code: string;
    description: string;
    targetScope?: CouponTargetScope;
    applicablePlans?: SubscriptionTier[];
    isPublicBanner?: boolean;
    discountType: CouponDiscountType;
    discountValue: number;
    maxDiscountInr?: number;
    minOrderInr?: number;
    usageLimit?: number;
    perUserLimit?: number;
    validFrom: string;
    validUntil: string;
    isActive?: boolean;
  }
) {
  const code = input.code.trim().toUpperCase().replace(/\s+/g, '');
  if (code.length < 3) {
    throw new AppError(400, 'Coupon code must be at least 3 characters', 'INVALID_CODE');
  }
  if (
    input.discountType === CouponDiscountType.PERCENTAGE &&
    (input.discountValue < 1 || input.discountValue > 100)
  ) {
    throw new AppError(400, 'Percentage discount must be between 1 and 100', 'INVALID_DISCOUNT');
  }

  const targetScope = input.targetScope ?? CouponTargetScope.SERVICE;
  const applicablePlans =
    targetScope === CouponTargetScope.SERVICE
      ? []
      : (input.applicablePlans ?? []).filter((t) => t !== SubscriptionTier.FREE);

  const fromDate = parseValidityBoundary(input.validFrom, 'start');
  const untilDate = parseValidityBoundary(input.validUntil, 'end');
  if (untilDate <= fromDate) {
    throw new AppError(
      400,
      'Valid Until date/time must be after Valid From date/time',
      'INVALID_DATE_RANGE'
    );
  }

  const existing = await prisma.coupon.findUnique({ where: { code } });
  if (existing) {
    throw new AppError(409, `Coupon code ${code} already exists`, 'DUPLICATE_COUPON');
  }

  const coupon = await prisma.coupon.create({
    data: {
      code,
      description: input.description.trim(),
      targetScope,
      applicablePlans,
      isPublicBanner:
        targetScope === CouponTargetScope.SERVICE ? false : Boolean(input.isPublicBanner),
      discountType: input.discountType,
      discountValue: input.discountValue,
      maxDiscountInr: input.maxDiscountInr ?? 0,
      minOrderInr: input.minOrderInr ?? 0,
      usageLimit: input.usageLimit ?? 100,
      perUserLimit: input.perUserLimit ?? 1,
      validFrom: fromDate,
      validUntil: untilDate,
      isActive: input.isActive ?? true,
      createdById: adminId,
    },
  });

  await recordAdminAudit({
    adminId,
    action: 'COUPON_CREATED',
    targetType: 'Coupon',
    targetId: coupon.id,
    newState: {
      code: coupon.code,
      targetScope: coupon.targetScope,
      applicablePlans: coupon.applicablePlans,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      validUntil: coupon.validUntil.toISOString(),
    },
  });

  invalidatePublicOffersCache();
  return decorateCoupon(coupon);
}

export async function updateAdminCoupon(
  adminId: string,
  couponId: string,
  input: {
    description?: string;
    targetScope?: CouponTargetScope;
    applicablePlans?: SubscriptionTier[];
    isPublicBanner?: boolean;
    discountType?: CouponDiscountType;
    discountValue?: number;
    maxDiscountInr?: number;
    minOrderInr?: number;
    usageLimit?: number;
    perUserLimit?: number;
    validFrom?: string;
    validUntil?: string;
    isActive?: boolean;
  }
) {
  const existing = await prisma.coupon.findUnique({ where: { id: couponId } });
  if (!existing) throw new AppError(404, 'Coupon not found', 'COUPON_NOT_FOUND');

  const nextScope = input.targetScope ?? existing.targetScope;
  const nextApplicablePlans =
    nextScope === CouponTargetScope.SERVICE
      ? []
      : input.applicablePlans !== undefined
      ? input.applicablePlans.filter((t) => t !== SubscriptionTier.FREE)
      : existing.applicablePlans;

  const nextFrom = input.validFrom
    ? parseValidityBoundary(input.validFrom, 'start')
    : existing.validFrom;
  const nextUntil = input.validUntil
    ? parseValidityBoundary(input.validUntil, 'end')
    : existing.validUntil;
  if (nextUntil <= nextFrom) {
    throw new AppError(
      400,
      'Valid Until date/time must be after Valid From date/time',
      'INVALID_DATE_RANGE'
    );
  }

  const updated = await prisma.coupon.update({
    where: { id: couponId },
    data: {
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      targetScope: nextScope,
      applicablePlans: nextApplicablePlans,
      ...(nextScope === CouponTargetScope.SERVICE
        ? { isPublicBanner: false }
        : input.isPublicBanner !== undefined
        ? { isPublicBanner: input.isPublicBanner }
        : {}),
      ...(input.discountType !== undefined ? { discountType: input.discountType } : {}),
      ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
      ...(input.maxDiscountInr !== undefined ? { maxDiscountInr: input.maxDiscountInr } : {}),
      ...(input.minOrderInr !== undefined ? { minOrderInr: input.minOrderInr } : {}),
      ...(input.usageLimit !== undefined ? { usageLimit: input.usageLimit } : {}),
      ...(input.perUserLimit !== undefined ? { perUserLimit: input.perUserLimit } : {}),
      validFrom: nextFrom,
      validUntil: nextUntil,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  await recordAdminAudit({
    adminId,
    action: 'COUPON_UPDATED',
    targetType: 'Coupon',
    targetId: updated.id,
    newState: {
      code: updated.code,
      targetScope: updated.targetScope,
      applicablePlans: updated.applicablePlans,
      isActive: updated.isActive,
      discountValue: updated.discountValue,
      validUntil: updated.validUntil.toISOString(),
    },
  });

  invalidatePublicOffersCache();
  return decorateCoupon(updated);
}

export async function deleteAdminCoupon(adminId: string, couponId: string) {
  const existing = await prisma.coupon.findUnique({ where: { id: couponId } });
  if (!existing) throw new AppError(404, 'Coupon not found', 'COUPON_NOT_FOUND');

  await prisma.coupon.delete({ where: { id: couponId } });
  await recordAdminAudit({
    adminId,
    action: 'COUPON_DELETED',
    targetType: 'Coupon',
    targetId: couponId,
    note: `Deleted coupon ${existing.code}`,
  });

  invalidatePublicOffersCache();
  return { deleted: true };
}
