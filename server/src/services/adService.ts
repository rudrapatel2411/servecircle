import crypto from 'node:crypto';
import {
  AdPlacement,
  AdStatus,
  NotificationPriority,
  Prisma,
  SubscriptionTier,
  UserRole,
} from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { TtlCache } from '../lib/ttlCache.js';
import { uploadImageToCloudinary } from './cloudinaryService.js';
import { getActiveCustomerSubscription } from './subscriptionService.js';
import { deliverOutboxEntriesNow, enqueueNotificationOutbox, flushNotificationOutbox } from './outboxService.js';
import { moderateAdvertisementWithAi } from './aiAdModeratorService.js';

export const AD_PRICING_CONFIG_KEY = 'ad_pricing_config';
const AD_SPOTLIGHT_TTL_MS = 30_000;
const AD_PRICING_TTL_MS = 5 * 60_000;
const AD_CITIES_TTL_MS = 60_000;
const AD_EXPIRED_SYNC_INTERVAL_MS = 5 * 60_000;

const spotlightCache = new TtlCache<unknown>(40);
const adPricingCache = new TtlCache<AdPricingConfig>(4);
const adCitiesCache = new TtlCache<string[]>(4);
const adViewSeenCache = new TtlCache<boolean>(2000);
let lastExpiredSyncAt = 0;
let expiredSyncRunning: Promise<void> | null = null;

export interface AdPricingConfig {
  mediaPricePerDay: number;
  platformPricePerDay: number;
  maxDurationDays: number;
  maxPhotos: number;
  discounts: Array<{ minDays: number; discountPct: number }>;
  allCitiesExtraPct: number;
}

export const DEFAULT_AD_PRICING: AdPricingConfig = {
  mediaPricePerDay: 49,
  platformPricePerDay: 129,
  maxDurationDays: 30,
  maxPhotos: 5,
  discounts: [
    { minDays: 30, discountPct: 20 },
    { minDays: 15, discountPct: 15 },
    { minDays: 7, discountPct: 10 },
  ],
  allCitiesExtraPct: 0,
};

export function invalidateAdSpotlightCache() {
  spotlightCache.clear();
  adCitiesCache.clear();
}

export async function getAdPricingConfig(): Promise<AdPricingConfig> {
  return adPricingCache.getOrSet('pricing', AD_PRICING_TTL_MS, async () => {
    const row = await prisma.platformConfig.findUnique({
      where: { key: AD_PRICING_CONFIG_KEY },
    });
    if (!row || typeof row.value !== 'object' || !row.value) {
      return { ...DEFAULT_AD_PRICING };
    }
    const val = row.value as Partial<AdPricingConfig>;
    return {
      mediaPricePerDay: Math.max(1, Number(val.mediaPricePerDay ?? DEFAULT_AD_PRICING.mediaPricePerDay)),
      platformPricePerDay: Math.max(1, Number(val.platformPricePerDay ?? DEFAULT_AD_PRICING.platformPricePerDay)),
      maxDurationDays: Math.min(30, Math.max(1, Number(val.maxDurationDays ?? DEFAULT_AD_PRICING.maxDurationDays))),
      maxPhotos: Math.min(5, Math.max(1, Number(val.maxPhotos ?? DEFAULT_AD_PRICING.maxPhotos))),
      discounts:
        Array.isArray(val.discounts) && val.discounts.length > 0
          ? val.discounts
          : DEFAULT_AD_PRICING.discounts,
      allCitiesExtraPct: Math.max(0, Number(val.allCitiesExtraPct ?? 0)),
    };
  });
}

export async function updateAdPricingConfig(adminId: string, next: Partial<AdPricingConfig>) {
  const current = await getAdPricingConfig();
  const merged: AdPricingConfig = {
    ...current,
    ...(next.mediaPricePerDay != null ? { mediaPricePerDay: Math.max(1, Math.round(next.mediaPricePerDay)) } : {}),
    ...(next.platformPricePerDay != null ? { platformPricePerDay: Math.max(1, Math.round(next.platformPricePerDay)) } : {}),
    maxDurationDays: 30, // Hard platform cap
    maxPhotos: 5,
    ...(Array.isArray(next.discounts) ? { discounts: next.discounts } : {}),
    ...(next.allCitiesExtraPct != null ? { allCitiesExtraPct: Math.max(0, Math.round(next.allCitiesExtraPct)) } : {}),
  };

  await prisma.platformConfig.upsert({
    where: { key: AD_PRICING_CONFIG_KEY },
    update: {
      value: merged as unknown as Prisma.InputJsonValue,
      updatedById: adminId,
    },
    create: {
      key: AD_PRICING_CONFIG_KEY,
      value: merged as unknown as Prisma.InputJsonValue,
      description: 'ServeCircle Advertisement module daily pricing and max duration settings',
      isDemoSetting: false,
      updatedById: adminId,
    },
  });
  adPricingCache.clear();
  return merged;
}

export function computeAdPriceQuote(params: {
  placement: AdPlacement;
  durationDays: number;
  targetAllCities?: boolean;
  config: AdPricingConfig;
}) {
  const days = Math.min(30, Math.max(1, Math.round(params.durationDays)));
  const baseRate =
    params.placement === AdPlacement.PLATFORM_AND_MEDIA
      ? params.config.platformPricePerDay
      : params.config.mediaPricePerDay;
  const cityMultiplier =
    params.targetAllCities && params.config.allCitiesExtraPct > 0
      ? 1 + params.config.allCitiesExtraPct / 100
      : 1;
  const pricePerDayInr = Math.round(baseRate * cityMultiplier);
  const subtotalInr = pricePerDayInr * days;

  const sortedTiers = [...params.config.discounts].sort((a, b) => b.minDays - a.minDays);
  const matchedTier = sortedTiers.find((t) => days >= t.minDays);
  const discountPct = matchedTier ? matchedTier.discountPct : 0;
  const discountInr = Math.round((subtotalInr * discountPct) / 100);
  const totalAmountInr = Math.max(1, subtotalInr - discountInr);

  return {
    durationDays: days,
    pricePerDayInr,
    subtotalInr,
    discountPct,
    discountInr,
    totalAmountInr,
  };
}

function normalizeImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
}

function genAdCode(): string {
  return `AD-${crypto.randomInt(100000, 999999)}`;
}

function serializeAd(
  ad: {
    id: string;
    adCode: string;
    creatorId: string;
    creatorRole: UserRole;
    title: string;
    description: string;
    category: string;
    city: string;
    targetAllCities: boolean;
    images: Prisma.JsonValue;
    ctaLabel: string | null;
    ctaUrl: string | null;
    placement: AdPlacement;
    durationDays: number;
    pricePerDayInr: number;
    discountPct: number;
    totalAmountInr: number;
    paymentStatus: string;
    status: AdStatus;
    rejectionReason: string | null;
    startsAt: Date | null;
    expiresAt: Date | null;
    viewsCount: number;
    clicksCount: number;
    savesCount: number;
    createdAt: Date;
    updatedAt: Date;
    creator?: {
      id: string;
      fullName: string;
      phone?: string;
      role: UserRole;
      avatarUrl: string | null;
      city: string | null;
    };
  },
  isSaved = false,
  options?: { includeCreatorPhone?: boolean }
) {
  const includeCreatorPhone = Boolean(options?.includeCreatorPhone);
  const nowMs = Date.now();
  const isExpired = ad.expiresAt ? ad.expiresAt.getTime() <= nowMs : false;
  const daysLeft =
    ad.expiresAt && !isExpired
      ? Math.max(1, Math.ceil((ad.expiresAt.getTime() - nowMs) / (1000 * 60 * 60 * 24)))
      : 0;

  return {
    id: ad.id,
    adCode: ad.adCode,
    creatorId: ad.creatorId,
    creatorRole: ad.creatorRole,
    title: ad.title,
    description: ad.description,
    category: ad.category,
    city: ad.city,
    targetAllCities: ad.targetAllCities,
    images: normalizeImages(ad.images),
    ctaLabel: ad.ctaLabel,
    ctaUrl: ad.ctaUrl,
    placement: ad.placement,
    durationDays: ad.durationDays,
    pricePerDayInr: ad.pricePerDayInr,
    discountPct: ad.discountPct,
    totalAmountInr: ad.totalAmountInr,
    paymentStatus: ad.paymentStatus,
    status: isExpired && ad.status === AdStatus.APPROVED ? AdStatus.EXPIRED : ad.status,
    rejectionReason: ad.rejectionReason,
    startsAt: ad.startsAt?.toISOString() ?? null,
    expiresAt: ad.expiresAt?.toISOString() ?? null,
    daysLeft,
    viewsCount: ad.viewsCount,
    clicksCount: ad.clicksCount,
    savesCount: ad.savesCount,
    isSaved,
    createdAt: ad.createdAt.toISOString(),
    creator: ad.creator
      ? {
          id: ad.creator.id,
          fullName: ad.creator.fullName,
          ...(includeCreatorPhone && ad.creator.phone ? { phone: ad.creator.phone } : {}),
          role: ad.creator.role,
          avatarUrl: ad.creator.avatarUrl,
          city: ad.creator.city,
        }
      : null,
  };
}

/**
 * Throttled, non-blocking background sweep that marks expired ads and cleans
 * expired saved entries without adding ~1s latency to every read request.
 * All read queries independently filter `expiresAt: { gt: now }`.
 */
function scheduleExpiredAdsSync() {
  const nowMs = Date.now();
  if (expiredSyncRunning || nowMs - lastExpiredSyncAt < AD_EXPIRED_SYNC_INTERVAL_MS) {
    return;
  }
  lastExpiredSyncAt = nowMs;
  expiredSyncRunning = (async () => {
    const now = new Date();
    const expired = await prisma.advertisement.findMany({
      where: {
        status: AdStatus.APPROVED,
        expiresAt: { lte: now },
      },
      select: { id: true },
      take: 50,
    });
    if (expired.length === 0) return;

    const ids = expired.map((e) => e.id);
    await prisma.$transaction([
      prisma.advertisement.updateMany({
        where: { id: { in: ids } },
        data: { status: AdStatus.EXPIRED },
      }),
      prisma.adSave.deleteMany({
        where: { adId: { in: ids } },
      }),
    ]);
    invalidateAdSpotlightCache();
  })()
    .catch(() => {})
    .finally(() => {
      expiredSyncRunning = null;
    });
}

export async function createAdvertisement(params: {
  creatorId: string;
  creatorRole: UserRole;
  title: string;
  description: string;
  category: string;
  city: string;
  targetAllCities?: boolean;
  images: string[];
  ctaLabel?: string;
  ctaUrl?: string;
  placement: AdPlacement;
  durationDays: number;
}) {
  const config = await getAdPricingConfig();
  if (params.durationDays < 1 || params.durationDays > 30) {
    throw new AppError(400, 'Advertisement duration must be between 1 and 30 days.', 'INVALID_DURATION');
  }
  if (!Array.isArray(params.images) || params.images.length < 1 || params.images.length > config.maxPhotos) {
    throw new AppError(400, `Upload between 1 and ${config.maxPhotos} photos.`, 'INVALID_IMAGES');
  }

  // Run fast AI moderation & image safety check in parallel with Cloudinary upload
  const [uploadedUrls, moderation] = await Promise.all([
    Promise.all(
      params.images.map(async (rawImg, i) => {
        const res = await uploadImageToCloudinary(
          rawImg.trim(),
          'ads',
          `ad_${params.creatorId.slice(0, 8)}_${Date.now()}_${i}`
        );
        return res.url;
      })
    ),
    moderateAdvertisementWithAi({
      title: params.title.trim(),
      description: params.description.trim(),
      category: params.category.trim() || 'General',
      city: params.city.trim() || 'Bhavnagar',
      ctaUrl: params.ctaUrl?.trim(),
      images: params.images,
    }),
  ]);

  const price = computeAdPriceQuote({
    placement: params.placement,
    durationDays: params.durationDays,
    targetAllCities: Boolean(params.targetAllCities),
    config,
  });

  const now = new Date();
  const autoApproved = moderation.decision === 'APPROVE';
  const autoRejected = moderation.decision === 'REJECT';
  const initialStatus = autoApproved
    ? AdStatus.APPROVED
    : autoRejected
    ? AdStatus.REJECTED
    : AdStatus.PENDING_APPROVAL;
  const expiresAt = autoApproved ? new Date(now.getTime() + price.durationDays * 24 * 60 * 60 * 1000) : null;

  const ad = await prisma.advertisement.create({
    data: {
      adCode: genAdCode(),
      creatorId: params.creatorId,
      creatorRole: params.creatorRole,
      title: params.title.trim(),
      description: params.description.trim(),
      category: params.category.trim() || 'General',
      city: params.city.trim() || 'Bhavnagar',
      targetAllCities: Boolean(params.targetAllCities),
      images: uploadedUrls as unknown as Prisma.InputJsonValue,
      ctaLabel: params.ctaLabel?.trim() || null,
      ctaUrl: params.ctaUrl?.trim() || null,
      placement: params.placement,
      durationDays: price.durationDays,
      pricePerDayInr: price.pricePerDayInr,
      discountPct: price.discountPct,
      totalAmountInr: price.totalAmountInr,
      paymentStatus: 'PAID_DEMO',
      status: initialStatus,
      ...(autoApproved ? { startsAt: now, expiresAt, reviewedAt: now } : {}),
      ...(autoRejected ? { rejectionReason: `AI Moderation: ${moderation.reason}`, reviewedAt: now } : {}),
    },
    include: {
      creator: {
        select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
      },
    },
  });

  if (autoApproved) {
    invalidateAdSpotlightCache();
  }

  // Notify creator (if auto-approved/rejected) or admins/managers asynchronously
  void (async () => {
    try {
      if (autoApproved || autoRejected) {
        const entry = await enqueueNotificationOutbox({
          userId: ad.creatorId,
          eventType: 'ad:status_updated',
          room: `user:${ad.creatorId}`,
          priority: NotificationPriority.HIGH,
          title: autoApproved ? 'Your Ad Was AI Auto-Approved & Is Live!' : 'Advertisement Declined by AI Review',
          message: autoApproved
            ? `"${ad.title}" passed AI safety & quality checks (${moderation.confidence}%) and is now live.`
            : `"${ad.title}" was declined: ${moderation.reason}`,
          actionUrl: ad.creatorRole === UserRole.WORKER ? '/worker/media' : '/customer/media',
          payload: {
            adId: ad.id,
            status: ad.status,
            title: ad.title,
            aiModeration: {
              decision: moderation.decision,
              confidence: moderation.confidence,
              reason: moderation.reason,
              flags: moderation.flags,
            },
          },
          dedupeKey: `ad_ai_mod:${ad.id}`,
        });
        await deliverOutboxEntriesNow([entry]).catch(() => {});
        return;
      }

      const admins = await prisma.user.findMany({
        where: { role: { in: [UserRole.ADMIN, UserRole.MANAGER] } },
        select: { id: true, role: true },
        take: 10,
      });
      const entries = await Promise.all(
        admins.map((admin) =>
          enqueueNotificationOutbox({
            userId: admin.id,
            eventType: 'ad:submitted',
            room: admin.role === UserRole.ADMIN ? 'admin:ops' : 'manager:ops',
            priority: NotificationPriority.HIGH,
            title: 'New Advertisement Needs Quick Review',
            message: `${ad.creator?.fullName || 'User'} submitted "${ad.title}" — AI check (${moderation.confidence}%): ${moderation.reason}`,
            actionUrl: admin.role === UserRole.ADMIN ? '/admin/ads' : '/manager/ads',
            payload: {
              adId: ad.id,
              adCode: ad.adCode,
              title: ad.title,
              city: ad.city,
              placement: ad.placement,
              aiModeration: {
                decision: moderation.decision,
                confidence: moderation.confidence,
                reason: moderation.reason,
                flags: moderation.flags,
              },
            },
            dedupeKey: `ad_submitted:${ad.id}:${admin.id}`,
          }).catch(() => null)
        )
      );
      const valid = entries.filter((e): e is NonNullable<typeof e> => Boolean(e));
      if (valid.length > 0) {
        await deliverOutboxEntriesNow(valid).catch(() => flushNotificationOutbox(10));
      }
    } catch {
      // Non-blocking notification failure should never break ad submission
    }
  })();

  return {
    ...serializeAd(ad, false, { includeCreatorPhone: true }),
    aiModeration: moderation,
  };
}

/**
 * Low-load cursor-paginated active Media Feed.
 * Prioritizes exact user city (e.g. Bhavnagar) + ALL_CITIES ads unless filterCity === 'ALL'.
 */
export async function getMediaFeed(params: {
  userId?: string;
  city?: string;
  category?: string;
  cursor?: string;
  limit?: number;
}) {
  scheduleExpiredAdsSync();
  const now = new Date();
  const limit = Math.min(20, Math.max(1, params.limit || 6));
  const cityFilter = (params.city || '').trim();
  const isAllCities = !cityFilter || cityFilter.toUpperCase() === 'ALL';

  const where: Prisma.AdvertisementWhereInput = {
    status: AdStatus.APPROVED,
    expiresAt: { gt: now },
    ...(params.category && params.category.trim().toUpperCase() !== 'ALL'
      ? { category: { equals: params.category.trim(), mode: 'insensitive' } }
      : {}),
    ...(!isAllCities
      ? {
          OR: [
            { city: { contains: cityFilter, mode: 'insensitive' } },
            { targetAllCities: true },
          ],
        }
      : {}),
  };

  const loadCities = () =>
    adCitiesCache.getOrSet('cities', AD_CITIES_TTL_MS, async () => {
      const cityRows = await prisma.advertisement.findMany({
        where: { status: AdStatus.APPROVED, expiresAt: { gt: now } },
        select: { city: true },
        distinct: ['city'],
        take: 25,
      });
      return cityRows.map((c) => c.city).filter(Boolean).sort();
    });

  const [initialRows, availableCities] = await Promise.all([
    prisma.advertisement.findMany({
      where,
      include: {
        creator: {
          select: { id: true, fullName: true, role: true, avatarUrl: true, city: true },
        },
      },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    }),
    loadCities(),
  ]);

  let rows = initialRows;
  // Fallback: if city-specific query returned 0 on page 1, show active ads from all cities
  let usedCityFallback = false;
  if (rows.length === 0 && !isAllCities && !params.cursor) {
    usedCityFallback = true;
    rows = await prisma.advertisement.findMany({
      where: {
        status: AdStatus.APPROVED,
        expiresAt: { gt: now },
        ...(params.category && params.category !== 'ALL'
          ? { category: { equals: params.category, mode: 'insensitive' } }
          : {}),
      },
      include: {
        creator: {
          select: { id: true, fullName: true, role: true, avatarUrl: true, city: true },
        },
      },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null;

  let savedSet = new Set<string>();
  if (params.userId && pageRows.length > 0) {
    const saved = await prisma.adSave.findMany({
      where: {
        userId: params.userId,
        adId: { in: pageRows.map((r) => r.id) },
      },
      select: { adId: true },
    });
    savedSet = new Set(saved.map((s) => s.adId));
  }

  return {
    ads: pageRows.map((ad) => serializeAd(ad, savedSet.has(ad.id))),
    nextCursor,
    hasMore,
    usedCityFallback,
    availableCities,
  };
}

/**
 * Platform Dashboard AD Spotlight.
 * STRICT SERVER-SIDE RULE: PRO & ULTRA customers get { ads: [], adFree: true }!
 */
export async function getPlatformSpotlightAds(params: {
  userId?: string;
  userRole?: UserRole;
  city?: string;
}) {
  // Enforce PRO & ULTRA Ad-Free Platform Dashboard rule server-side
  if (params.userId && params.userRole === UserRole.CUSTOMER) {
    const sub = await getActiveCustomerSubscription(params.userId).catch(() => null);
    const planCode = sub?.plan?.code ?? SubscriptionTier.FREE;
    if (planCode === SubscriptionTier.PRO || planCode === SubscriptionTier.ULTRA) {
      return { ads: [], adFree: true, planCode };
    }
  }

  const cityKey = (params.city || 'ALL').trim().toLowerCase();
  const cacheKey = `spotlight:${cityKey}`;

  const ads = await spotlightCache.getOrSet(cacheKey, AD_SPOTLIGHT_TTL_MS, async () => {
    scheduleExpiredAdsSync();
    const now = new Date();
    const cityTrimmed = (params.city || '').trim();

    let rows = await prisma.advertisement.findMany({
      where: {
        status: AdStatus.APPROVED,
        placement: AdPlacement.PLATFORM_AND_MEDIA,
        expiresAt: { gt: now },
        ...(cityTrimmed && cityTrimmed.toUpperCase() !== 'ALL'
          ? {
              OR: [
                { city: { contains: cityTrimmed, mode: 'insensitive' } },
                { targetAllCities: true },
              ],
            }
          : {}),
      },
      include: {
        creator: {
          select: { id: true, fullName: true, role: true, avatarUrl: true, city: true },
        },
      },
      orderBy: [{ targetAllCities: 'asc' }, { startsAt: 'desc' }, { createdAt: 'desc' }],
      take: 25,
    });

    if (rows.length === 0 && cityTrimmed) {
      rows = await prisma.advertisement.findMany({
        where: {
          status: AdStatus.APPROVED,
          placement: AdPlacement.PLATFORM_AND_MEDIA,
          expiresAt: { gt: now },
        },
        include: {
          creator: {
            select: { id: true, fullName: true, role: true, avatarUrl: true, city: true },
          },
        },
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
        take: 25,
      });
    }

    return rows.map((ad) => serializeAd(ad, false));
  });

  return { ads, adFree: false };
}

export async function getSavedAds(userId: string) {
  scheduleExpiredAdsSync();
  const now = new Date();
  const saves = await prisma.adSave.findMany({
    where: {
      userId,
      ad: {
        status: AdStatus.APPROVED,
        expiresAt: { gt: now },
      },
    },
    include: {
      ad: {
        include: {
          creator: {
            select: { id: true, fullName: true, role: true, avatarUrl: true, city: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return saves.map((s) => serializeAd(s.ad, true));
}

export async function getMySubmittedAds(userId: string) {
  scheduleExpiredAdsSync();
  const rows = await prisma.advertisement.findMany({
    where: { creatorId: userId },
    include: {
      creator: {
        select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((ad) => serializeAd(ad, false, { includeCreatorPhone: true }));
}

export async function getSingleAdById(adId: string, userId?: string, userRole?: UserRole) {
  scheduleExpiredAdsSync();
  const ad = await prisma.advertisement.findUnique({
    where: { id: adId },
    include: {
      creator: {
        select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
      },
    },
  });
  if (!ad) throw new AppError(404, 'Advertisement not found', 'AD_NOT_FOUND');

  const isPrivileged = userRole === UserRole.ADMIN || userRole === UserRole.MANAGER;
  const isOwner = Boolean(userId && ad.creatorId === userId);
  const isExpired = ad.expiresAt ? ad.expiresAt.getTime() <= Date.now() : false;
  if (!isPrivileged && !isOwner && (ad.status !== AdStatus.APPROVED || isExpired)) {
    throw new AppError(404, 'Advertisement is no longer active', 'AD_NOT_FOUND');
  }

  let isSaved = false;
  if (userId) {
    const save = await prisma.adSave.findUnique({
      where: { adId_userId: { adId: ad.id, userId } },
      select: { id: true },
    });
    isSaved = Boolean(save);
  }
  return serializeAd(ad, isSaved, { includeCreatorPhone: isPrivileged || isOwner });
}

export async function toggleAdSave(adId: string, userId: string) {
  const now = new Date();
  const ad = await prisma.advertisement.findUnique({
    where: { id: adId },
    select: { id: true, status: true, expiresAt: true },
  });
  if (!ad || ad.status !== AdStatus.APPROVED || (ad.expiresAt && ad.expiresAt <= now)) {
    throw new AppError(404, 'This advertisement is no longer active.', 'AD_EXPIRED');
  }

  const existing = await prisma.adSave.findUnique({
    where: { adId_userId: { adId, userId } },
  });

  if (existing) {
    await prisma.$transaction([
      prisma.adSave.delete({ where: { id: existing.id } }),
      prisma.advertisement.update({
        where: { id: adId },
        data: { savesCount: { decrement: 1 } },
      }),
    ]);
    return { saved: false };
  }

  await prisma.$transaction([
    prisma.adSave.create({ data: { adId, userId } }),
    prisma.advertisement.update({
      where: { id: adId },
      data: { savesCount: { increment: 1 } },
    }),
  ]);
  return { saved: true };
}

export async function trackAdMetric(adId: string, type: 'VIEW' | 'CLICK', userId?: string) {
  if (type === 'VIEW') {
    if (!userId) return { ok: true, counted: false };
    const seenKey = `${adId}:${userId}`;
    if (adViewSeenCache.get(seenKey)) {
      return { ok: true, counted: false };
    }
    try {
      const inserted = await prisma.adView.createMany({
        data: [{ adId, userId }],
        skipDuplicates: true,
      });
      adViewSeenCache.set(seenKey, true, 15 * 60_000);
      if (inserted.count > 0) {
        await prisma.advertisement
          .update({
            where: { id: adId },
            data: { viewsCount: { increment: 1 } },
          })
          .catch(() => {});
        return { ok: true, counted: true };
      }
    } catch {
      // Ignore if ad no longer exists
    }
    return { ok: true, counted: false };
  }

  await prisma.advertisement
    .update({
      where: { id: adId },
      data: { clicksCount: { increment: 1 } },
    })
    .catch(() => {});
  return { ok: true, counted: true };
}

export async function getAdminAdsQueue(params: { status?: string; city?: string }) {
  scheduleExpiredAdsSync();
  const where: Prisma.AdvertisementWhereInput = {};
  if (params.status && params.status !== 'ALL') {
    where.status = params.status as AdStatus;
  }
  if (params.city && params.city.trim().toUpperCase() !== 'ALL') {
    const cityTrimmed = params.city.trim();
    where.OR = [
      { city: { contains: cityTrimmed, mode: 'insensitive' } },
      { targetAllCities: true },
    ];
  }

  const [rows, counts] = await Promise.all([
    prisma.advertisement.findMany({
      where,
      include: {
        creator: {
          select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 150,
    }),
    prisma.advertisement.groupBy({
      by: ['status'],
      _count: { id: true },
    }),
  ]);

  const countMap: Record<string, number> = {};
  for (const c of counts) {
    countMap[c.status] = c._count.id;
  }

  return {
    ads: rows.map((ad) => serializeAd(ad, false, { includeCreatorPhone: true })),
    counts: {
      PENDING_APPROVAL: countMap.PENDING_APPROVAL || 0,
      APPROVED: countMap.APPROVED || 0,
      REJECTED: countMap.REJECTED || 0,
      PAUSED: countMap.PAUSED || 0,
      EXPIRED: countMap.EXPIRED || 0,
    },
  };
}

export async function reviewAdvertisement(params: {
  adId: string;
  reviewerId: string;
  action: 'APPROVE' | 'REJECT' | 'PAUSE' | 'RESUME';
  rejectionReason?: string;
}) {
  const ad = await prisma.advertisement.findUnique({
    where: { id: params.adId },
    include: {
      creator: {
        select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
      },
    },
  });
  if (!ad) throw new AppError(404, 'Advertisement not found', 'AD_NOT_FOUND');

  const now = new Date();
  let data: Prisma.AdvertisementUpdateInput;
  let notifyTitle = '';
  let notifyMsg = '';

  if (params.action === 'APPROVE') {
    const expiresAt = new Date(now.getTime() + ad.durationDays * 24 * 60 * 60 * 1000);
    data = {
      status: AdStatus.APPROVED,
      startsAt: now,
      expiresAt,
      rejectionReason: null,
      reviewedBy: { connect: { id: params.reviewerId } },
      reviewedAt: now,
    };
    notifyTitle = 'Your Ad is Live! 🎉';
    notifyMsg = `"${ad.title}" has been approved and is now live for ${ad.durationDays} day(s) until ${expiresAt.toLocaleDateString('en-IN')}.`;
  } else if (params.action === 'REJECT') {
    const reason = (params.rejectionReason || 'Does not meet ServeCircle ad guidelines.').trim();
    data = {
      status: AdStatus.REJECTED,
      rejectionReason: reason,
      reviewedBy: { connect: { id: params.reviewerId } },
      reviewedAt: now,
    };
    notifyTitle = 'Advertisement Needs Update';
    notifyMsg = `"${ad.title}" was rejected: ${reason}`;
  } else if (params.action === 'PAUSE') {
    data = { status: AdStatus.PAUSED, reviewedBy: { connect: { id: params.reviewerId } }, reviewedAt: now };
    notifyTitle = 'Advertisement Paused';
    notifyMsg = `"${ad.title}" has been temporarily paused by Admin.`;
  } else {
    if (ad.expiresAt && ad.expiresAt <= now) {
      throw new AppError(400, 'Cannot resume an expired advertisement.', 'AD_EXPIRED');
    }
    data = { status: AdStatus.APPROVED, reviewedBy: { connect: { id: params.reviewerId } }, reviewedAt: now };
    notifyTitle = 'Advertisement Resumed';
    notifyMsg = `"${ad.title}" is live again.`;
  }

  const updated = await prisma.advertisement.update({
    where: { id: ad.id },
    data,
    include: {
      creator: {
        select: { id: true, fullName: true, phone: true, role: true, avatarUrl: true, city: true },
      },
    },
  });

  invalidateAdSpotlightCache();

  // Fire notification asynchronously so Admin approve/reject feels instant
  void enqueueNotificationOutbox({
    userId: ad.creatorId,
    eventType: 'ad:status_updated',
    room: `user:${ad.creatorId}`,
    priority: NotificationPriority.HIGH,
    title: notifyTitle,
    message: notifyMsg,
    actionUrl: ad.creatorRole === UserRole.WORKER ? '/worker/media' : '/customer/media',
    payload: { adId: ad.id, status: updated.status, title: ad.title },
    dedupeKey: `ad_review:${ad.id}:${params.action}:${Date.now()}`,
  })
    .then(() => flushNotificationOutbox(5))
    .catch(() => {});

  return serializeAd(updated, false, { includeCreatorPhone: true });
}
