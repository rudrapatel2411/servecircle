import { getSession, isTokenExpired, requestApi, requestAuth, saveSession, clearSession } from '../../utils/authSession.js';
import { compressImageToDataUrl } from '../../utils/imageCompressor.js';

const WORKER_SESSION_KEY = 'servecircle_worker_session';

const workerCache = new Map();
const workerInFlight = new Map();

function workerCacheTag(token) {
  const sess = getSession() || getWorkerSession();
  return sess?.user?.id || (token ? token.slice(-12) : 'anon');
}

export function invalidateWorkerApiCaches(prefixes = []) {
  if (!prefixes || prefixes.length === 0) {
    workerCache.clear();
    return;
  }
  for (const key of workerCache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      workerCache.delete(key);
    }
  }
}

function cachedWorkerFetch(key, ttlMs, loader, force = false) {
  if (force) {
    workerCache.delete(key);
  } else {
    const hit = workerCache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return Promise.resolve(hit.value);
    }
    if (hit) workerCache.delete(key);
  }
  const pending = workerInFlight.get(key);
  if (pending) return pending;
  const p = Promise.resolve()
    .then(loader)
    .then((val) => {
      if (ttlMs > 0) {
        workerCache.set(key, { value: val, expiresAt: Date.now() + ttlMs });
      }
      return val;
    })
    .finally(() => {
      workerInFlight.delete(key);
    });
  workerInFlight.set(key, p);
  return p;
}

export const getWorkerSession = () => {
  let raw = localStorage.getItem(WORKER_SESSION_KEY);
  if (!raw) {
    raw = localStorage.getItem('servecircle_session');
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    if (parsed?.token && parsed?.user?.role === 'worker') {
      if (isTokenExpired(parsed.token)) {
        clearWorkerSession();
        return null;
      }
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
};

export const setWorkerSession = (session) => {
  localStorage.setItem(WORKER_SESSION_KEY, JSON.stringify(session));
  localStorage.setItem('servecircle_session', JSON.stringify(session));
};

export const clearWorkerSession = () => {
  clearSession();
};

export const loginWorker = async (email, password) => {
  const data = await requestAuth('/api/auth/login', { email, password });
  const session = { token: data.token, user: data.user };
  saveSession(session);
  return session;
};

export const fetchCurrentAuth = async (token) => {
  const data = await requestApi('/api/auth/me', { token });
  return data.user;
};

export const fetchWorkerDashboard = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:dash:${workerCacheTag(token)}`,
    20_000,
    () => requestApi('/api/worker/dashboard', { token }),
    Boolean(options.force)
  );

export const fetchWorkerAccess = async (token) => {
  const data = await requestApi('/api/worker/access', { token });
  return data.access;
};

export const fetchWorkerProfile = async (token) => {
  const data = await requestApi('/api/worker/profile', { token });
  return data.profile;
};

export const updateWorkerProfile = async (token, updates) => {
  const data = await requestApi('/api/worker/profile', { method: 'PUT', token, body: updates });
  return data.profile;
};

let workerCatalogCache = { value: null, expiresAt: 0 };

export const fetchServiceCatalog = async () => {
  if (workerCatalogCache.value && workerCatalogCache.expiresAt > Date.now()) {
    return workerCatalogCache.value;
  }
  const data = await requestApi('/api/catalog/categories');
  const cats = data.categories || [];
  workerCatalogCache = { value: cats, expiresAt: Date.now() + 5 * 60_000 };
  return cats;
};

export const applyForSkills = async (token, payload) => {
  const res = await requestApi('/api/worker/applications', { method: 'POST', token, body: payload });
  invalidateWorkerApiCaches(['worker:dash:']);
  return res;
};

export const respondToInfoRequest = async (token, applicationId, response) => {
  const res = await requestApi(`/api/worker/applications/${applicationId}/respond-info`, {
    method: 'POST',
    token,
    body: { response },
  });
  invalidateWorkerApiCaches(['worker:dash:']);
  return res;
};

export const confirmAssessmentAppointment = async (token, appointmentId) => {
  const res = await requestApi(`/api/worker/appointments/${appointmentId}/confirm`, {
    method: 'POST',
    token,
  });
  invalidateWorkerApiCaches(['worker:dash:']);
  return res;
};

export const fetchWorkerTraining = async (token) =>
  requestApi('/api/worker/training', { token });

export const completeWorkerTraining = async (token, moduleCode) =>
  requestApi(`/api/worker/training/${moduleCode}/complete`, { method: 'POST', token });

export const fetchWorkerTrainingCatalog = async (token) =>
  requestApi('/api/worker/training/catalog', { token });

export const fetchWorkerTrainingCurrent = async (token) =>
  requestApi('/api/worker/training/current', { token });

export const requestRookieTraining = async (token, payload) =>
  requestApi('/api/worker/training/request', { method: 'POST', token, body: payload });

export const recordRookieVideoOpen = async (token, videoId) =>
  requestApi(`/api/worker/training/videos/${videoId}/open`, { method: 'POST', token });

export const fetchWorkerNotifications = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:notifs:${workerCacheTag(token)}`,
    15_000,
    async () => {
      const data = await requestApi('/api/worker/notifications', { token });
      return data.notifications || [];
    },
    Boolean(options.force)
  );

export const markWorkerNotificationRead = async (token, id) => {
  const res = await requestApi(`/api/worker/notifications/${id}/read`, { method: 'PATCH', token });
  invalidateWorkerApiCaches(['worker:notifs:']);
  return res;
};

export const markAllWorkerNotificationsRead = async (token) => {
  const res = await requestApi('/api/worker/notifications/read-all', { method: 'POST', token });
  invalidateWorkerApiCaches(['worker:notifs:']);
  return res;
};

export const fetchWorkerJobs = async (token, options = {}) => {
  const data = await fetchWorkerJobsBundle(token, options);
  return data.jobs || [];
};

export const fetchWorkerJobsBundle = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:jobs:${workerCacheTag(token)}`,
    10_000,
    () => requestApi('/api/worker/jobs', { token }),
    Boolean(options.force)
  );

export const fetchWorkerSchedule = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:schedule:${workerCacheTag(token)}`,
    20_000,
    () => requestApi('/api/worker/schedule', { token }),
    Boolean(options.force)
  );

export const fetchWorkerEarnings = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:earnings:${workerCacheTag(token)}`,
    20_000,
    () => requestApi('/api/worker/earnings', { token }),
    Boolean(options.force)
  );

export const updateDutyStatus = async (token, payload) => {
  const res = await requestApi('/api/worker/duty-status', { method: 'PATCH', token, body: payload });
  invalidateWorkerApiCaches(['worker:jobs:', 'worker:dash:']);
  return res;
};

export const sendWorkerHeartbeat = async (token, payload = {}) =>
  requestApi('/api/worker/presence/heartbeat', { method: 'POST', token, body: payload });

export const saveWorkerNotificationPrefs = async (token, prefs) =>
  requestApi('/api/worker/notification-prefs', { method: 'PATCH', token, body: prefs });

export const respondToJobRequest = async (token, bookingId, action = 'accept', extra = {}) => {
  let res;
  if (action === 'ignore') {
    res = await requestApi(`/api/worker/requests/${bookingId}/ignore`, { method: 'POST', token });
  } else if (action === 'advance') {
    res = await requestApi(`/api/worker/requests/${bookingId}/advance-respond`, {
      method: 'POST',
      token,
      body: extra,
    });
  } else {
    res = await requestApi(`/api/worker/requests/${bookingId}/accept`, { method: 'POST', token });
  }
  invalidateWorkerApiCaches(['worker:jobs:', 'worker:schedule:', 'worker:dash:']);
  return res;
};

export const updateWorkerJobStatus = async (token, bookingId, stage, body = {}) => {
  const stageMap = {
    EN_ROUTE: 'en-route',
    ARRIVED: 'arrived',
    IN_PROGRESS: 'start',
    COMPLETED: 'complete',
  };
  const endpoint = stageMap[stage] || stage;
  const res = await requestApi(`/api/worker/bookings/${bookingId}/${endpoint}`, {
    method: 'POST',
    token,
    body,
  });
  invalidateWorkerApiCaches(['worker:jobs:', 'worker:earnings:', 'worker:dash:']);
  return res;
};

export const updateWorkerWorkflowState = async (token, bookingId, workflowState) =>
  requestApi(`/api/worker/bookings/${bookingId}/workflow`, {
    method: 'PATCH',
    token,
    body: { workflowState },
  });

export const verifyWorkerOtp = async (token, bookingId, otp, autoStart = false) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/verify-otp`, {
    method: 'POST',
    token,
    body: { otp, autoStart },
  });
  invalidateWorkerApiCaches(['worker:jobs:']);
  return res;
};

export const fetchWorkerActivity = async () => ({ sessions: [], summary: {} });

export const fetchWorkerAvailability = async (token, options = {}) => {
  const data = await fetchWorkerSchedule(token, options);
  return { slots: data.availabilities || [], leaves: data.leaves || [] };
};

export const saveWorkerAvailability = async (token, slots) => {
  const res = await requestApi('/api/worker/availability', { method: 'PUT', token, body: { slots } });
  invalidateWorkerApiCaches(['worker:schedule:']);
  return res;
};

export const requestWorkerLeave = async (token, leave) => {
  const res = await requestApi('/api/worker/leave', { method: 'POST', token, body: leave });
  invalidateWorkerApiCaches(['worker:schedule:']);
  return res;
};

export const deleteWorkerLeave = async (token, id) => {
  const res = await requestApi(`/api/worker/leave/${id}`, { method: 'DELETE', token });
  invalidateWorkerApiCaches(['worker:schedule:']);
  return res;
};

export const fetchBookingMessages = async () => [];
export const sendBookingMessage = async () => ({ ok: true });
export const initiateBookingCall = async () => ({ ok: true });

export const uploadBookingProof = async (token, bookingId, payload) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/proofs`, {
    method: 'POST',
    token,
    body: payload,
  });
  invalidateWorkerApiCaches(['worker:jobs:']);
  return res;
};

export const deleteBookingProof = async (token, bookingId, proofId) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/proofs/${proofId}`, {
    method: 'DELETE',
    token,
  });
  invalidateWorkerApiCaches(['worker:jobs:']);
  return res;
};

export const fetchBookingProofs = async () => [];

export const submitQuoteRevision = async (token, bookingId, payload) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/quotations`, {
    method: 'POST',
    token,
    body: payload,
  });
  invalidateWorkerApiCaches(['worker:jobs:']);
  return res;
};

export const startQuoteFirstJob = async (token, bookingId, payload = {}) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/quote-start`, {
    method: 'POST',
    token,
    body: payload,
  });
  invalidateWorkerApiCaches(['worker:jobs:']);
  return res;
};

export const fetchQuoteRevisions = async () => [];
export const decideQuoteRevision = async () => ({ ok: true });

export const collectCodPayment = async (token, bookingId) => {
  const res = await requestApi(`/api/worker/bookings/${bookingId}/collect-cash`, {
    method: 'POST',
    token,
  });
  invalidateWorkerApiCaches(['worker:jobs:', 'worker:earnings:', 'worker:dash:']);
  return res;
};

export const fetchPayoutAccount = async (token, options = {}) => {
  const data = await fetchWorkerEarnings(token, options);
  return data.payoutAccount || null;
};

export const savePayoutAccount = async (token, accountData) => {
  const res = await requestApi('/api/worker/payout-account', {
    method: 'PUT',
    token,
    body: accountData,
  });
  invalidateWorkerApiCaches(['worker:earnings:']);
  return res;
};

export const requestWithdrawal = async (token, payload) => {
  const res = await requestApi('/api/worker/withdrawals', {
    method: 'POST',
    token,
    body: payload,
  });
  invalidateWorkerApiCaches(['worker:earnings:']);
  return res;
};

export const fetchWorkerWithdrawals = async (token) => {
  const data = await requestApi('/api/worker/withdrawals', { token });
  return data.withdrawals || [];
};

export const fetchWorkerLedger = async (token, options = {}) =>
  fetchWorkerEarnings(token, options);
export const triggerWorkerSos = async () => ({ ok: true });

export const compressImageFileToDataUrl = (file, maxDimOrPreset = 'proof') =>
  compressImageToDataUrl(file, maxDimOrPreset);

export const uploadWorkerProfilePhoto = async (token, avatarUrl) => {
  const res = await requestApi('/api/worker/profile/photo', {
    method: 'POST',
    token,
    body: { avatarUrl },
  });
  invalidateWorkerApiCaches(['worker:idcard:', 'worker:dash:']);
  return res;
};

export const fetchWorkerIdCard = async (token, options = {}) =>
  cachedWorkerFetch(
    `worker:idcard:${workerCacheTag(token)}`,
    60_000,
    async () => {
      const data = await requestApi('/api/worker/id-card', { token });
      return data.idCard;
    },
    Boolean(options.force)
  );

/** Compress a selected image file, upload it as worker avatar, and sync local session + ID card payload. */
export const uploadAndSyncWorkerPhoto = async (token, file) => {
  const dataUrl = await compressImageToDataUrl(file, 'avatar');
  const res = await uploadWorkerProfilePhoto(token, dataUrl);
  const savedAvatar = res.avatarUrl || dataUrl;
  const sess = getSession();
  if (sess?.user) {
    const updatedSess = { ...sess, user: { ...sess.user, avatarUrl: savedAvatar } };
    saveSession(updatedSess);
    setWorkerSession(updatedSess);
  }
  const idCard = res.idCard || (await fetchWorkerIdCard(token).catch(() => null));
  return { avatarUrl: savedAvatar, idCard };
};

export const verifyWorkerQrPayload = async (token, qrPayload) =>
  requestApi('/api/auth/verify-worker-qr', {
    method: 'POST',
    token,
    body: { qrPayload },
  });
