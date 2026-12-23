import {
  BookingStatus,
  DemoPaymentPurpose,
  DemoPaymentStatus,
  Prisma,
  UserRole,
  WorkerWithdrawalStatus,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';

const analyticsCache = new TtlCache<unknown>(30);
const ANALYTICS_TTL_MS = 15_000;

export function invalidateAnalyticsCache() {
  analyticsCache.clear();
}

export interface RevenueAnalyticsOptions {
  cityFilter?: string | null;
  bypassCache?: boolean;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function computePlatformRevenueAnalytics(options: RevenueAnalyticsOptions = {}) {
  const cityFilter = options.cityFilter?.trim() || null;
  const cacheKey = `analytics:${(cityFilter || 'ALL').toLowerCase()}`;

  const loader = async () => {
    const now = new Date();
    const sixMonthsStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));

    const bookingCityWhere: Prisma.BookingWhereInput = cityFilter
      ? {
          OR: [
            { city: { contains: cityFilter, mode: 'insensitive' } },
            { city: { equals: 'Local City', mode: 'insensitive' } },
            { city: { equals: 'Detected Area', mode: 'insensitive' } },
          ],
        }
      : {};

    const workerCityWhere: Prisma.WorkerProfileWhereInput = cityFilter
      ? {
          OR: [
            { city: { equals: cityFilter, mode: 'insensitive' } },
            { user: { city: { equals: cityFilter, mode: 'insensitive' } } },
          ],
        }
      : {};

    const [
      totalBookings,
      completedBookings,
      searchingBookings,
      activeBookings,
      cancelledBookings,
      noWorkerBookings,
      onlineWorkers,
      approvedWorkers,
      openComplaints,
      totalCustomers,
      b2bPartners,
      pendingWithdrawalsAgg,
      completedWithdrawalsAgg,
      pendingRefundsCount,
      ledgerAgg,
      demoPayments,
      recentBookings,
      trendBookings,
      subPaymentsAgg,
      adsAgg,
      b2bPaidAgg,
      b2bUnpaidAgg,
      b2bAssignmentsAgg,
      settledPlatformFeeAgg,
      cancellationsAgg,
    ] = await Promise.all([
      prisma.booking.count({ where: bookingCityWhere }),
      prisma.booking.count({
        where: {
          ...bookingCityWhere,
          status: { in: [BookingStatus.COMPLETED, BookingStatus.CLOSED] },
        },
      }),
      prisma.booking.count({
        where: { ...bookingCityWhere, status: BookingStatus.SEARCHING },
      }),
      prisma.booking.count({
        where: {
          ...bookingCityWhere,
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
        },
      }),
      prisma.booking.count({
        where: { ...bookingCityWhere, status: BookingStatus.CANCELLED },
      }),
      prisma.booking.count({
        where: { ...bookingCityWhere, status: BookingStatus.NO_WORKER_FOUND },
      }),
      prisma.workerProfile.count({
        where: { ...workerCityWhere, dutyStatus: 'online', isReadyToGo: true },
      }),
      prisma.workerProfile.count({
        where: { ...workerCityWhere, isApprovedWorker: true },
      }),
      prisma.supportComplaint.count({
        where: { status: { in: ['OPEN', 'IN_PROGRESS', 'ESCALATED'] } },
      }),
      prisma.user.count({
        where: {
          role: UserRole.CUSTOMER,
          ...(cityFilter ? { city: { equals: cityFilter, mode: 'insensitive' } } : {}),
        },
      }),
      prisma.b2BOrganization.count({
        where: cityFilter ? { city: { equals: cityFilter, mode: 'insensitive' } } : undefined,
      }),
      prisma.workerWithdrawal.aggregate({
        where: {
          status: { in: [WorkerWithdrawalStatus.PENDING, WorkerWithdrawalStatus.PROCESSING] },
          ...(cityFilter ? { workerProfile: workerCityWhere } : {}),
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.workerWithdrawal.aggregate({
        where: {
          status: WorkerWithdrawalStatus.COMPLETED,
          ...(cityFilter ? { workerProfile: workerCityWhere } : {}),
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.bookingCancellation.count({
        where: {
          refundStatus: 'PENDING_MANAGER_REVIEW',
          ...(cityFilter ? { booking: bookingCityWhere } : {}),
        },
      }),
      prisma.workerEarningLedger.aggregate({
        where: cityFilter ? { booking: bookingCityWhere } : undefined,
        _sum: {
          grossAmount: true,
          platformCommissionAmount: true,
          passThroughAmount: true,
          workerNetAmount: true,
          cashCollectedByWorker: true,
          cashDueToPlatform: true,
        },
      }),
      prisma.demoPayment.findMany({
        where: {
          status: { in: [DemoPaymentStatus.SUCCEEDED, DemoPaymentStatus.REFUNDED] },
          ...(cityFilter ? { booking: bookingCityWhere } : {}),
        },
        select: {
          purpose: true,
          amount: true,
          status: true,
          refundAmount: true,
        },
      }),
      prisma.booking.findMany({
        where: bookingCityWhere,
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
          service: { select: { name: true } },
          category: { select: { name: true, slug: true } },
          customer: { select: { fullName: true } },
          assignedWorker: { include: { user: { select: { fullName: true } } } },
        },
      }),
      prisma.booking.findMany({
        where: {
          ...bookingCityWhere,
          createdAt: { gte: sixMonthsStart },
        },
        select: {
          createdAt: true,
          status: true,
          totalAmount: true,
          depositPaid: true,
          platformFee: true,
          service: { select: { name: true, slug: true } },
          category: { select: { name: true, slug: true } },
          earningLedger: { select: { platformCommissionAmount: true, grossAmount: true } },
        },
      }),
      cityFilter
        ? Promise.resolve({ _sum: { paidAmountInr: 0 } })
        : prisma.subscriptionPayment.aggregate({
            where: { status: 'PAID' },
            _sum: { paidAmountInr: true },
          }),
      cityFilter
        ? prisma.advertisement.aggregate({
            where: {
              OR: [
                { targetAllCities: true },
                { city: { equals: cityFilter, mode: 'insensitive' } },
              ],
            },
            _sum: { totalAmountInr: true },
          })
        : prisma.advertisement.aggregate({
            _sum: { totalAmountInr: true },
          }),
      prisma.b2BInvoice.aggregate({
        where: {
          status: 'PAID',
          ...(cityFilter ? { organization: { city: { equals: cityFilter, mode: 'insensitive' } } } : {}),
        },
        _sum: { totalAmountInr: true },
      }),
      prisma.b2BInvoice.aggregate({
        where: {
          status: 'UNPAID',
          ...(cityFilter ? { organization: { city: { equals: cityFilter, mode: 'insensitive' } } } : {}),
        },
        _sum: { totalAmountInr: true },
      }),
      prisma.b2BWorkOrderAssignment.aggregate({
        where: {
          status: 'COMPLETED',
          ...(cityFilter ? { workerProfile: workerCityWhere } : {}),
        },
        _sum: { payoutInr: true },
      }),
      prisma.booking.aggregate({
        where: {
          ...bookingCityWhere,
          status: { in: [BookingStatus.COMPLETED, BookingStatus.CLOSED] },
        },
        _sum: { platformFee: true, discountAmount: true },
      }),
      prisma.bookingCancellation.aggregate({
        where: cityFilter ? { booking: bookingCityWhere } : undefined,
        _sum: { refundAmount: true, cancellationFee: true },
      }),
    ]);

    let advanceDepositsCollected = 0;
    let finalSettlements = 0;
    let visitingFees = 0;
    let tipsCollected = 0;
    let totalRefundsFromPayments = 0;
    let grossPaymentsSucceeded = 0;

    for (const p of demoPayments) {
      if (p.status === DemoPaymentStatus.REFUNDED) {
        totalRefundsFromPayments += Number(p.refundAmount || 0);
        continue;
      }
      const amt = Number(p.amount || 0);
      grossPaymentsSucceeded += amt;
      if (p.purpose === DemoPaymentPurpose.ADVANCE_DEPOSIT) advanceDepositsCollected += amt;
      else if (p.purpose === DemoPaymentPurpose.VISITING_FEE) visitingFees += amt;
      else if (p.purpose === DemoPaymentPurpose.TIP) tipsCollected += amt;
      else finalSettlements += amt;
    }

    const platformCommission = Number(ledgerAgg._sum.platformCommissionAmount || 0);
    const customerPlatformFees = Number(settledPlatformFeeAgg._sum.platformFee || 0);
    const totalDiscounts = Number(settledPlatformFeeAgg._sum.discountAmount || 0);
    const subscriptionRevenue = Number(subPaymentsAgg._sum.paidAmountInr || 0);
    const adRevenue = Number(adsAgg._sum.totalAmountInr || 0);
    const b2bRevenue = Number(b2bPaidAgg._sum.totalAmountInr || 0);
    const b2bPendingRevenue = Number(b2bUnpaidAgg._sum.totalAmountInr || 0);
    const workerServicePayouts = Number(ledgerAgg._sum.workerNetAmount || 0);
    const workerB2BPayouts = Number(b2bAssignmentsAgg._sum.payoutInr || 0);
    const workerNetPayouts = workerServicePayouts + workerB2BPayouts;
    const codCashCollectedByWorkers = Number(ledgerAgg._sum.cashCollectedByWorker || 0);
    const codDueToPlatform = Number(ledgerAgg._sum.cashDueToPlatform || 0);
    const withdrawalsPending = Number(pendingWithdrawalsAgg._sum.amount || 0);
    const withdrawalsPendingCount = Number(pendingWithdrawalsAgg._count.id || 0);
    const withdrawalsCompleted = Number(completedWithdrawalsAgg._sum.amount || 0);
    const totalRefunds = Math.max(totalRefundsFromPayments, Number(cancellationsAgg._sum.refundAmount || 0));
    const cancellationFeesRetained = Number(cancellationsAgg._sum.cancellationFee || 0);

    const bookingGmv = Math.max(0, grossPaymentsSucceeded);
    const totalGrossRevenue = bookingGmv + subscriptionRevenue + adRevenue + b2bRevenue;
    const netPlatformRevenue =
      platformCommission + customerPlatformFees + subscriptionRevenue + adRevenue + cancellationFeesRetained;

    // Monthly 6-month series
    const monthBuckets = new Map<string, { month: string; bookings: number; revenue: number; platformEarnings: number }>();
    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      monthBuckets.set(key, {
        month: `${MONTH_LABELS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
        bookings: 0,
        revenue: 0,
        platformEarnings: 0,
      });
    }

    const serviceStats = new Map<string, { name: string; count: number; revenue: number }>();
    const categoryStats = new Map<string, { slug: string; name: string; count: number; completed: number; revenue: number; commission: number }>();

    for (const b of trendBookings) {
      const d = new Date(b.createdAt);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const bucket = monthBuckets.get(key);
      const isValidRev = b.status !== BookingStatus.CANCELLED && b.status !== BookingStatus.NO_WORKER_FOUND;
      const rev = isValidRev ? Number(b.earningLedger?.grossAmount || b.depositPaid || b.totalAmount || 0) : 0;
      const earn = isValidRev
        ? Number(b.earningLedger?.platformCommissionAmount || 0) + Number(b.platformFee || 0)
        : 0;

      if (bucket) {
        bucket.bookings += 1;
        bucket.revenue += rev;
        bucket.platformEarnings += earn;
      }

      const svcName = b.service?.name || 'Service';
      const curSvc = serviceStats.get(svcName) || { name: svcName, count: 0, revenue: 0 };
      curSvc.count += 1;
      curSvc.revenue += rev;
      serviceStats.set(svcName, curSvc);

      const catSlug = b.category?.slug || 'other';
      const catName = b.category?.name || 'Other';
      const curCat = categoryStats.get(catSlug) || {
        slug: catSlug,
        name: catName,
        count: 0,
        completed: 0,
        revenue: 0,
        commission: 0,
      };
      curCat.count += 1;
      if (b.status === BookingStatus.COMPLETED || b.status === BookingStatus.CLOSED) curCat.completed += 1;
      curCat.revenue += rev;
      curCat.commission += earn;
      categoryStats.set(catSlug, curCat);
    }

    const monthlyData = Array.from(monthBuckets.values());
    const topRaw = Array.from(serviceStats.values())
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
      .slice(0, 6);
    const maxTopCount = Math.max(1, ...topRaw.map((s) => s.count));
    const topServices = topRaw.map((s) => ({
      ...s,
      pct: Math.round((s.count / maxTopCount) * 100),
    }));

    const byCategory = Array.from(categoryStats.values()).sort(
      (a, b) => b.revenue - a.revenue || b.count - a.count
    );

    const successRate =
      totalBookings > 0
        ? Math.round(((totalBookings - noWorkerBookings - cancelledBookings) / totalBookings) * 100)
        : 100;

    return {
      cityScope: cityFilter || 'ALL',
      kpis: {
        totalCustomers,
        activeWorkers: approvedWorkers,
        onlineWorkers,
        b2bPartners,
        totalBookings,
        completedBookings,
        searchingBookings,
        activeBookings,
        cancelledBookings,
        noWorkerBookings,
        openComplaints,
        totalRevenue: totalGrossRevenue,
        netPlatformRevenue,
        pendingWithdrawals: withdrawalsPending,
        pendingWithdrawalsCount: withdrawalsPendingCount,
        pendingRefundsCount,
        successRate,
      },
      revenueBreakdown: {
        totalGrossRevenue,
        bookingGmv,
        advanceDepositsCollected,
        finalSettlements,
        visitingFees,
        tipsCollected,
        platformCommission,
        customerPlatformFees,
        totalDiscounts,
        subscriptionRevenue,
        adRevenue,
        b2bRevenue,
        b2bPendingRevenue,
        totalRefunds,
        cancellationFeesRetained,
        workerNetPayouts,
        workerServicePayouts,
        workerB2BPayouts,
        withdrawalsPending,
        withdrawalsPendingCount,
        withdrawalsCompleted,
        codCashCollectedByWorkers,
        codDueToPlatform,
        netPlatformRevenue,
      },
      monthlyData,
      topServices,
      byCategory,
      // Legacy shape compatibility for AdminDashboard.jsx
      stats: {
        totalBookings,
        completedBookings,
        searchingBookings,
        activeBookings,
        cancelledBookings,
        noWorkerBookings,
        onlineWorkers,
        approvedWorkers,
        openComplaints,
        totalCustomers,
        demoRevenueInr: totalGrossRevenue,
        successRate,
      },
      totalBookings,
      completedBookings,
      searchingBookings,
      activeBookings,
      onlineWorkers,
      openComplaints,
      totalDemoRevenue: totalGrossRevenue,
      recentBookings,
    };
  };

  if (options.bypassCache) return loader();
  return analyticsCache.getOrSet(cacheKey, ANALYTICS_TTL_MS, loader);
}
