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

export function getCachedBrowserLocation(maxAgeMs = 45_000) {
  if (!lastKnownBrowserLocation) return null;
  if (Date.now() - lastKnownBrowserLocation.capturedAt > maxAgeMs) return null;
  return lastKnownBrowserLocation;
}

/**
 * Fast location lookup for worker duty toggles:
 * 1) Reuses recent in-memory GPS fix (< 45s) immediately (0ms)
 * 2) Allows cached browser/OS fix (maximumAge: 45s, timeout: 2.5s)
 * 3) Fast network fallback (timeout: 3s) without blocking 27s on high-accuracy timeouts
 */
export async function getQuickBrowserLocation({
  onStatus,
  maxCacheAgeMs = 45_000,
  timeoutMs = 2500,
} = {}) {
  const memHit = getCachedBrowserLocation(maxCacheAgeMs);
  if (memHit && memHit.accuracyMeters <= 5000) {
    return memHit;
  }

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    const err = new Error(
      'Browser blocked live GPS because this page is not a secure origin (HTTPS / localhost). Open http://localhost:5173.'
    );
    err.permState = 'unavailable';
    throw err;
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    const err = new Error('Geolocation is not supported in this browser.');
    err.permState = 'unavailable';
    throw err;
  }

  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state === 'denied') {
        const err = new Error(
          'Browser location permission is blocked. Click the lock/site-info icon next to the URL, allow Location, and retry.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
    } catch (e) {
      if (e?.permState === 'denied') throw e;
    }
  }

  const getPos = (options) =>
    new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, options);
    });

  let pos;
  try {
    onStatus?.('Checking live GPS...');
    pos = await getPos({ enableHighAccuracy: true, timeout: timeoutMs, maximumAge: maxCacheAgeMs });
  } catch (firstErr) {
    if (firstErr?.code === 1) {
      const err = new Error('Location permission denied in browser. Allow Location for this site and click Retry.');
      err.permState = 'denied';
      err.geoCode = 1;
      throw err;
    }
    onStatus?.('Locking Wi-Fi / network location...');
    try {
      pos = await getPos({ enableHighAccuracy: false, timeout: 3000, maximumAge: 120_000 });
    } catch (secondErr) {
      const code = secondErr?.code ?? firstErr?.code;
      if (code === 1) {
        const err = new Error('Location permission denied in browser. Allow Location for this site and click Retry.');
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
      if (code === 2) {
        const err = new Error('Device location is unavailable. Turn ON device Location/GPS and retry.');
        err.permState = 'unavailable';
        err.geoCode = 2;
        throw err;
      }
      const err = new Error('Location request timed out. Turn ON device Location/GPS and retry.');
      err.permState = 'unavailable';
      err.geoCode = 3;
      throw err;
    }
  }

  const result = {
    latitude: Number(pos.coords.latitude.toFixed(6)),
    longitude: Number(pos.coords.longitude.toFixed(6)),
    accuracyMeters: Math.round(pos.coords.accuracy || 0),
    isCoarse: Math.round(pos.coords.accuracy || 0) > 500,
    isIpApprox: false,
  };
  recordKnownBrowserLocation(result);
  return result;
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
 * Explicitly triggers the browser geolocation prompt (when state is 'prompt') or retries GPS after
 * the user grants permission. If the browser blocked location ('denied'), throws a clear guide.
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
  // State is 'prompt' or 'granted' -> calling getSmartBrowserLocation inside click handler triggers browser popup!
  return getSmartBrowserLocation({ onStatus, onRefined, skipCache: true });
}

/**
 * Requests real browser/OS geolocation quickly using a parallel fast+accurate race
 * (cuts worst-case timeout from 27.5s down to <= 5.5s, and typical resolution to < 2s):
 * 1) Reuses fresh accurate in-memory fix (< 20s & <= 150m) unless skipCache=true
 * 2) Concurrently races high-accuracy GPS vs fast Wi-Fi/network fix
 * 3) If fast network fix wins first, silently upgrades accuracy via onRefined when GPS locks
 */
export async function getSmartBrowserLocation({ onStatus, onRefined, skipCache = false } = {}) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    const err = new Error(
      'Browser blocked live GPS because this page is not a secure origin (HTTPS / localhost). Open http://localhost:5173 (not LAN HTTP).'
    );
    err.permState = 'unavailable';
    throw err;
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    const err = new Error('Geolocation is not supported in this browser.');
    err.permState = 'unavailable';
    throw err;
  }

  if (!skipCache) {
    const memHit = getCachedBrowserLocation(20_000);
    if (memHit && memHit.accuracyMeters <= 150) {
      return memHit;
    }
  }

  let permStateSnapshot = null;
  if (navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      permStateSnapshot = perm.state;
      if (perm.state === 'denied') {
        const err = new Error(
          'Browser location permission is blocked. Click the Lock / Tune icon next to the URL bar, set Location to Allow, and tap Retry GPS.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
    } catch (e) {
      if (e?.permState === 'denied') throw e;
    }
  }

  const getPos = (options) =>
    new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, options);
    });

  const formatPos = (p) => {
    const latitude = Number(p.coords.latitude.toFixed(6));
    const longitude = Number(p.coords.longitude.toFixed(6));
    const accuracyMeters = Math.round(p.coords.accuracy || 0);
    const res = {
      latitude,
      longitude,
      accuracyMeters,
      isCoarse: accuracyMeters > 500,
      isIpApprox: false,
    };
    recordKnownBrowserLocation(res);
    return res;
  };

  onStatus?.('Detecting live GPS location...');

  // Run high-accuracy GPS and fast Wi-Fi/network fix concurrently
  const highAccPromise = getPos({ enableHighAccuracy: true, timeout: 5500, maximumAge: 10_000 })
    .then((p) => ({ ok: true, pos: p }))
    .catch((e) => ({ ok: false, err: e }));

  const fastNetPromise = getPos({ enableHighAccuracy: false, timeout: 3000, maximumAge: 60_000 })
    .then((p) => ({ ok: true, pos: p }))
    .catch((e) => ({ ok: false, err: e }));

  // Give high-accuracy GPS a brief 1.8s window to win outright; otherwise accept whichever resolves first
  const fastResult = await Promise.race([
    highAccPromise.then((r) => (r.ok ? { winner: 'high', ...r } : new Promise(() => {}))),
    new Promise((resolve) => setTimeout(() => resolve(null), 1800)).then(() => fastNetPromise),
  ]);

  if (fastResult?.ok) {
    const initial = formatPos(fastResult.pos);
    if (fastResult.winner !== 'high' && typeof onRefined === 'function') {
      highAccPromise.then((hr) => {
        if (hr?.ok) {
          const refined = formatPos(hr.pos);
          if (refined.accuracyMeters + 20 < initial.accuracyMeters) {
            onRefined(refined);
          }
        }
      });
    }
    return initial;
  }

  // Wait for high-accuracy promise if fast network check failed or timed out
  const highResult = await highAccPromise;
  if (highResult?.ok) {
    return formatPos(highResult.pos);
  }

  const finalNet = await fastNetPromise;
  if (finalNet?.ok) {
    return formatPos(finalNet.pos);
  }

  const code = highResult?.err?.code ?? finalNet?.err?.code ?? fastResult?.err?.code;
  if (code === 1) {
    const err = new Error(
      permStateSnapshot === 'granted'
        ? 'Site Location is ON, but OS/browser blocked GPS. Enable Windows/Phone Location Services or allow Location in site settings and tap Retry GPS.'
        : 'Location permission denied. Tap Retry GPS and click Allow when your browser asks for location access.'
    );
    err.permState = 'denied';
    err.geoCode = 1;
    throw err;
  }
  if (code === 2) {
    const err = new Error(
      'Device GPS is unavailable right now. Turn ON device Location, tap Request GPS, or drop your pin on the map.'
    );
    err.permState = 'unavailable';
    err.geoCode = 2;
    throw err;
  }
  const err = new Error(
    'GPS request timed out. Turn ON device Location and tap Request GPS, or search your area below.'
  );
  err.permState = 'unavailable';
  err.geoCode = 3;
  throw err;
}
