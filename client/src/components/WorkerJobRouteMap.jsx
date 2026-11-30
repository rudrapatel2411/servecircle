import { useEffect, useMemo, useState } from 'react';
import LocationMapPicker from './LocationMapPicker';
import { computeTrackedWorkerPosition, toFiniteCoord } from '../utils/trackingProgress';

export default function WorkerJobRouteMap({
  customerLat,
  customerLng,
  workerLat,
  workerLng,
  fallbackDistanceKm = null,
  addressLabel = '',
  jobStatus = '',
  enRouteAt = null,
  onRefreshGps,
  gpsBusy = false,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (jobStatus !== 'EN_ROUTE') return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [jobStatus]);

  const cLat = toFiniteCoord(customerLat);
  const cLng = toFiniteCoord(customerLng);
  const hasCustomer = cLat !== null && cLng !== null;

  const tracked = useMemo(
    () =>
      computeTrackedWorkerPosition({
        status: jobStatus,
        enRouteAt,
        customerLat,
        customerLng,
        workerLat,
        workerLng,
        fallbackDistanceKm,
        nowMs,
      }),
    [jobStatus, enRouteAt, customerLat, customerLng, workerLat, workerLng, fallbackDistanceKm, nowMs]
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
    ? `Arrived at Customer Location · 0.00 km`
    : distKm != null
    ? `${distKm.toFixed(2)} km away · ETA ~${etaMin} min${tracked.stageNote ? ` (${tracked.stageNote})` : ''}`
    : 'Customer Pin';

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
      {!hasWorker && (
        <div style={{ marginBottom: '6px', padding: '6px 10px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.78rem', color: '#92400e', fontWeight: 600 }}>
          Worker pin not locked yet — allow browser location or click &quot;Share My GPS on Map&quot; so both pins appear.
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
          ['IN_PROGRESS', 'OTP_VERIFIED'].includes(jobStatus)
            ? 'You (Working Here)'
            : jobStatus === 'ARRIVED'
            ? 'You (At Doorstep)'
            : 'You (Worker)'
        }
      />
    </div>
  );
}
