import { getSession, requestApi } from './authSession';

// ── Lightweight Client TTL + In-Flight Dedup Cache ────────────────────────
const clientCache = new Map();
const inFlightRequests = new Map();

function readCache(key) {
  const entry = clientCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    clientCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function cachedFetch(key, ttlMs, loader) {
  const hit = readCache(key);
  if (hit !== undefined) return Promise.resolve(hit);
  const pending = inFlightRequests.get(key);
  if (pending) return pending;
  const p = Promise.resolve()
    .then(loader)
    .then((val) => {
      if (ttlMs > 0) {
        clientCache.set(key, { value: val, expiresAt: Date.now() + ttlMs });
      }
      return val;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });
  inFlightRequests.set(key, p);
  return p;
}

function dedupeFetch(key, loader) {
  const pending = inFlightRequests.get(key);
  if (pending) return pending;
  const p = Promise.resolve()
    .then(loader)
    .finally(() => {
      inFlightRequests.delete(key);
    });
  inFlightRequests.set(key, p);
  return p;
}

function userCacheTag() {
  const s = getSession();
  return s?.user?.id || 'anon';
}

export function invalidateBookingApiCaches(prefixes = []) {
  if (!prefixes || prefixes.length === 0) {
    clientCache.clear();
    return;
  }
  for (const key of clientCache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      clientCache.delete(key);
    }
  }
}

// ── Catalog & Subscriptions ───────────────────────────────────────────────

export async function fetchCatalogServices(params = {}) {
  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.search) qs.set('search', params.search);
  const query = qs.toString();
  if (params.search) {
    const data = await requestApi(`/api/catalog/services${query ? `?${query}` : ''}`);
    return data.services || [];
  }
  return cachedFetch(`catalog:services:${query || 'all'}`, 5 * 60_000, async () => {
    const data = await requestApi(`/api/catalog/services${query ? `?${query}` : ''}`);
    return data.services || [];
  });
}

export async function fetchCatalogServiceDetail(slugOrId) {
  return cachedFetch(`catalog:detail:${userCacheTag()}:${slugOrId}`, 2 * 60_000, () =>
    requestApi(`/api/catalog/services/${encodeURIComponent(slugOrId)}`)
  );
}

export async function fetchSubscriptionPlans() {
  return cachedFetch('catalog:plans', 5 * 60_000, async () => {
    const data = await requestApi('/api/catalog/plans');
    return data.plans || [];
  });
}

export async function fetchMySubscription() {
  return cachedFetch(`sub:me:${userCacheTag()}`, 20_000, () =>
    requestApi('/api/subscriptions/me')
  );
}

export async function fetchSubscriptionHistory() {
  return requestApi('/api/subscriptions/history');
}

export async function validateSubscriptionOffer(payload) {
  return requestApi('/api/subscriptions/validate-offer', {
    method: 'POST',
    body: payload,
  });
}

export async function checkoutSubscription(payload) {
  const res = await requestApi('/api/subscriptions/checkout', {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['sub:', 'wallet:', 'catalog:detail:']);
  return res;
}

export async function switchMySubscription(planCode, durationDays = 30) {
  const res = await requestApi('/api/subscriptions/switch', {
    method: 'POST',
    body: { planCode, durationDays },
  });
  invalidateBookingApiCaches(['sub:', 'catalog:detail:']);
  return res;
}

export async function expireDemoSubscription() {
  const res = await requestApi('/api/subscriptions/expire-demo', {
    method: 'POST',
  });
  invalidateBookingApiCaches(['sub:', 'catalog:detail:']);
  return res;
}

export async function evaluateBookingEligibility(payload) {
  const key = `eval:${userCacheTag()}:${payload.serviceSlugOrId}:${payload.serviceTier || 'standard'}:${payload.requirementsDelta || 0}:${payload.isEmergency ? 1 : 0}`;
  return cachedFetch(key, 20_000, () =>
    requestApi('/api/subscriptions/evaluate', {
      method: 'POST',
      body: payload,
    })
  );
}

// ── Customer Bookings & Execution ─────────────────────────────────────────

export async function createCustomerBooking(payload) {
  const res = await requestApi('/api/bookings', {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['bookings:', 'sub:', 'eval:', 'wallet:']);
  return res;
}

export async function fetchCustomerBookings(params = {}) {
  const qs = new URLSearchParams();
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.summary) qs.set('summary', '1');
  const query = qs.toString();
  if (params.summary) {
    const key = `bookings:summary:${userCacheTag()}:${query}`;
    if (params.force) invalidateBookingApiCaches([key]);
    return cachedFetch(key, 30_000, async () => {
      const data = await requestApi(`/api/bookings${query ? `?${query}` : ''}`);
      return data.bookings || [];
    });
  }
  const key = `bookings:list:${userCacheTag()}:${query}`;
  if (params.force) invalidateBookingApiCaches([key]);
  return cachedFetch(key, 15_000, async () => {
    const data = await requestApi(`/api/bookings${query ? `?${query}` : ''}`);
    return data.bookings || [];
  });
}

export async function fetchCustomerBookingById(bookingId, options = {}) {
  const key = `bookings:one:${userCacheTag()}:${bookingId}`;
  if (options.force) invalidateBookingApiCaches([key]);
  return cachedFetch(key, 10_000, async () => {
    const data = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}`);
    return data.booking;
  });
}

export async function cancelCustomerBooking(bookingId, reason = 'Cancelled by customer') {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    body: { reason },
  });
  invalidateBookingApiCaches(['bookings:', 'sub:', 'eval:', 'wallet:']);
  return res;
}

export async function convertBookingToAdvance(bookingId, scheduledStartAt, preferredWorkerId) {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/convert-to-advance`, {
    method: 'POST',
    body: { scheduledStartAt, ...(preferredWorkerId ? { preferredWorkerId } : {}) },
  });
  invalidateBookingApiCaches(['bookings:']);
  return res;
}

export async function reassignAdvanceBooking(bookingId, payload = {}) {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/reassign`, {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['bookings:']);
  return res;
}

export async function regenerateBookingOtp(bookingId) {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/otp/regenerate`, {
    method: 'POST',
  });
  invalidateBookingApiCaches([`bookings:one:${userCacheTag()}:${bookingId}`]);
  return res;
}

export async function decideBookingQuotation(bookingId, quotationId, decision, note = '') {
  const res = await requestApi(
    `/api/bookings/${encodeURIComponent(bookingId)}/quotations/${encodeURIComponent(quotationId)}/decide`,
    {
      method: 'POST',
      body: { decision, ...(note ? { note } : {}) },
    }
  );
  invalidateBookingApiCaches(['bookings:', 'wallet:']);
  return res;
}

export async function validateBookingCoupon(bookingId, code) {
  return requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/validate-coupon`, {
    method: 'POST',
    body: { code },
  });
}

export async function processBookingDemoPayment(bookingId, payload) {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/demo-payment`, {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['bookings:', 'wallet:']);
  return res;
}

export async function submitBookingReview(bookingId, rating, comment = '', tipAmount = 0) {
  const res = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/review`, {
    method: 'POST',
    body: { rating, comment, tipAmount },
  });
  invalidateBookingApiCaches(['wallet:', 'bookings:']);
  return res;
}

export async function fetchBookingInvoice(bookingId) {
  const data = await requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/invoice`);
  return data.invoice;
}

// ── Customer Wallet ───────────────────────────────────────────────────────

export async function fetchMyWallet() {
  return cachedFetch(`wallet:${userCacheTag()}`, 15_000, () =>
    requestApi('/api/wallet')
  );
}

export async function topupMyWallet(amount, method = 'UPI') {
  const res = await requestApi('/api/wallet/topup', {
    method: 'POST',
    body: { amount, method },
  });
  invalidateBookingApiCaches(['wallet:']);
  return res;
}

export async function redeemWalletPoints(points) {
  const res = await requestApi('/api/wallet/redeem', {
    method: 'POST',
    body: { points },
  });
  invalidateBookingApiCaches(['wallet:']);
  return res;
}

export async function settleWalletDue(method = 'UPI_DEMO', bookingId = undefined) {
  const res = await requestApi('/api/wallet/settle-due', {
    method: 'POST',
    body: { method, ...(bookingId ? { bookingId } : {}) },
  });
  invalidateBookingApiCaches(['wallet:', 'bookings:']);
  return res;
}

export async function fetchMyComplaints() {
  const data = await requestApi('/api/bookings/complaints/mine');
  return data.complaints || [];
}

// ── Location & Geocoding ──────────────────────────────────────────────────

export async function reverseGeocodeLocation(latitude, longitude) {
  const data = await requestApi('/api/location/reverse-geocode', {
    method: 'POST',
    body: { latitude, longitude },
  });
  return data.address;
}

export async function searchLocationAddress(q) {
  const data = await requestApi(`/api/location/search?q=${encodeURIComponent(q)}`);
  return data.results || [];
}

export async function fetchSavedAddresses() {
  return cachedFetch(`addresses:${userCacheTag()}`, 60_000, async () => {
    const data = await requestApi('/api/location/addresses');
    return data.addresses || [];
  });
}

export async function saveCustomerAddress(payload) {
  const data = await requestApi('/api/location/addresses', {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['addresses:']);
  return data.address;
}

export async function deleteSavedAddress(id) {
  const res = await requestApi(`/api/location/addresses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  invalidateBookingApiCaches(['addresses:']);
  return res;
}

export async function submitBookingComplaint(payload) {
  return requestApi('/api/bookings/complaints', {
    method: 'POST',
    body: payload,
  });
}

// ── Admin Operations ──────────────────────────────────────────────────────

export async function fetchAdminBookings(params = {}) {
  const qs = new URLSearchParams();
  if (params.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params.bookingMode && params.bookingMode !== 'ALL') qs.set('bookingMode', params.bookingMode);
  if (params.isEmergency) qs.set('isEmergency', 'true');
  if (params.categoryId) qs.set('categoryId', params.categoryId);
  if (params.search) qs.set('search', params.search);
  const q = qs.toString();
  if (params.search) {
    const data = await requestApi(`/api/admin/bookings${q ? `?${q}` : ''}`);
    return data.bookings || [];
  }
  const key = `admin:bookings:${q || 'all'}`;
  if (params.force) invalidateBookingApiCaches([key]);
  return cachedFetch(key, 15_000, async () => {
    const data = await requestApi(`/api/admin/bookings${q ? `?${q}` : ''}`);
    return data.bookings || [];
  });
}

export async function fetchAdminBookingDetail(bookingId) {
  return requestApi(`/api/admin/bookings/${encodeURIComponent(bookingId)}`);
}

export async function dispatchWorkerToBooking(bookingId, payload) {
  return requestApi(`/api/admin/bookings/${encodeURIComponent(bookingId)}/dispatch-worker`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchManagerBookings(params = {}) {
  const qs = new URLSearchParams();
  if (params.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params.bookingMode && params.bookingMode !== 'ALL') qs.set('bookingMode', params.bookingMode);
  if (params.isEmergency) qs.set('isEmergency', 'true');
  if (params.city) qs.set('city', params.city);
  if (params.search) qs.set('search', params.search);
  const q = qs.toString();
  const data = await requestApi(`/api/manager/bookings${q ? `?${q}` : ''}`);
  return data.bookings || [];
}

export async function fetchManagerBookingDetail(bookingId) {
  return requestApi(`/api/manager/bookings/${encodeURIComponent(bookingId)}`);
}

export async function dispatchWorkerToManagerBooking(bookingId, payload) {
  return requestApi(`/api/manager/bookings/${encodeURIComponent(bookingId)}/dispatch-worker`, {
    method: 'POST',
    body: payload,
  });
}

export async function fetchAdminCatalogConfig() {
  return requestApi('/api/admin/catalog-config');
}

export async function createAdminService(payload) {
  const res = await requestApi('/api/admin/catalog-config/services', {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['catalog:']);
  return res;
}

export async function updateAdminServiceConfig(serviceId, payload) {
  const res = await requestApi(`/api/admin/catalog-config/services/${encodeURIComponent(serviceId)}`, {
    method: 'PATCH',
    body: payload,
  });
  invalidateBookingApiCaches(['catalog:']);
  return res;
}

export async function deleteAdminService(serviceId, { archive = false } = {}) {
  const res = await requestApi(
    `/api/admin/catalog-config/services/${encodeURIComponent(serviceId)}${archive ? '?archive=1' : ''}`,
    { method: 'DELETE' }
  );
  invalidateBookingApiCaches(['catalog:']);
  return res;
}

export async function createAdminSkill(payload) {
  const res = await requestApi('/api/admin/catalog-config/skills', {
    method: 'POST',
    body: payload,
  });
  invalidateBookingApiCaches(['catalog:']);
  return res;
}

export async function upsertAdminPlanEntitlement(payload) {
  const res = await requestApi('/api/admin/catalog-config/entitlements', {
    method: 'PUT',
    body: payload,
  });
  invalidateBookingApiCaches(['catalog:']);
  return res;
}

export async function fetchAdminConfigs() {
  const data = await requestApi('/api/admin/configs');
  return data.configs || [];
}

export async function updateAdminConfig(key, value) {
  return requestApi(`/api/admin/configs/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: { value },
  });
}

export async function fetchAdminPayments() {
  return requestApi('/api/admin/payments');
}

export async function updateAdminWithdrawalStatus(withdrawalId, payload) {
  return requestApi(`/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function refundDemoPayment(paymentId, note = '') {
  return requestApi(`/api/admin/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST',
    body: { note },
  });
}

export async function fetchAdminComplaints() {
  const data = await requestApi('/api/admin/complaints');
  return data.complaints || [];
}

export async function updateAdminComplaint(complaintId, payload) {
  return requestApi(`/api/admin/complaints/${encodeURIComponent(complaintId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function fetchManagerComplaints() {
  const data = await requestApi('/api/manager/complaints');
  return data.complaints || [];
}

export async function updateManagerComplaint(complaintId, payload) {
  return requestApi(`/api/manager/complaints/${encodeURIComponent(complaintId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function fetchAdminReviews() {
  const data = await requestApi('/api/admin/reviews');
  return data.reviews || [];
}

export async function moderateAdminReview(reviewId, isModerated, moderationNote = '') {
  return requestApi(`/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'PATCH',
    body: { isModerated, moderationNote },
  });
}

export async function fetchAdminAnalytics(params = {}) {
  const qs = new URLSearchParams();
  if (params.range) qs.set('range', params.range);
  if (params.city && params.city !== 'ALL') qs.set('city', params.city);
  if (params.refresh) qs.set('refresh', '1');
  const q = qs.toString();
  return requestApi(`/api/admin/analytics${q ? `?${q}` : ''}`);
}

export async function fetchAdminOpsHeatmap() {
  return requestApi('/api/admin/ops-heatmap');
}

export async function broadcastAdminNotification(payload) {
  return requestApi('/api/admin/notifications/broadcast', {
    method: 'POST',
    body: payload,
  });
}

export async function getBookingWarranty(bookingId) {
  return requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/warranty`);
}

export async function submitWarrantyClaim(bookingId, payload) {
  return requestApi(`/api/bookings/${encodeURIComponent(bookingId)}/warranty-claim`, {
    method: 'POST',
    body: payload,
  });
}

export async function adminListWarrantyClaims(status = '') {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await requestApi(`/api/admin/warranty-claims${qs}`);
  return data.claims || [];
}

export async function adminResolveWarrantyClaim(claimId, payload) {
  return requestApi(`/api/admin/warranty-claims/${encodeURIComponent(claimId)}/resolve`, {
    method: 'POST',
    body: payload,
  });
}

export async function adminWaiveWorkerStrikes(workerProfileId, note = 'Cleared by Admin') {
  return requestApi(`/api/admin/workers/${encodeURIComponent(workerProfileId)}/waive-strikes`, {
    method: 'POST',
    body: { note },
  });
}

// ── Real Ride / Safety SOS ────────────────────────────────────────────────
export async function triggerRideSos(payload) {
  return requestApi('/api/bookings/sos', {
    method: 'POST',
    body: payload,
  });
}

// ── Manager Withdrawals, Cancellation Refunds & Revenue Analytics ─────────
export async function fetchManagerAnalytics(city = '') {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  return requestApi(`/api/manager/analytics${qs}`);
}

export async function fetchManagerWithdrawals(city = '') {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  const data = await requestApi(`/api/manager/withdrawals${qs}`);
  return data;
}

export async function reviewManagerWithdrawal(withdrawalId, payload) {
  return requestApi(`/api/manager/withdrawals/${encodeURIComponent(withdrawalId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function fetchManagerCancellations(city = '') {
  const qs = city ? `?city=${encodeURIComponent(city)}` : '';
  return requestApi(`/api/manager/cancellations${qs}`);
}

export async function processManagerCancellationRefund(bookingId, payload) {
  return requestApi(`/api/manager/cancellations/${encodeURIComponent(bookingId)}/refund`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function fetchAdminCancellations() {
  const data = await requestApi('/api/admin/cancellations');
  return data.cancellations || [];
}

export async function processAdminCancellationRefund(bookingId, payload) {
  return requestApi(`/api/admin/cancellations/${encodeURIComponent(bookingId)}/refund`, {
    method: 'PATCH',
    body: payload,
  });
}
