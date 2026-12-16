import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  HiOutlineMapPin,
  HiOutlineCalendarDays,
  HiOutlineClock,
  HiOutlineBriefcase,
  HiOutlineCheckCircle,
  HiOutlineKey,
  HiOutlineCamera,
  HiOutlineBanknotes,
  HiOutlinePhone,
  HiOutlineBolt,
  HiOutlineStar,
} from 'react-icons/hi2';
import WorkerAuthPrompt from './WorkerAuthPrompt';
import WorkerAccessGuard from './WorkerAccessGuard';
import { useWorkerAuth } from './useWorkerAuth';
import WorkerJobRouteMap from '../../components/WorkerJobRouteMap';
import { ConfirmDialog } from '../../components/ui';
import {
  collectCodPayment,
  fetchWorkerJobsBundle,
  rateCustomer,
  respondToJobRequest,
  sendWorkerHeartbeat,
  submitQuoteRevision,
  updateWorkerJobStatus,
  updateWorkerWorkflowState,
  uploadBookingProof,
  verifyWorkerOtp,
} from './workerApi';
import { playAlertSound, subscribeRealtimeEvent, triggerAlertVibration } from '../../utils/realtimeClient';
import { fetchWorkerB2BJobs, updateWorkerB2BJobStatus } from '../../utils/b2bApi';
import { getSmartBrowserLocation } from '../../utils/geolocationHelper';
import { formatDate, formatInr } from './workerHelpers';
import { getWorkerCategory } from '../../utils/workerCategoryHelper';
import { getQuotationPresetsForJob } from '../../utils/quotationPresets';
import '../Dashboard.css';
import './WorkerPages.css';

const SPECIALIZED_JOB_SHORTCUTS = {
  'Travel & Commute': { path: '/worker/travel-commute', label: 'Travel Operations Cockpit', icon: '🚖', color: '#0d9488' },
  'Food Kitchen': { path: '/worker/food-kitchen', label: 'Culinary Operations Cockpit', icon: '🍳', color: '#ea580c' },
  'Pet Services': { path: '/worker/pet-services', label: 'Pet Operations Cockpit', icon: '🐾', color: '#db2777' },
  'Health & Wellness': { path: '/worker/health-wellness', label: 'Health Clinical Cockpit', icon: '🩺', color: '#0284c7' },
  'Society Management': { path: '/worker/society-management', label: 'Society Operations Cockpit', icon: '🏢', color: '#16a34a' },
  'Property & Society': { path: '/worker/society-management', label: 'Society Operations Cockpit', icon: '🏢', color: '#16a34a' },
  'Packers & Movers': { path: '/worker/relocation', label: 'Relocation Cockpit', icon: '🚚', color: '#2563eb' },
  'Events Hub': { path: '/worker/events', label: 'Event Production Cockpit', icon: '🎭', color: '#6366f1' },
};

async function compressProofPhoto(file, maxDim = 900) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => reject(new Error('Could not process selected photo.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'requests', label: 'Requests' },
  { key: 'completed', label: 'Done' },
];

const ACTIVE_STATUSES = ['ACCEPTED', 'CONFIRMED', 'ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'];

function isBookingPaidAndDone(job) {
  if (!job) return false;
  return job.status === 'CLOSED' || ['PAID', 'CASH_COLLECTED'].includes(job.paymentStatus);
}

function isAwaitingCustomerPayment(job) {
  if (!job) return false;
  return job.status === 'COMPLETED' && !isBookingPaidAndDone(job);
}

const WorkerJobs = () => {
  const { t } = useTranslation();
  const {
    token,
    user,
    isAuthenticated,
    dutyStatus,
    dutyStatusUpdatedAt,
    workerStatus,
    workerAccess,
    updateDuty,
    signIn,
    authError,
    authLoading,
  } = useWorkerAuth();

  const workerCategory = getWorkerCategory(user);
  const specializedShortcut = SPECIALIZED_JOB_SHORTCUTS[workerCategory];

  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const qTab = searchParams.get('tab');
    if (qTab && TABS.some((tb) => tb.key === qTab)) return qTab;
    return 'active';
  });

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab && TABS.some((tb) => tb.key === qTab)) {
      setActiveTab(qTab);
    }
  }, [searchParams]);
  const [bundle, setBundle] = useState({ pendingRequests: [], jobs: [], presence: null });
  const [b2bAssignments, setB2bAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [toast, setToast] = useState('');

  // Per-booking controls
  const [otpInputs, setOtpInputs] = useState({});
  const [proofUrls, setProofUrls] = useState({});
  const [quoteForms, setQuoteForms] = useState({});
  const [expandedQuoteIds, setExpandedQuoteIds] = useState({});
  const [completionNotes, setCompletionNotes] = useState({});
  const [customerRatings, setCustomerRatings] = useState({});
  const [ratingPromptJob, setRatingPromptJob] = useState(null);
  const [ratingModalDraft, setRatingModalDraft] = useState({ rating: 5, note: '' });
  const [liveWorkerCoords, setLiveWorkerCoords] = useState(null);
  const [gpsRefreshing, setGpsRefreshing] = useState(false);
  const [confirmArrivalCancelJob, setConfirmArrivalCancelJob] = useState(null);
  const promptedRatingIdsRef = useRef(new Set());

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const loadJobs = async () => {
    if (!token) return null;
    try {
      const [res, b2bRes] = await Promise.all([
        fetchWorkerJobsBundle(token),
        fetchWorkerB2BJobs().catch(() => ({ assignments: [] })),
      ]);
      setB2bAssignments(b2bRes?.assignments || []);
      const nextBundle = {
        pendingRequests: res.pendingRequests || [],
        jobs: res.jobs || [],
        presence: res.presence || null,
      };
      setBundle(nextBundle);
      if (
        res.presence?.latitude != null &&
        res.presence?.longitude != null &&
        res.presence?.locationPermissionState !== 'denied'
      ) {
        setLiveWorkerCoords((prev) =>
          prev?.ts && res.presence?.locationUpdatedAt && prev.ts > new Date(res.presence.locationUpdatedAt).getTime()
            ? prev
            : {
                latitude: Number(res.presence.latitude),
                longitude: Number(res.presence.longitude),
                accuracyMeters: res.presence.locationAccuracyM ?? null,
                ts: res.presence.locationUpdatedAt ? new Date(res.presence.locationUpdatedAt).getTime() : Date.now(),
              }
        );
      }
      return nextBundle;
    } catch (err) {
      showToast(err.message || 'Could not load worker jobs');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const refreshWorkerGps = async ({ silent = false } = {}) => {
    if (!token) return null;
    if (!silent) setGpsRefreshing(true);
    try {
      const loc = await getSmartBrowserLocation();
      const next = {
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracyMeters: loc.accuracyMeters,
        ts: Date.now(),
      };
      setLiveWorkerCoords(next);
      window.dispatchEvent(
        new CustomEvent('servecircle:worker-gps-updated', {
          detail: {
            permission: 'granted',
            lat: loc.latitude,
            lng: loc.longitude,
            accuracyM: loc.accuracyMeters,
            updatedAt: new Date(next.ts).toISOString(),
          },
        })
      );
      await sendWorkerHeartbeat(token, {
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracyMeters: loc.accuracyMeters,
        locationPermissionState: 'granted',
      }).catch(() => {});
      if (!silent) showToast('Live GPS location synced on map.');
      return next;
    } catch (err) {
      if (!silent) showToast(err?.message || 'Unable to detect browser GPS location.');
      return null;
    } finally {
      if (!silent) setGpsRefreshing(false);
    }
  };

  useEffect(() => {
    loadJobs();
    const refresh = () => loadJobs();
    const onGpsUpdate = (e) => {
      if (e.detail?.lat != null && e.detail?.lng != null) {
        setLiveWorkerCoords({
          latitude: Number(e.detail.lat),
          longitude: Number(e.detail.lng),
          accuracyMeters: e.detail.accuracyM ?? null,
          ts: Date.now(),
        });
      }
    };
    window.addEventListener('servecircle:worker-job-updated', refresh);
    window.addEventListener('servecircle:worker-gps-updated', onGpsUpdate);
    const unsubs = [
      'booking:fast_request',
      'booking:advance_request',
      'booking:emergency_assigned',
      'booking:request_removed',
      'booking:status_updated',
      'booking:quote_decided',
    ].map((evt) => subscribeRealtimeEvent(evt, refresh));

    const unsubPay = subscribeRealtimeEvent('booking:payment_updated', async (payload) => {
      const nextBundle = await loadJobs();
      const isDone =
        payload?.status === 'CLOSED' ||
        ['PAID', 'CASH_COLLECTED'].includes(payload?.paymentStatus) ||
        Boolean(payload?.serviceDone);
      if (isDone) {
        playAlertSound('important');
        triggerAlertVibration('NORMAL');
        showToast(payload?.message || `Payment Done for ${payload?.bookingCode || 'booking'}! Service completed.`);
        if (payload?.bookingId && !promptedRatingIdsRef.current.has(payload.bookingId)) {
          const matched = (nextBundle?.jobs || []).find((j) => j.id === payload.bookingId);
          if (matched && !matched.review?.workerToCustomerRating) {
            promptedRatingIdsRef.current.add(payload.bookingId);
            setRatingModalDraft({ rating: 5, note: '' });
            setRatingPromptJob(matched);
          }
        }
      } else if (payload?.message) {
        playAlertSound('NORMAL');
        showToast(payload.message);
      }
    });

    return () => {
      window.removeEventListener('servecircle:worker-job-updated', refresh);
      window.removeEventListener('servecircle:worker-gps-updated', onGpsUpdate);
      unsubs.forEach((u) => u());
      unsubPay();
    };
  }, [token]);

  const runAction = async (id, fn, msg) => {
    setBusyId(id);
    try {
      const res = await fn();
      await loadJobs();
      window.dispatchEvent(new CustomEvent('servecircle:worker-job-updated'));
      if (msg) showToast(typeof msg === 'function' ? msg(res) : msg);
      return res;
    } catch (err) {
      showToast(err.message || 'Operation failed');
      return null;
    } finally {
      setBusyId('');
    }
  };

  const advanceTravelStage = async (jobId, stage, msg) => {
    setBusyId(jobId);
    try {
      let coords = liveWorkerCoords;
      const isFreshCached = coords?.ts && Date.now() - coords.ts < 60000;
      if (!isFreshCached) {
        try {
          const fresh = await Promise.race([
            getSmartBrowserLocation(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('GPS fast timeout')), 2000)),
          ]);
          coords = {
            latitude: fresh.latitude,
            longitude: fresh.longitude,
            accuracyMeters: fresh.accuracyMeters,
            ts: Date.now(),
          };
          setLiveWorkerCoords(coords);
        } catch {
          // Fallback to last known coords immediately so Ready to Go / Mark Arrived never lags
        }
      }
      const gpsPayload =
        coords && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)
          ? {
              latitude: coords.latitude,
              longitude: coords.longitude,
              ...(typeof coords.accuracyMeters === 'number' ? { accuracyMeters: coords.accuracyMeters } : {}),
            }
          : {};
      await updateWorkerJobStatus(token, jobId, stage, gpsPayload);
      await loadJobs();
      window.dispatchEvent(new CustomEvent('servecircle:worker-job-updated'));
      if (msg) showToast(msg);
    } catch (err) {
      showToast(err.message || 'Operation failed');
    } finally {
      setBusyId('');
    }
  };

  const activeJobs = useMemo(
    () =>
      (bundle.jobs || []).filter(
        (j) => ACTIVE_STATUSES.includes(j.status) || isAwaitingCustomerPayment(j)
      ),
    [bundle.jobs]
  );

  useEffect(() => {
    if (!token || activeJobs.length === 0) return;
    if (liveWorkerCoords?.latitude == null || liveWorkerCoords?.longitude == null) {
      refreshWorkerGps({ silent: true });
    }
  }, [token, activeJobs.length]);

  const completedJobs = useMemo(
    () => (bundle.jobs || []).filter((j) => isBookingPaidAndDone(j)),
    [bundle.jobs]
  );

  if (!isAuthenticated) {
    return (
      <div className="page-content">
        <WorkerAuthPrompt
          onSignIn={signIn}
          loading={authLoading}
          error={authError}
          title={t('worker.signInJobs', 'Sign in to view your jobs')}
          subtitle={t('worker.signInJobsSub', 'Use your worker account to view job requests.')}
        />
      </div>
    );
  }

  return (
    <div className="page-content" style={{ paddingBottom: '80px' }}>
      {toast && (
        <div className="sc-toast success">
          <HiOutlineCheckCircle style={{ fontSize: '1.25rem' }} />
          <span>{toast}</span>
        </div>
      )}

      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-title">{t('worker.jobRequests', 'Jobs & Dispatch')}</h1>
          <p className="page-subtitle">
            {(workerAccess?.approvedCategories || []).join(', ') || workerCategory}
            {bundle.presence?.isOccupied ? ' · On Active Job' : ''}
          </p>
        </div>
      </div>

      {bundle.presence?.cooldownUntil && new Date(bundle.presence.cooldownUntil) > new Date() && (
        <div
          className="glass"
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            marginBottom: '16px',
            background: '#fef2f2',
            border: '1px solid #fca5a5',
            color: '#991b1b',
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          ⏳ <strong>Cancellation Cooldown Active</strong> until{' '}
          {new Date(bundle.presence.cooldownUntil).toLocaleTimeString('en-IN')} (Strikes:{' '}
          {bundle.presence.arrivedCancelStrikes || 0}). Cancelling at ARRIVED without OTP reduces matching priority.
        </div>
      )}

      {specializedShortcut && (
        <div
          className="glass"
          style={{
            padding: '16px 20px',
            borderRadius: '18px',
            marginBottom: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            borderLeft: `4px solid ${specializedShortcut.color}`,
          }}
        >
          <div>
            <strong>{specializedShortcut.icon} {specializedShortcut.label}</strong>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink2)' }}>
              Open your dedicated {workerCategory} console.
            </p>
          </div>
          <Link to={specializedShortcut.path} className="pb sz-s" style={{ textDecoration: 'none' }}>
            Open Console
          </Link>
        </div>
      )}

      {b2bAssignments.length > 0 && (
        <div className="gl gl-static" style={{ padding: '18px 20px', borderRadius: '22px', marginBottom: '20px', borderLeft: '4px solid var(--blue)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
            <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>Assigned B2B Society &amp; Enterprise Jobs ({b2bAssignments.length})</strong>
            <span className="pl pill s-in">Admin Dispatched</span>
          </div>
          <div className="sc-auto-grid-wide">
            {b2bAssignments.map((a) => {
              const wo = a.workOrder || {};
              return (
                <div key={a.id} className="sk" style={{ borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ color: 'var(--blue)', fontSize: '0.8rem' }}>{wo.orderCode} · {a.roleLabel}</strong>
                    <span className={`pl pill ${a.status === 'COMPLETED' ? 's-ok' : 's-wn'}`}>{a.status}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--ink)' }}>{wo.serviceName}</div>
                  <div style={{ fontSize: '0.82rem', color: '#475569', display: 'grid', gap: '3px' }}>
                    <div><strong>Org:</strong> {wo.orgNameSnapshot} ({wo.locationLabel})</div>
                    <div><HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {wo.fullSiteAddress}</div>
                    <div>
                      <HiOutlinePhone style={{ verticalAlign: 'middle', color: '#16a34a' }} /> POC: <strong>{wo.contactName}</strong> —{' '}
                      <a href={`tel:${wo.contactPhone}`} style={{ color: '#1d4ed8', fontWeight: 700 }}>{wo.contactPhone}</a>
                    </div>
                    <div><HiOutlineClock style={{ verticalAlign: 'middle' }} /> {wo.executionDate} · {wo.timeSlot}</div>
                    {wo.accessInstructions && <div><strong>Notes:</strong> {wo.accessInstructions}</div>}
                    <div><strong>Your Payout Share:</strong> <span className="sc-tnum" style={{ color: '#047857', fontWeight: 800 }}>{formatInr(a.payoutInr || 0)}</span></div>
                  </div>
                  {a.status !== 'COMPLETED' && a.status !== 'DECLINED' && (
                    <div className="sc-actions-wrap" style={{ marginTop: '6px' }}>
                      {a.status === 'ASSIGNED' && (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'ACCEPTED' }), 'B2B job accepted!')}>
                            Accept Job
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'DECLINED' }), 'Job declined.')}>
                            Decline
                          </button>
                        </>
                      )}
                      {a.status === 'ACCEPTED' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'EN_ROUTE' }), 'Marked En Route.')}>
                          Start Travel (En Route)
                        </button>
                      )}
                      {a.status === 'EN_ROUTE' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'ARRIVED' }), 'Marked Arrived at site.')}>
                          Arrived at Site
                        </button>
                      )}
                      {a.status === 'ARRIVED' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'IN_PROGRESS' }), 'Work started.')}>
                          Start Work
                        </button>
                      )}
                      {a.status === 'IN_PROGRESS' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === a.id} onClick={() => runAction(a.id, () => updateWorkerB2BJobStatus(a.id, { status: 'COMPLETED', completionNote: 'Completed cleanly on site.' }), 'B2B work order completed & invoiced!')}>
                          Complete Work Order
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="seg sk" style={{ marginBottom: '18px' }}>
        {TABS.map((tab) => {
          const count =
            tab.key === 'active'
              ? activeJobs.length
              : tab.key === 'requests'
                ? bundle.pendingRequests.length
                : completedJobs.length;
          return (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? 'active' : ''}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {!workerAccess?.canAccessIndependentJobs && (
        <div
          className="glass"
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            marginBottom: '16px',
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            color: '#1e3a8a',
            fontSize: '0.86rem',
            fontWeight: 600,
          }}
        >
          Senior-level approval is required to accept independent service booking requests.
        </div>
      )}

      {loading && <div className="glass" style={{ padding: '32px', textAlign: 'center' }}>Loading jobs...</div>}

      {/* TAB 1: Incoming Pending Requests */}
      {!loading && activeTab === 'requests' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: '16px' }}>
          {bundle.pendingRequests.length === 0 ? (
            <div className="glass" style={{ padding: '36px 20px', borderRadius: '20px', textAlign: 'center', gridColumn: '1 / -1' }}>
              <HiOutlineBriefcase size={34} style={{ color: 'var(--blue)', marginBottom: '8px' }} />
              <h3 style={{ margin: '0 0 6px' }}>No pending job requests right now</h3>
              <p style={{ margin: 0, color: 'var(--ink2)', fontSize: '0.88rem' }}>
                Go Online with fresh GPS to receive incoming FAST requests for your approved Senior skills.
              </p>
            </div>
          ) : (
            bundle.pendingRequests.map((req) => (
              <div key={req.requestId} className="glass" style={{ padding: '20px', borderRadius: '20px', border: '1.5px solid #2563eb' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span className="pill s-info"><HiOutlineBolt /> {req.bookingMode}</span>
                  <strong style={{ color: '#047857' }}>Est. {formatInr(req.estimatedEarning || 0)}</strong>
                </div>
                <h3 style={{ margin: '0 0 4px' }}>{req.serviceName}</h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)', marginBottom: '10px' }}>
                  {req.bookingCode} · {req.requiredSkillName}
                </div>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink2)', display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '14px' }}>
                  <span><HiOutlineMapPin /> {req.approxLocation} {req.distanceKm != null ? `(${req.distanceKm.toFixed(1)} km)` : ''}</span>
                  {req.scheduledStartAt && <span><HiOutlineCalendarDays /> {new Date(req.scheduledStartAt).toLocaleString('en-IN')}</span>}
                  <span><HiOutlineClock /> Expires: {new Date(req.expiresAt).toLocaleTimeString('en-IN')}</span>
                  <span>Work: {req.workDescription}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ flex: 1 }}
                    disabled={busyId === req.bookingId}
                    onClick={() =>
                      runAction(
                        req.bookingId,
                        () =>
                          req.bookingMode === 'ADVANCE'
                            ? respondToJobRequest(token, req.bookingId, 'advance', { decision: 'REJECT' })
                            : respondToJobRequest(token, req.bookingId, 'ignore'),
                        'Request dismissed.'
                      )
                    }
                  >
                    {req.bookingMode === 'ADVANCE' ? 'Decline' : 'Ignore'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1.6 }}
                    disabled={busyId === req.bookingId || !workerAccess?.canAccessIndependentJobs}
                    onClick={() =>
                      runAction(
                        req.bookingId,
                        () =>
                          req.bookingMode === 'ADVANCE'
                            ? respondToJobRequest(token, req.bookingId, 'advance', { decision: 'ACCEPT' })
                            : respondToJobRequest(token, req.bookingId, 'accept'),
                        req.bookingMode === 'ADVANCE'
                          ? 'Booking accepted — waiting for customer advance confirmation.'
                          : 'Booking accepted and assigned to you.'
                      )
                    }
                  >
                    {workerAccess?.canAccessIndependentJobs ? 'Accept Job' : 'Senior Required'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: Active Execution Cockpit */}
      {!loading && activeTab === 'active' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {activeJobs.length === 0 ? (
            <div className="glass" style={{ padding: '40px 24px', borderRadius: '20px', textAlign: 'center' }}>
              <HiOutlineBriefcase size={36} style={{ color: 'var(--blue)', marginBottom: '10px' }} />
              <h3 style={{ margin: '0 0 6px' }}>No active jobs in progress</h3>
              <p style={{ margin: 0, color: 'var(--ink2)', fontSize: '0.9rem' }}>
                Accept an incoming request from popups, Incoming Requests tab, or Schedule (ADVANCE).
              </p>
            </div>
          ) : (
            activeJobs.map((job) => {
              const wf = job.service?.workflowConfig || {};
              const wfSteps = wf.steps || [];
              const completedSteps = Array.isArray(job.workflowState?.completedSteps) ? job.workflowState.completedSteps : [];
              const pendingQuote = (job.quotations || []).find((q) => q.status === 'PENDING');
              const quoteDraft = quoteForms[job.id] || { reason: '', label: '', category: 'PART', amount: '', items: [] };
              const presetParts = getQuotationPresetsForJob(job);
              const selectedItems = Array.isArray(quoteDraft.items) ? quoteDraft.items : [];
              const draftTotal =
                selectedItems.reduce((sum, it) => sum + (Number(it.amount) || 0), 0) +
                (quoteDraft.label && Number(quoteDraft.amount) > 0 ? Number(quoteDraft.amount) : 0);

              return (
                <div key={job.id} className="glass" style={{ padding: '22px', borderRadius: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <div>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: job.isEmergency ? '#b91c1c' : 'var(--blue)' }}>
                        {job.isEmergency ? '🚨 ADMIN EMERGENCY DISPATCH · ' : ''}
                        {job.bookingCode} · {job.bookingMode} · {job.category?.name}
                      </span>
                      <h3 style={{ margin: '4px 0 0' }}>{job.service?.name}</h3>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        className={`pill ${isAwaitingCustomerPayment(job) ? 's-warn' : 's-info'}`}
                        style={isAwaitingCustomerPayment(job) ? { background: '#fef3c7', color: '#92400e', fontWeight: 800 } : undefined}
                      >
                        {isAwaitingCustomerPayment(job) ? 'AWAITING PAYMENT' : job.status}
                      </span>
                      <strong>Total: {formatInr(job.totalAmount)}</strong>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', fontSize: '0.84rem', background: 'rgba(255,255,255,0.55)', padding: '12px', borderRadius: '14px' }}>
                    <div>
                      <strong>Customer Contact:</strong> {job.customer?.fullName}{' '}
                      {job.customer?.phone && (
                        <a
                          href={`tel:${job.customer.phone}`}
                          style={{ display: 'inline-block', marginTop: '2px', color: '#047857', fontWeight: 700, textDecoration: 'none' }}
                        >
                          <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> {job.customer.phone}
                        </a>
                      )}
                    </div>
                    <div>
                      <strong>Full Address:</strong> {job.address}
                      {job.addressComponents?.houseNumber && (
                        <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--ink-2)' }}>
                          House/Flat: {job.addressComponents.houseNumber}
                          {job.addressComponents?.landmark ? ` · Landmark: ${job.addressComponents.landmark}` : ''}
                        </span>
                      )}
                    </div>
                    <div>
                      <strong>Issue &amp; Service Details:</strong> {job.problemDescription}
                      {job.serviceTier && (
                        <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--ink-2)', marginTop: '2px' }}>
                          Tier: <strong>{String(job.serviceTier).toUpperCase()}</strong>
                        </span>
                      )}
                      {job.serviceRequirements && Object.keys(job.serviceRequirements).length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                          {Object.entries(job.serviceRequirements)
                            .filter(([, v]) => v !== '' && v !== null && v !== undefined)
                            .map(([k, v]) => (
                              <span key={k} className="pill s-info" style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                                {k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}: {String(v)}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {['ACCEPTED', 'CONFIRMED', 'ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(job.status) && (
                    <WorkerJobRouteMap
                      customerLat={job.latitude}
                      customerLng={job.longitude}
                      workerLat={liveWorkerCoords?.latitude ?? bundle.presence?.latitude}
                      workerLng={liveWorkerCoords?.longitude ?? bundle.presence?.longitude}
                      fallbackDistanceKm={job.estimatedDistanceKm}
                      addressLabel={job.address}
                      jobStatus={job.status}
                      enRouteAt={job.enRouteAt}
                      onRefreshGps={() => refreshWorkerGps({ silent: false })}
                      gpsBusy={gpsRefreshing}
                    />
                  )}

                  {/* Step 1: Travel / Arrival Actions */}
                  {['ACCEPTED', 'CONFIRMED', 'ASSIGNED'].includes(job.status) && (
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === job.id}
                        onClick={() => advanceTravelStage(job.id, 'EN_ROUTE', 'Journey started (En Route).')}
                      >
                        Ready to Go — Start Journey
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busyId === job.id}
                        onClick={() =>
                          advanceTravelStage(job.id, 'ARRIVED', 'Marked Arrived — OTP sent to customer.')
                        }
                      >
                        Mark Arrived
                      </button>
                    </div>
                  )}

                  {job.status === 'EN_ROUTE' && (
                    <div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === job.id}
                        onClick={() =>
                          advanceTravelStage(job.id, 'ARRIVED', 'Marked Arrived — ask customer for Service OTP.')
                        }
                      >
                        Mark Arrived (Send Start OTP)
                      </button>
                    </div>
                  )}

                  {/* Step 2: Verify Customer OTP & Start Work */}
                  {job.status === 'ARRIVED' && (
                    <div style={{ padding: '14px', borderRadius: '14px', background: '#eff6ff', border: '1px solid #93c5fd', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <HiOutlineKey style={{ fontSize: '1.2rem', color: '#1d4ed8' }} />
                      <input
                        className="input-field"
                        style={{ maxWidth: '180px' }}
                        placeholder="Enter 4-digit Start OTP"
                        value={otpInputs[job.id] || ''}
                        onChange={(e) => setOtpInputs((o) => ({ ...o, [job.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === job.id || !(otpInputs[job.id] || '').trim()}
                        onClick={() =>
                          runAction(
                            job.id,
                            () => verifyWorkerOtp(token, job.id, otpInputs[job.id], true),
                            'Start OTP verified & service started!'
                          )
                        }
                      >
                        Verify & Start Service
                      </button>
                      <button
                        type="button"
                        className="pb rd sz-s"
                        disabled={busyId === job.id}
                        onClick={() => setConfirmArrivalCancelJob(job)}
                      >
                        Cancel (Strike Warning)
                      </button>
                    </div>
                  )}

                  {/* Step 3: Start Service */}
                  {job.status === 'OTP_VERIFIED' && (
                    <div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === job.id}
                        onClick={() =>
                          runAction(job.id, () => updateWorkerJobStatus(token, job.id, 'IN_PROGRESS', {}), 'Service execution started!')
                        }
                      >
                        Start Doorstep Service
                      </button>
                    </div>
                  )}

                  {/* Step 4: Execution Checklist, Photos, Quotations & Complete */}
                  {job.status === 'IN_PROGRESS' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      {wfSteps.length > 0 && (
                        <div style={{ padding: '14px', borderRadius: '14px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                          <strong style={{ fontSize: '0.86rem' }}>{wf.title || 'Execution Checklist'}</strong>
                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '8px' }}>
                            {wfSteps.map((st) => {
                              const checked = completedSteps.includes(st.key);
                              return (
                                <label key={st.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const nextSteps = checked
                                        ? completedSteps.filter((x) => x !== st.key)
                                        : [...completedSteps, st.key];
                                      runAction(
                                        job.id,
                                        () => updateWorkerWorkflowState(token, job.id, { completedSteps: nextSteps }),
                                        `Updated checklist (${nextSteps.length}/${wfSteps.length}).`
                                      );
                                    }}
                                  />
                                  {st.label}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Proof Photos */}
                      <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <strong style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <HiOutlineCamera /> Service Photos
                            <span style={{ fontWeight: 500, color: 'var(--ink-3)', fontSize: '0.76rem' }}>
                              {wf.requiresBeforePhoto ? '(Before & After required)' : wf.requiresAfterPhoto ? '(After photo required)' : '(Optional)'}
                            </span>
                          </strong>
                          <span style={{ fontSize: '0.75rem', color: 'var(--ink-3)' }}>
                            {(job.proofs || []).map((p) => p.stage.replace('_SERVICE', '')).join(', ') || 'None uploaded'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px', alignItems: 'center' }}>
                          <label
                            className="btn btn-outline btn-sm"
                            style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', margin: 0 }}
                          >
                            <HiOutlineCamera /> Choose Photo
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                try {
                                  const compressed = await compressProofPhoto(file);
                                  setProofUrls((p) => ({ ...p, [job.id]: compressed }));
                                } catch (err) {
                                  showToast(err.message || 'Could not load selected photo');
                                }
                              }}
                            />
                          </label>
                          <input
                            className="input-field"
                            style={{ flex: 1, minWidth: '150px' }}
                            placeholder="Optional photo URL"
                            value={proofUrls[job.id]?.startsWith('data:') ? 'Photo selected from device' : (proofUrls[job.id] || '')}
                            onChange={(e) => setProofUrls((p) => ({ ...p, [job.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busyId === job.id}
                            onClick={() =>
                              runAction(
                                job.id,
                                () =>
                                  uploadBookingProof(token, job.id, {
                                    stage: 'BEFORE_SERVICE',
                                    imageUrl: proofUrls[job.id] || `https://cdn.servecircle.in/proofs/${job.bookingCode}-before.jpg`,
                                    caption: 'Before service condition',
                                  }),
                                'Before-service photo saved.'
                              )
                            }
                          >
                            + Before
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busyId === job.id}
                            onClick={() =>
                              runAction(
                                job.id,
                                () =>
                                  uploadBookingProof(token, job.id, {
                                    stage: 'AFTER_SERVICE',
                                    imageUrl: proofUrls[job.id] || `https://cdn.servecircle.in/proofs/${job.bookingCode}-after.jpg`,
                                    caption: 'After completion check',
                                  }),
                                'After-service photo saved.'
                              )
                            }
                          >
                            + After
                          </button>
                        </div>
                      </div>

                      {/* Extra Work Quotation Revision (Collapsible unless active/pending) */}
                      <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#fefce8', border: '1px solid #fde047' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.84rem' }}>Extra Parts / Work Quote</strong>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ padding: '4px 10px', fontSize: '0.76rem', background: '#fff' }}
                            onClick={() =>
                              setExpandedQuoteIds((prev) => ({
                                ...prev,
                                [job.id]: !(prev[job.id] ?? Boolean(pendingQuote || selectedItems.length > 0)),
                              }))
                            }
                          >
                            {(expandedQuoteIds[job.id] ?? Boolean(pendingQuote || selectedItems.length > 0)) ? 'Hide' : '+ Add Parts / Labour'}
                          </button>
                        </div>
                        {pendingQuote && (
                          <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: '#854d0e' }}>
                            Quote v{pendingQuote.version} (+₹{pendingQuote.extraAmount}) awaiting customer approval.
                          </p>
                        )}
                        {(expandedQuoteIds[job.id] ?? Boolean(pendingQuote || selectedItems.length > 0)) && (
                        <>
                        <div style={{ marginTop: '8px' }}>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#854d0e', marginBottom: '6px' }}>
                            Common parts &amp; add-ons (tap to toggle):
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {presetParts.map((preset) => {
                              const isAdded = selectedItems.some((it) => it.label === preset.label);
                              return (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => {
                                    const nextItems = isAdded
                                      ? selectedItems.filter((it) => it.label !== preset.label)
                                      : [...selectedItems, { label: preset.label, category: preset.category, amount: preset.amount }];
                                    const nextReason =
                                      quoteDraft.reason?.trim() ||
                                      preset.reason ||
                                      `Extra parts/work for ${job.service?.name || 'service'}`;
                                    setQuoteForms((q) => ({
                                      ...q,
                                      [job.id]: { ...quoteDraft, reason: nextReason, items: nextItems },
                                    }));
                                  }}
                                  className={`chip gl sm ${isAdded ? 'active' : ''}`}
                                  style={!isAdded ? { borderColor: 'rgba(217, 119, 6, 0.35)' } : undefined}
                                >
                                  {isAdded ? '✓ ' : '+ '}
                                  {preset.label} (₹{preset.amount})
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {selectedItems.length > 0 && (
                          <div className="sk" style={{ marginTop: '10px', padding: '12px', borderRadius: '14px' }}>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--ink)', marginBottom: '6px' }}>
                              Selected Parts / Work Items ({selectedItems.length})
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {selectedItems.map((it, idx) => (
                                <div key={`${it.label}-${idx}`} style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span style={{ flex: 1, minWidth: '150px', fontSize: '0.8rem', fontWeight: 600 }}>
                                    {it.label} <span style={{ color: '#64748b' }}>({it.category})</span>
                                  </span>
                                  <input
                                    type="number"
                                    min={1}
                                    className="input-field"
                                    style={{ maxWidth: '95px', padding: '4px 8px', fontSize: '0.8rem' }}
                                    value={it.amount}
                                    onChange={(e) => {
                                      const next = selectedItems.map((row, rIdx) =>
                                        rIdx === idx ? { ...row, amount: Math.max(0, Number(e.target.value) || 0) } : row
                                      );
                                      setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, items: next } }));
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => {
                                      const next = selectedItems.filter((_, rIdx) => rIdx !== idx);
                                      setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, items: next } }));
                                    }}
                                  >
                                    Remove
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                          <input
                            className="input-field"
                            style={{ flex: 1.5, minWidth: '150px' }}
                            placeholder="Reason (auto-filled or custom)"
                            value={quoteDraft.reason}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, reason: e.target.value } }))
                            }
                          />
                          <input
                            className="input-field"
                            style={{ flex: 1, minWidth: '130px' }}
                            placeholder="Custom item (optional)"
                            value={quoteDraft.label}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, label: e.target.value } }))
                            }
                          />
                          <select
                            className="input-field"
                            style={{ maxWidth: '105px' }}
                            value={quoteDraft.category || 'PART'}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, category: e.target.value } }))
                            }
                          >
                            <option value="PART">Part</option>
                            <option value="LABOUR">Labour</option>
                            <option value="OTHER">Other</option>
                          </select>
                          <input
                            type="number"
                            className="input-field"
                            style={{ maxWidth: '100px' }}
                            placeholder="₹ Amount"
                            value={quoteDraft.amount}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, amount: e.target.value } }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyId === job.id || !quoteDraft.reason?.trim() || draftTotal <= 0}
                            onClick={() => {
                              const payloadItems = [
                                ...selectedItems.filter((it) => Number(it.amount) > 0),
                                ...(quoteDraft.label?.trim() && Number(quoteDraft.amount) > 0
                                  ? [{ label: quoteDraft.label.trim(), category: quoteDraft.category || 'PART', amount: Math.round(Number(quoteDraft.amount)) }]
                                  : []),
                              ];
                              runAction(
                                job.id,
                                async () => {
                                  await submitQuoteRevision(token, job.id, {
                                    reason: quoteDraft.reason.trim(),
                                    items: payloadItems,
                                  });
                                  setQuoteForms((q) => ({
                                    ...q,
                                    [job.id]: { reason: '', label: '', category: 'PART', amount: '', items: [] },
                                  }));
                                },
                                `Quotation (+₹${draftTotal}) sent to customer!`
                              );
                            }}
                          >
                            Send Quote {draftTotal > 0 ? `(₹${draftTotal})` : ''}
                          </button>
                        </div>
                        </>
                        )}
                      </div>

                      {/* Complete Work -> Wait for Customer Payment */}
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <input
                          className="input-field"
                          style={{ flex: 1, minWidth: '200px' }}
                          placeholder="Completion notes & test reading..."
                          value={completionNotes[job.id] || ''}
                          onChange={(e) => setCompletionNotes((n) => ({ ...n, [job.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyId === job.id}
                          onClick={async () => {
                            const res = await runAction(
                              job.id,
                              () =>
                                updateWorkerJobStatus(token, job.id, 'COMPLETED', {
                                  completionNotes: completionNotes[job.id] || 'Completed as per checklist',
                                }),
                              (r) =>
                                r?.booking?.status === 'CLOSED'
                                  ? 'Payment Done! Service is now completed.'
                                  : 'Work finished! Waiting for customer payment.'
                            );
                            if (res?.booking?.status === 'CLOSED' && !promptedRatingIdsRef.current.has(job.id)) {
                              promptedRatingIdsRef.current.add(job.id);
                              setRatingModalDraft({ rating: 5, note: '' });
                              setRatingPromptJob({ ...job, ...res.booking });
                            }
                          }}
                        >
                          Finish Work &amp; Request Payment
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Step 5: Waiting for Customer Payment (Online or Cash Confirmation) */}
                  {isAwaitingCustomerPayment(job) && (() => {
                    const dueAmount = Math.max(0, (job.totalAmount || 0) - (job.depositPaid || 0));
                    return job.paymentStatus === 'CASH_PENDING' ? (
                      <div style={{ padding: '16px', borderRadius: '16px', background: '#ecfdf5', border: '1.5px solid #86efac', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                        <div>
                          <strong style={{ color: '#047857', fontSize: '0.96rem' }}>
                            <HiOutlineBanknotes style={{ verticalAlign: 'middle' }} /> Collect Cash ₹{dueAmount} &amp; Confirm
                          </strong>
                          <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#065f46' }}>
                            Customer chose Cash payment. Collect ₹{dueAmount} on site and click below to notify customer and mark service Done.
                          </p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === job.id}
                          onClick={async () => {
                            const res = await runAction(
                              job.id,
                              () => collectCodPayment(token, job.id),
                              'Payment Done! Service is now completed.'
                            );
                            if (res?.booking && !promptedRatingIdsRef.current.has(job.id)) {
                              promptedRatingIdsRef.current.add(job.id);
                              setRatingModalDraft({ rating: 5, note: '' });
                              setRatingPromptJob({ ...job, ...res.booking });
                            }
                          }}
                        >
                          Confirm Cash Collected
                        </button>
                      </div>
                    ) : (
                      <div style={{ padding: '14px', borderRadius: '14px', background: '#fffbeb', border: '1.5px solid #fcd34d', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div>
                          <strong style={{ color: '#92400e', fontSize: '0.94rem' }}>
                            <HiOutlineClock style={{ verticalAlign: 'middle', marginRight: '5px' }} />
                            Waiting for customer payment (₹{dueAmount})
                          </strong>
                          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#78350f', lineHeight: 1.45 }}>
                            {job.paymentStatus === 'FAILED'
                              ? 'Payment failed — waiting for customer retry.'
                              : 'Job closes automatically once payment completes.'}
                          </p>
                        </div>
                        <span className="pill" style={{ background: '#fef3c7', color: '#92400e', fontWeight: 800 }}>
                          Awaiting Payment
                        </span>
                      </div>
                    );
                  })()}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: Completed History */}
      {!loading && activeTab === 'completed' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: '16px' }}>
          {completedJobs.length === 0 ? (
            <div className="glass" style={{ padding: '32px', borderRadius: '20px', textAlign: 'center', gridColumn: '1 / -1' }}>
              No completed jobs yet.
            </div>
          ) : (
            completedJobs.map((j) => (
              <div key={j.id} className="glass" style={{ padding: '18px', borderRadius: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span className="pill s-ok">Service Done</span>
                  <strong>{formatInr(j.totalAmount)}</strong>
                </div>
                <h4 style={{ margin: '0 0 4px' }}>{j.service?.name}</h4>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)', marginBottom: '10px' }}>
                  {j.bookingCode} · Payment: {j.paymentStatus} · {formatDate(j.closedAt || j.completedAt || j.createdAt)}
                </div>
                {j.review?.workerToCustomerRating ? (
                  <div style={{ fontSize: '0.8rem', color: '#15803d', fontWeight: 700 }}>
                    Customer Rated: {j.review.workerToCustomerRating}/5 ★
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      className="input-field"
                      style={{ maxWidth: '110px' }}
                      value={customerRatings[j.id]?.rating || 5}
                      onChange={(e) =>
                        setCustomerRatings((r) => ({ ...r, [j.id]: { ...r[j.id], rating: Number(e.target.value) } }))
                      }
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>{n} ★</option>
                      ))}
                    </select>
                    <input
                      className="input-field"
                      style={{ flex: 1, minWidth: '130px' }}
                      placeholder="Optional customer feedback..."
                      value={customerRatings[j.id]?.note || ''}
                      onChange={(e) =>
                        setCustomerRatings((r) => ({ ...r, [j.id]: { ...r[j.id], note: e.target.value } }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyId === j.id}
                      onClick={() =>
                        runAction(
                          j.id,
                          () =>
                            rateCustomer(
                              token,
                              j.id,
                              customerRatings[j.id]?.rating || 5,
                              customerRatings[j.id]?.note || ''
                            ),
                          'Customer experience rated!'
                        )
                      }
                    >
                      Rate Customer (Optional)
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Optional Post-Payment Customer Rating Modal */}
      {ratingPromptJob && (
        <div className="ov ov-sheet" onClick={(e) => e.target === e.currentTarget && setRatingPromptJob(null)}>
          <div className="gl gl-modal" style={{ borderRadius: '28px', maxWidth: '460px', width: '100%', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#15803d', fontWeight: 800, fontSize: '0.88rem', marginBottom: '6px' }}>
              <HiOutlineCheckCircle size={20} /> Payment Done · Service Completed!
            </div>
            <h3 style={{ margin: '0 0 6px', fontSize: '1.2rem', fontWeight: 800, color: 'var(--navy, #0B1E4F)' }}>
              Rate Customer Experience (Optional)
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.86rem', color: 'var(--ink-2, #4E5F85)' }}>
              {ratingPromptJob.service?.name || 'Service'} ({ratingPromptJob.bookingCode}) · Total {formatInr(ratingPromptJob.totalAmount || 0)}
            </p>

            <div style={{ marginBottom: '14px' }}>
              <label className="lb">Star Rating</label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRatingModalDraft((d) => ({ ...d, rating: star }))}
                    className={`chip gl sm ${ratingModalDraft.rating >= star ? 'active' : ''}`}
                    style={ratingModalDraft.rating >= star ? { background: 'linear-gradient(155deg, #F5A536, #D97E12)', color: '#FFFFFF' } : undefined}
                  >
                    <HiOutlineStar /> {star}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label className="lb">Feedback Note (Optional)</label>
              <textarea
                rows={2}
                className="input-field"
                placeholder="Share optional customer feedback..."
                value={ratingModalDraft.note}
                onChange={(e) => setRatingModalDraft((d) => ({ ...d, note: e.target.value }))}
              />
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="sb gl sm sz-s"
                onClick={() => {
                  setRatingPromptJob(null);
                  setActiveTab('completed');
                }}
              >
                Skip Rating (Optional)
              </button>
              <button
                type="button"
                className="pb sz-s"
                disabled={busyId === ratingPromptJob.id}
                onClick={async () => {
                  const targetId = ratingPromptJob.id;
                  await runAction(
                    targetId,
                    () =>
                      rateCustomer(
                        token,
                        targetId,
                        ratingModalDraft.rating || 5,
                        ratingModalDraft.note || ''
                      ),
                    'Customer experience rated!'
                  );
                  setRatingPromptJob(null);
                  setActiveTab('completed');
                }}
              >
                Submit Rating
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmArrivalCancelJob)}
        title="Cancel After Arrival?"
        message="Cancelling at ARRIVED without Service OTP records a strike, lowers your matching priority, and can trigger a temporary cooldown."
        confirmLabel="Cancel Booking (Record Strike)"
        cancelLabel="Keep Working"
        busy={Boolean(confirmArrivalCancelJob && busyId === confirmArrivalCancelJob.id)}
        onCancel={() => setConfirmArrivalCancelJob(null)}
        onConfirm={async () => {
          const targetJob = confirmArrivalCancelJob;
          if (!targetJob) return;
          setConfirmArrivalCancelJob(null);
          await runAction(
            targetJob.id,
            async () => {
              const res = await fetch(`/api/bookings/${encodeURIComponent(targetJob.id)}/cancel`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ reason: 'Worker cancelled after arrival without OTP' }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Could not cancel booking');
              return data;
            },
            'Booking cancelled. Post-arrival strike recorded.'
          );
        }}
      />
    </div>
  );
};

export default function GuardedWorkerJobs() {
  return (
    <WorkerAccessGuard capability="canAccessJobRequests" title="Job Requests Locked">
      <WorkerJobs />
    </WorkerAccessGuard>
  );
}
