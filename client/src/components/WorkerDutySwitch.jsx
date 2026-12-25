import React, { useState } from 'react';
import {
  HiOutlineBolt,
  HiOutlinePauseCircle,
  HiOutlinePower,
  HiOutlineMapPin,
  HiOutlineExclamationCircle,
} from 'react-icons/hi2';
import { getWorkerSession, updateDutyStatus } from '../pages/worker/workerApi';
import { getQuickBrowserLocation, requestBrowserGpsPermission } from '../utils/geolocationHelper';
import { connectRealtime, unlockAlertAudio } from '../utils/realtimeClient';
import { AlertBanner, GlassButton, StatusPill } from './ui';

export default function WorkerDutySwitch({
  token,
  currentStatus = 'offline',
  lastUpdated,
  isVerified = true,
  onStatusChange,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [gpsMeta, setGpsMeta] = useState({ permission: 'unknown', lat: null, lng: null, accuracyM: null, updatedAt: null });

  const workerSession = getWorkerSession();
  const canToggleDuty = Boolean(
    isVerified &&
    (workerSession?.user?.workerAccess ? workerSession.user.workerAccess.canAccessJobRequests : true)
  );

  const status = (currentStatus || 'offline').toLowerCase();

  React.useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          setGpsMeta((prev) => ({ ...prev, permission: perm.state }));
          perm.onchange = () => setGpsMeta((prev) => ({ ...prev, permission: perm.state }));
        })
        .catch(() => {});
    }
    const handleGpsEvent = (e) => {
      if (e.detail) {
        setGpsMeta((prev) => ({ ...prev, ...e.detail }));
      }
    };
    window.addEventListener('servecircle:worker-gps-updated', handleGpsEvent);
    if (!canToggleDuty) return undefined;
    return () => window.removeEventListener('servecircle:worker-gps-updated', handleGpsEvent);
  }, [canToggleDuty]);

  React.useEffect(() => {
    const handleSync = (e) => {
      if (e.detail?.dutyStatus && e.detail.dutyStatus.toLowerCase() !== status) {
        if (onStatusChange) {
          onStatusChange(e.detail.dutyStatus.toLowerCase(), e.detail.user);
        }
      }
    };
    window.addEventListener('servecircle:duty-changed', handleSync);
    if (!canToggleDuty) return undefined;
    return () => window.removeEventListener('servecircle:duty-changed', handleSync);
  }, [status, onStatusChange, canToggleDuty]);

  const handleToggle = async (targetStatus, { forceFresh = false } = {}) => {
    if (loading || (status === targetStatus && !forceFresh)) return;
    setError('');
    setLocationNote('');

    if (targetStatus === 'online' && !isVerified) {
      setError('Your worker profile is pending verification. Only approved pros can go online.');
      return;
    }

    setLoading(true);
    if (targetStatus === 'online') {
      void unlockAlertAudio();
      connectRealtime();
    }

    let coords = {};
    if (targetStatus === 'online') {
      const freshMeta =
        !forceFresh &&
        gpsMeta.permission === 'granted' &&
        gpsMeta.lat != null &&
        gpsMeta.lng != null &&
        gpsMeta.updatedAt &&
        Date.now() - new Date(gpsMeta.updatedAt).getTime() < 20_000 &&
        gpsMeta.accuracyM != null &&
        gpsMeta.accuracyM <= 300;

      if (freshMeta) {
        coords = {
          latitude: gpsMeta.lat,
          longitude: gpsMeta.lng,
          accuracyMeters: gpsMeta.accuracyM,
          locationPermissionState: 'granted',
        };
      } else {
        try {
          const loc =
            forceFresh || gpsMeta.permission === 'prompt' || gpsMeta.permission === 'denied'
              ? await requestBrowserGpsPermission({ onStatus: setLocationNote })
              : await getQuickBrowserLocation({ onStatus: setLocationNote });
          coords = {
            latitude: loc.latitude,
            longitude: loc.longitude,
            accuracyMeters: loc.accuracyMeters,
            locationPermissionState: 'granted',
          };
          setGpsMeta({
            permission: 'granted',
            lat: coords.latitude,
            lng: coords.longitude,
            accuracyM: coords.accuracyMeters,
            updatedAt: new Date().toISOString(),
          });
          setLocationNote(
            `Live location locked (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}, ±${coords.accuracyMeters}m).`
          );
        } catch (geoErr) {
          const permState = geoErr?.permState || 'unavailable';
          setGpsMeta((prev) => ({ ...prev, permission: permState }));
          updateDutyStatus(token, { dutyStatus: 'offline', locationPermissionState: permState }).catch(() => {});
          setError(geoErr.message || 'Location access is required to go online.');
          setLoading(false);
          return;
        }
      }
    }

    try {
      let updatedUser;
      try {
        updatedUser = await updateDutyStatus(token, {
          dutyStatus: targetStatus,
          ...coords,
        });
      } catch (dutyErr) {
        if (dutyErr?.code === 'INACCURATE_LOCATION' && targetStatus === 'online') {
          updatedUser = await updateDutyStatus(token, {
            dutyStatus: targetStatus,
            ...coords,
            isReadyToGo: false,
          });
          setLocationNote(
            `Duty ON (ADVANCE & B2B only — FAST radar paused because GPS accuracy ±${coords.accuracyMeters ?? '?'}m exceeds limit).`
          );
        } else {
          throw dutyErr;
        }
      }
      if (targetStatus === 'online' && updatedUser && updatedUser.isReadyToGo === false) {
        setError(
          `FAST matching is paused: GPS accuracy (±${Math.round(coords.accuracyMeters || 0)}m) is too coarse. ADVANCE & B2B jobs are still active. Use mobile GPS or an open area for FAST alerts.`
        );
      }
      if (onStatusChange) {
        onStatusChange(targetStatus, updatedUser);
      }
      window.dispatchEvent(
        new CustomEvent('servecircle:duty-changed', {
          detail: { dutyStatus: targetStatus, user: updatedUser },
        })
      );
    } catch (err) {
      setError(err.message || 'Could not update duty status');
    } finally {
      setLoading(false);
    }
  };

  const statusConfig = {
    online: {
      tone: 'ok',
      dotColor: '#2B8663',
      desc: 'You are eligible to receive customer booking dispatches.',
    },
    paused: {
      tone: 'wn',
      dotColor: '#98691F',
      desc: 'Temporarily paused. You will not receive new jobs until resumed.',
    },
    offline: {
      tone: 'sl',
      dotColor: '#56668B',
      desc: 'You are offline. Toggle online when you are ready to work.',
    },
  };

  const currentCfg = statusConfig[status] || statusConfig.offline;

  if (!canToggleDuty) {
    return null;
  }

  return (
    <div
      className="worker-duty-switch-card gl gl-static"
      style={{
        borderRadius: '24px',
        padding: '18px 20px',
        marginBottom: '20px',
        maxWidth: '100%',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 220px' }}>
          <div
            style={{
              width: '12px',
              height: '12px',
              borderRadius: '50%',
              backgroundColor: currentCfg.dotColor,
              boxShadow: status === 'online' ? '0 0 0 5px rgba(54, 160, 122, 0.2)' : 'none',
              flexShrink: 0,
            }}
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--ink)' }}>
                Duty Status
              </span>
              <StatusPill status={status} label={status.toUpperCase()} tone={currentCfg.tone} />
            </div>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--sub)' }}>
              {currentCfg.desc}
            </p>
          </div>
        </div>

        <div className="seg sk" style={{ minWidth: 'min(100%, 320px)' }}>
          <button
            type="button"
            className={status === 'online' ? 'on' : ''}
            onClick={() => handleToggle('online')}
            disabled={loading || status === 'online'}
            style={status === 'online' ? { color: '#2B8663' } : undefined}
          >
            <HiOutlineBolt /> Go Online
          </button>
          <button
            type="button"
            className={status === 'paused' ? 'on' : ''}
            onClick={() => handleToggle('paused')}
            disabled={loading || status === 'paused'}
            style={status === 'paused' ? { color: '#98691F' } : undefined}
          >
            <HiOutlinePauseCircle /> Pause
          </button>
          <button
            type="button"
            className={status === 'offline' ? 'on' : ''}
            onClick={() => handleToggle('offline')}
            disabled={loading || status === 'offline'}
          >
            <HiOutlinePower /> Go Offline
          </button>
        </div>
      </div>

      {error && (
        <AlertBanner
          tone="er"
          icon={HiOutlineExclamationCircle}
          title={gpsMeta.permission === 'denied' ? 'Browser GPS Blocked' : 'GPS / Duty Blocked'}
          message={error}
          style={{ marginTop: '12px' }}
          action={
            <GlassButton size="s" onClick={() => handleToggle('online', { forceFresh: true })}>
              {gpsMeta.permission === 'prompt' ? 'Allow Browser GPS' : 'Retry GPS'}
            </GlassButton>
          }
        />
      )}

      {!error && status === 'online' && workerSession?.user?.isReadyToGo === false && (
        <AlertBanner
          tone="wn"
          icon={HiOutlineExclamationCircle}
          title="FAST Radar Paused (ADVANCE & B2B Active)"
          message="Your current browser GPS accuracy is too coarse for instant FAST requests. Enable high-accuracy GPS on mobile or move to an open area to receive FAST alerts."
          style={{ marginTop: '12px' }}
          action={
            <GlassButton size="s" onClick={() => handleToggle('online', { forceFresh: true })}>
              Recheck GPS
            </GlassButton>
          }
        />
      )}

      <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '12px', color: 'var(--sub)' }}>
        <span>
          GPS Permission: <strong style={{ textTransform: 'capitalize', color: 'var(--ink)' }}>{gpsMeta.permission}</strong>
          {gpsMeta.lat !== null && gpsMeta.lng !== null
            ? ` · ${gpsMeta.lat.toFixed(4)}, ${gpsMeta.lng.toFixed(4)} (±${gpsMeta.accuracyM ?? '?'}m)`
            : ''}
        </span>
        <span>
          {gpsMeta.updatedAt
            ? `GPS updated: ${new Date(gpsMeta.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
            : 'Keep this worker tab open for live GPS updates.'}
        </span>
      </div>

      {locationNote && (
        <div style={{ marginTop: '8px', fontSize: '12.5px', fontWeight: 600, color: '#2B8663', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <HiOutlineMapPin /> {locationNote}
        </div>
      )}

      {lastUpdated && (
        <div style={{ marginTop: '6px', fontSize: '11.5px', color: 'var(--ink-3)', textAlign: 'right' }}>
          Status updated: {new Date(lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
    </div>
  );
}
