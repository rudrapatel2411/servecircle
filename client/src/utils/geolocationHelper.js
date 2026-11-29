/**
 * Requests browser geolocation with automatic fallback from high-accuracy GPS
 * to standard Wi-Fi/network location (essential for Windows laptops without hardware GPS).
 */
export async function getSmartBrowserLocation({ onStatus } = {}) {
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
    onStatus?.('Detecting high-accuracy location...');
    pos = await getPos({ enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 });
  } catch (firstErr) {
    if (firstErr?.code === 1) {
      const err = new Error(
        'Location permission denied in browser. Allow Location for this site and click Retry.'
      );
      err.permState = 'denied';
      err.geoCode = 1;
      throw err;
    }
    // Laptops/desktops without GPS chip often fail/timeout on enableHighAccuracy: true -> fall back to Wi-Fi/network positioning
    onStatus?.('Trying standard Wi-Fi / network location...');
    try {
      pos = await getPos({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
    } catch (secondErr) {
      const code = secondErr?.code ?? firstErr?.code;
      if (code === 1) {
        const err = new Error(
          'Location permission denied in browser. Allow Location for this site and click Retry.'
        );
        err.permState = 'denied';
        err.geoCode = 1;
        throw err;
      }
      if (code === 2) {
        const err = new Error(
          'Device location is unavailable. On Windows laptops, check that Settings → Privacy & security → Location is turned ON, or use manual address / map pin.'
        );
        err.permState = 'unavailable';
        err.geoCode = 2;
        throw err;
      }
      const err = new Error(
        'Location request timed out. Check Windows Location Services / Wi-Fi, or enter your address manually.'
      );
      err.permState = 'unavailable';
      err.geoCode = 3;
      throw err;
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
  };
}
