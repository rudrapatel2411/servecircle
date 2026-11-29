import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const customerPinIcon = L.divIcon({
  className: 'sc-map-pin-customer',
  html: '<div style="width:22px;height:22px;border-radius:50%;background:#1d4ed8;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const workerPinIcon = L.divIcon({
  className: 'sc-map-pin-worker',
  html: '<div style="width:22px;height:22px;border-radius:50%;background:#16a34a;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/**
 * Interactive Leaflet + OpenStreetMap pin picker & live worker tracker.
 * Never selects a pin automatically; only places a pin when explicit coordinates are provided or user clicks map.
 */
export default function LocationMapPicker({
  latitude,
  longitude,
  onPinChange,
  workerLocation = null,
  height = '240px',
  interactive = true,
  showRouteLine = false,
  radarMode = false,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const workerMarkerRef = useRef(null);
  const routeLineRef = useRef(null);
  const radarCircleRef = useRef(null);
  const [tileError, setTileError] = useState(false);

  const hasCustomerPin =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const initialCenter = hasCustomerPin ? [latitude, longitude] : [22.5, 79.0];
    const initialZoom = hasCustomerPin ? 16 : 4;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
    });

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });
    tileLayer.on('tileerror', () => setTileError(true));
    tileLayer.addTo(map);

    if (interactive && onPinChange) {
      map.on('click', (e) => {
        onPinChange({
          latitude: Number(e.latlng.lat.toFixed(6)),
          longitude: Number(e.latlng.lng.toFixed(6)),
        });
      });
    }

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      workerMarkerRef.current = null;
      routeLineRef.current = null;
      radarCircleRef.current = null;
    };
  }, []);

  // Update customer pin when coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hasCustomerPin) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    if (!markerRef.current) {
      const m = L.marker([latitude, longitude], {
        icon: customerPinIcon,
        draggable: interactive,
      }).addTo(map);
      if (interactive && onPinChange) {
        m.on('dragend', () => {
          const pos = m.getLatLng();
          onPinChange({
            latitude: Number(pos.lat.toFixed(6)),
            longitude: Number(pos.lng.toFixed(6)),
          });
        });
      }
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([latitude, longitude]);
    }

    if (!workerLocation) {
      map.setView([latitude, longitude], Math.max(map.getZoom(), 15), { animate: true });
    }
  }, [latitude, longitude, hasCustomerPin, interactive]);

  // Update worker live marker when tracking
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const hasWorker =
      workerLocation &&
      typeof workerLocation.latitude === 'number' &&
      typeof workerLocation.longitude === 'number';

    if (!hasWorker) {
      if (workerMarkerRef.current) {
        workerMarkerRef.current.remove();
        workerMarkerRef.current = null;
      }
      return;
    }

    if (!workerMarkerRef.current) {
      workerMarkerRef.current = L.marker([workerLocation.latitude, workerLocation.longitude], {
        icon: workerPinIcon,
      })
        .bindPopup('Assigned Specialist (Live)')
        .addTo(map);
    } else {
      workerMarkerRef.current.setLatLng([workerLocation.latitude, workerLocation.longitude]);
    }

    if (hasCustomerPin) {
      if (showRouteLine) {
        if (!routeLineRef.current) {
          routeLineRef.current = L.polyline(
            [
              [workerLocation.latitude, workerLocation.longitude],
              [latitude, longitude],
            ],
            { color: '#1E40AF', weight: 4, dashArray: '8, 8', opacity: 0.85 }
          ).addTo(map);
        } else {
          routeLineRef.current.setLatLngs([
            [workerLocation.latitude, workerLocation.longitude],
            [latitude, longitude],
          ]);
        }
      }
      const bounds = L.latLngBounds([
        [latitude, longitude],
        [workerLocation.latitude, workerLocation.longitude],
      ]);
      map.fitBounds(bounds.pad(0.25));
    } else {
      map.setView([workerLocation.latitude, workerLocation.longitude], 15);
    }
  }, [workerLocation?.latitude, workerLocation?.longitude, hasCustomerPin, latitude, longitude, showRouteLine]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!showRouteLine || !workerLocation) {
      if (routeLineRef.current) {
        routeLineRef.current.remove();
        routeLineRef.current = null;
      }
    }

    if (radarMode && hasCustomerPin && !workerLocation) {
      if (!radarCircleRef.current) {
        radarCircleRef.current = L.circle([latitude, longitude], {
          radius: 1500,
          color: '#2563EB',
          fillColor: '#60A5FA',
          fillOpacity: 0.16,
          weight: 2,
          dashArray: '6, 6',
        }).addTo(map);
      } else {
        radarCircleRef.current.setLatLng([latitude, longitude]);
      }
    } else if (radarCircleRef.current) {
      radarCircleRef.current.remove();
      radarCircleRef.current = null;
    }
  }, [radarMode, showRouteLine, hasCustomerPin, latitude, longitude, workerLocation?.latitude, workerLocation?.longitude]);

  return (
    <div style={{ position: 'relative', borderRadius: '14px', overflow: 'hidden', border: '1px solid #cbd5e1' }}>
      <div ref={containerRef} style={{ width: '100%', height, background: '#f1f5f9' }} />
      {tileError && (
        <div
          style={{
            position: 'absolute',
            bottom: '8px',
            left: '8px',
            right: '8px',
            background: 'rgba(255,255,255,0.94)',
            padding: '6px 10px',
            borderRadius: '8px',
            fontSize: '0.74rem',
            color: '#475569',
            zIndex: 500,
          }}
        >
          Map tiles could not load offline, but coordinate pin selection still works.
        </div>
      )}
    </div>
  );
}
