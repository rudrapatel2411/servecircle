import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])
  );
}

/**
 * Interactive Leaflet Live Dispatch Radar & Demand Heatmap for Admin Ops.
 * Renders searching/emergency bookings with matching radius rings, demand heatmap circles,
 * and live worker markers (online/ready/occupied/offline).
 */
export default function AdminDispatchRadarMap({ data, onInspectBooking }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const fittedRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: [21.7645, 72.1519], // Bhavnagar / Gujarat default center; auto-fits below
      zoom: 12,
      zoomControl: true,
    });

    let errCount = 0;
    let fallbackAdded = false;
    const streets = L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      attribution: '&copy; Google Maps',
      maxZoom: 20,
    });
    streets.on('tileerror', () => {
      errCount += 1;
      if (errCount >= 4 && !fallbackAdded && mapRef.current) {
        fallbackAdded = true;
        mapRef.current.removeLayer(streets);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(mapRef.current);
      }
    });
    streets.addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || !data) return;

    group.clearLayers();
    const boundsPoints = [];

    // 1. 24h / Unmet Demand Heatmap Circles
    (data.demandZones || []).forEach((dz) => {
      if (!Number.isFinite(Number(dz.latitude)) || !Number.isFinite(Number(dz.longitude))) return;
      const lat = Number(dz.latitude);
      const lng = Number(dz.longitude);
      const isGap = dz.status === 'NO_WORKER_FOUND';
      L.circle([lat, lng], {
        radius: isGap ? 650 : 420,
        color: isGap ? '#dc2626' : '#f59e0b',
        fillColor: isGap ? '#ef4444' : '#f59e0b',
        fillOpacity: isGap ? 0.22 : 0.14,
        weight: isGap ? 1.5 : 1,
        dashArray: isGap ? '4 4' : undefined,
      })
        .bindPopup(
          `<div style="font-size:12px"><strong>${escapeHtml(dz.service?.name || 'Demand Signal')}</strong><br/>Status: ${escapeHtml(dz.status)} · ${escapeHtml(dz.city || '')}</div>`
        )
        .addTo(group);
      boundsPoints.push([lat, lng]);
    });

    // 2. Active Bookings & Searching Radius Rings
    (data.activeBookings || []).forEach((b) => {
      if (!Number.isFinite(Number(b.latitude)) || !Number.isFinite(Number(b.longitude))) return;
      const lat = Number(b.latitude);
      const lng = Number(b.longitude);
      const isSearching = b.status === 'SEARCHING';
      const isEmergency = Boolean(b.isEmergency);
      const color = isEmergency ? '#dc2626' : isSearching ? '#2563eb' : '#0f766e';

      if (isSearching && b.matchingSession?.currentRadiusKm) {
        L.circle([lat, lng], {
          radius: Number(b.matchingSession.currentRadiusKm) * 1000,
          color,
          fillColor: color,
          fillOpacity: 0.06,
          weight: 1.5,
          dashArray: '6 5',
        }).addTo(group);
      }

      const icon = L.divIcon({
        className: 'sc-radar-pin',
        html: `<div style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;">
          <span style="background:${color};color:#fff;font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;border:1.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);white-space:nowrap;">${isEmergency ? '🚨 ' : ''}${escapeHtml(b.bookingCode)}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([lat, lng], { icon }).addTo(group);
      marker.bindPopup(
        `<div style="font-size:12px;min-width:170px">
          <strong>${escapeHtml(b.bookingCode)}</strong> (${escapeHtml(b.status)})<br/>
          ${escapeHtml(b.service?.name || '')}<br/>
          <span style="color:#475569">${escapeHtml(b.customer?.fullName || '')} · ${escapeHtml(b.city || '')}</span><br/>
          ${b.matchingSession ? `<span>Stage ${b.matchingSession.currentStage} (${b.matchingSession.currentRadiusKm} km)</span>` : ''}
        </div>`
      );
      if (onInspectBooking) {
        marker.on('dblclick', () => onInspectBooking(b.id));
      }
      boundsPoints.push([lat, lng]);
    });

    // 3. Approved Workers with Live GPS
    (data.workers || []).forEach((w) => {
      if (!Number.isFinite(Number(w.latitude)) || !Number.isFinite(Number(w.longitude))) return;
      const lat = Number(w.latitude);
      const lng = Number(w.longitude);
      const online = w.dutyStatus === 'online' && w.isReadyToGo;
      const color = !online ? '#64748b' : w.isOccupied ? '#d97706' : '#16a34a';
      const skills = (w.approvedSkills || []).map((s) => s.skill?.name).filter(Boolean).join(', ');

      const icon = L.divIcon({
        className: 'sc-radar-worker',
        html: `<div style="transform:translate(-50%,-50%);width:14px;height:14px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([lat, lng], { icon })
        .bindPopup(
          `<div style="font-size:12px;min-width:165px">
            <strong>${escapeHtml(w.user?.fullName || w.workerCode)}</strong> (${escapeHtml(w.workerCode)})<br/>
            <span>${online ? (w.isOccupied ? 'Busy / On Job' : 'Online & Ready') : 'Offline'}</span><br/>
            ${skills ? `<span style="color:#1e40af">${escapeHtml(skills)}</span><br/>` : ''}
            <span>⭐ ${Number(w.ratingAvg || 5).toFixed(1)} · ±${Math.round(w.locationAccuracyM || 0)}m</span>
          </div>`
        )
        .addTo(group);
      boundsPoints.push([lat, lng]);
    });

    if (!fittedRef.current && boundsPoints.length > 0) {
      fittedRef.current = true;
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds.pad(0.18), { maxZoom: 14 });
    }
  }, [data, onInspectBooking]);

  return (
    <div style={{ borderRadius: '18px', overflow: 'hidden', border: '1px solid #cbd5e1', position: 'relative' }}>
      <div ref={containerRef} style={{ width: '100%', height: '410px', zIndex: 1 }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', padding: '10px 14px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', fontSize: '0.74rem', color: '#334155' }}>
        <span><strong style={{ color: '#16a34a' }}>●</strong> Worker Online/Free</span>
        <span><strong style={{ color: '#d97706' }}>●</strong> Worker Busy</span>
        <span><strong style={{ color: '#64748b' }}>●</strong> Worker Offline</span>
        <span><strong style={{ color: '#2563eb' }}>▭</strong> Searching Booking + Radius Ring</span>
        <span><strong style={{ color: '#dc2626' }}>⭕</strong> Unmet Demand / Emergency</span>
      </div>
    </div>
  );
}
