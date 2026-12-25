let lastKnownBrowserLocation = null;

export function recordKnownBrowserLocation(loc) {
  if (
    loc &&
    typeof loc.latitude === 'number' &&
    typeof loc.longitude === 'number' &&
    Number.isFinite(loc.latitude) &&
    Number.isFinite(loc.longitude)
  ) {
    lastKnownBrowserLocation = {
      latitude: Number(loc.latitude.toFixed(6)),
      longitude: Number(loc.longitude.toFixed(6)),
      accuracyMeters: Math.round(loc.accuracyMeters || 0),
      isCoarse: Math.round(loc.accuracyMeters || 0) > 500,
      isIpApprox: false,
      capturedAt: Date.now(),
    };
  }
}

export function getCachedBrowserLocation(maxAgeMs = 20_000) {
  if (!lastKnownBrowserLocation) return null;
  if (Date.now() - lastKnownBrowserLocation.capturedAt > maxAgeMs) return null;
  return lastKnownBrowserLocation;
}

function getPos(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function formatGeoPosition(pos) {
  const latitude = Number(pos.coords.latitude.toFixed(6));
  const longitude = Number(pos.coords.longitude.toFixed(6));
  const accuracyMeters = Math.round(pos.coords.accuracy || 0);
  const res = {
    latitude,
    longitude,
    accuracyMeters,
    isCoarse: accuracyMeters > 500,
    isIpApprox: false,
  };
  recordKnownBrowserLocation(res);
  return res;
}

/**
 * Watches high-accuracy GPS briefly to pick the tightest accuracy reading
 * (stops immediately once accuracy <= targetAccuracyM, or returns best sample on timeout).
 */
function watchBestHighAccuracy(initialPos, { maxWaitMs = 2800, targetAccuracyM = 65 } = {}) {
  if (typeof navigator === 'undefined' || !navigator.geolocation?.watchPosition) {
    return Promise.resolve(initialPos);
  }

  return new Promise((resolve) => {
    let best = initialPos;
    let settled = false;
    let watchId = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // ignore
        }
      }
      resolve(best);
    };

    const timer = setTimeout(finish, maxWaitMs);

    watchId = navigator.geolocation.watchPosition(
      (p) => {
        const curAcc = p?.coords?.accuracy ?? 99999;
        const bestAcc = best?.coords?.accuracy ?? 99999;
        if (!best || curAcc < bestAcc) {
          best = p;
        }
        if (curAcc <= targetAccuracyM) {
          finish();
        }
      },
      (err) => {
        if (err?.code === 1) {
          finish();
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxWaitMs }
    );
  });
}

/**
 * Core high-accuracy geolocation acquisition:
 * 1) Always attempts fresh high-accuracy GPS first (never races coarse network fixes at 1.8s)
 * 2) If initial lock accuracy > 100m, runs a short watchPosition window for tighter satellite lock
 * 3) Only falls back to standard Wi-Fi/network positioning if high-accuracy times out or is unavailable
 */
async function acquireAccuratePosition({
  timeoutHighMs = 9500,
  refineWindowMs = 2800,
  maxCacheAgeHighMs = 0,
  fallbackTimeoutMs = 8000,
  fallbackMaxAgeMs = 30_000,
  onStatus,
  onRefined,
} = {}) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    const err = new Error(
      'Browser blocked live GPS because this page is not a secure origin (HTTPS / localhost). Open http://localhost:5173 or the HTTPS URL.'
    );
    err.permState = 'unavailable';
    throw err;
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    const err = new Error('Geolocation is not supported in this browser.');
    err.permState = 'unavailable';
    throw err;
  }

  let permStateSnapshot = null;
  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      permStateSnapshot = perm.state;
      if (perm.state === 'denied') {
        const err = new Error(
          'Browser location permission is blocked. Click the Lock / Tune icon next to the URL bar, allow Location, and tap Retry GPS.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
    } catch (e) {
      if (e?.permState === 'denied') throw e;
    }
  }

  let pos = null;
  let usedNetworkFallback = false;

  try {
    onStatus?.('Detecting accurate GPS location...');
    pos = await getPos({
      enableHighAccuracy: true,
      timeout: timeoutHighMs,
      maximumAge: maxCacheAgeHighMs,
    });

    // If initial GPS fix is coarser than 100m, watch briefly for an exact doorstep lock
    if ((pos?.coords?.accuracy || 0) > 100 && refineWindowMs > 0) {
      onStatus?.('Refining GPS accuracy...');
      pos = await watchBestHighAccuracy(pos, { maxWaitMs: refineWindowMs, targetAccuracyM: 65 });
    }
  } catch (firstErr) {
    if (firstErr?.code === 1) {
      const err = new Error(
        permStateSnapshot === 'granted'
          ? 'Site Location is ON, but OS/browser blocked GPS. Enable Windows/Phone Location Services or allow Location in site settings and tap Retry GPS.'
          : 'Location permission denied. Tap Retry GPS and click Allow when your browser asks for location access.'
      );
      err.permState = 'denied';
      err.geoCode = 1;
      throw err;
    }

    onStatus?.('Locking Wi-Fi / network location...');
    usedNetworkFallback = true;
    try {
      pos = await getPos({
        enableHighAccuracy: false,
        timeout: fallbackTimeoutMs,
        maximumAge: fallbackMaxAgeMs,
      });
    } catch (secondErr) {
      const code = secondErr?.code ?? firstErr?.code;
      if (code === 1) {
        const err = new Error(
          'Location permission denied in browser. Allow Location for this site and click Retry GPS.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
      if (code === 2) {
        const err = new Error(
          'Device GPS is unavailable right now. Turn ON device Location/GPS, tap Retry GPS, or drop your pin on the map.'
        );
        err.permState = 'unavailable';
        err.geoCode = 2;
        throw err;
      }
      const err = new Error(
        'GPS request timed out. Turn ON device Location and tap Retry GPS, or search your area below.'
      );
      err.permState = 'unavailable';
      err.geoCode = 3;
      throw err;
    }
  }

  const result = formatGeoPosition(pos);

  // If network fallback ran because GPS was slow, silently watch up to 8s to refine if GPS locks later
  if (usedNetworkFallback && typeof onRefined === 'function' && navigator.geolocation?.watchPosition) {
    let done = false;
    const bgWatch = navigator.geolocation.watchPosition(
      (betterPos) => {
        if (done) return;
        const acc = Math.round(betterPos?.coords?.accuracy || 99999);
        if (acc + 25 < result.accuracyMeters) {
          done = true;
          clearTimeout(bgTimer);
          navigator.geolocation.clearWatch(bgWatch);
          onRefined(formatGeoPosition(betterPos));
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
    );
    const bgTimer = setTimeout(() => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(bgWatch);
    }, 8000);
  }

  return result;
}

/**
 * Accurate location lookup for worker duty toggles & job check-ins:
 * - Only reuses in-memory cache if recent (< 20s) AND reasonably accurate (<= 300m)
 * - Always prefers real high-accuracy GPS (6.5s timeout + 1.8s refine) before Wi-Fi fallback
 */
export async function getQuickBrowserLocation({
  onStatus,
  maxCacheAgeMs = 20_000,
  timeoutMs = 6500,
  skipCache = false,
} = {}) {
  if (!skipCache) {
    const memHit = getCachedBrowserLocation(maxCacheAgeMs);
    if (memHit && memHit.accuracyMeters <= 300) {
      return memHit;
    }
  }

  return acquireAccuratePosition({
    timeoutHighMs: timeoutMs,
    refineWindowMs: 1800,
    maxCacheAgeHighMs: skipCache ? 0 : 5000,
    fallbackTimeoutMs: 7000,
    fallbackMaxAgeMs: 30_000,
    onStatus,
  });
}

/**
 * Checks current browser geolocation permission state ('granted' | 'prompt' | 'denied' | 'unsupported').
 */
export async function getBrowserGpsPermissionState() {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure';
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
  if (!navigator.permissions?.query) return 'prompt';
  try {
    const perm = await navigator.permissions.query({ name: 'geolocation' });
    return perm.state || 'prompt';
  } catch {
    return 'prompt';
  }
}

/**
 * Explicitly triggers the browser geolocation prompt (when state is 'prompt') or forces a fresh
 * accurate GPS lock after permission is granted.
 */
export async function requestBrowserGpsPermission({ onStatus, onRefined } = {}) {
  const perm = await getBrowserGpsPermissionState();
  if (perm === 'insecure') {
    const err = new Error(
      'Browser requires HTTPS or localhost for GPS. Open http://localhost:5173 or the HTTPS link.'
    );
    err.permState = 'unavailable';
    throw err;
  }
  if (perm === 'unsupported') {
    const err = new Error('Geolocation is not supported in this browser.');
    err.permState = 'unavailable';
    throw err;
  }
  if (perm === 'denied') {
    const err = new Error(
      'Browser location is blocked. Click the Lock / Tune icon next to the URL bar -> Permissions -> set Location to Allow -> tap Retry GPS.'
    );
    err.permState = 'denied';
    err.geoCode = 1;
    throw err;
  }
  return getSmartBrowserLocation({ onStatus, onRefined, skipCache: true });
}

/**
 * Requests accurate browser/OS GPS geolocation:
 * - Only reuses ultra-fresh tight cache (< 15s & <= 80m) unless skipCache=true
 * - Prioritizes fresh high-accuracy GPS (maximumAge: 0, 9.5s) + brief 2.8s accuracy lock
 */
export async function getSmartBrowserLocation({ onStatus, onRefined, skipCache = false } = {}) {
  if (!skipCache) {
    const memHit = getCachedBrowserLocation(15_000);
    if (memHit && memHit.accuracyMeters <= 80) {
      return memHit;
    }
  }

  return acquireAccuratePosition({
    timeoutHighMs: 9500,
    refineWindowMs: 2800,
    maxCacheAgeHighMs: 0,
    fallbackTimeoutMs: 8000,
    fallbackMaxAgeMs: 30_000,
    onStatus,
    onRefined,
  });
}
