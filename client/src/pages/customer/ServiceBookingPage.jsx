import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getLocalizedCatalogName } from '../../utils/i18nHelpers';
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
import {
  clearPendingPetFlow,
  fetchPetDocuments,
  fetchPetProfiles,
  formatBytes,
  preparePetFileForUpload,
  readPendingPetFlow,
  uploadPetDocument,
} from '../../utils/petApi';
import { computeTrackedWorkerPosition } from '../../utils/trackingProgress';
import { getSession, saveSession } from '../../utils/authSession';
import {
  clearAiDiagnosticPassport,
  readAiDiagnosticPassport,
} from '../../utils/aiChatbotEngine';
import { AlertBanner, SegmentedTabs, StatusPill } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

function defaultTomorrowLocalInput() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

const ServiceBookingPage = () => {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialSlug =
    searchParams.get('serviceId') || searchParams.get('service') || 'ac-repair';
  const initialTier = searchParams.get('tier') === 'premium' ? 'premium' : 'standard';
  const isEmergencyMode =
    searchParams.get('emergency') === '1' || searchParams.get('expressMode') === 'true';
  const emergencyScenario = searchParams.get('scenario') || '';
  const initialProblem =
    searchParams.get('problem') || searchParams.get('notes') || '';
  const initialRequirementsFromUrl = useMemo(() => {
    const raw = searchParams.get('requirements');
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }, [searchParams]);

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
  const [aiDiagnosticPassport, setAiDiagnosticPassport] = useState(() =>
    readAiDiagnosticPassport(initialSlug)
  );
  const [requirements, setRequirements] = useState(() => initialRequirementsFromUrl);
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

  // Pet Services state (loaded only for pet-services bookings)
  const [pendingPetFlow] = useState(() => {
    const flow = readPendingPetFlow();
    if (!flow) return null;
    const paramType = searchParams.get('type') || '';
    const paramSvc = searchParams.get('serviceId') || '';
    if (
      (paramType && flow.flowType === paramType) ||
      (paramSvc && flow.serviceId === paramSvc && searchParams.get('category') === 'pet-services')
    ) {
      return flow;
    }
    return null;
  });
  const [petProfiles, setPetProfiles] = useState([]);
  const [selectedPetId, setSelectedPetId] = useState(() => searchParams.get('petId') || '');
  const [petDocs, setPetDocs] = useState([]);
  const [selectedPetDocIds, setSelectedPetDocIds] = useState([]);
  const [petDocsTouched, setPetDocsTouched] = useState(false);
  const [uploadingPetDoc, setUploadingPetDoc] = useState(false);
  const [petDocErr, setPetDocErr] = useState('');

  const isPetCategory =
    serviceDetail?.category?.slug === 'pet-services' ||
    searchParams.get('category') === 'pet-services';

  useEffect(() => {
    const pass = readAiDiagnosticPassport(selectedSlug);
    setAiDiagnosticPassport(pass);
    if (pass && !initialProblem) {
      setProblemDescription((prev) =>
        prev.trim() ? prev : pass.userPrompt || pass.summary?.slice(0, 160) || ''
      );
    }
  }, [selectedSlug, initialProblem]);

  useEffect(() => {
    if (!isPetCategory) return;
    let active = true;
    (async () => {
      try {
        const profs = await fetchPetProfiles().catch(() => []);
        if (!active) return;
        setPetProfiles(profs);
        const paramPetId = searchParams.get('petId') || pendingPetFlow?.petProfileId || '';
        const chosen =
          (paramPetId && profs.find((p) => p.id === paramPetId)) ||
          profs[0] ||
          null;
        if (chosen) {
          setSelectedPetId((prev) => prev || chosen.id);
        }
        const docs = await fetchPetDocuments(chosen?.id || undefined).catch(() => []);
        if (!active) return;
        setPetDocs(docs);
        if (!petDocsTouched) {
          if (pendingPetFlow?.documentIds?.length) {
            setSelectedPetDocIds(pendingPetFlow.documentIds.filter((id) => docs.some((d) => d.id === id)));
          } else {
            setSelectedPetDocIds(docs.map((d) => d.id));
          }
        }
      } catch {
        // non-blocking
      }
    })();
    return () => {
      active = false;
    };
  }, [isPetCategory]);

  useEffect(() => {
    const pass = readAiDiagnosticPassport(selectedSlug);
    setAiDiagnosticPassport(pass);
    if (pass && !initialProblem) {
      setProblemDescription((prev) =>
        prev.trim() ? prev : pass.userPrompt || pass.summary?.slice(0, 160) || ''
      );
    }
  }, [selectedSlug, initialProblem]);

  useEffect(() => {
    if (!isPetCategory) return;
    if (!problemDescription.trim() && pendingPetFlow?.problemSummary) {
      setProblemDescription(pendingPetFlow.problemSummary);
    }
  }, [isPetCategory, pendingPetFlow]);

  const activePetProfile = useMemo(
    () => petProfiles.find((p) => p.id === selectedPetId) || petProfiles[0] || null,
    [petProfiles, selectedPetId]
  );

  const computedRequirementsDelta = useMemo(() => {
    if (!serviceDetail || !pendingPetFlow || pendingPetFlow.serviceId !== serviceDetail.slug) return 0;
    const base = serviceTier === 'premium' ? serviceDetail.premiumPrice : serviceDetail.standardPrice;
    const target = Number(pendingPetFlow.calculatedSubtotal || 0);
    return target > base ? Math.round(target - base) : 0;
  }, [serviceDetail, pendingPetFlow, serviceTier]);

  const handleSelectBookingPet = async (petId) => {
    setSelectedPetId(petId);
    try {
      const docs = await fetchPetDocuments(petId || undefined);
      setPetDocs(docs);
      setSelectedPetDocIds(docs.map((d) => d.id));
      setPetDocsTouched(false);
    } catch {
      // ignore
    }
  };

  const handleInlineBookingDocUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPetDocErr('');
    setUploadingPetDoc(true);
    try {
      const prepared = await preparePetFileForUpload(file);
      const uploaded = await uploadPetDocument({
        petProfileId: activePetProfile?.id || null,
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 60),
        docType: 'VACCINATION',
        fileDataUrl: prepared.fileDataUrl,
        fileName: prepared.fileName,
      });
      setPetDocs((prev) => [uploaded, ...prev]);
      setSelectedPetDocIds((prev) => Array.from(new Set([uploaded.id, ...prev])));
      setPetDocsTouched(true);
    } catch (err) {
      setPetDocErr(err.message || 'Could not upload certificate.');
    } finally {
      setUploadingPetDoc(false);
    }
  };

  const ensureAllServicesLoaded = () => {
    if (allServices.length > 0) return;
    fetchCatalogServices()
      .then((list) => setAllServices(list))
      .catch(() => {});
  };

  useEffect(() => {
    fetchMyWallet()
      .then((w) => setWalletInfo({ balance: w.balance || 0, pendingDue: w.pendingDue || 0 }))
      .catch(() => {});
  }, []);

  const loadServiceAndEligibility = async (slug, tier, extraDelta = 0) => {
    setLoading(true);
    setEvalError('');
    try {
      // Run service details and eligibility evaluation in parallel (eliminates sequential waterfall!)
      const [detailRes, initialEvalRes] = await Promise.all([
        fetchCatalogServiceDetail(slug),
        evaluateBookingEligibility({
          serviceSlugOrId: slug,
          serviceTier: tier,
          requirementsDelta: extraDelta > 0 ? extraDelta : 0,
          isEmergency: isEmergencyMode,
        }),
      ]);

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

      const base = tier === 'premium' ? detailRes.service.premiumPrice : detailRes.service.standardPrice;
      const effectiveDelta =
        extraDelta > 0
          ? extraDelta
          : pendingPetFlow && pendingPetFlow.serviceId === detailRes.service.slug && Number(pendingPetFlow.calculatedSubtotal || 0) > base
            ? Math.round(Number(pendingPetFlow.calculatedSubtotal) - base)
            : 0;

      const evalRes =
        effectiveDelta > 0 && effectiveDelta !== extraDelta
          ? await evaluateBookingEligibility({
              serviceSlugOrId: detailRes.service.slug,
              serviceTier: tier,
              requirementsDelta: effectiveDelta,
              isEmergency: isEmergencyMode,
            })
          : initialEvalRes;

      setEvaluation(evalRes);
      if (isEmergencyMode) {
        setBookingMode('FAST');
      } else if (
        detailRes.service?.workflowKey === 'quote_first' ||
        ['food-kitchen', 'travel-commute', 'events-hub'].includes(detailRes.service?.category?.slug)
      ) {
        setBookingMode('ADVANCE');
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

  // Keep booking state synchronized if user clicks another service link from AI assistant while on /customer/book
  useEffect(() => {
    const paramSlug = searchParams.get('serviceId') || searchParams.get('service');
    const paramTier = searchParams.get('tier');
    const paramProblem = searchParams.get('problem');
    if (paramSlug && paramSlug !== selectedSlug) {
      setSelectedSlug(paramSlug);
    }
    if (paramTier === 'premium' || paramTier === 'standard') {
      if (paramTier !== serviceTier) setServiceTier(paramTier);
    }
    if (typeof paramProblem === 'string' && paramProblem.trim()) {
      setProblemDescription(paramProblem.trim());
    }
  }, [searchParams]);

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
        serviceRequirements: {
          ...requirements,
          ...(aiDiagnosticPassport
            ? {
                aiDiagnosis: {
                  serviceSlug: aiDiagnosticPassport.serviceSlug,
                  summary: aiDiagnosticPassport.summary,
                  clarity: aiDiagnosticPassport.clarity,
                  observations: aiDiagnosticPassport.observations,
                  possibleCauses: aiDiagnosticPassport.possibleCauses,
                  safetyWarning: aiDiagnosticPassport.safetyWarning,
                  createdAt: aiDiagnosticPassport.createdAt,
                },
              }
            : {}),
          ...(isPetCategory
            ? {
                ...(activePetProfile
                  ? {
                      petProfileId: activePetProfile.id,
                      petName: activePetProfile.name,
                      petType: activePetProfile.petType,
                      petBreed: activePetProfile.breed || '',
                      specialNeeds: activePetProfile.specialNeeds || '',
                    }
                  : {
                      ...(searchParams.get('petName') || pendingPetFlow?.petName
                        ? { petName: pendingPetFlow?.petName || searchParams.get('petName') }
                        : {}),
                      ...(searchParams.get('petType') || pendingPetFlow?.petType
                        ? { petType: pendingPetFlow?.petType || searchParams.get('petType') }
                        : {}),
                      ...(searchParams.get('petBreed') || pendingPetFlow?.petBreed
                        ? { petBreed: pendingPetFlow?.petBreed || searchParams.get('petBreed') }
                        : {}),
                      ...(searchParams.get('specialNeeds')
                        ? { specialNeeds: searchParams.get('specialNeeds') }
                        : {}),
                    }),
                documentIds: selectedPetDocIds,
                attachAllPetDocs: false,
                ...(pendingPetFlow && pendingPetFlow.serviceId === serviceDetail.slug
                  ? {
                      petFlowType: pendingPetFlow.flowType,
                      petFlowLabel: pendingPetFlow.flowLabel,
                      petFlowDetails: pendingPetFlow.petFlowDetails,
                    }
                  : {}),
              }
            : {}),
        },
        requirementsDelta: computedRequirementsDelta,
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
      if (isPetCategory) clearPendingPetFlow();
      if (aiDiagnosticPassport) clearAiDiagnosticPassport();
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
  const isQuoteFirst = Boolean(
    !isEmergencyMode &&
      (serviceDetail?.workflowKey === 'quote_first' ||
        ['food-kitchen', 'travel-commute', 'events-hub'].includes(serviceDetail?.category?.slug))
  );

  if (createdBooking) {
    const showTrackerMap = ['ACCEPTED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(
      createdBooking.status
    );
    return (
      <div className="page-content sc-wf-page" style={{ maxWidth: '880px', margin: '0 auto', paddingBottom: '80px' }}>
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
          <div style={{ marginBottom: '16px' }}>
            <AlertBanner tone="inf" message={actionMsg} />
          </div>
        )}

        <div className="gl gl-static" style={{ padding: '24px', borderRadius: '26px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary, #1646D6)', textTransform: 'uppercase' }}>
                {createdBooking.category?.name}
              </span>
              <h2 style={{ margin: '4px 0 0 0', fontSize: '1.35rem', fontWeight: 800, color: 'var(--navy, #0B1E4F)' }}>
                {createdBooking.service?.name}
              </h2>
            </div>
            <StatusPill status={createdBooking.status} />
          </div>

          {createdBooking.bookingMode === 'FAST' && createdBooking.status === 'SEARCHING' && (
            <AlertBanner
              tone="inf"
              icon={HiOutlineBolt}
              title={`Searching verified ${entitlement?.allowJuniorWorkers === false ? 'Senior ' : ''}specialists nearby (Stage ${createdBooking.matchingSession?.currentStage || 1} · Radius ${createdBooking.matchingSession?.currentRadiusKm || 4} km, up to 15 km)`}
              message="Only online Ready-to-go workers with exact approved skill & live GPS within radius receive this request."
              action={
                <button type="button" className="pb rd sz-s" disabled={actionBusy} onClick={handleCancelActive}>
                  Cancel Search
                </button>
              }
            />
          )}

          {createdBooking.status === 'NO_WORKER_FOUND' && (
            <div className="gl gl-static al wn" style={{ padding: '18px', borderRadius: '20px', display: 'block' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, color: '#9A5B13' }}>
                <HiOutlineExclamationTriangle />
                <span>No nearby specialist accepted within the 15 km / FAST deadline.</span>
              </div>
              <p style={{ margin: '8px 0 12px 0', fontSize: '0.86rem', color: '#78350F' }}>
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
                <button type="button" className="pb sz-s" disabled={actionBusy} onClick={handleConvertAdvance}>
                  Switch to ADVANCE Booking
                </button>
              </div>
            </div>
          )}

          {createdBooking.bookingMode === 'ADVANCE' && createdBooking.status === 'PENDING_WORKER_ACCEPTANCE' && (
            <AlertBanner
              tone="wn"
              title={`Request sent to an available ${entitlement?.allowJuniorWorkers === false ? 'Senior ' : ''}Specialist.`}
              message={`Scheduled for ${createdBooking.scheduledStartAt ? new Date(createdBooking.scheduledStartAt).toLocaleString('en-IN') : '-'}. Payment and worker contact unlock only after worker accepts your slot.`}
            />
          )}

          {createdBooking.status === 'AWAITING_PAYMENT' && (
            <div className="gl gl-static al vi" style={{ padding: '16px', borderRadius: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h4 style={{ margin: '0 0 4px 0', color: '#4C1D95' }}>
                  Slot Accepted — Pay Advance Deposit (₹{createdBooking.depositRequired})
                </h4>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-2)' }}>
                  Complete payment to confirm your booking and unlock specialist contact.
                </p>
              </div>
              <Link to={`/customer/pay/${createdBooking.id}`} className="pb sz-s" style={{ textDecoration: 'none' }}>
                Proceed to Pay ₹{createdBooking.depositRequired} →
              </Link>
            </div>
          )}

          {showTrackerMap && (() => {
            const tracked = computeTrackedWorkerPosition({
              status: createdBooking.status,
              customerLat: createdBooking.latitude,
              customerLng: createdBooking.longitude,
              workerLat: liveWorkerLoc?.status === 'LIVE' ? liveWorkerLoc.latitude : null,
              workerLng: liveWorkerLoc?.status === 'LIVE' ? liveWorkerLoc.longitude : null,
              workerAccuracyM: liveWorkerLoc?.status === 'LIVE' ? liveWorkerLoc.accuracyM : null,
            });
            return (
              <div style={{ padding: '16px', borderRadius: '14px', background: '#ecfdf5', border: '1px solid #a7f3d0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: '#047857' }}>
                  <HiOutlineCheckCircle />
                  <span>
                    Specialist Assigned: {createdBooking.assignedWorker?.user?.fullName || 'Verified Pro'}{' '}
                    {tracked.atDoorstep
                      ? `· GPS confirms nearby (${tracked.distanceKm.toFixed(2)} km)`
                      : createdBooking.status === 'ARRIVED'
                      ? '· Specialist marked arrived; checking live GPS'
                      : tracked.distanceKm != null
                      ? `· ~${tracked.distanceKm.toFixed(2)} km straight-line`
                      : ''}
                  </span>
                </div>
                {!tracked.workerPosition ? (
                  <div style={{ fontSize: '0.82rem', color: '#b45309' }}>
                    Worker live location temporarily unavailable.
                  </div>
                ) : tracked.workerPosition && liveWorkerLoc?.updatedAt ? (
                  <div style={{ fontSize: '0.8rem', color: '#065f46' }}>
                    Live GPS updated at {new Date(liveWorkerLoc.updatedAt).toLocaleTimeString('en-IN')}
                    {liveWorkerLoc.accuracyM != null ? ` · accuracy ±${Math.round(liveWorkerLoc.accuracyM)} m` : ''}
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
                    ['OTP_VERIFIED', 'IN_PROGRESS'].includes(createdBooking.status) && tracked.atDoorstep
                      ? 'Worker (Working Here)'
                      : createdBooking.status === 'ARRIVED' && tracked.atDoorstep
                      ? 'Worker (At Doorstep)'
                      : createdBooking.status === 'ARRIVED'
                      ? 'Worker (Live GPS)'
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
    <div className="page-content sc-wf-page" style={{ maxWidth: '1160px', margin: '0 auto', paddingBottom: '80px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '18px' }}>
        <Link to="/customer/services" className="sb gl sm sz-s" style={{ textDecoration: 'none' }}>
          <HiOutlineArrowLeft /> {t('landing.viewAllServices', 'All Services')}
        </Link>
        {plan && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <StatusPill tone="inf" label={`${t('pricing.currentPlan', 'Active Plan')}: ${plan.name} (${plan.code})`} />
            <Link to="/customer/subscriptions" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--primary, #1646D6)' }}>
              {t('pricing.choosePlan', 'Change Plan')} →
            </Link>
          </div>
        )}
      </div>

      {isEmergencyMode && (
        <div style={{ marginBottom: '16px' }}>
          <AlertBanner
            tone="er"
            title={`24/7 Emergency Priority Dispatch ${emergencyScenario ? `— ${emergencyScenario}` : ''}`}
            message="Your request goes directly to Admin Control Hub so the nearest available worker can be dispatched to you immediately."
            action={
              <a href="tel:112" className="pb sos sz-s" style={{ textDecoration: 'none' }}>
                Life Danger? Dial 112
              </a>
            }
          />
        </div>
      )}

      {loading && !serviceDetail ? (
        <div className="gl gl-static" style={{ padding: '40px', textAlign: 'center', borderRadius: '26px' }}>Loading service rules and plan eligibility...</div>
      ) : evalError ? (
        <AlertBanner tone="er" message={evalError} />
      ) : (
        <form onSubmit={handleCreateBooking} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: '20px', alignItems: 'start', width: '100%' }}>
          {/* LEFT COLUMN: Service Selection, Requirements & Compulsory Address */}
          <div className="gl gl-static" style={{ padding: '20px', borderRadius: '24px', display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0, maxWidth: '100%' }}>
            {!isEmergencyMode ? (
              <>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase' }}>
                    <span className="pill s-info" style={{ fontSize: '0.72rem' }}>Verified Service</span>
                  </label>
                  <select
                    className="input-field"
                    style={{ marginTop: '6px' }}
                    value={serviceDetail?.slug || selectedSlug}
                    onFocus={ensureAllServicesLoaded}
                    onMouseEnter={ensureAllServicesLoaded}
                    onChange={(e) => setSelectedSlug(e.target.value)}
                  >
                    {(allServices.length > 0 ? allServices : serviceDetail ? [serviceDetail] : []).map((svc) => (
                      <option key={svc.id} value={svc.slug}>
                        {svc.name} — ₹{svc.basePrice} ({svc.category?.name || 'Service'})
                      </option>
                    ))}
                  </select>
                  {serviceDetail && (
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.82rem', color: 'var(--ink-2)' }}>
                      Est. {serviceDetail.estimatedDurationMin} min · Verified {serviceDetail.requiredSkill?.name || 'specialist'}
                    </p>
                  )}
                </div>

                {entitlement && !entitlement.canAccessService && (
                  <AlertBanner
                    tone="er"
                    title={`Not Available on Your ${plan?.name} Plan`}
                    message={entitlement.accessDeniedReason}
                    action={
                      <Link to="/customer/subscriptions" className="pb sz-s" style={{ textDecoration: 'none' }}>
                        Upgrade Subscription Plan
                      </Link>
                    }
                  />
                )}

                <div>
                  <label className="lb">Service Tier</label>
                  <SegmentedTabs
                    tabs={[
                      { id: 'standard', label: `Standard (₹${serviceDetail?.standardPrice || 0})` },
                      { id: 'premium', label: `Premium Pro (₹${serviceDetail?.premiumPrice || 0})` },
                    ]}
                    value={serviceTier}
                    onChange={setServiceTier}
                  />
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

            {aiDiagnosticPassport && (
              <div style={{ padding: '12px 14px', borderRadius: '14px', background: 'linear-gradient(135deg, rgba(22,70,214,0.06), rgba(76,134,255,0.08))', border: '1px solid rgba(22,70,214,0.2)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontSize: '0.84rem', color: 'var(--navy, #0B1E4F)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineSparkles style={{ color: '#1646D6' }} /> AI Diagnosis Passport Attached
                  </strong>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                    onClick={() => {
                      clearAiDiagnosticPassport();
                      setAiDiagnosticPassport(null);
                    }}
                  >
                    Detach
                  </button>
                </div>
                {aiDiagnosticPassport.summary && (
                  <p style={{ margin: 0, fontSize: '0.78rem', color: '#334155', lineHeight: 1.45 }}>
                    {aiDiagnosticPassport.summary}
                  </p>
                )}
                {aiDiagnosticPassport.observations?.length > 0 && (
                  <div style={{ fontSize: '0.76rem', color: '#1e3a8a' }}>
                    <strong>Observations:</strong> {aiDiagnosticPassport.observations.join(' · ')}
                  </div>
                )}
                {aiDiagnosticPassport.possibleCauses?.length > 0 && (
                  <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                    <strong>Likely Causes:</strong> {aiDiagnosticPassport.possibleCauses.join(' · ')}
                  </div>
                )}
                {aiDiagnosticPassport.safetyWarning && (
                  <div style={{ fontSize: '0.76rem', color: '#b91c1c', fontWeight: 700 }}>
                    ⚠ Safety: {aiDiagnosticPassport.safetyWarning}
                  </div>
                )}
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

            {isPetCategory && !isEmergencyMode && (
              <div style={{ padding: '14px', borderRadius: '14px', background: '#fdf2f8', border: '1px solid #fbcfe8', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <strong style={{ fontSize: '0.9rem', color: '#831843' }}>
                    Pet Details & Certificates (Shared with Worker)
                  </strong>
                  <Link to="/customer/pet-services" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#be185d', textDecoration: 'none' }}>
                    Manage Pet Hub →
                  </Link>
                </div>

                {pendingPetFlow && pendingPetFlow.serviceId === serviceDetail?.slug && (
                  <div style={{ background: '#fff', border: '1px solid #f9a8d4', borderRadius: '10px', padding: '8px 10px', fontSize: '0.78rem', color: '#334155' }}>
                    <strong style={{ color: '#9d174d', display: 'block' }}>{pendingPetFlow.flowLabel}</strong>
                    {pendingPetFlow.problemSummary}
                  </div>
                )}

                {petProfiles.length > 0 ? (
                  <div>
                    <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '4px' }}>
                      Select Pet Profile
                    </label>
                    <select
                      className="input-field"
                      value={activePetProfile?.id || ''}
                      onChange={(e) => handleSelectBookingPet(e.target.value)}
                    >
                      {petProfiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.petType}{p.breed ? ` (${p.breed})` : ''}{p.weightKg != null ? `, ${p.weightKg} kg` : ''}
                        </option>
                      ))}
                    </select>
                    {activePetProfile && (
                      <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '5px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {activePetProfile.age && <span><strong>Age:</strong> {activePetProfile.age}</span>}
                        {activePetProfile.allergies && <span style={{ color: '#9a3412' }}><strong>Allergies:</strong> {activePetProfile.allergies}</span>}
                        {activePetProfile.temperament && <span><strong>Habits:</strong> {activePetProfile.temperament}</span>}
                        {activePetProfile.specialNeeds && <span><strong>Special Needs:</strong> {activePetProfile.specialNeeds}</span>}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.76rem', color: '#64748b', background: '#fff', padding: '8px 10px', borderRadius: '8px', border: '1px dashed #f9a8d4' }}>
                    No saved pet profile yet. Add your pet details in Pet Hub so groomers/vets know allergies & habits automatically.
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>
                      Attached Certificates ({selectedPetDocIds.length})
                    </span>
                    <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#be185d', cursor: uploadingPetDoc ? 'wait' : 'pointer', textDecoration: 'underline' }}>
                      {uploadingPetDoc ? 'Uploading...' : '+ Upload Certificate (JPG/PNG/PDF)'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        disabled={uploadingPetDoc}
                        onChange={handleInlineBookingDocUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                  </div>
                  {petDocErr && <div style={{ fontSize: '0.74rem', color: '#b91c1c', marginBottom: '4px' }}>{petDocErr}</div>}
                  {petDocs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {petDocs.map((doc) => {
                        const checked = selectedPetDocIds.includes(doc.id);
                        return (
                          <label key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', background: '#fff', padding: '6px 8px', borderRadius: '8px', border: '1px solid #e2e8f0', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setPetDocsTouched(true);
                                setSelectedPetDocIds((prev) =>
                                  prev.includes(doc.id) ? prev.filter((id) => id !== doc.id) : [...prev, doc.id]
                                );
                              }}
                            />
                            <span style={{ flex: 1 }}>
                              <strong>{doc.title}</strong>
                              {doc.fileSizeBytes ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            <CustomerAddressSelector
              value={addressState}
              onChange={setAddressState}
              defaultContactName={sessionUser?.fullName || sessionUser?.name || ''}
              defaultContactPhone={sessionUser?.phone || ''}
            />
          </div>

          {/* RIGHT COLUMN: Mode Rules, Pricing Breakdown & Confirm */}
          <div className="gl gl-static" style={{ padding: '20px', borderRadius: '24px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, maxWidth: '100%' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--navy, #0B1E4F)' }}>
              {isEmergencyMode ? 'Emergency Direct Dispatch Summary' : 'Booking Mode & Plan Benefits'}
            </h3>

            {isEmergencyMode ? (
              <AlertBanner
                tone="er"
                title="Direct Admin Control Hub Routing"
                message="No FAST radius timer or plan restrictions. Admin immediately sees your location and dispatches the closest available worker directly."
              />
            ) : isQuoteFirst ? (
              <>
                <AlertBanner
                  tone="inf"
                  title="Quotation-First & Advance Protected (₹0 Now)"
                  message="Submit your needs for free. Your verified specialist will call you (numbers unlocked immediately), share an itemized quotation + advance %, and start ONLY after you approve & pay advance online. Quotations stay editable until the service finishes."
                />
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                    Preferred Service / Trip / Event Date & Time *
                  </label>
                  <input
                    type="datetime-local"
                    className="input-field"
                    value={scheduledLocal}
                    onChange={(e) => setScheduledLocal(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                {entitlement?.ultraFastUnlocked && (
                  <AlertBanner
                    tone="vi"
                    icon={HiOutlineSparkles}
                    message="Ultra FAST Privilege Active: You can request this ADVANCE-oriented service immediately!"
                  />
                )}

                <div style={{ display: 'grid', gap: '10px' }}>
                  <button
                    type="button"
                    disabled={!entitlement?.allowFast}
                    onClick={() => setBookingMode('FAST')}
                    className="gl"
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '20px',
                      cursor: entitlement?.allowFast ? 'pointer' : 'not-allowed',
                      opacity: entitlement?.allowFast ? 1 : 0.58,
                      border: bookingMode === 'FAST' && entitlement?.allowFast ? '2px solid var(--primary, #1646D6)' : undefined,
                      background: bookingMode === 'FAST' && entitlement?.allowFast ? 'rgba(22, 70, 214, 0.08)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, color: 'var(--navy, #0B1E4F)' }}>
                      <span><HiOutlineBolt style={{ verticalAlign: 'middle' }} /> FAST — Immediate Matching</span>
                      <StatusPill tone={entitlement?.allowFast ? 'ok' : 'sl'} label={entitlement?.allowFast ? 'Eligible' : 'Locked'} />
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.8rem', color: 'var(--ink-2, #4E5F85)' }}>
                      {entitlement?.allowFast
                        ? 'Matches nearest online specialist right away.'
                        : entitlement?.fastDeniedReason}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={!entitlement?.allowAdvance}
                    onClick={() => setBookingMode('ADVANCE')}
                    className="gl"
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '20px',
                      cursor: entitlement?.allowAdvance ? 'pointer' : 'not-allowed',
                      opacity: entitlement?.allowAdvance ? 1 : 0.58,
                      border: bookingMode === 'ADVANCE' && entitlement?.allowAdvance ? '2px solid var(--primary, #1646D6)' : undefined,
                      background: bookingMode === 'ADVANCE' && entitlement?.allowAdvance ? 'rgba(22, 70, 214, 0.08)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, color: 'var(--navy, #0B1E4F)' }}>
                      <span><HiOutlineCalendarDays style={{ verticalAlign: 'middle' }} /> ADVANCE — Scheduled Slot</span>
                      <StatusPill tone={entitlement?.allowAdvance ? 'ok' : 'sl'} label={entitlement?.allowAdvance ? 'Eligible' : 'Locked'} />
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '0.8rem', color: 'var(--ink-2, #4E5F85)' }}>
                      {entitlement?.allowAdvance
                        ? 'Pick a future slot. Pay deposit once specialist confirms.'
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

                {entitlement?.allowSeniorPreference && (
                  <div>
                    <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                      Worker Level Preference
                    </label>
                    <select
                      className="input-field"
                      value={preferredLevel}
                      onChange={(e) => setPreferredLevel(e.target.value)}
                    >
                      <option value="">Any Eligible Senior Specialist</option>
                      <option value="SENIOR">Priority Senior Specialist Only</option>
                    </select>
                  </div>
                )}
              </>
            )}

            {bookingMode === 'ADVANCE' ? (
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                  Advance Confirmation Payment Mode (Wallet: ₹{walletInfo.balance})
                </label>
                <div className="sc-pay-modes">
                  {[
                    { id: 'WALLET_DEMO', label: 'Wallet' },
                    { id: 'UPI_DEMO', label: 'UPI' },
                    { id: 'CARD_DEMO', label: 'Card' },
                  ].map((pm) => {
                    const active = preferredPaymentMode === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPreferredPaymentMode(pm.id)}
                        className={`chip gl sm ${active ? 'active' : ''}`}
                        style={{ justifyContent: 'center' }}
                      >
                        {pm.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.78rem', color: '#475569', lineHeight: 1.45 }}>
                <strong style={{ color: '#0f172a', display: 'block', marginBottom: '2px' }}>Pay after service completion</strong>
                ₹199 visiting fee applies only if cancelled after specialist arrival or inspection quote is declined. Final bill may update if you approve extra parts or labour.
              </div>
            )}

            {walletInfo.pendingDue > 0 && (
              <AlertBanner
                tone="er"
                title={`Pending Visiting Fee Due: ₹${walletInfo.pendingDue}`}
                message="Clear your pending visiting fee to book another service."
                action={
                  <Link to="/customer/pay/visiting-fee" className="pb sz-s" style={{ textDecoration: 'none' }}>
                    Pay ₹{walletInfo.pendingDue} Now →
                  </Link>
                }
              />
            )}

            {addressState.confirmed && (
              <AlertBanner
                tone="ok"
                title="Confirmed Address"
                message={formatStructuredAddress(addressState)}
              />
            )}

            {pricing && (
              <div style={{ borderTop: '1px solid var(--glass-edge)', paddingTop: '14px', fontSize: '0.88rem', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Base ({serviceTier === 'premium' ? 'Premium Pro' : 'Standard'})</span>
                  <strong>₹{pricing.baseAmount}</strong>
                </div>
                {pricing.requirementsDelta > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Package &amp; Add-ons Adjustment</span>
                    <strong>+₹{pricing.requirementsDelta}</strong>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1F6A4A' }}>
                  <span>{plan?.name} Plan Discount ({entitlement?.discountPct}%)</span>
                  <strong>-₹{pricing.discountAmount}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Platform Fee ({entitlement?.platformFeePct}%)</span>
                  <strong>₹{pricing.platformFee}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.15rem', fontWeight: 800, borderTop: '1px dashed var(--glass-edge)', paddingTop: '8px', color: 'var(--navy, #0B1E4F)' }}>
                  <span>Total Estimate</span>
                  <span>₹{pricing.totalAmount}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: 'var(--ink-2, #4E5F85)' }}>
                  <HiOutlineShieldCheck />
                  <span>{entitlement?.warrantyDays}-day service warranty · Transparent upfront pricing</span>
                </div>
              </div>
            )}

            {submitError && <AlertBanner tone="er" message={submitError} />}

            <div className="sc-sticky-mobile-submit">
              <button
                type="submit"
                className={isEmergencyMode ? 'pb sos' : 'pb'}
                style={{ width: '100%' }}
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
                      ? 'Confirm & Dispatch Emergency Request'
                      : isQuoteFirst
                        ? 'Send Needs & Request Quotation (₹0 Now)'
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
