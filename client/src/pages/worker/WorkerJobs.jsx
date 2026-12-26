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
import StageCountdownPill from '../../components/StageCountdownPill';
import ServiceProofPhotoCapture from '../../components/ServiceProofPhotoCapture';
import PetDetailsAndDocsCard from '../../components/PetDetailsAndDocsCard';
import { FareBreakdownCard, QuotationSummaryList } from '../../components/QuotationSummaryList';
import { verifyPetDocumentOnBooking } from '../../utils/petApi';
import { ConfirmDialog } from '../../components/ui';
import {
  collectCodPayment,
  fetchWorkerJobsBundle,
  respondToJobRequest,
  sendWorkerHeartbeat,
  submitQuoteRevision,
  updateWorkerJobStatus,
  updateWorkerWorkflowState,
  verifyWorkerOtp,
} from './workerApi';
import { playAlertSound, subscribeRealtimeEvent, triggerAlertVibration } from '../../utils/realtimeClient';
import { fetchWorkerB2BJobs, updateWorkerB2BJobStatus } from '../../utils/b2bApi';
import { getQuickBrowserLocation, requestBrowserGpsPermission } from '../../utils/geolocationHelper';
import { requestApi } from '../../utils/authSession';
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

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'requests', label: 'Requests' },
  { key: 'completed', label: 'Done' },
];

const ACTIVE_STATUSES = ['ACCEPTED', 'CONFIRMED', 'ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'];
const GPS_STALE_AFTER_MS = 90_000;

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
  const [quoteForms, setQuoteForms] = useState({});
  const [expandedQuoteIds, setExpandedQuoteIds] = useState({});
  const [petVerifyBusyId, setPetVerifyBusyId] = useState(null);

  const handleVerifyPetDoc = async (bookingId, docId, status, note) => {
    setPetVerifyBusyId(docId);
    try {
      await verifyPetDocumentOnBooking(bookingId, docId, { status, note }, token);
      showToast(status === 'VERIFIED_BY_WORKER' ? 'Pet certificate marked verified.' : 'Flagged certificate sent to pet parent.');
      await loadJobs();
    } catch (err) {
      showToast(err.message || 'Could not update certificate status');
    } finally {
      setPetVerifyBusyId(null);
    }
  };
  const [completionNotes, setCompletionNotes] = useState({});
  const [liveWorkerCoords, setLiveWorkerCoords] = useState(null);
  const [gpsRefreshing, setGpsRefreshing] = useState(false);
  const [confirmArrivalCancelJob, setConfirmArrivalCancelJob] = useState(null);
  const loadInFlightRef = useRef(false);
  const loadQueuedRef = useRef(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const patchJobInState = (updatedBooking) => {
    if (!updatedBooking?.id) return;
    setBundle((prev) => ({
      ...prev,
      jobs: (prev.jobs || []).map((j) =>
        j.id === updatedBooking.id ? { ...j, ...updatedBooking } : j
      ),
    }));
  };

  const loadJobs = async (options = {}) => {
    if (!token) return null;
    if (loadInFlightRef.current) {
      loadQueuedRef.current = true;
      return null;
    }
    loadInFlightRef.current = true;
    try {
      const [res, b2bRes] = await Promise.all([
        fetchWorkerJobsBundle(token, options),
        fetchWorkerB2BJobs().catch(() => ({ assignments: [] })),
      ]);
      setB2bAssignments(b2bRes?.assignments || []);
      const nextBundle = {
        pendingRequests: res.pendingRequests || [],
        jobs: res.jobs || [],
        presence: res.presence || null,
      };
      setBundle(nextBundle);
      const locationUnavailable = ['denied', 'unavailable'].includes(
        res.presence?.locationPermissionState
      );
      if (locationUnavailable) {
        setLiveWorkerCoords((prev) => ({
          latitude: prev?.latitude ?? null,
          longitude: prev?.longitude ?? null,
          accuracyMeters: prev?.accuracyMeters ?? null,
          ts: 0,
        }));
      }
      if (
        !locationUnavailable &&
        res.presence?.latitude != null &&
        res.presence?.longitude != null
      ) {
        const serverLocationTime = res.presence.locationUpdatedAt
          ? new Date(res.presence.locationUpdatedAt).getTime()
          : 0;
        setLiveWorkerCoords((prev) => {
          if (prev?.ts && (!serverLocationTime || prev.ts > serverLocationTime)) return prev;
          return {
            latitude: Number(res.presence.latitude),
            longitude: Number(res.presence.longitude),
            accuracyMeters: res.presence.locationAccuracyM ?? null,
            ts: serverLocationTime,
          };
        });
      }
      return nextBundle;
    } catch (err) {
      showToast(err.message || 'Could not load worker jobs');
      return null;
    } finally {
      loadInFlightRef.current = false;
      setLoading(false);
      if (loadQueuedRef.current) {
        loadQueuedRef.current = false;
        void loadJobs({ force: true });
      }
    }
  };

  const refreshWorkerGps = async ({ silent = false } = {}) => {
    if (!token) return null;
    if (!silent) setGpsRefreshing(true);
    try {
      const loc = silent ? await getQuickBrowserLocation() : await requestBrowserGpsPermission();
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
    const refresh = () => loadJobs({ force: true });
    const onGpsUpdate = (e) => {
      if (e.detail?.lat != null && e.detail?.lng != null) {
        setLiveWorkerCoords({
          latitude: Number(e.detail.lat),
          longitude: Number(e.detail.lng),
          accuracyMeters: e.detail.accuracyM ?? null,
          ts: Date.now(),
        });
      } else if (['denied', 'unavailable'].includes(e.detail?.permission)) {
        setLiveWorkerCoords((prev) => ({
          latitude: prev?.latitude ?? null,
          longitude: prev?.longitude ?? null,
          accuracyMeters: prev?.accuracyMeters ?? null,
          ts: 0,
        }));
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
      await loadJobs({ force: true });
      const isDone =
        payload?.status === 'CLOSED' ||
        ['PAID', 'CASH_COLLECTED'].includes(payload?.paymentStatus) ||
        Boolean(payload?.serviceDone);
      if (isDone) {
        playAlertSound('important');
        triggerAlertVibration('NORMAL');
        showToast(payload?.message || `Payment Done for ${payload?.bookingCode || 'booking'}! Service completed.`);
        setActiveTab('completed');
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
      if (res?.booking) {
        patchJobInState(res.booking);
      }
      if (msg) showToast(typeof msg === 'function' ? msg(res) : msg);
      // Skip redundant full refetch if updated booking was already returned (still reload if nested relations changed)
      if (!res?.booking || res?.requiresReload) {
        void loadJobs({ force: true });
      }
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
      // Never block stage transition waiting 2s for browser GPS; send latest cached fix immediately
      const now = Date.now();
      const coords =
        liveWorkerCoords &&
        Number.isFinite(liveWorkerCoords.latitude) &&
        Number.isFinite(liveWorkerCoords.longitude) &&
        Number.isFinite(liveWorkerCoords.ts) &&
        now - liveWorkerCoords.ts >= 0 &&
        now - liveWorkerCoords.ts <= GPS_STALE_AFTER_MS
          ? liveWorkerCoords
          : null;
      if (!coords) {
        void refreshWorkerGps({ silent: true });
      }
      const gpsPayload = coords
        ? {
            latitude: coords.latitude,
            longitude: coords.longitude,
            ...(typeof coords.accuracyMeters === 'number' ? { accuracyMeters: coords.accuracyMeters } : {}),
          }
        : {};
      const res = await updateWorkerJobStatus(token, jobId, stage, gpsPayload);
      if (res?.booking) {
        patchJobInState(res.booking);
      }
      if (msg) showToast(msg);
      if (!res?.booking) {
        void loadJobs({ force: true });
      }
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
                  {req.petSummary && (
                    <div
                      style={{
                        marginTop: '4px',
                        padding: '6px 9px',
                        borderRadius: '10px',
                        background: '#fdf2f8',
                        border: '1px solid #fbcfe8',
                        color: '#831843',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                      }}
                    >
                      Pet: {req.petSummary.petName}
                      {req.petSummary.petType ? ` · ${req.petSummary.petType}` : ''}
                      {req.petSummary.petBreed ? ` (${req.petSummary.petBreed})` : ''}
                      {req.petSummary.petWeightKg != null ? ` · ${req.petSummary.petWeightKg} kg` : ''}
                      {req.petSummary.allergies ? ` · Allergy: ${req.petSummary.allergies}` : ''}
                      {req.petSummary.documentCount > 0 ? ` · ${req.petSummary.documentCount} cert(s) attached` : ''}
                    </div>
                  )}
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <StageCountdownPill deadline={job.stageDeadline} />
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
                      {job.serviceRequirements && Object.keys(job.serviceRequirements).filter((k) => !['petDocuments', 'documentIds', 'petFlowDetails', 'petPhotoUrl', 'petProfileId', 'aiDiagnosis'].includes(k)).length > 0 && !(job.category?.slug === 'pet-services' || job.serviceRequirements?.petName) && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                          {Object.entries(job.serviceRequirements)
                            .filter(([, v]) => v !== '' && v !== null && v !== undefined && typeof v !== 'object')
                            .map(([k, v]) => (
                              <span key={k} className="pill s-info" style={{ fontSize: '0.7rem', padding: '2px 8px' }}>
                                {k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}: {String(v)}
                              </span>
                            ))}
                        </div>
                      )}
                      {job.serviceRequirements?.aiDiagnosis && (
                        <div style={{ marginTop: '8px', padding: '10px 12px', borderRadius: '12px', background: 'rgba(22, 70, 214, 0.06)', border: '1px solid rgba(22, 70, 214, 0.2)', fontSize: '0.78rem' }}>
                          <strong style={{ color: '#1646D6', display: 'block', marginBottom: '4px' }}>
                            AI Pre-Inspection Passport
                          </strong>
                          {job.serviceRequirements.aiDiagnosis.summary && (
                            <div style={{ color: '#1e293b', marginBottom: '4px' }}>
                              {job.serviceRequirements.aiDiagnosis.summary}
                            </div>
                          )}
                          {Array.isArray(job.serviceRequirements.aiDiagnosis.observations) &&
                            job.serviceRequirements.aiDiagnosis.observations.length > 0 && (
                              <div style={{ color: '#1e3a8a' }}>
                                <strong>Observed:</strong> {job.serviceRequirements.aiDiagnosis.observations.join(' · ')}
                              </div>
                            )}
                          {Array.isArray(job.serviceRequirements.aiDiagnosis.possibleCauses) &&
                            job.serviceRequirements.aiDiagnosis.possibleCauses.length > 0 && (
                              <div style={{ color: '#475569' }}>
                                <strong>Possible Causes:</strong> {job.serviceRequirements.aiDiagnosis.possibleCauses.join(' · ')}
                              </div>
                            )}
                          {job.serviceRequirements.aiDiagnosis.safetyWarning && (
                            <div style={{ color: '#b91c1c', fontWeight: 700, marginTop: '2px' }}>
                              ⚠ Safety Alert: {job.serviceRequirements.aiDiagnosis.safetyWarning}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Full Pet Details, Safety Alerts, Package Summary & Certificates (for Pet Services jobs) */}
                  {(job.category?.slug === 'pet-services' || job.serviceRequirements?.petName) && (
                    <PetDetailsAndDocsCard
                      booking={job}
                      viewer="worker"
                      verifyBusyId={petVerifyBusyId}
                      onVerifyDocument={(docId, status, note) =>
                        handleVerifyPetDoc(job.id, docId, status, note)
                      }
                    />
                  )}

                  {['ACCEPTED', 'CONFIRMED', 'ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(job.status) && (
                    <WorkerJobRouteMap
                      customerLat={job.latitude}
                      customerLng={job.longitude}
                      workerLat={liveWorkerCoords ? liveWorkerCoords.latitude : bundle.presence?.latitude}
                      workerLng={liveWorkerCoords ? liveWorkerCoords.longitude : bundle.presence?.longitude}
                      workerLocationUpdatedAt={
                        liveWorkerCoords
                          ? liveWorkerCoords.ts > 0
                            ? new Date(liveWorkerCoords.ts).toISOString()
                            : null
                          : bundle.presence?.locationUpdatedAt
                      }
                      workerAccuracyM={liveWorkerCoords?.accuracyMeters ?? bundle.presence?.locationAccuracyM}
                      addressLabel={job.address}
                      jobStatus={job.status}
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

                  {/* Step 3: Start Service + Before Service Photo */}
                  {job.status === 'OTP_VERIFIED' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <ServiceProofPhotoCapture
                        token={token}
                        job={job}
                        busy={busyId === job.id}
                        allowBefore={true}
                        allowAfter={false}
                        onNotify={showToast}
                        onUploaded={loadJobs}
                      />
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

                      {/* Before & After Service Proof Photos (Camera & Gallery) */}
                      <ServiceProofPhotoCapture
                        token={token}
                        job={job}
                        busy={busyId === job.id}
                        allowBefore={true}
                        allowAfter={true}
                        onNotify={showToast}
                        onUploaded={loadJobs}
                      />

                      {/* Extra Work Quotation Revision (Collapsible unless active/pending) */}
                      <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#fefce8', border: '1px solid #fde047', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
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
                        {(job.quotations || []).length > 0 && (
                          <div style={{ marginTop: '8px' }}>
                            <QuotationSummaryList quotations={job.quotations} viewer="worker" compact />
                          </div>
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
                                  style={{
                                    whiteSpace: 'normal',
                                    textAlign: 'left',
                                    maxWidth: '100%',
                                    height: 'auto',
                                    lineHeight: 1.3,
                                    wordBreak: 'break-word',
                                    ...(!isAdded ? { borderColor: 'rgba(217, 119, 6, 0.35)' } : {}),
                                  }}
                                >
                                  {isAdded ? '✓ ' : '+ '}
                                  {preset.label} (₹{preset.amount})
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {selectedItems.length > 0 && (
                          <div className="sk" style={{ marginTop: '10px', padding: '12px', borderRadius: '14px', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--ink)', marginBottom: '6px' }}>
                              Selected Parts / Work Items ({selectedItems.length})
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {selectedItems.map((it, idx) => (
                                <div key={`${it.label}-${idx}`} style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
                                  <span style={{ flex: '1 1 140px', minWidth: 0, overflowWrap: 'anywhere', fontSize: '0.8rem', fontWeight: 600 }}>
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

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px', minWidth: 0 }}>
                          <input
                            className="input-field"
                            style={{ flex: '1.5 1 160px', minWidth: 0, width: '100%', boxSizing: 'border-box' }}
                            placeholder="Reason (auto-filled or custom)"
                            value={quoteDraft.reason}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, reason: e.target.value } }))
                            }
                          />
                          <input
                            className="input-field"
                            style={{ flex: '1 1 130px', minWidth: 0, width: '100%', boxSizing: 'border-box' }}
                            placeholder="Custom item (optional)"
                            value={quoteDraft.label}
                            onChange={(e) =>
                              setQuoteForms((q) => ({ ...q, [job.id]: { ...quoteDraft, label: e.target.value } }))
                            }
                          />
                          <select
                            className="input-field"
                            style={{ flex: '0 1 105px', minWidth: '90px', boxSizing: 'border-box' }}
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
                            style={{ flex: '0 1 100px', minWidth: '88px', boxSizing: 'border-box' }}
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
                            if (res?.booking?.status === 'CLOSED') {
                              setActiveTab('completed');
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
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <FareBreakdownCard booking={job} compact title="Updated Fare & Customer Due" />
                        {(job.quotations || []).length > 0 && (
                          <QuotationSummaryList quotations={job.quotations} viewer="worker" compact />
                        )}
                        {job.paymentStatus === 'CASH_PENDING' ? (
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
                            if (res?.booking) {
                              setActiveTab('completed');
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
                    )}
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
            completedJobs.map((j) => {
              const beforePhotos = (j.proofs || []).filter((p) => p.stage === 'BEFORE_SERVICE');
              const afterPhotos = (j.proofs || []).filter((p) => p.stage === 'AFTER_SERVICE');
              const hasPhotos = beforePhotos.length > 0 || afterPhotos.length > 0;
              const wfNotes = typeof j.workflowState?.completionNotes === 'string' ? j.workflowState.completionNotes : '';

              return (
                <div key={j.id} className="glass" style={{ padding: '18px', borderRadius: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span className="pill s-ok">Service Done</span>
                    <strong>{formatInr(j.totalAmount)}</strong>
                  </div>

                  <div>
                    <h4 style={{ margin: '0 0 4px' }}>{j.service?.name}</h4>
                    <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)', lineHeight: 1.5 }}>
                      <div>
                        <strong>{j.bookingCode}</strong> · {j.category?.name || 'Service'} · {formatDate(j.closedAt || j.completedAt || j.createdAt)}
                      </div>
                      <div>
                        Customer: <strong>{j.customer?.fullName || 'Customer'}</strong> · Payment: {String(j.paymentStatus || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
                      </div>
                      {j.earningLedger?.workerNetAmount != null && (
                        <div style={{ color: '#15803d', fontWeight: 700 }}>
                          Your Net Earning: {formatInr(j.earningLedger.workerNetAmount)}
                        </div>
                      )}
                      {j.problemDescription && (
                        <div style={{ marginTop: '4px', color: 'var(--ink-2)' }}>
                          Issue: {j.problemDescription}
                        </div>
                      )}
                      {wfNotes && (
                        <div style={{ marginTop: '2px', color: 'var(--ink-2)' }}>
                          Note: {wfNotes}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Final Price & Extra-Work Quotation Status */}
                  <FareBreakdownCard booking={j} compact />
                  {(j.quotations || []).length > 0 && (
                    <QuotationSummaryList quotations={j.quotations} viewer="worker" compact />
                  )}

                  {/* Customer Rating Given to Worker */}
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: j.review?.rating ? '#fefce8' : 'rgba(148,163,184,0.1)',
                      border: j.review?.rating ? '1px solid #fde68a' : '1px solid rgba(148,163,184,0.25)',
                    }}
                  >
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: j.review?.rating ? '#92400e' : 'var(--ink-3)', marginBottom: '4px' }}>
                      Customer Rating for You
                    </div>
                    {j.review?.rating ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ color: '#d97706', fontWeight: 800, fontSize: '0.95rem' }}>
                            {'★'.repeat(Math.max(1, Math.min(5, j.review.rating)))}
                            <span style={{ color: '#cbd5e1' }}>{'★'.repeat(Math.max(0, 5 - j.review.rating))}</span>{' '}
                            {j.review.rating}/5
                          </span>
                          {j.review.tipAmount > 0 && (
                            <span className="pill s-ok" style={{ fontSize: '0.72rem', padding: '2px 8px' }}>
                              Tip: {formatInr(j.review.tipAmount)}
                            </span>
                          )}
                        </div>
                        {j.review.comment && (
                          <div style={{ fontSize: '0.82rem', color: 'var(--navy, #0B1E4F)', marginTop: '4px' }}>
                            &ldquo;{j.review.comment}&rdquo;
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)' }}>
                        No rating submitted by customer yet.
                      </div>
                    )}
                  </div>

                  {/* Before & After Service Photos */}
                  <div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ink-3)', marginBottom: '6px' }}>
                      Before &amp; After Photos
                    </div>
                    {!hasPhotos ? (
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)' }}>
                        No before/after photos uploaded for this service.
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        {[
                          { label: 'Before', items: beforePhotos },
                          { label: 'After', items: afterPhotos },
                        ].map((group) => (
                          <div key={group.label}>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink-2)', marginBottom: '4px' }}>
                              {group.label} ({group.items.length})
                            </div>
                            {group.items.length === 0 ? (
                              <div style={{ fontSize: '0.74rem', color: 'var(--ink-3)', padding: '10px 8px', borderRadius: '10px', border: '1px dashed rgba(148,163,184,0.4)', textAlign: 'center' }}>
                                —
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                {group.items.map((p) => (
                                  <a
                                    key={p.id}
                                    href={p.imageUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={p.caption || `${group.label} photo`}
                                    style={{ display: 'block', width: '100%', maxWidth: '140px', borderRadius: '10px', overflow: 'hidden', border: '1px solid rgba(148,163,184,0.3)' }}
                                  >
                                    <img
                                      src={p.imageUrl}
                                      alt={p.caption || `${group.label} service photo`}
                                      style={{ width: '100%', height: '84px', objectFit: 'cover', display: 'block' }}
                                    />
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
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
            () =>
              requestApi(`/api/bookings/${encodeURIComponent(targetJob.id)}/cancel`, {
                method: 'POST',
                token,
                body: { reason: 'Worker cancelled after arrival without OTP' },
              }),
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
