import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function toFiniteCoord(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function approxMetersApart(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLng);
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
  );
}

function buildLabeledPinIcon(label, bgColor, iconGlyph) {
  return L.divIcon({
    className: 'sc-map-labeled-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);pointer-events:auto;">
      <div style="background:${bgColor};color:#ffffff;font-size:10px;font-weight:800;line-height:1;padding:3px 7px;border-radius:999px;white-space:nowrap;border:1.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.32);margin-bottom:3px;">${escapeHtml(label)}</div>
      <div style="width:24px;height:24px;border-radius:50%;background:${bgColor};color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:12px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.38);">${iconGlyph}</div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/**
 * Interactive Leaflet + OpenStreetMap pin picker & live dual-marker tracker.
 * Displays both customer and worker pins clearly (even when co-located at arrival).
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
  customerLabel = 'Customer',
  workerLabel = 'Worker',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const workerMarkerRef = useRef(null);
  const routeLineRef = useRef(null);
  const radarCircleRef = useRef(null);
  const fitStateRef = useRef('');
  const [tileError, setTileError] = useState(false);

  const custLat = toFiniteCoord(latitude);
  const custLng = toFiniteCoord(longitude);
  const hasCustomerPin = custLat !== null && custLng !== null;

  const wLatRaw = toFiniteCoord(workerLocation?.latitude);
  const wLngRaw = toFiniteCoord(workerLocation?.longitude);
  const hasWorkerPin = wLatRaw !== null && wLngRaw !== null;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const initialCenter = hasCustomerPin
      ? [custLat, custLng]
      : hasWorkerPin
      ? [wLatRaw, wLngRaw]
      : [22.5, 79.0];
    const initialZoom = hasCustomerPin || hasWorkerPin ? 16 : 4;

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

    const invalidateTimer = setTimeout(() => {
      map.invalidateSize();
    }, 140);

    let observer;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(containerRef.current);
    }

    return () => {
      clearTimeout(invalidateTimer);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      workerMarkerRef.current = null;
      routeLineRef.current = null;
      radarCircleRef.current = null;
    };
  }, []);

  // Update customer pin, worker pin, route polyline, radar circle, and bounds together
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hasCustomerPin) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
    } else {
      const custIcon = buildLabeledPinIcon(customerLabel, '#1d4ed8', '🏠');
      if (!markerRef.current) {
        const m = L.marker([custLat, custLng], {
          icon: custIcon,
          draggable: interactive,
          zIndexOffset: 100,
        })
          .bindPopup(escapeHtml(customerLabel))
          .addTo(map);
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
        markerRef.current.setLatLng([custLat, custLng]);
        markerRef.current.setIcon(custIcon);
      }
    }

    if (!hasWorkerPin) {
      if (workerMarkerRef.current) {
        workerMarkerRef.current.remove();
        workerMarkerRef.current = null;
      }
      if (routeLineRef.current) {
        routeLineRef.current.remove();
        routeLineRef.current = null;
      }
    } else {
      // Prevent exact overlap (e.g. ARRIVED doorstep or single-device testing) so both markers stay visible
      const tooClose =
        hasCustomerPin && approxMetersApart(custLat, custLng, wLatRaw, wLngRaw) < 25;
      const displayWorkerLat = tooClose ? wLatRaw + 0.00022 : wLatRaw;
      const displayWorkerLng = tooClose ? wLngRaw + 0.00022 : wLngRaw;
      const workerIcon = buildLabeledPinIcon(workerLabel, '#16a34a', '🛵');

      if (!workerMarkerRef.current) {
        workerMarkerRef.current = L.marker([displayWorkerLat, displayWorkerLng], {
          icon: workerIcon,
          zIndexOffset: 250,
        })
          .bindPopup(escapeHtml(workerLabel))
          .addTo(map);
      } else {
        workerMarkerRef.current.setLatLng([displayWorkerLat, displayWorkerLng]);
        workerMarkerRef.current.setIcon(workerIcon);
      }

      if (hasCustomerPin && showRouteLine) {
        const linePts = [
          [displayWorkerLat, displayWorkerLng],
          [custLat, custLng],
        ];
        if (!routeLineRef.current) {
          routeLineRef.current = L.polyline(linePts, {
            color: '#1E40AF',
            weight: 4,
            dashArray: '8, 8',
            opacity: 0.85,
          }).addTo(map);
        } else {
          routeLineRef.current.setLatLngs(linePts);
        }
      } else if (routeLineRef.current) {
        routeLineRef.current.remove();
        routeLineRef.current = null;
      }

      if (hasCustomerPin) {
        const modeKey = tooClose ? 'close' : 'route';
        if (fitStateRef.current !== modeKey) {
          fitStateRef.current = modeKey;
          const bounds = L.latLngBounds([
            [custLat, custLng],
            [displayWorkerLat, displayWorkerLng],
          ]);
          map.fitBounds(bounds, { padding: [52, 52], maxZoom: 16, animate: true });
        }
      } else {
        fitStateRef.current = 'worker-only';
        map.setView([displayWorkerLat, displayWorkerLng], 15, { animate: true });
      }
    }

    if (!hasWorkerPin && hasCustomerPin) {
      if (fitStateRef.current !== 'cust-only') {
        fitStateRef.current = 'cust-only';
        map.setView([custLat, custLng], Math.max(map.getZoom(), 15), { animate: true });
      }
    }

    if (radarMode && hasCustomerPin && !hasWorkerPin) {
      if (!radarCircleRef.current) {
        radarCircleRef.current = L.circle([custLat, custLng], {
          radius: 1500,
          color: '#2563EB',
          fillColor: '#60A5FA',
          fillOpacity: 0.16,
          weight: 2,
          dashArray: '6, 6',
        }).addTo(map);
      } else {
        radarCircleRef.current.setLatLng([custLat, custLng]);
      }
    } else if (radarCircleRef.current) {
      radarCircleRef.current.remove();
      radarCircleRef.current = null;
    }

    map.invalidateSize();
  }, [
    custLat,
    custLng,
    hasCustomerPin,
    wLatRaw,
    wLngRaw,
    hasWorkerPin,
    interactive,
    showRouteLine,
    radarMode,
    customerLabel,
    workerLabel,
  ]);

  return (
    <div style={{ position: 'relative', borderRadius: '14px', overflow: 'hidden', border: '1px solid #cbd5e1' }}>
      <div ref={containerRef} style={{ width: '100%', height, background: '#f1f5f9' }} />
      {(hasCustomerPin || hasWorkerPin) && (
        <div
          style={{
            position: 'absolute',
            bottom: '8px',
            left: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: 'rgba(255,255,255,0.94)',
            padding: '5px 10px',
            borderRadius: '999px',
            fontSize: '0.72rem',
            fontWeight: 700,
            color: '#1e293b',
            boxShadow: '0 2px 8px rgba(15,23,42,0.16)',
            zIndex: 450,
            pointerEvents: 'none',
          }}
        >
          {hasCustomerPin && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#1d4ed8', display: 'inline-block' }} />
              {customerLabel}
            </span>
          )}
          {hasWorkerPin && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: '#16a34a', display: 'inline-block' }} />
              {workerLabel}
            </span>
          )}
        </div>
      )}
      {tileError && (
        <div
          style={{
            position: 'absolute',
            top: '8px',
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
          Map tiles could not load offline, but coordinate markers still work.
        </div>
      )}
    </div>
  );
}
