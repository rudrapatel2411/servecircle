import { CouponDiscountType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { recordAdminAudit } from './auditService.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

function startOfUtcDay(d: Date | string): Date {
  const dt = typeof d === 'string' ? new Date(d) : d;
  return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
}

function formatDateIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function computeDiscount(
  coupon: {
    discountType: CouponDiscountType;
    discountValue: number;
    maxDiscountInr: number;
  },
  orderTotal: number,
  payableNow: number
): number {
  if (payableNow <= 0) return 0;
  let rawDiscount = 0;
  if (coupon.discountType === CouponDiscountType.PERCENTAGE) {
    rawDiscount = Math.floor((orderTotal * coupon.discountValue) / 100);
    if (coupon.maxDiscountInr > 0) {
      rawDiscount = Math.min(rawDiscount, coupon.maxDiscountInr);
    }
  } else {
    rawDiscount = coupon.discountValue;
  }
  return Math.max(0, Math.min(rawDiscount, payableNow));
}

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
    throw new AppError(409, `Coupon ${booking.couponCode} is already applied to this booking.`, 'COUPON_ALREADY_APPLIED');
  }

  const coupon = await db.coupon.findUnique({
    where: { code: normalizedCode },
  });
  if (!coupon || !coupon.isActive) {
    throw new AppError(400, 'Invalid or inactive promo code.', 'INVALID_COUPON');
  }

  const today = startOfUtcDay(new Date());
  const validFrom = startOfUtcDay(coupon.validFrom);
  const validUntil = startOfUtcDay(coupon.validUntil);
  if (today < validFrom || today > validUntil) {
    throw new AppError(400, 'This promo code has expired or is not active yet.', 'COUPON_EXPIRED');
  }

  if (coupon.usedCount >= coupon.usageLimit) {
    throw new AppError(400, 'This promo code has reached its maximum usage limit.', 'COUPON_LIMIT_REACHED');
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

  const payableNow = Math.max(0, booking.totalAmount - booking.depositPaid);
  if (booking.totalAmount < coupon.minOrderInr) {
    throw new AppError(
      400,
      `Minimum order value of ₹${coupon.minOrderInr} is required to use ${coupon.code}.`,
      'COUPON_MIN_ORDER_NOT_MET'
    );
  }

  const discountAmount = computeDiscount(coupon, booking.totalAmount, payableNow);
  if (discountAmount <= 0) {
    throw new AppError(400, 'No remaining payable balance to apply this coupon.', 'COUPON_NO_DISCOUNT');
  }

  return {
    coupon,
    booking,
    originalAmount: payableNow,
    discountAmount,
    finalAmount: Math.max(0, payableNow - discountAmount),
  };
}

// ── Customer Coupon Validation (Never exposes other coupons) ────────────────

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
    throw new AppError(400, 'This promo code has just reached its usage limit.', 'COUPON_LIMIT_REACHED');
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

// ── Admin-Only Coupon CRUD ──────────────────────────────────────────────────

export async function listAdminCoupons() {
  const coupons = await prisma.coupon.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    include: {
      _count: { select: { redemptions: true } },
    },
  });

  return coupons.map((c) => ({
    ...c,
    validFromIso: formatDateIso(c.validFrom),
    validUntilIso: formatDateIso(c.validUntil),
  }));
}

export async function createAdminCoupon(
  adminId: string,
  input: {
    code: string;
    description: string;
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
  if (code.length < 3) throw new AppError(400, 'Coupon code must be at least 3 characters', 'INVALID_CODE');
  if (input.discountType === CouponDiscountType.PERCENTAGE && (input.discountValue < 1 || input.discountValue > 100)) {
    throw new AppError(400, 'Percentage discount must be between 1 and 100', 'INVALID_DISCOUNT');
  }

  const fromDate = startOfUtcDay(input.validFrom);
  const untilDate = startOfUtcDay(input.validUntil);
  if (untilDate < fromDate) {
    throw new AppError(400, 'Valid Until date must be on or after Valid From date', 'INVALID_DATE_RANGE');
  }

  const existing = await prisma.coupon.findUnique({ where: { code } });
  if (existing) {
    throw new AppError(409, `Coupon code ${code} already exists`, 'DUPLICATE_COUPON');
  }

  const coupon = await prisma.coupon.create({
    data: {
      code,
      description: input.description.trim(),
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
    newState: { code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue },
  });

  return {
    ...coupon,
    validFromIso: formatDateIso(coupon.validFrom),
    validUntilIso: formatDateIso(coupon.validUntil),
  };
}

export async function updateAdminCoupon(
  adminId: string,
  couponId: string,
  input: {
    description?: string;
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

  const nextFrom = input.validFrom ? startOfUtcDay(input.validFrom) : existing.validFrom;
  const nextUntil = input.validUntil ? startOfUtcDay(input.validUntil) : existing.validUntil;
  if (nextUntil < nextFrom) {
    throw new AppError(400, 'Valid Until date must be on or after Valid From date', 'INVALID_DATE_RANGE');
  }

  const updated = await prisma.coupon.update({
    where: { id: couponId },
    data: {
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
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
    newState: { code: updated.code, isActive: updated.isActive, discountValue: updated.discountValue },
  });

  return {
    ...updated,
    validFromIso: formatDateIso(updated.validFrom),
    validUntilIso: formatDateIso(updated.validUntil),
  };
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

  return { deleted: true };
}
