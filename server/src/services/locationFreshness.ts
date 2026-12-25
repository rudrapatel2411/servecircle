export const WORKER_LIVE_LOCATION_MAX_AGE_MS = 90_000;

export function isWorkerLiveLocationFresh(
  updatedAt: Date | null | undefined,
  nowMs = Date.now()
): updatedAt is Date {
  if (!(updatedAt instanceof Date)) return false;
  const ageMs = nowMs - updatedAt.getTime();
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= WORKER_LIVE_LOCATION_MAX_AGE_MS;
}
