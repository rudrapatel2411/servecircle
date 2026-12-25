import { useEffect, useMemo, useState } from 'react';
import LocationMapPicker from './LocationMapPicker';
import { computeTrackedWorkerPosition, toFiniteCoord } from '../utils/trackingProgress';

const GPS_STALE_AFTER_MS = 90_000;

export default function WorkerJobRouteMap({
  customerLat,
  customerLng,
  workerLat,
  workerLng,
  workerLocationUpdatedAt = null,
  workerAccuracyM = null,
  addressLabel = '',
  jobStatus = '',
  onRefreshGps,
  gpsBusy = false,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!workerLocationUpdatedAt) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 10000);
    return () => clearInterval(id);
  }, [workerLocationUpdatedAt]);

  const cLat = toFiniteCoord(customerLat);
  const cLng = toFiniteCoord(customerLng);
  const hasCustomer = cLat !== null && cLng !== null;
  const workerLocationTime = workerLocationUpdatedAt
    ? new Date(workerLocationUpdatedAt).getTime()
    : null;
  const hasFreshWorkerGps =
    workerLocationTime !== null &&
    Number.isFinite(workerLocationTime) &&
    nowMs - workerLocationTime >= 0 &&
    nowMs - workerLocationTime <= GPS_STALE_AFTER_MS;

  const tracked = useMemo(
    () =>
      computeTrackedWorkerPosition({
        status: jobStatus,
        customerLat,
        customerLng,
        workerLat: hasFreshWorkerGps ? workerLat : null,
        workerLng: hasFreshWorkerGps ? workerLng : null,
        workerAccuracyM: hasFreshWorkerGps ? workerAccuracyM : null,
      }),
    [jobStatus, customerLat, customerLng, workerLat, workerLng, workerAccuracyM, hasFreshWorkerGps]
  );

  const hasWorker = Boolean(tracked.workerPosition);
  const displayLat = tracked.workerPosition?.latitude ?? null;
  const displayLng = tracked.workerPosition?.longitude ?? null;
  const distKm = tracked.distanceKm;
  const etaMin = tracked.etaMin;

  if (!hasCustomer) return null;

  const mapsUrl = hasWorker
    ? `https://www.google.com/maps/dir/?api=1&origin=${displayLat},${displayLng}&destination=${cLat},${cLng}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${cLat},${cLng}`;

  const statusHeading = tracked.atDoorstep
    ? `GPS near Customer Location · ${distKm.toFixed(2)} km`
    : distKm != null
    ? `Live GPS · ~${distKm.toFixed(2)} km straight-line · ETA ~${etaMin} min${tracked.stageNote ? ` (${tracked.stageNote})` : ''}`
    : 'Waiting for fresh GPS';

  return (
    <div style={{ marginTop: '10px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px', fontSize: '0.82rem' }}>
        <div style={{ fontWeight: 700, color: tracked.atDoorstep ? '#15803d' : '#1e3a8a' }}>
          {statusHeading}
          {addressLabel ? ` · ${addressLabel}` : ''}
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {onRefreshGps && (
            <button
              type="button"
              onClick={onRefreshGps}
              disabled={gpsBusy}
              className="btn btn-outline btn-sm"
            >
              {gpsBusy ? 'Updating GPS...' : hasWorker ? 'Refresh My GPS' : 'Share My GPS on Map'}
            </button>
          )}
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline btn-sm"
            style={{ textDecoration: 'none' }}
          >
            Open in Google Maps ↗
          </a>
        </div>
      </div>
      {hasWorker && workerAccuracyM != null && (
        <div style={{ marginBottom: '6px', fontSize: '0.76rem', color: '#475569' }}>
          GPS accuracy ±{Math.round(workerAccuracyM)} m
        </div>
      )}
      {!hasWorker && (
        <div style={{ marginBottom: '6px', padding: '6px 10px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.78rem', color: '#92400e', fontWeight: 600 }}>
          {workerLocationUpdatedAt
            ? 'Your last GPS fix is stale. Refresh GPS to update your position.'
            : 'Waiting for your live GPS fix. Allow browser location or tap Share My GPS on Map.'}
        </div>
      )}
      <LocationMapPicker
        latitude={cLat}
        longitude={cLng}
        workerLocation={tracked.workerPosition}
        height="210px"
        interactive={false}
        showRouteLine={hasWorker && !tracked.atDoorstep}
        customerLabel="Customer Location"
        workerLabel={
          ['IN_PROGRESS', 'OTP_VERIFIED'].includes(jobStatus) && tracked.atDoorstep
            ? 'You (Working Here)'
            : jobStatus === 'ARRIVED' && tracked.atDoorstep
            ? 'You (At Doorstep)'
            : 'You (Live GPS)'
        }
      />
    </div>
  );
}
