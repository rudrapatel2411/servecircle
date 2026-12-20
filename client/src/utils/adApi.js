import { getSession, requestApi } from './authSession';

export const AD_CATEGORIES = [
  'General',
  'Home Services',
  'Electronics & AC',
  'Automotive',
  'Food & Catering',
  'Events & Weddings',
  'Real Estate & Society',
  'Health & Wellness',
  'Education & Tuition',
  'Local Business',
];

export const AD_QUICK_CITIES = [
  'Bhavnagar',
  'Ahmedabad',
  'Surat',
  'Vadodara',
  'Rajkot',
  'Gandhinagar',
  'Mumbai',
  'Pune',
];

export const DEFAULT_AD_PRICING = {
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

/**
 * Injects lightweight Cloudinary transforms (f_auto,q_auto) so mobile & PC load
 * crisp small images instead of raw multi-megabyte originals.
 */
export function optimizeAdImageUrl(url, variant = 'feed') {
  if (!url || typeof url !== 'string') return '';
  if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
  if (url.includes('/upload/f_auto')) return url;
  const transform =
    variant === 'thumb'
      ? 'f_auto,q_auto,w_320,h_240,c_fill'
      : variant === 'lightbox'
      ? 'f_auto,q_auto,w_1400,c_limit'
      : 'f_auto,q_auto,w_900,c_limit';
  return url.replace('/upload/', `/upload/${transform}/`);
}

export function computeClientAdQuote({ placement, durationDays, targetAllCities = false, pricing = DEFAULT_AD_PRICING }) {
  const days = Math.min(30, Math.max(1, Math.round(Number(durationDays || 1))));
  const baseRate =
    placement === 'PLATFORM_AND_MEDIA'
      ? Number(pricing.platformPricePerDay || 129)
      : Number(pricing.mediaPricePerDay || 49);
  const mult =
    targetAllCities && Number(pricing.allCitiesExtraPct || 0) > 0
      ? 1 + Number(pricing.allCitiesExtraPct) / 100
      : 1;
  const pricePerDayInr = Math.round(baseRate * mult);
  const subtotalInr = pricePerDayInr * days;
  const tiers = [...(pricing.discounts || DEFAULT_AD_PRICING.discounts)].sort((a, b) => b.minDays - a.minDays);
  const matched = tiers.find((t) => days >= t.minDays);
  const discountPct = matched ? matched.discountPct : 0;
  const discountInr = Math.round((subtotalInr * discountPct) / 100);
  return {
    durationDays: days,
    pricePerDayInr,
    subtotalInr,
    discountPct,
    discountInr,
    totalAmountInr: Math.max(1, subtotalInr - discountInr),
  };
}

export function getMediaBasePath(role = 'customer') {
  const r = String(role || '').toLowerCase();
  if (r === 'worker') return '/worker/media';
  if (r === 'admin') return '/admin/ads';
  if (r === 'manager') return '/manager/ads';
  return '/customer/media';
}

const _spotlightCache = new Map();
const _spotlightInFlight = new Map();
const SPOTLIGHT_CACHE_TTL_MS = 30_000;
let _pricingCache = null;
let _pricingInFlight = null;

export function invalidateClientAdCaches() {
  _spotlightCache.clear();
  _spotlightInFlight.clear();
  _pricingCache = null;
}

export async function fetchAdPricing() {
  if (_pricingCache && _pricingCache.exp > Date.now()) {
    return _pricingCache.value;
  }
  if (_pricingInFlight) return _pricingInFlight;
  _pricingInFlight = requestApi('/api/ads/pricing')
    .then((res) => {
      const value = res?.pricing || DEFAULT_AD_PRICING;
      _pricingCache = { value, exp: Date.now() + 5 * 60_000 };
      return value;
    })
    .finally(() => {
      _pricingInFlight = null;
    });
  return _pricingInFlight;
}

export async function fetchMediaFeed({ city = '', category = '', cursor = '', limit = 6 } = {}) {
  const qs = new URLSearchParams();
  if (city) qs.set('city', city);
  if (category && category !== 'ALL') qs.set('category', category);
  if (cursor) qs.set('cursor', cursor);
  qs.set('limit', String(limit));
  return requestApi(`/api/ads/feed?${qs.toString()}`);
}

export async function fetchPlatformSpotlight(city = '') {
  const userId = getSession()?.user?.id || 'anon';
  const key = `${userId}:${city || 'ALL'}`.trim().toLowerCase();
  const cached = _spotlightCache.get(key);
  if (cached && cached.exp > Date.now()) {
    return cached.value;
  }
  const pending = _spotlightInFlight.get(key);
  if (pending) return pending;

  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  const promise = requestApi(`/api/ads/spotlight${qs}`)
    .then((res) => {
      _spotlightCache.set(key, { value: res, exp: Date.now() + SPOTLIGHT_CACHE_TTL_MS });
      return res;
    })
    .finally(() => {
      _spotlightInFlight.delete(key);
    });
  _spotlightInFlight.set(key, promise);
  return promise;
}

export async function fetchSavedAds() {
  const res = await requestApi('/api/ads/saved');
  return Array.isArray(res?.ads) ? res.ads : [];
}

export async function fetchMyAds() {
  const res = await requestApi('/api/ads/my');
  return Array.isArray(res?.ads) ? res.ads : [];
}

export async function fetchSingleAd(id) {
  const res = await requestApi(`/api/ads/${encodeURIComponent(id)}`);
  return res?.ad || null;
}

export async function submitAdvertisement(payload) {
  const res = await requestApi('/api/ads', { method: 'POST', body: payload });
  return res?.ad;
}

export async function toggleAdBookmark(id) {
  return requestApi(`/api/ads/${encodeURIComponent(id)}/save`, { method: 'POST' });
}

export async function trackAdInteraction(id, type = 'VIEW') {
  return requestApi(`/api/ads/${encodeURIComponent(id)}/track`, {
    method: 'POST',
    body: { type },
  }).catch(() => {});
}

export async function fetchAdminAdsQueue({ status = 'ALL', city = 'ALL' } = {}) {
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (city) qs.set('city', city);
  return requestApi(`/api/ads/admin/queue?${qs.toString()}`);
}

export async function reviewAdAction(id, action, rejectionReason = '') {
  const res = await requestApi(`/api/ads/admin/${encodeURIComponent(id)}/review`, {
    method: 'PATCH',
    body: { action, ...(rejectionReason ? { rejectionReason } : {}) },
  });
  invalidateClientAdCaches();
  return res?.ad;
}

export async function updateAdminAdPricing(pricing) {
  const res = await requestApi('/api/ads/admin/pricing', {
    method: 'PATCH',
    body: pricing,
  });
  invalidateClientAdCaches();
  return res?.pricing;
}
