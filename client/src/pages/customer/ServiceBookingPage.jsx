import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineBolt,
  HiOutlineCalendarDays,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineShieldCheck,
  HiOutlineSparkles,
  HiOutlineXCircle,
} from 'react-icons/hi2';
import {
  cancelCustomerBooking,
  convertBookingToAdvance,
  createCustomerBooking,
  evaluateBookingEligibility,
  fetchCatalogServiceDetail,
  fetchCatalogServices,
  fetchMyWallet,
  processBookingDemoPayment,
  settleWalletDue,
} from '../../utils/bookingApi';
import {
  playAlertSound,
  subscribeRealtimeEvent,
  triggerAlertVibration,
} from '../../utils/realtimeClient';
import CustomerAddressSelector, {
  EMPTY_ADDRESS_STATE,
  formatStructuredAddress,
} from '../../components/CustomerAddressSelector';
import LocationMapPicker from '../../components/LocationMapPicker';
import { computeTrackedWorkerPosition } from '../../utils/trackingProgress';
import { getSession, saveSession } from '../../utils/authSession';
import '../Dashboard.css';
import './CustomerPages.css';

function defaultTomorrowLocalInput() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

const ServiceBookingPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialSlug =
    searchParams.get('serviceId') || searchParams.get('service') || 'ac-repair';
  const initialTier = searchParams.get('tier') === 'premium' ? 'premium' : 'standard';
  const isEmergencyMode =
    searchParams.get('emergency') === '1' || searchParams.get('expressMode') === 'true';
  const emergencyScenario = searchParams.get('scenario') || '';
  const initialProblem = searchParams.get('problem') || '';

  const [allServices, setAllServices] = useState([]);
  const [walletInfo, setWalletInfo] = useState({ balance: 0, pendingDue: 0 });
  const [preferredPaymentMode, setPreferredPaymentMode] = useState('WALLET_DEMO');
  const [selectedSlug, setSelectedSlug] = useState(initialSlug);
  const [serviceTier, setServiceTier] = useState(initialTier);
  const [serviceDetail, setServiceDetail] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [evalError, setEvalError] = useState('');

  const [bookingMode, setBookingMode] = useState('FAST');
  const sessionUser = getSession()?.user;
  const [addressState, setAddressState] = useState(() => ({
    ...EMPTY_ADDRESS_STATE,
    contactName: sessionUser?.fullName || sessionUser?.name || '',
    contactPhone: sessionUser?.phone || '',
  }));
  const [problemDescription, setProblemDescription] = useState(initialProblem);
  const [requirements, setRequirements] = useState({});
  const [scheduledLocal, setScheduledLocal] = useState(defaultTomorrowLocalInput);
  const [preferredLevel, setPreferredLevel] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `sc-bk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [createdBooking, setCreatedBooking] = useState(null);
  const [liveWorkerLoc, setLiveWorkerLoc] = useState(null);
  const [convertDateLocal, setConvertDateLocal] = useState(defaultTomorrowLocalInput);
  const [payOutcome, setPayOutcome] = useState('SUCCESS');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState('');

  useEffect(() => {
    fetchCatalogServices()
      .then((list) => setAllServices(list))
      .catch(() => {});
    fetchMyWallet()
      .then((w) => setWalletInfo({ balance: w.balance || 0, pendingDue: w.pendingDue || 0 }))
      .catch(() => {});
  }, []);

  const loadServiceAndEligibility = async (slug, tier, extraDelta = 0) => {
    setLoading(true);
    setEvalError('');
    try {
      const detailRes = await fetchCatalogServiceDetail(slug);
      setServiceDetail(detailRes.service);
      const wfFields = detailRes.service?.workflowConfig?.fields || [];
      setRequirements((prev) => {
        const next = { ...prev };
        for (const f of wfFields) {
          if (next[f.key] === undefined) {
            next[f.key] = f.default ?? '';
          }
        }
        return next;
      });

      const evalRes = await evaluateBookingEligibility({
        serviceSlugOrId: detailRes.service.slug,
        serviceTier: tier,
        requirementsDelta: extraDelta,
        isEmergency: isEmergencyMode,
      });
      setEvaluation(evalRes);
      if (isEmergencyMode) {
        setBookingMode('FAST');
      } else if (evalRes?.entitlement) {
        if (evalRes.entitlement.allowFast) {
          setBookingMode('FAST');
        } else if (evalRes.entitlement.allowAdvance) {
          setBookingMode('ADVANCE');
        }
      }
    } catch (err) {
      setEvalError(err.message || 'Unable to load service booking rules.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServiceAndEligibility(selectedSlug, serviceTier, 0);
  }, [selectedSlug, serviceTier]);

  useEffect(() => {
    if (!createdBooking?.id) return undefined;
    const unsub1 = subscribeRealtimeEvent('booking:matching_stage', (payload) => {
      if (payload?.bookingId !== createdBooking.id) return;
      setCreatedBooking((prev) =>
        prev
          ? {
              ...prev,
              matchingSession: {
                ...(prev.matchingSession || {}),
                currentStage: payload.stageNumber,
                currentRadiusKm: payload.radiusKm,
                deadlineAt: payload.deadlineAt || prev.matchingSession?.deadlineAt,
              },
            }
          : prev
      );
    });
    const unsub2 = subscribeRealtimeEvent('booking:status_updated', (payload) => {
      if (payload?.bookingId !== createdBooking.id) return;
      playAlertSound(payload.status === 'ACCEPTED' ? 'URGENT' : 'NORMAL');
      triggerAlertVibration('NORMAL');
      setCreatedBooking((prev) =>
        prev
          ? {
              ...prev,
              status: payload.status || prev.status,
              assignedWorker: payload.worker || prev.assignedWorker,
              estimatedDistanceKm: payload.distanceKm ?? prev.estimatedDistanceKm,
              estimatedArrivalNote: payload.arrivalNote || prev.estimatedArrivalNote,
            }
          : prev
      );
    });
    const unsub3 = subscribeRealtimeEvent('booking:worker_location', (payload) => {
      if (payload?.bookingId !== createdBooking.id) return;
      setLiveWorkerLoc(payload);
      setCreatedBooking((prev) =>
        prev
          ? {
              ...prev,
              estimatedDistanceKm: payload.distanceKm ?? prev.estimatedDistanceKm,
              estimatedArrivalNote: payload.arrivalNote || prev.estimatedArrivalNote,
            }
          : prev
      );
    });
    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [createdBooking?.id]);

  const workflowFields = useMemo(
    () => serviceDetail?.workflowConfig?.fields || [],
    [serviceDetail]
  );
  const workflowSteps = useMemo(
    () => serviceDetail?.workflowConfig?.steps || [],
    [serviceDetail]
  );

  const handleCreateBooking = async (e) => {
    e.preventDefault();
    if (!serviceDetail) return;
    if (!addressState.confirmed) {
      setSubmitError('Please click "Confirm Service Address" (and drop a map pin if needed) before continuing.');
      document.getElementById('sc-address-box')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (typeof addressState.latitude !== 'number' || typeof addressState.longitude !== 'number') {
      setSubmitError('Confirmed map coordinates are required for booking dispatch.');
      return;
    }
    if (!problemDescription.trim() || problemDescription.trim().length < 3) {
      setSubmitError('Please describe the issue or requirement (minimum 3 characters).');
      return;
    }

    const formattedAddress = formatStructuredAddress(addressState);
    setSubmitError('');
    setSubmitting(true);
    try {
      const payload = {
        serviceSlugOrId: serviceDetail.slug,
        bookingMode: isEmergencyMode ? 'FAST' : bookingMode,
        isEmergency: isEmergencyMode,
        ...(isEmergencyMode && emergencyScenario ? { emergencyScenario } : {}),
        serviceTier,
        preferredPaymentMode,
        city: addressState.city.trim(),
        address: formattedAddress,
        landmark: addressState.landmark.trim() || undefined,
        contactName: (addressState.contactName || '').trim(),
        contactPhone: (addressState.contactPhone || '').replace(/\s+/g, ''),
        addressComponents: {
          contactName: (addressState.contactName || '').trim(),
          contactPhone: (addressState.contactPhone || '').replace(/\s+/g, ''),
          houseNumber: addressState.houseNumber.trim(),
          streetArea: addressState.streetArea.trim(),
          city: addressState.city.trim(),
          state: addressState.state.trim(),
          pinCode: addressState.pinCode.trim(),
          landmark: addressState.landmark.trim(),
          formattedAddress,
          source: addressState.source,
          confirmedAt: new Date().toISOString(),
        },
        addressConfirmed: true,
        latitude: addressState.latitude,
        longitude: addressState.longitude,
        problemDescription: problemDescription.trim(),
        serviceRequirements: requirements,
        requirementsDelta: 0,
        ...(bookingMode === 'ADVANCE'
          ? { scheduledStartAt: new Date(scheduledLocal).toISOString() }
          : {}),
        ...(preferredLevel ? { preferredWorkerLevel: preferredLevel } : {}),
        idempotencyKey,
      };
      const res = await createCustomerBooking(payload);
      const currentSession = getSession();
      if (currentSession?.user && !currentSession.user.phone && payload.contactPhone) {
        saveSession({
          ...currentSession,
          user: { ...currentSession.user, phone: payload.contactPhone },
        });
      }
      setIdempotencyKey(`sc-bk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      navigate(`/customer/live-tracking/${res.booking.id}`, { replace: true });
    } catch (err) {
      setSubmitError(err.message || 'Could not create booking. Please review details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelActive = async () => {
    if (!createdBooking) return;
    setActionBusy(true);
    try {
      const res = await cancelCustomerBooking(createdBooking.id, 'Cancelled from booking screen');
      setCreatedBooking(res.booking);
      setActionMsg('Booking cancelled cleanly and matching stopped.');
    } catch (err) {
      setActionMsg(err.message || 'Cancel failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConvertAdvance = async () => {
    if (!createdBooking) return;
    setActionBusy(true);
    try {
      const res = await convertBookingToAdvance(
        createdBooking.id,
        new Date(convertDateLocal).toISOString()
      );
      setCreatedBooking(res.booking);
      setActionMsg('Created new ADVANCE scheduled booking from your request!');
    } catch (err) {
      setActionMsg(err.message || 'Could not convert to ADVANCE');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDemoAdvancePay = async () => {
    if (!createdBooking) return;
    setActionBusy(true);
    try {
      const res = await processBookingDemoPayment(createdBooking.id, {
        method: 'ONLINE_DEMO',
        simulateOutcome: payOutcome,
        failureReason: payOutcome === 'FAIL' ? 'Simulated user checkout failure' : undefined,
      });
      setCreatedBooking((prev) => ({ ...prev, ...res.booking }));
      setActionMsg(res.message);
    } catch (err) {
      setActionMsg(err.message || 'Demo payment error');
    } finally {
      setActionBusy(false);
    }
  };

  const entitlement = evaluation?.entitlement;
  const pricing = evaluation?.pricing;
  const plan = evaluation?.plan;

  if (createdBooking) {
    const showTrackerMap = ['ACCEPTED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(
      createdBooking.status
    );
    return (
      <div className="page-content" style={{ maxWidth: '880px', margin: '0 auto', paddingBottom: '80px' }}>
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 className="page-title">Booking Live Tracker</h1>
            <p className="page-subtitle">
              Booking ID: <strong>{createdBooking.bookingCode}</strong> · Mode: <strong>{createdBooking.bookingMode}</strong>
            </p>
          </div>
          <Link to="/customer/bookings" className="btn btn-primary btn-sm">
            Go to My Bookings
          </Link>
        </div>

        {actionMsg && (
          <div className="sc-card" style={{ padding: '14px 18px', marginBottom: '16px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
            {actionMsg}
          </div>
        )}

        <div className="sc-card" style={{ padding: '24px', borderRadius: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--blue)', textTransform: 'uppercase' }}>
                {createdBooking.category?.name}
              </span>
              <h2 style={{ margin: '4px 0 0 0', fontSize: '1.35rem', fontWeight: 800 }}>
                {createdBooking.service?.name}
              </h2>
            </div>
            <span className="current-plan-badge" style={{ fontSize: '0.85rem' }}>
              {createdBooking.status}
            </span>
          </div>

          {createdBooking.bookingMode === 'FAST' && createdBooking.status === 'SEARCHING' && (
            <div style={{ padding: '16px', borderRadius: '14px', background: '#f0f9ff', border: '1px solid #bae6fd' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#0369a1' }}>
                <HiOutlineBolt />
                <span>
                  Searching verified Senior specialists nearby (Stage {createdBooking.matchingSession?.currentStage || 1} · Radius{' '}
                  {createdBooking.matchingSession?.currentRadiusKm || 4} km, expands up to 15 km)
                </span>
              </div>
              <p style={{ margin: '8px 0 0 0', fontSize: '0.85rem', color: '#0c4a6e' }}>
                Only online Ready-to-go workers with exact approved skill & live GPS within radius receive this request.
              </p>
              <div style={{ marginTop: '12px' }}>
                <button type="button" className="btn btn-outline btn-sm" disabled={actionBusy} onClick={handleCancelActive}>
                  Cancel Search
                </button>
              </div>
            </div>
          )}

          {createdBooking.status === 'NO_WORKER_FOUND' && (
            <div style={{ padding: '18px', borderRadius: '14px', background: '#fff7ed', border: '1px solid #fed7aa' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#c2410c' }}>
                <HiOutlineExclamationTriangle />
                <span>No nearby specialist accepted within the 15 km / FAST deadline.</span>
              </div>
              <p style={{ margin: '8px 0 12px 0', fontSize: '0.86rem', color: '#7c2d12' }}>
                Choose an ADVANCE slot below to schedule a guaranteed booking instead:
              </p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="datetime-local"
                  className="input-field"
                  style={{ maxWidth: '240px' }}
                  value={convertDateLocal}
                  onChange={(e) => setConvertDateLocal(e.target.value)}
                />
                <button type="button" className="btn btn-primary btn-sm" disabled={actionBusy} onClick={handleConvertAdvance}>
                  Switch to ADVANCE Booking
                </button>
              </div>
            </div>
          )}

          {createdBooking.bookingMode === 'ADVANCE' && createdBooking.status === 'PENDING_WORKER_ACCEPTANCE' && (
            <div style={{ padding: '16px', borderRadius: '14px', background: '#fefce8', border: '1px solid #fde047' }}>
              <strong>Request sent to an available Senior Specialist.</strong>
              <p style={{ margin: '6px 0 0 0', fontSize: '0.85rem', color: '#713f12' }}>
                Scheduled for {createdBooking.scheduledStartAt ? new Date(createdBooking.scheduledStartAt).toLocaleString('en-IN') : '-'}.
                Payment and worker contact unlock only after worker accepts your slot.
              </p>
            </div>
          )}

          {createdBooking.status === 'AWAITING_PAYMENT' && (
            <div style={{ padding: '18px', borderRadius: '14px', background: '#f5f3ff', border: '1px solid #ddd6fe' }}>
              <h4 style={{ margin: '0 0 8px 0', color: '#5b21b6' }}>
                Worker Accepted! Complete Demo Advance Deposit (₹{createdBooking.depositRequired}) to Confirm
              </h4>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <select className="input-field" style={{ maxWidth: '210px' }} value={payOutcome} onChange={(e) => setPayOutcome(e.target.value)}>
                  <option value="SUCCESS">Demo Outcome: PASS</option>
                  <option value="FAIL">Demo Outcome: FAIL (Guard Test)</option>
                </select>
                <button type="button" className="btn btn-primary btn-sm" disabled={actionBusy} onClick={handleDemoAdvancePay}>
                  Pay ₹{createdBooking.depositRequired} (Demo Online)
                </button>
              </div>
            </div>
          )}

          {showTrackerMap && (() => {
            const isDoorstepStage = ['ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(createdBooking.status);
            const canShowPin = liveWorkerLoc?.status === 'LIVE' || isDoorstepStage;
            const tracked = computeTrackedWorkerPosition({
              status: createdBooking.status,
              enRouteAt: createdBooking.enRouteAt,
              customerLat: createdBooking.latitude,
              customerLng: createdBooking.longitude,
              workerLat: canShowPin ? liveWorkerLoc?.latitude : null,
              workerLng: canShowPin ? liveWorkerLoc?.longitude : null,
              fallbackDistanceKm: createdBooking.estimatedDistanceKm,
            });
            return (
              <div style={{ padding: '16px', borderRadius: '14px', background: '#ecfdf5', border: '1px solid #a7f3d0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#047857' }}>
                  <HiOutlineCheckCircle />
                  <span>
                    Specialist Assigned: {createdBooking.assignedWorker?.user?.fullName || 'Verified Pro'}{' '}
                    {tracked.atDoorstep ? '· Arrived at Doorstep (0.00 km)' : createdBooking.estimatedArrivalNote ? `· ${createdBooking.estimatedArrivalNote}` : ''}
                  </span>
                </div>
                {liveWorkerLoc?.status === 'UNAVAILABLE' && !tracked.atDoorstep ? (
                  <div style={{ fontSize: '0.82rem', color: '#b45309' }}>
                    Worker live location temporarily unavailable.
                  </div>
                ) : tracked.workerPosition && liveWorkerLoc?.updatedAt ? (
                  <div style={{ fontSize: '0.8rem', color: '#065f46' }}>
                    Live GPS updated at {new Date(liveWorkerLoc.updatedAt).toLocaleTimeString('en-IN')}
                  </div>
                ) : null}
                <LocationMapPicker
                  latitude={createdBooking.latitude}
                  longitude={createdBooking.longitude}
                  workerLocation={tracked.workerPosition}
                  interactive={false}
                  showRouteLine={Boolean(tracked.workerPosition && !tracked.atDoorstep)}
                  customerLabel="Your House"
                  workerLabel={
                    ['OTP_VERIFIED', 'IN_PROGRESS'].includes(createdBooking.status)
                      ? 'Worker (Working Here)'
                      : createdBooking.status === 'ARRIVED'
                      ? 'Worker (At Doorstep)'
                      : 'Worker (Live)'
                  }
                  height="200px"
                />
              </div>
            );
          })()}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', fontSize: '0.86rem' }}>
            <div>
              <span style={{ color: 'var(--ink-3)', display: 'block' }}>Plan Applied (Immutable)</span>
              <strong>{createdBooking.subscriptionSnapshot?.planName || 'Free'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--ink-3)', display: 'block' }}>Confirmed Service Address</span>
              <strong>{createdBooking.address}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--ink-3)', display: 'block' }}>Total Estimated</span>
              <strong>₹{createdBooking.totalAmount} (Demo)</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content" style={{ maxWidth: '1160px', margin: '0 auto', paddingBottom: '80px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
        <Link to="/customer/services" className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <HiOutlineArrowLeft /> All Services
        </Link>
        {plan && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="current-plan-badge">
              Active Plan: {plan.name} ({plan.code})
            </span>
            <Link to="/customer/subscriptions" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              Change Demo Plan →
            </Link>
          </div>
        )}
      </div>

      {isEmergencyMode && (
        <div
          className="sc-card"
          style={{
            padding: '14px 18px',
            marginBottom: '16px',
            borderRadius: '16px',
            background: '#fef2f2',
            border: '1.5px solid #fca5a5',
            color: '#991b1b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div>
            <strong style={{ display: 'block', fontSize: '0.96rem' }}>
              🚨 24/7 Emergency Priority Dispatch {emergencyScenario ? `— ${emergencyScenario}` : ''}
            </strong>
            <span style={{ fontSize: '0.82rem' }}>
              Your request goes directly to Admin Control Hub so the nearest available worker can be dispatched to you immediately.
            </span>
          </div>
          <a href="tel:112" className="btn btn-outline btn-sm" style={{ borderColor: '#ef4444', color: '#b91c1c', fontWeight: 800 }}>
            Life Danger? Dial 112
          </a>
        </div>
      )}

      {loading && !serviceDetail ? (
        <div className="sc-card" style={{ padding: '40px', textAlign: 'center' }}>Loading service rules and plan eligibility...</div>
      ) : evalError ? (
        <div className="sc-card" style={{ padding: '32px', color: '#b91c1c' }}>{evalError}</div>
      ) : (
        <form onSubmit={handleCreateBooking} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '24px', alignItems: 'start' }}>
          {/* LEFT COLUMN: Service Selection, Requirements & Compulsory Address */}
          <div className="sc-card" style={{ padding: '24px', borderRadius: '20px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {!isEmergencyMode ? (
              <>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase' }}>
                    Canonical Catalog Service (19 Categories)
                  </label>
                  <select
                    className="input-field"
                    style={{ marginTop: '6px' }}
                    value={serviceDetail?.slug || selectedSlug}
                    onChange={(e) => setSelectedSlug(e.target.value)}
                  >
                    {(allServices.length > 0 ? allServices : serviceDetail ? [serviceDetail] : []).map((svc) => (
                      <option key={svc.id} value={svc.slug}>
                        {svc.name} — ₹{svc.basePrice} ({svc.category?.name || 'Service'})
                      </option>
                    ))}
                  </select>
                  {serviceDetail && (
                    <p style={{ margin: '8px 0 0 0', fontSize: '0.84rem', color: 'var(--ink-2)' }}>
                      Skill Matched: <strong>{serviceDetail.requiredSkill?.name}</strong> · Default Mode:{' '}
                      <strong>{serviceDetail.defaultBookingMode}</strong> · Est. {serviceDetail.estimatedDurationMin} min
                    </p>
                  )}
                </div>

                {entitlement && !entitlement.canAccessService && (
                  <div style={{ padding: '14px', borderRadius: '12px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
                      <HiOutlineXCircle />
                      <span>Not Available on Your {plan?.name} Plan</span>
                    </div>
                    <p style={{ margin: '6px 0 8px 0', fontSize: '0.84rem' }}>{entitlement.accessDeniedReason}</p>
                    <Link to="/customer/subscriptions" className="btn btn-primary btn-sm">
                      Upgrade Subscription Plan
                    </Link>
                  </div>
                )}

                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>Service Tier</label>
                  <div className="sc-responsive-2col">
                    <button
                      type="button"
                      onClick={() => setServiceTier('standard')}
                      className={`btn ${serviceTier === 'standard' ? 'btn-primary' : 'btn-outline'}`}
                    >
                      Standard (₹{serviceDetail?.standardPrice})
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceTier('premium')}
                      className={`btn ${serviceTier === 'premium' ? 'btn-primary' : 'btn-outline'}`}
                    >
                      Premium Pro (₹{serviceDetail?.premiumPrice})
                    </button>
                  </div>
                </div>

                <div style={{ padding: '16px', borderRadius: '14px', background: 'rgba(22, 70, 214, 0.04)', border: '1px solid rgba(22, 70, 214, 0.12)' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '10px', color: 'var(--ink)' }}>
                    {serviceDetail?.workflowConfig?.title || 'Service Workflow Details'}
                  </div>
                  <div style={{ display: 'grid', gap: '10px' }}>
                    {workflowFields.map((field) => (
                      <div key={field.key}>
                        <label style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                          {field.label}
                        </label>
                        {field.type === 'select' ? (
                          <select
                            className="input-field"
                            value={requirements[field.key] ?? field.default ?? ''}
                            onChange={(e) => setRequirements((r) => ({ ...r, [field.key]: e.target.value }))}
                          >
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={field.type === 'number' ? 'number' : 'text'}
                            min={field.min}
                            max={field.max}
                            className="input-field"
                            placeholder={field.placeholder || ''}
                            value={requirements[field.key] ?? ''}
                            onChange={(e) => setRequirements((r) => ({ ...r, [field.key]: e.target.value }))}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {workflowSteps.length > 0 && (
                    <div style={{ marginTop: '12px', fontSize: '0.76rem', color: 'var(--ink-3)' }}>
                      Execution Steps: {workflowSteps.map((s) => s.label).join(' → ')}
                      {serviceDetail?.workflowConfig?.requiresBeforePhoto ? ' · Before & After Photo Required' : ''}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={{ padding: '14px', borderRadius: '14px', background: '#fff5f5', border: '1px solid #fecaca' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#dc2626', textTransform: 'uppercase' }}>
                  Matched Emergency Specialist Category
                </div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                  {emergencyScenario || serviceDetail?.name}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>
                  Service: <strong>{serviceDetail?.name}</strong> · Skill: <strong>{serviceDetail?.requiredSkill?.name}</strong>
                </div>
              </div>
            )}

            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                Problem Description & Access Instructions *
              </label>
              <textarea
                rows={3}
                className="input-field"
                value={problemDescription}
                onChange={(e) => setProblemDescription(e.target.value)}
                placeholder="Describe symptoms, spare parts needed, floor/parking info..."
              />
            </div>

            <CustomerAddressSelector
              value={addressState}
              onChange={setAddressState}
              defaultContactName={sessionUser?.fullName || sessionUser?.name || ''}
              defaultContactPhone={sessionUser?.phone || ''}
            />
          </div>

          {/* RIGHT COLUMN: Mode Rules, Pricing Breakdown & Confirm */}
          <div className="sc-card" style={{ padding: '24px', borderRadius: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
              {isEmergencyMode ? '🚨 Emergency Direct Dispatch Summary' : 'Booking Mode & Plan Benefits'}
            </h3>

            {isEmergencyMode ? (
              <div style={{ padding: '14px', borderRadius: '14px', background: '#fef2f2', border: '1.5px solid #fca5a5', color: '#7f1d1d' }}>
                <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>Direct Admin Control Hub Routing</div>
                <p style={{ margin: '6px 0 0', fontSize: '0.82rem', lineHeight: 1.45 }}>
                  No FAST radius timer or plan restrictions. Admin immediately sees your location and dispatches the closest available worker directly.
                </p>
              </div>
            ) : (
              <>
                {entitlement?.ultraFastUnlocked && (
                  <div style={{ padding: '10px 14px', borderRadius: '10px', background: '#f5f3ff', border: '1px solid #ddd6fe', color: '#5b21b6', fontSize: '0.82rem', fontWeight: 700 }}>
                    <HiOutlineSparkles style={{ verticalAlign: 'middle' }} /> Ultra FAST Privilege Active: You can request this ADVANCE-oriented service immediately!
                  </div>
                )}

                <div style={{ display: 'grid', gap: '10px' }}>
                  <button
                    type="button"
                    disabled={!entitlement?.allowFast}
                    onClick={() => setBookingMode('FAST')}
                    className="sc-card"
                    style={{
                      textAlign: 'left',
                      padding: '14px',
                      borderRadius: '14px',
                      cursor: entitlement?.allowFast ? 'pointer' : 'not-allowed',
                      opacity: entitlement?.allowFast ? 1 : 0.58,
                      border: bookingMode === 'FAST' && entitlement?.allowFast ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                      background: bookingMode === 'FAST' && entitlement?.allowFast ? '#eff6ff' : '#fff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                      <span><HiOutlineBolt style={{ verticalAlign: 'middle' }} /> FAST — Immediate Matching</span>
                      <span>{entitlement?.allowFast ? 'Eligible' : 'Locked'}</span>
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.8rem', color: 'var(--ink-2)' }}>
                      {entitlement?.allowFast
                        ? 'Searches online Senior specialists in progressive radius (4 km → 8 km → 15 km max). Confirms upon worker acceptance.'
                        : entitlement?.fastDeniedReason}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={!entitlement?.allowAdvance}
                    onClick={() => setBookingMode('ADVANCE')}
                    className="sc-card"
                    style={{
                      textAlign: 'left',
                      padding: '14px',
                      borderRadius: '14px',
                      cursor: entitlement?.allowAdvance ? 'pointer' : 'not-allowed',
                      opacity: entitlement?.allowAdvance ? 1 : 0.58,
                      border: bookingMode === 'ADVANCE' && entitlement?.allowAdvance ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                      background: bookingMode === 'ADVANCE' && entitlement?.allowAdvance ? '#eff6ff' : '#fff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                      <span><HiOutlineCalendarDays style={{ verticalAlign: 'middle' }} /> ADVANCE — Scheduled Slot</span>
                      <span>{entitlement?.allowAdvance ? 'Eligible' : 'Locked'}</span>
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.8rem', color: 'var(--ink-2)' }}>
                      {entitlement?.allowAdvance
                        ? 'Pick a future slot. Specialist accepts first, then you complete the Demo confirmation payment.'
                        : entitlement?.advanceDeniedReason}
                    </p>
                  </button>
                </div>

                {bookingMode === 'ADVANCE' && entitlement?.allowAdvance && (
                  <div>
                    <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                      Future Date & Time *
                    </label>
                    <input
                      type="datetime-local"
                      className="input-field"
                      value={scheduledLocal}
                      onChange={(e) => setScheduledLocal(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                    Worker Level Preference
                  </label>
                  <select
                    className="input-field"
                    disabled={!entitlement?.allowSeniorPreference}
                    value={preferredLevel}
                    onChange={(e) => setPreferredLevel(e.target.value)}
                  >
                    <option value="">Any Eligible Senior Specialist</option>
                    <option value="SENIOR">Priority Senior Specialist Only</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                Payment Mode (Wallet Balance: ₹{walletInfo.balance})
              </label>
              <div className="sc-pay-modes">
                {[
                  { id: 'WALLET_DEMO', label: 'Wallet' },
                  { id: 'UPI_DEMO', label: 'UPI' },
                  { id: 'CARD_DEMO', label: 'Card' },
                  { id: 'CASH_DEMO', label: 'Cash' },
                ].map((pm) => {
                  const active = preferredPaymentMode === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPreferredPaymentMode(pm.id)}
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                    >
                      {pm.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {walletInfo.pendingDue > 0 && (
              <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca', fontSize: '0.82rem', color: '#991b1b' }}>
                <strong>Pending Visiting Fee Due: ₹{walletInfo.pendingDue}</strong> — settle before booking:
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const w = await settleWalletDue('UPI_DEMO');
                        setWalletInfo({ balance: w.balance, pendingDue: w.pendingDue });
                        setSubmitError('');
                      } catch (err) {
                        setSubmitError(err.message);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                  >
                    Pay ₹{walletInfo.pendingDue} via UPI
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={actionBusy}
                    onClick={async () => {
                      setActionBusy(true);
                      try {
                        const w = await settleWalletDue('CARD_DEMO');
                        setWalletInfo({ balance: w.balance, pendingDue: w.pendingDue });
                        setSubmitError('');
                      } catch (err) {
                        setSubmitError(err.message);
                      } finally {
                        setActionBusy(false);
                      }
                    }}
                  >
                    Pay via Card
                  </button>
                </div>
              </div>
            )}

            {addressState.confirmed && (
              <div style={{ padding: '10px 14px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '0.82rem' }}>
                <strong style={{ color: '#166534' }}>Confirmed Address:</strong>{' '}
                <span>{formatStructuredAddress(addressState)}</span>
              </div>
            )}

            {pricing && (
              <div style={{ borderTop: '1px solid var(--glass-edge)', paddingTop: '14px', fontSize: '0.88rem', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Base ({serviceTier === 'premium' ? 'Premium Pro' : 'Standard'})</span>
                  <strong>₹{pricing.baseAmount}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857' }}>
                  <span>{plan?.name} Plan Discount ({entitlement?.discountPct}%)</span>
                  <strong>-₹{pricing.discountAmount}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Platform Fee ({entitlement?.platformFeePct}%)</span>
                  <strong>₹{pricing.platformFee}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.15rem', fontWeight: 800, borderTop: '1px dashed var(--glass-edge)', paddingTop: '8px' }}>
                  <span>Total Estimate</span>
                  <span>₹{pricing.totalAmount}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: 'var(--ink-3)' }}>
                  <HiOutlineShieldCheck />
                  <span>{entitlement?.warrantyDays}-day plan service warranty · Demo pricing & simulated payment</span>
                </div>
              </div>
            )}

            {submitError && (
              <div style={{ padding: '10px 14px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.84rem' }}>
                {submitError}
              </div>
            )}

            <div className="sc-sticky-mobile-submit">
              <button
                type="submit"
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '14px',
                  fontSize: '1rem',
                  ...(isEmergencyMode ? { background: '#dc2626', borderColor: '#dc2626' } : {}),
                }}
                disabled={
                  submitting ||
                  (!isEmergencyMode &&
                    (!entitlement?.canAccessService ||
                      (bookingMode === 'FAST' ? !entitlement?.allowFast : !entitlement?.allowAdvance)))
                }
              >
                {!addressState.confirmed
                  ? 'Confirm Service Address First'
                  : submitting
                    ? 'Sending Request...'
                    : isEmergencyMode
                      ? '🚨 Confirm & Send Directly to Admin'
                      : bookingMode === 'FAST'
                        ? 'Confirm & Start Live Matching'
                        : 'Request Scheduled Worker (ADVANCE)'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

export default ServiceBookingPage;
