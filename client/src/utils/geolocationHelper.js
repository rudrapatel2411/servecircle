/**
 * Requests real browser/OS geolocation (never fabricates or uses inaccurate ISP IP cities):
 * 1) Fresh high-accuracy GPS (maximumAge: 0, 9s)
 * 2) Standard Wi-Fi / network positioning (10s)
 * 3) watchPosition quick-fix race (6s)
 */
export async function getSmartBrowserLocation({ onStatus } = {}) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    const err = new Error(
      'Browser blocked live GPS because this page is not a secure origin (HTTPS / localhost). Open http://localhost:5173 (not https:// with cert warning or LAN HTTP).'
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

  const watchOnce = (options, maxWaitMs = 6000) =>
    new Promise((resolve, reject) => {
      let done = false;
      let watchId = null;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        reject({ code: 3 });
      }, maxWaitMs);

      watchId = navigator.geolocation.watchPosition(
        (p) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (watchId !== null) navigator.geolocation.clearWatch(watchId);
          resolve(p);
        },
        (e) => {
          if (e?.code === 1 && !done) {
            done = true;
            clearTimeout(timer);
            if (watchId !== null) navigator.geolocation.clearWatch(watchId);
            reject(e);
          }
        },
        options
      );
    });

  let pos;
  try {
    onStatus?.('Detecting live GPS location...');
    pos = await getPos({ enableHighAccuracy: true, timeout: 9000, maximumAge: 0 });
    // If initial fix is coarse (> 120m), briefly watch up to 2.5s for a tighter GPS/Wi-Fi lock
    if ((pos?.coords?.accuracy || 0) > 120) {
      try {
        const refined = await watchOnce({ enableHighAccuracy: true, timeout: 2500, maximumAge: 0 }, 2500);
        if (refined?.coords && (refined.coords.accuracy || 99999) < (pos.coords.accuracy || 99999)) {
          pos = refined;
        }
      } catch {
        // keep initial pos
      }
    }
  } catch (firstErr) {
    if (firstErr?.code === 1) {
      const err = new Error(
        permStateSnapshot === 'granted'
          ? 'Live GPS is blocked by Chrome/Windows on this PC. Type your area/city in the search box below or pick a Saved address.'
          : 'Location permission denied in browser. Allow Location for this site or search your area/city below.'
      );
      err.permState = 'denied';
      err.geoCode = 1;
      throw err;
    }
    onStatus?.('Switching to Wi-Fi / network location...');
    try {
      pos = await getPos({ enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
    } catch (secondErr) {
      if (secondErr?.code === 1) {
        const err = new Error(
          'Location permission denied in browser. Allow Location for this site and click Retry.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
      onStatus?.('Waiting for live GPS fix...');
      try {
        pos = await watchOnce({ enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }, 6000);
      } catch (thirdErr) {
        const code = thirdErr?.code ?? secondErr?.code ?? firstErr?.code;
        if (code === 1) {
          const err = new Error(
            permStateSnapshot === 'granted'
              ? 'Site Location is ON, but Chrome/Windows is blocking GPS. Enable Windows Location Services ("Let desktop apps access your location") or use http://localhost:5173.'
              : 'Location permission denied in browser. Allow Location for this site and click Retry.'
          );
          err.permState = 'denied';
          err.geoCode = 1;
          throw err;
        }
        if (code === 2) {
          const err = new Error(
            'Device location is unavailable. Turn ON device Location/GPS or click directly on the Google Map to drop your pin.'
          );
          err.permState = 'unavailable';
          err.geoCode = 2;
          throw err;
        }
        const err = new Error(
          'Location request timed out. Turn ON device Location/GPS or drop your pin on the Google Map.'
        );
        err.permState = 'unavailable';
        err.geoCode = 3;
        throw err;
      }
    }
  }

  const latitude = Number(pos.coords.latitude.toFixed(6));
  const longitude = Number(pos.coords.longitude.toFixed(6));
  const accuracyMeters = Math.round(pos.coords.accuracy || 0);

  return {
    latitude,
    longitude,
    accuracyMeters,
    isCoarse: accuracyMeters > 500,
    isIpApprox: false,
  };
}
