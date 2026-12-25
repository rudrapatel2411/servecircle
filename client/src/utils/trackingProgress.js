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

/**
 * Uses only the worker's reported GPS fix. Distance is straight-line, not road distance.
 */
export function computeTrackedWorkerPosition({
  status,
  customerLat,
  customerLng,
  workerLat,
  workerLng,
  workerAccuracyM,
}) {
  const cLat = toFiniteCoord(customerLat);
  const cLng = toFiniteCoord(customerLng);
  const wLat = toFiniteCoord(workerLat);
  const wLng = toFiniteCoord(workerLng);

  const hasCustomer = cLat !== null && cLng !== null;
  const hasWorker = wLat !== null && wLng !== null;
  const workerPosition = hasWorker ? { latitude: wLat, longitude: wLng } : null;
  const distanceKm = hasCustomer && hasWorker ? haversineKm(wLat, wLng, cLat, cLng) : null;
  const accuracyM = toFiniteCoord(workerAccuracyM);
  const atDoorstep = Boolean(
    DOORSTEP_STATUSES.has(status) &&
      distanceKm !== null &&
      accuracyM !== null &&
      distanceKm + Math.max(0, accuracyM) / 1000 <= 0.12
  );

  return {
    workerPosition,
    distanceKm,
    etaMin: distanceKm === null ? null : atDoorstep ? 0 : Math.max(1, Math.round((distanceKm / 24) * 60)),
    stageNote:
      DOORSTEP_STATUSES.has(status) && distanceKm !== null && !atDoorstep
        ? 'GPS does not confirm doorstep yet'
        : '',
    atDoorstep,
  };
}
