import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  HiOutlineBellAlert,
  HiOutlineBolt,
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineMapPin,
  HiOutlineSpeakerWave,
  HiOutlineSpeakerXMark,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { getSession } from '../utils/authSession';
import { recordKnownBrowserLocation, requestBrowserGpsPermission } from '../utils/geolocationHelper';
import {
  fetchWorkerJobsBundle,
  getWorkerSession,
  respondToJobRequest,
  saveWorkerNotificationPrefs,
  sendWorkerHeartbeat,
} from '../pages/worker/workerApi';
import {
  emitWorkerHeartbeat,
  getRealtimePrefs,
  playAlertSound,
  requestBrowserNotificationPermission,
  setRealtimePrefs,
  showBrowserNotification,
  subscribeRealtimeEvent,
  triggerAlertVibration,
  unlockAlertAudio,
} from '../utils/realtimeClient';

const ACTIVE_BOOKING_STATUSES = [
  'ACCEPTED',
  'CONFIRMED',
  'ASSIGNED',
  'EN_ROUTE',
  'ARRIVED',
  'OTP_VERIFIED',
  'IN_PROGRESS',
];

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatCountdown(expiresAt) {
  if (!expiresAt) return '00:00';
  const sec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function WorkerFastPopupOverlay() {
  const navigate = useNavigate();
  const location = useLocation();
  const isJobsRoute = location.pathname.startsWith('/worker/jobs');
  const [, setSessionTick] = useState(0);
  const workerSession = getWorkerSession() || getSession();
  const token = workerSession?.token;
  const user = workerSession?.user;
  const canOperate = Boolean(user?.workerAccess?.canAccessJobRequests);
  const canAcceptIndependent = Boolean(user?.workerAccess?.canAccessIndependentJobs);

  useEffect(() => {
    const bump = () => setSessionTick((v) => v + 1);
    window.addEventListener('servecircle:worker-profile-refreshed', bump);
    return () => window.removeEventListener('servecircle:worker-profile-refreshed', bump);
  }, []);

  const [requests, setRequests] = useState([]);
  const [prefs, setPrefs] = useState(() => getRealtimePrefs());
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [gpsWarning, setGpsWarning] = useState('');
  const [hasActiveBooking, setHasActiveBooking] = useState(false);
  const [dutyStatusLocal, setDutyStatusLocal] = useState(() =>
    String(user?.dutyStatus || 'offline').toLowerCase()
  );
  const [tick, setTick] = useState(0);
  const seenIdsRef = useRef(new Set());
  const lastSentGpsRef = useRef({ lat: null, lng: null, acc: null, ts: 0 });

  const showNotice = (msg) => {
    setFeedback(msg);
  };

  const triggerUrgentFeedback = async (reqItem) => {
    const isAdvance = reqItem.bookingMode === 'ADVANCE';
    const soundRes = await playAlertSound(isAdvance ? 'NORMAL' : 'URGENT');
    if (soundRes?.reason === 'autoplay_blocked') {
      setAudioBlocked(true);
    }
    triggerAlertVibration(isAdvance ? 'NORMAL' : 'URGENT');
  };

  // Sync valid pending requests (FAST + ADVANCE) + active booking flag initially & via Socket.IO
  useEffect(() => {
    if (!token || !canOperate) return undefined;

    const syncBundle = () => {
      fetchWorkerJobsBundle(token)
        .then((bundle) => {
          const list = (bundle.pendingRequests || []).filter(
            (r) => r.bookingMode === 'FAST' || r.bookingMode === 'ADVANCE'
          );
          setRequests(list);
          for (const r of list) {
            seenIdsRef.current.add(r.bookingId);
          }
          const active = (bundle.jobs || []).some((j) => ACTIVE_BOOKING_STATUSES.includes(j.status));
          setHasActiveBooking(active);
          if (bundle.presence?.dutyStatus) {
            setDutyStatusLocal(String(bundle.presence.dutyStatus).toLowerCase());
          }
        })
        .catch(() => {});
    };

    syncBundle();
    const onDutyEvt = (e) => {
      if (e.detail?.dutyStatus) {
        setDutyStatusLocal(String(e.detail.dutyStatus).toLowerCase());
      }
    };
    window.addEventListener('servecircle:duty-changed', onDutyEvt);
    window.addEventListener('servecircle:worker-job-updated', syncBundle);

    const unsubReconnect = subscribeRealtimeEvent('connect', () => {
      syncBundle();
      if (lastSentGpsRef.current.lat !== null && lastSentGpsRef.current.lng !== null) {
        emitWorkerHeartbeat({
          latitude: lastSentGpsRef.current.lat,
          longitude: lastSentGpsRef.current.lng,
          locationPermissionState: 'granted',
        });
      } else {
        emitWorkerHeartbeat({});
      }
    });

    const unsubSync = subscribeRealtimeEvent('booking:requests:sync', (payload) => {
      const valid = (payload?.requests || []).filter(
        (r) => r.bookingMode === 'FAST' || r.bookingMode === 'ADVANCE'
      );
      setRequests(valid);
      for (const r of valid) {
        if (!seenIdsRef.current.has(r.bookingId)) {
          seenIdsRef.current.add(r.bookingId);
          triggerUrgentFeedback(r);
        }
      }
    });

    const handleIncomingRequest = (payload, defaultMode) => {
      if (!payload?.bookingId) return;
      const normalized = { ...payload, bookingMode: payload.bookingMode || defaultMode };
      setRequests((prev) => {
        if (prev.some((x) => x.bookingId === normalized.bookingId)) return prev;
        return [normalized, ...prev];
      });
      if (!seenIdsRef.current.has(normalized.bookingId)) {
        seenIdsRef.current.add(normalized.bookingId);
        triggerUrgentFeedback(normalized);
      }
    };

    const unsubNew = subscribeRealtimeEvent('booking:fast_request', (payload) =>
      handleIncomingRequest(payload, 'FAST')
    );
    const unsubAdvance = subscribeRealtimeEvent('booking:advance_request', (payload) =>
      handleIncomingRequest(payload, 'ADVANCE')
    );

    const unsubRemoved = subscribeRealtimeEvent('booking:request_removed', (payload) => {
      if (!payload?.bookingId && !payload?.requestId) return;
      setRequests((prev) =>
        prev.filter(
          (r) =>
            r.bookingId !== payload.bookingId &&
            (!payload.requestId || r.requestId !== payload.requestId)
        )
      );
      if (payload.reason === 'ALREADY_ASSIGNED') {
        showNotice('Job was just claimed by another Senior specialist.');
      } else if (payload.reason === 'CANCELLED') {
        showNotice('Customer cancelled that request.');
      }
    });

    const unsubEmergency = subscribeRealtimeEvent('booking:emergency_assigned', (payload) => {
      if (!payload?.bookingId) return;
      playAlertSound('URGENT');
      triggerAlertVibration('URGENT');
      showNotice(
        `🚨 Emergency Dispatch: ${payload.serviceName || 'Urgent Job'} (${payload.bookingCode || ''}) — Open Emergency Jobs!`
      );
      syncBundle();
      window.dispatchEvent(new CustomEvent('servecircle:worker-job-updated'));
    });

    return () => {
      window.removeEventListener('servecircle:duty-changed', onDutyEvt);
      window.removeEventListener('servecircle:worker-job-updated', syncBundle);
      unsubReconnect();
      unsubSync();
      unsubNew();
      unsubAdvance();
      unsubRemoved();
      unsubEmergency();
    };
  }, [token, canOperate]);

  // 1s UI countdown ticker (auto-hides expired requests locally; server remains source of truth)
  useEffect(() => {
    if (requests.length === 0) return undefined;
    const timer = setInterval(() => {
      setTick((v) => v + 1);
      const now = Date.now();
      setRequests((prev) => prev.filter((r) => !r.expiresAt || new Date(r.expiresAt).getTime() > now));
    }, 1000);
    return () => clearInterval(timer);
  }, [requests.length]);

  // Movement-based & interval-throttled live GPS tracking while online OR during an active booking
  useEffect(() => {
    const shouldTrack = Boolean(token && canOperate && (dutyStatusLocal === 'online' || hasActiveBooking));
    if (!shouldTrack) {
      setGpsWarning('');
      return undefined;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsWarning('GPS unavailable in this browser. FAST matching paused.');
      sendWorkerHeartbeat(token, { locationPermissionState: 'unavailable' }).catch(() => {});
      return undefined;
    }

    const transmitLocation = (coords) => {
      const now = Date.now();
      const prev = lastSentGpsRef.current;
      const movedM =
        prev.lat !== null && prev.lng !== null
          ? distanceMeters(prev.lat, prev.lng, coords.latitude, coords.longitude)
          : Infinity;
      const curAcc = Math.round(coords.accuracy || 0);
      const accuracyImproved =
        typeof prev.acc === 'number' && prev.acc > 250 && curAcc > 0 && curAcc <= prev.acc * 0.6;

      // Throttle: send if moved >= 25m, accuracy improved >= 40%, OR >= 25s elapsed
      if (movedM < 25 && !accuracyImproved && now - prev.ts < 25000) return;

      lastSentGpsRef.current = { lat: coords.latitude, lng: coords.longitude, acc: curAcc, ts: now };
      setGpsWarning('');

      const payload = {
        latitude: Number(coords.latitude.toFixed(6)),
        longitude: Number(coords.longitude.toFixed(6)),
        accuracyMeters: curAcc,
        locationPermissionState: 'granted',
      };
      recordKnownBrowserLocation(payload);
      window.dispatchEvent(
        new CustomEvent('servecircle:worker-gps-updated', {
          detail: {
            permission: 'granted',
            lat: payload.latitude,
            lng: payload.longitude,
            accuracyM: payload.accuracyMeters,
            updatedAt: new Date(now).toISOString(),
          },
        })
      );
      const sentSocket = emitWorkerHeartbeat(payload);
      if (!sentSocket) {
        sendWorkerHeartbeat(token, payload).catch(() => {});
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => transmitLocation(pos.coords),
      (geoErr) => {
        if (geoErr?.code === 1) {
          setGpsWarning('GPS permission revoked — unavailable for new FAST jobs until re-enabled.');
          window.dispatchEvent(new CustomEvent('servecircle:worker-gps-updated', { detail: { permission: 'denied' } }));
          sendWorkerHeartbeat(token, { locationPermissionState: 'denied' }).catch(() => {});
          return;
        }
        // On laptop high-accuracy timeout/unavailable, try standard Wi-Fi location before marking unavailable
        navigator.geolocation.getCurrentPosition(
          (pos) => transmitLocation(pos.coords),
          (fallbackErr) => {
            if (fallbackErr?.code === 1) {
              setGpsWarning('GPS permission revoked — unavailable for new FAST jobs until re-enabled.');
              window.dispatchEvent(new CustomEvent('servecircle:worker-gps-updated', { detail: { permission: 'denied' } }));
              sendWorkerHeartbeat(token, { locationPermissionState: 'denied' }).catch(() => {});
              return;
            }
            setGpsWarning('Device location temporarily slow — keeping last known GPS...');
            // Do not wipe active worker pin from customer map on transient timeout when we already have a GPS fix
            if (lastSentGpsRef.current.lat === null && fallbackErr?.code === 2) {
              window.dispatchEvent(new CustomEvent('servecircle:worker-gps-updated', { detail: { permission: 'unavailable' } }));
              sendWorkerHeartbeat(token, { locationPermissionState: 'unavailable' }).catch(() => {});
            }
          },
          { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 }
        );
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 8000 }
    );

    // Periodic heartbeat keep-alive every 25s even if stationary or GPS temporarily times out indoors
    const sendKeepAliveOnly = () => {
      if (lastSentGpsRef.current.lat !== null) {
        const sent = emitWorkerHeartbeat({});
        if (!sent) {
          sendWorkerHeartbeat(token, {}).catch(() => {});
        }
        lastSentGpsRef.current = { ...lastSentGpsRef.current, ts: Date.now() };
      }
    };

    const keepAlive = setInterval(() => {
      const now = Date.now();
      if (now - lastSentGpsRef.current.ts >= 25000) {
        navigator.geolocation.getCurrentPosition(
          (pos) => transmitLocation(pos.coords),
          () => {
            navigator.geolocation.getCurrentPosition(
              (pos) => transmitLocation(pos.coords),
              () => sendKeepAliveOnly(),
              { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 }
            );
          },
          { enableHighAccuracy: true, maximumAge: 15000, timeout: 8000 }
        );
      }
    }, 25000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(keepAlive);
    };
  }, [token, canOperate, dutyStatusLocal, hasActiveBooking]);

  const handleToggleSound = async () => {
    const next = setRealtimePrefs({ soundEnabled: !prefs.soundEnabled });
    setPrefs(next);
    if (next.soundEnabled) {
      await unlockAlertAudio();
      await requestBrowserNotificationPermission();
      setAudioBlocked(false);
    }
    if (token) {
      saveWorkerNotificationPrefs(token, next).catch(() => {});
    }
  };

  const handleEnableAudio = async () => {
    const ok = await unlockAlertAudio();
    await requestBrowserNotificationPermission();
    if (ok) {
      setAudioBlocked(false);
      await playAlertSound('NORMAL');
    }
  };

  const handleAccept = async (reqItem) => {
    if (!token) return;
    setBusyId(reqItem.bookingId);
    try {
      const isAdvance = reqItem.bookingMode === 'ADVANCE';
      if (isAdvance) {
        await respondToJobRequest(token, reqItem.bookingId, 'advance', { decision: 'ACCEPT' });
      } else {
        await respondToJobRequest(token, reqItem.bookingId, 'accept');
      }
      setRequests((prev) => prev.filter((r) => r.bookingId !== reqItem.bookingId));
      window.dispatchEvent(new CustomEvent('servecircle:worker-job-updated'));
      showNotice(
        isAdvance
          ? `Accepted scheduled ${reqItem.serviceName}! Waiting for customer payment confirmation.`
          : `Accepted ${reqItem.serviceName}! Redirecting to Job Cockpit...`
      );
      navigate(isAdvance ? '/worker/schedule' : '/worker/jobs');
    } catch (err) {
      showNotice(err.message || 'Could not claim this request.');
      if (String(err.message || '').toLowerCase().includes('assigned') || String(err.message || '').toLowerCase().includes('expired')) {
        setRequests((prev) => prev.filter((r) => r.bookingId !== reqItem.bookingId));
      }
    } finally {
      setBusyId('');
    }
  };

  const handleIgnore = async (reqItem) => {
    if (!token) return;
    setBusyId(reqItem.bookingId);
    try {
      if (reqItem.bookingMode === 'ADVANCE') {
        await respondToJobRequest(token, reqItem.bookingId, 'advance', { decision: 'REJECT' });
      } else {
        await respondToJobRequest(token, reqItem.bookingId, 'ignore');
      }
      setRequests((prev) => prev.filter((r) => r.bookingId !== reqItem.bookingId));
    } catch {
      setRequests((prev) => prev.filter((r) => r.bookingId !== reqItem.bookingId));
    } finally {
      setBusyId('');
    }
  };

  if (!canOperate) return null;
  const visibleGpsWarning = isJobsRoute ? gpsWarning : '';
  if (requests.length === 0 && !audioBlocked && !feedback && !visibleGpsWarning) return null;

  void tick;

  return (
    <div
      style={{
        position: 'fixed',
        right: '16px',
        bottom: 'calc(var(--bottom-nav-height, 68px) + var(--safe-bottom, 0px) + 18px)',
        zIndex: 1500,
        width: 'min(390px, calc(100vw - 28px))',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      {visibleGpsWarning && (
        <div
          className="gl gl-static al er"
          style={{
            padding: '10px 12px',
            borderRadius: '18px',
            fontSize: '12px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span>{visibleGpsWarning}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              className="pb sz-s"
              style={{ padding: '4px 10px', fontSize: '11px' }}
              onClick={async () => {
                try {
                  const loc = await requestBrowserGpsPermission();
                  const payload = {
                    latitude: loc.latitude,
                    longitude: loc.longitude,
                    accuracyMeters: loc.accuracyMeters,
                    locationPermissionState: 'granted',
                  };
                  lastSentGpsRef.current = {
                    lat: loc.latitude,
                    lng: loc.longitude,
                    acc: loc.accuracyMeters,
                    ts: Date.now(),
                  };
                  setGpsWarning('');
                  window.dispatchEvent(
                    new CustomEvent('servecircle:worker-gps-updated', {
                      detail: {
                        permission: 'granted',
                        lat: payload.latitude,
                        lng: payload.longitude,
                        accuracyM: payload.accuracyMeters,
                        updatedAt: new Date().toISOString(),
                      },
                    })
                  );
                  if (!emitWorkerHeartbeat(payload)) {
                    await sendWorkerHeartbeat(token, payload).catch(() => {});
                  }
                } catch (err) {
                  setGpsWarning(err?.message || 'Allow location permission in your browser settings and retry.');
                }
              }}
            >
              Allow GPS
            </button>
            <button type="button" className="xb" onClick={() => setGpsWarning('')} aria-label="Dismiss GPS notice">
              <HiOutlineXMark size={15} />
            </button>
          </div>
        </div>
      )}
      {audioBlocked && (
        <div
          className="gl gl-static"
          style={{
            background: 'rgba(11, 30, 79, 0.92)',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            fontSize: '12.5px',
          }}
        >
          <span>Browser muted job chimes until first click.</span>
          <button
            type="button"
            onClick={handleEnableAudio}
            className="pb am sz-s"
            style={{ padding: '6px 12px', flexShrink: 0 }}
          >
            Enable Chime
          </button>
        </div>
      )}

      {feedback && (
        <div className="gl gl-static al ok" style={{ padding: '12px 14px', borderRadius: '20px', fontSize: '13px', fontWeight: 600, color: '#2B8663' }}>
          <HiOutlineCheckCircle style={{ verticalAlign: 'middle', marginRight: '6px', flexShrink: 0 }} />
          {feedback}
        </div>
      )}

      {requests.map((req) => (
        <div
          key={req.bookingId}
          className="gl gl-static"
          style={{
            background: 'rgba(255, 255, 255, 0.94)',
            borderRadius: '26px',
            border: '1.5px solid rgba(22, 70, 214, 0.35)',
            boxShadow: '0 22px 44px -14px rgba(22, 70, 214, 0.45), inset 0 1px 0 #fff',
            padding: '18px',
            animation: 'up 0.35s var(--ez) forwards',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
            <span className={req.bookingMode === 'ADVANCE' ? 'pl wn' : 'pl inf'} style={{ gap: '5px', fontWeight: 700 }}>
              <HiOutlineBolt /> {req.bookingMode === 'ADVANCE' ? 'SCHEDULED ADVANCE REQUEST' : 'URGENT FAST REQUEST'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="pl er" style={{ gap: '4px', fontWeight: 700 }}>
                <HiOutlineClock /> {formatCountdown(req.expiresAt)}
              </span>
              <button
                type="button"
                onClick={handleToggleSound}
                title={prefs.soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
                className="xb"
              >
                {prefs.soundEnabled ? <HiOutlineSpeakerWave /> : <HiOutlineSpeakerXMark />}
              </button>
            </div>
          </div>

          <h4 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>
            {req.serviceName}
          </h4>
          <div style={{ fontSize: '12.5px', color: 'var(--sub)', marginBottom: '10px' }}>
            {req.categoryName || 'Booking'} · Est. Take-Home <strong style={{ color: '#2B8663' }}>₹{req.estimatedEarning}</strong>
            {req.scheduledStartAt ? ` · Slot: ${new Date(req.scheduledStartAt).toLocaleString('en-IN')}` : ''}
          </div>

          <div className="sk" style={{ fontSize: '12.5px', color: 'var(--ink)', padding: '10px 12px', borderRadius: '16px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px', fontWeight: 600 }}>
              <HiOutlineMapPin style={{ color: 'var(--bl)' }} /> {req.approxLocation || 'Service Area'}
              {typeof req.distanceKm === 'number' ? ` (${req.distanceKm.toFixed(1)} km away)` : ''}
            </div>
            <div style={{ color: 'var(--sub)' }}>{req.workDescription}</div>
            {req.petSummary && (
              <div
                style={{
                  marginTop: '6px',
                  padding: '6px 8px',
                  borderRadius: '10px',
                  background: '#fdf2f8',
                  border: '1px solid #fbcfe8',
                  color: '#831843',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                Pet: {req.petSummary.petName}
                {req.petSummary.petType ? ` (${req.petSummary.petType}${req.petSummary.petBreed ? ` · ${req.petSummary.petBreed}` : ''})` : ''}
                {req.petSummary.petWeightKg != null ? ` · ${req.petSummary.petWeightKg} kg` : ''}
                {req.petSummary.allergies ? ` · Allergy: ${req.petSummary.allergies}` : ''}
                {req.petSummary.documentCount > 0 ? ` · ${req.petSummary.documentCount} cert(s)` : ''}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="sb gl sm sz-s"
              style={{ flex: 1 }}
              disabled={busyId === req.bookingId}
              onClick={() => handleIgnore(req)}
            >
              <HiOutlineXMark /> {req.bookingMode === 'ADVANCE' ? 'Decline' : 'Ignore'}
            </button>
            <button
              type="button"
              className="pb sz-s"
              style={{ flex: 1.8 }}
              disabled={busyId === req.bookingId || !canAcceptIndependent}
              onClick={() => handleAccept(req)}
            >
              <HiOutlineBellAlert />{' '}
              {busyId === req.bookingId ? 'Claiming…' : canAcceptIndependent ? 'Accept Job' : 'Senior Required'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
