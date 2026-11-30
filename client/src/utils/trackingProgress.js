export function toFiniteCoord(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const aLat = toFiniteCoord(lat1);
  const aLng = toFiniteCoord(lng1);
  const bLat = toFiniteCoord(lat2);
  const bLng = toFiniteCoord(lng2);
  if ([aLat, aLng, bLat, bLng].some((v) => v === null)) return null;
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const DOORSTEP_STATUSES = new Set(['ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS']);
const APPROACH_DURATION_MS = 20000;

/**
 * Computes synchronized worker map coordinates, distance, and ETA across both Customer and Worker panels:
 * - ACCEPTED/CONFIRMED: actual worker GPS coordinates.
 * - EN_ROUTE: smoothly progresses from worker start GPS toward customer doorstep using `enRouteAt` (unless real GPS is already < 120m).
 * - ARRIVED/OTP_VERIFIED/IN_PROGRESS: locks worker at customer doorstep (0.00 km · At Doorstep) when stationary desktop GPS differs.
 */
export function computeTrackedWorkerPosition({
  status,
  enRouteAt,
  customerLat,
  customerLng,
  workerLat,
  workerLng,
  fallbackDistanceKm = null,
  nowMs = Date.now(),
}) {
  const cLat = toFiniteCoord(customerLat);
  const cLng = toFiniteCoord(customerLng);
  const wLat = toFiniteCoord(workerLat);
  const wLng = toFiniteCoord(workerLng);

  const hasCustomer = cLat !== null && cLng !== null;
  const hasWorker = wLat !== null && wLng !== null;

  if (!hasCustomer) {
    return {
      workerPosition: hasWorker ? { latitude: wLat, longitude: wLng } : null,
      distanceKm: toFiniteCoord(fallbackDistanceKm),
      etaMin: null,
      stageNote: '',
      atDoorstep: false,
    };
  }

  // Once worker marked ARRIVED or work is IN_PROGRESS, anchor at customer doorstep
  if (DOORSTEP_STATUSES.has(status)) {
    const rawDist = hasWorker ? haversineKm(wLat, wLng, cLat, cLng) : null;
    const useActualCloseGps = hasWorker && rawDist !== null && rawDist <= 0.12;
    return {
      workerPosition: useActualCloseGps
        ? { latitude: wLat, longitude: wLng }
        : { latitude: cLat, longitude: cLng },
      distanceKm: 0,
      etaMin: 0,
      stageNote: status === 'ARRIVED' ? 'At Doorstep' : 'At Customer Location',
      atDoorstep: true,
    };
  }

  if (!hasWorker) {
    const fbDist = toFiniteCoord(fallbackDistanceKm);
    return {
      workerPosition: null,
      distanceKm: fbDist,
      etaMin: fbDist != null ? Math.max(2, Math.round((fbDist / 24) * 60)) : null,
      stageNote: '',
      atDoorstep: false,
    };
  }

  const rawDist = haversineKm(wLat, wLng, cLat, cLng);

  if (status === 'EN_ROUTE' && rawDist !== null && rawDist > 0.12) {
    const startedMs = enRouteAt ? new Date(enRouteAt).getTime() : nowMs;
    const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;
    const linearT = Math.min(1, elapsedMs / APPROACH_DURATION_MS);
    const easedT = 1 - Math.pow(1 - linearT, 2);
    const progress = easedT * 0.90;

    const trackedLat = Number((wLat + (cLat - wLat) * progress).toFixed(6));
    const trackedLng = Number((wLng + (cLng - wLng) * progress).toFixed(6));
    const liveDist = haversineKm(trackedLat, trackedLng, cLat, cLng);
    const etaMin = liveDist != null ? Math.max(1, Math.round((liveDist / 24) * 60)) : 1;

    return {
      workerPosition: { latitude: trackedLat, longitude: trackedLng },
      distanceKm: liveDist,
      etaMin,
      stageNote: linearT >= 0.98 ? 'Arriving nearby' : 'Moving along route',
      atDoorstep: false,
    };
  }

  return {
    workerPosition: { latitude: wLat, longitude: wLng },
    distanceKm: rawDist,
    etaMin: rawDist != null ? Math.max(1, Math.round((rawDist / 24) * 60)) : null,
    stageNote: '',
    atDoorstep: Boolean(rawDist !== null && rawDist <= 0.12),
  };
}
