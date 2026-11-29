import LocationMapPicker from './LocationMapPicker';

function haversineKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function WorkerJobRouteMap({
  customerLat,
  customerLng,
  workerLat,
  workerLng,
  fallbackDistanceKm = null,
  addressLabel = '',
}) {
  const hasCustomer = typeof customerLat === 'number' && typeof customerLng === 'number';
  const hasWorker = typeof workerLat === 'number' && typeof workerLng === 'number';
  const distKm =
    hasCustomer && hasWorker
      ? haversineKm(workerLat, workerLng, customerLat, customerLng)
      : fallbackDistanceKm;
  const etaMin = distKm != null ? Math.max(2, Math.round((distKm / 24) * 60)) : null;

  if (!hasCustomer) return null;

  const mapsUrl = hasWorker
    ? `https://www.google.com/maps/dir/?api=1&origin=${workerLat},${workerLng}&destination=${customerLat},${customerLng}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${customerLat},${customerLng}`;

  return (
    <div style={{ marginTop: '10px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px', fontSize: '0.82rem' }}>
        <div style={{ fontWeight: 700, color: '#1e3a8a' }}>
          {distKm != null ? `${distKm.toFixed(2)} km away · ETA ~${etaMin} min` : 'Customer Pin'}
          {addressLabel ? ` · ${addressLabel}` : ''}
        </div>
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
      <LocationMapPicker
        latitude={customerLat}
        longitude={customerLng}
        workerLocation={hasWorker ? { latitude: workerLat, longitude: workerLng } : null}
        height="190px"
        interactive={false}
        showRouteLine={hasWorker}
      />
    </div>
  );
}
