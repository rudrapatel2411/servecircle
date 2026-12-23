export const QUOTE_FIRST_CATEGORY_SLUGS = new Set([
  'food-kitchen',
  'travel-commute',
  'events-hub',
]);

export const QUOTE_FIRST_SERVICE_SLUGS = new Set([
  // Food & Kitchen
  'home-chef',
  'banquet-catering',
  'tiffin-subscription',
  'custom-cake',
  'dietician-plan',
  // Travel & Commute
  'airport-transfer',
  'outstation-chauffeur',
  'weekend-getaway-driver',
  'luxury-cab',
  // Events Hub
  'birthday-decor',
  'dj-setup',
  'photographer-pro',
  'anchor-emcee',
  'catering-service',
  'stage-lighting',
]);

export function isQuoteFirstCategory(categorySlug?: string | null): boolean {
  if (!categorySlug) return false;
  return QUOTE_FIRST_CATEGORY_SLUGS.has(categorySlug.trim().toLowerCase());
}

export function isQuoteFirstService(params: {
  serviceSlug?: string | null;
  categorySlug?: string | null;
  workflowKey?: string | null;
}): boolean {
  if (params.workflowKey === 'quote_first') return true;
  if (params.serviceSlug && QUOTE_FIRST_SERVICE_SLUGS.has(params.serviceSlug.trim().toLowerCase())) return true;
  return isQuoteFirstCategory(params.categorySlug);
}

export function isQuoteFirstBookingRecord(booking: {
  isQuoteFirst?: boolean | null;
  service?: { slug?: string | null; workflowKey?: string | null } | null;
  category?: { slug?: string | null } | null;
}): boolean {
  if (booking.isQuoteFirst) return true;
  return isQuoteFirstService({
    serviceSlug: booking.service?.slug,
    categorySlug: booking.category?.slug,
    workflowKey: booking.service?.workflowKey,
  });
}

export function computeQuoteFirstAdvanceAmount(totalAmount: number, advancePct: number): {
  pct: number;
  amount: number;
} {
  const safeTotal = Math.max(0, Math.round(totalAmount));
  const clampedPct = Math.max(10, Math.min(80, Math.round(advancePct || 30)));
  const amount = Math.min(safeTotal, Math.max(1, Math.round((safeTotal * clampedPct) / 100)));
  return { pct: clampedPct, amount };
}

/**
 * Indian real-life fair cancellation refund suggestion for advance-paid Quote-First bookings:
 * - Worker cancels: 100% refund to customer wallet
 * - Before advance paid: ₹0 free cancel
 * - Customer cancels > 24h before scheduled time: 90% refund (10% fee)
 * - Customer cancels <= 24h before scheduled time: 50% refund (50% fee)
 */
export function computeFairCancellationRefund(params: {
  actorRole: string;
  paidAmount: number;
  scheduledStartAt?: Date | string | null;
  now?: Date;
}): { suggestedRefund: number; cancellationFee: number; policyNote: string } {
  const paid = Math.max(0, Math.round(params.paidAmount));
  if (paid <= 0) {
    return { suggestedRefund: 0, cancellationFee: 0, policyNote: 'Free cancellation (no advance paid)' };
  }
  if (params.actorRole === 'WORKER' || params.actorRole === 'ADMIN' || params.actorRole === 'MANAGER') {
    return {
      suggestedRefund: paid,
      cancellationFee: 0,
      policyNote: '100% full refund eligible (cancelled by provider/operations)',
    };
  }
  const now = params.now || new Date();
  const start = params.scheduledStartAt ? new Date(params.scheduledStartAt) : null;
  const hoursBefore = start ? (start.getTime() - now.getTime()) / 3_600_000 : 48;
  if (hoursBefore > 24) {
    const fee = Math.round(paid * 0.1);
    return {
      suggestedRefund: Math.max(0, paid - fee),
      cancellationFee: fee,
      policyNote: 'Cancelled > 24h before schedule: 90% refund / 10% platform retention (Manager approval)',
    };
  }
  const fee = Math.round(paid * 0.5);
  return {
    suggestedRefund: Math.max(0, paid - fee),
    cancellationFee: fee,
    policyNote: 'Cancelled within 24h of schedule: 50% refund / 50% retention (Manager approval)',
  };
}
