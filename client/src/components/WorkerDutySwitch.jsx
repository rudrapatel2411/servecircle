import React, { useState } from 'react';
import {
  HiOutlineBolt,
  HiOutlinePauseCircle,
  HiOutlinePower,
  HiOutlineMapPin,
  HiOutlineExclamationCircle,
} from 'react-icons/hi2';
import { getWorkerSession, updateDutyStatus } from '../pages/worker/workerApi';
import { getSmartBrowserLocation } from '../utils/geolocationHelper';
import { connectRealtime, unlockAlertAudio } from '../utils/realtimeClient';

export default function WorkerDutySwitch({
  token,
  currentStatus = 'offline',
  lastUpdated,
  isVerified = true,
  workerStatus,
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
    if (!canToggleDuty) {
    return null;
  }

  return () => window.removeEventListener('servecircle:worker-gps-updated', handleGpsEvent);
  }, []);

  // Synchronize if duty changed from top Navbar or another component
  React.useEffect(() => {
    const handleSync = (e) => {
      if (e.detail?.dutyStatus && e.detail.dutyStatus.toLowerCase() !== status) {
        if (onStatusChange) {
          onStatusChange(e.detail.dutyStatus.toLowerCase(), e.detail.user);
        }
      }
    };
    window.addEventListener('servecircle:duty-changed', handleSync);
    if (!canToggleDuty) {
    return null;
  }

  return () => window.removeEventListener('servecircle:duty-changed', handleSync);
  }, [status, onStatusChange]);

  const handleToggle = async (targetStatus) => {
    if (loading || status === targetStatus) return;
    setError('');
    setLocationNote('');

    if (targetStatus === 'online' && !isVerified) {
      setError('Your worker profile is pending verification. Only approved pros can go online.');
      return;
    }

    setLoading(true);
    if (targetStatus === 'online') {
      await unlockAlertAudio();
      connectRealtime();
    }

    let coords = {};
    if (targetStatus === 'online') {
      try {
        const loc = await getSmartBrowserLocation({ onStatus: setLocationNote });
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

    try {
      const updatedUser = await updateDutyStatus(token, {
        dutyStatus: targetStatus,
        ...coords,
      });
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
      label: 'Online & Available',
      desc: 'You are eligible to receive customer booking dispatches.',
      color: '#536D57',
      bg: 'rgba(83, 109, 87, 0.12)',
      border: '#C7D7CA',
    },
    paused: {
      label: 'On Break / Paused',
      desc: 'Temporarily paused. You will not receive new jobs until resumed.',
      color: '#B87B2E',
      bg: '#FEF3C7',
      border: '#FDE68A',
    },
    offline: {
      label: 'Off Duty',
      desc: 'You are offline. Toggle online when you are ready to work.',
      color: '#475569',
      bg: '#F1F5F9',
      border: '#E2E8F0',
    },
  };

  const currentCfg = statusConfig[status] || statusConfig.offline;

  if (!canToggleDuty) {
    return null;
  }

  return (
    <div
      className="worker-duty-switch-card glass"
      style={{
        borderRadius: '20px',
        padding: '16px 18px',
        marginBottom: '20px',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 200px' }}>
          <div
            style={{
              width: '14px',
              height: '14px',
              borderRadius: '50%',
              backgroundColor: currentCfg.color,
              boxShadow: status === 'online' ? `0 0 0 4px ${currentCfg.bg}` : 'none',
            }}
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontWeight: '800', fontSize: '1rem', color: 'var(--sc-dark-accent, #1E40AF)' }}>
                Duty Status:
              </span>
              <span
                style={{
                  fontWeight: '800',
                  fontSize: '0.82rem',
                  padding: '3px 12px',
                  borderRadius: '20px',
                  backgroundColor: currentCfg.bg,
                  color: currentCfg.color,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                {status}
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--sc-text-secondary, #475569)' }}>
              {currentCfg.desc}
            </p>
          </div>
        </div>

        {/* Action Toggle Buttons */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%' }}>
          <button
            type="button"
            onClick={() => handleToggle('online')}
            disabled={loading || status === 'online'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '20px',
              fontSize: '0.8rem',
              whiteSpace: 'nowrap',
              fontWeight: '700',
              cursor: status === 'online' || loading ? 'default' : 'pointer',
              border: status === 'online' ? '1.5px solid #16a34a' : '1px solid #CBD5E1',
              backgroundColor: status === 'online' ? '#16a34a' : '#ffffff',
              color: status === 'online' ? '#ffffff' : '#0F172A',
              transition: 'all 0.2s ease',
            }}
          >
            <HiOutlineBolt /> Go Online
          </button>

          <button
            type="button"
            onClick={() => handleToggle('paused')}
            disabled={loading || status === 'paused'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '20px',
              fontSize: '0.8rem',
              whiteSpace: 'nowrap',
              fontWeight: '700',
              cursor: status === 'paused' || loading ? 'default' : 'pointer',
              border: status === 'paused' ? '1.5px solid #B87B2E' : '1px solid #CBD5E1',
              backgroundColor: status === 'paused' ? '#B87B2E' : '#ffffff',
              color: status === 'paused' ? '#ffffff' : '#0F172A',
              transition: 'all 0.2s ease',
            }}
          >
            <HiOutlinePauseCircle /> Pause
          </button>

          <button
            type="button"
            onClick={() => handleToggle('offline')}
            disabled={loading || status === 'offline'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '20px',
              fontSize: '0.8rem',
              whiteSpace: 'nowrap',
              fontWeight: '700',
              cursor: status === 'offline' || loading ? 'default' : 'pointer',
              border: status === 'offline' ? '1.5px solid #1E293B' : '1px solid #CBD5E1',
              backgroundColor: status === 'offline' ? '#1E293B' : '#ffffff',
              color: status === 'offline' ? '#ffffff' : '#0F172A',
              transition: 'all 0.2s ease',
            }}
          >
            <HiOutlinePower /> Go Offline
          </button>
        </div>
      </div>

      {/* Status Info / Errors */}
      {error && (
        <div
          style={{
            marginTop: '10px',
            padding: '8px 12px',
            borderRadius: '6px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <HiOutlineExclamationCircle />
          <span style={{ flex: 1 }}>{error}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => handleToggle('online')}>
            Retry GPS
          </button>
        </div>
      )}

      <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.76rem', color: '#475569' }}>
        <span>
          GPS Permission: <strong style={{ textTransform: 'capitalize' }}>{gpsMeta.permission}</strong>
          {gpsMeta.lat !== null && gpsMeta.lng !== null
            ? ` · ${gpsMeta.lat.toFixed(4)}, ${gpsMeta.lng.toFixed(4)} (±${gpsMeta.accuracyM ?? '?'}m)`
            : ''}
        </span>
        <span>
          {gpsMeta.updatedAt
            ? `GPS updated: ${new Date(gpsMeta.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
            : 'Keep this worker tab open for live GPS updates (browsers throttle suspended background tabs).'}
        </span>
      </div>

      {locationNote && (
        <div
          style={{
            marginTop: '8px',
            fontSize: '0.8rem',
            color: '#059669',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <HiOutlineMapPin /> {locationNote}
        </div>
      )}

      {lastUpdated && (
        <div style={{ marginTop: '6px', fontSize: '0.75rem', color: '#94a3b8', textAlign: 'right' }}>
          Status updated: {new Date(lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
    </div>
  );
}
