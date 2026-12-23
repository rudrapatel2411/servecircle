import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowPath,
  HiOutlineArrowRight,
  HiOutlineBriefcase,
  HiOutlineCamera,
  HiOutlineCheck,
  HiOutlineCheckCircle,
  HiOutlineClipboardDocumentCheck,
  HiOutlineHeart,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineShieldCheck,
  HiOutlineXMark,
} from 'react-icons/hi2';
import WorkerAccessGuard from './WorkerAccessGuard';
import SpecializedJobToolbar from './SpecializedJobToolbar';
import { useWorkerAuth } from './useWorkerAuth';
import {
  fetchWorkerJobsBundle,
  respondToJobRequest,
  updateWorkerJobStatus,
  uploadBookingProof,
  verifyWorkerOtp,
} from './workerApi';
import {
  PET_CARE_LOG_CATEGORIES,
  addPetCareLog,
  getChecklistForServiceType,
  preparePetFileForUpload,
  resolvePetServiceType,
  savePetVitals,
  updatePetChecklist,
  verifyPetDocumentOnBooking,
} from '../../utils/petApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import PetDetailsAndDocsCard from '../../components/PetDetailsAndDocsCard';
import { formatInr } from './workerHelpers';
import '../Dashboard.css';
import './WorkerPages.css';

const FILTER_TABS = [
  { id: 'all', label: 'All Pet Orders' },
  { id: 'pet-grooming', label: 'Grooming' },
  { id: 'vet-visit', label: 'Vet Checkup' },
  { id: 'pet-walking', label: 'Dog Walking' },
  { id: 'boarding', label: 'Boarding' },
  { id: 'training', label: 'Training' },
  { id: 'photography', label: 'Photography' },
  { id: 'pet-relocation', label: 'Relocation' },
  { id: 'aquarium-cleaning', label: 'Aquarium' },
];

const EMPTY_VITALS = {
  weightKg: '',
  temperatureC: '',
  heartRateBpm: '',
  coatCondition: '',
  earCondition: '',
  nailCondition: '',
  hydrationStatus: '',
  behaviorNote: '',
  advice: '',
  nextVaccineDueDate: '',
  syncToProfile: true,
};

function isPetBooking(item) {
  const catSlug = String(item?.category?.slug || '').toLowerCase();
  const catName = String(item?.category?.name || item?.categoryName || '').toLowerCase();
  const req = item?.serviceRequirements || {};
  return (
    catSlug === 'pet-services' ||
    catName.includes('pet') ||
    Boolean(req.petName || req.petProfileId || (Array.isArray(req.petDocuments) && req.petDocuments.length > 0))
  );
}

const WorkerPetServicesContent = () => {
  const { token, workerAccess } = useWorkerAuth();

  const [pendingRequests, setPendingRequests] = useState([]);
  const [assignedJobs, setAssignedJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [verifyBusyId, setVerifyBusyId] = useState(null);
  const [toast, setToast] = useState('');

  // Care Log form
  const [logCategory, setLogCategory] = useState('GENERAL');
  const [logNote, setLogNote] = useState('');
  const [logPhotoDataUrl, setLogPhotoDataUrl] = useState(null);
  const [logBusy, setLogBusy] = useState(false);

  // Vitals form
  const [showVitalsForm, setShowVitalsForm] = useState(false);
  const [vitalsForm, setVitalsForm] = useState(EMPTY_VITALS);
  const [vitalsBusy, setVitalsBusy] = useState(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3600);
  }, []);

  const loadOrders = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const bundle = await fetchWorkerJobsBundle(token);
      const pending = (bundle.pendingRequests || [])
        .filter((r) => isPetBooking(r) || Boolean(r.petSummary))
        .map((r) => ({
          ...r,
          id: r.bookingId,
          isPendingRequest: true,
          petTypeKey: r.petSummary?.petFlowType || resolvePetServiceType({ service: r.serviceName }),
        }));
      const assigned = (bundle.jobs || [])
        .filter(isPetBooking)
        .map((b) => ({
          ...b,
          isPendingRequest: false,
          petTypeKey: resolvePetServiceType(b),
        }));
      setPendingRequests(pending);
      setAssignedJobs(assigned);
      setSelectedId((prev) => {
        const allIds = [...pending, ...assigned].map((x) => x.id);
        return prev && allIds.includes(prev) ? prev : allIds[0] || null;
      });
    } catch (err) {
      showToast(err.message || 'Could not load pet orders');
    } finally {
      setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    loadOrders();
    if (!token) return undefined;
    const refresh = () => loadOrders();
    window.addEventListener('servecircle:worker-job-updated', refresh);
    const unsubs = [
      'booking:fast_request',
      'booking:advance_request',
      'booking:request_removed',
      'booking:status_updated',
      'booking:payment_updated',
    ].map((evt) => subscribeRealtimeEvent(evt, refresh));
    return () => {
      window.removeEventListener('servecircle:worker-job-updated', refresh);
      unsubs.forEach((u) => u());
    };
  }, [token, loadOrders]);

  const allOrders = useMemo(
    () => [...pendingRequests, ...assignedJobs],
    [pendingRequests, assignedJobs]
  );

  const filteredOrders = useMemo(
    () =>
      allOrders.filter(
        (item) => selectedTab === 'all' || item.petTypeKey === selectedTab
      ),
    [allOrders, selectedTab]
  );

  const currentOrder =
    filteredOrders.find((o) => o.id === selectedId) || filteredOrders[0] || null;

  useEffect(() => {
    if (!currentOrder || currentOrder.isPendingRequest) {
      setShowVitalsForm(false);
      return;
    }
    const existing = currentOrder.workflowState?.petVitals || {};
    setVitalsForm({
      weightKg: existing.weightKg != null ? String(existing.weightKg) : currentOrder.serviceRequirements?.petWeightKg != null ? String(currentOrder.serviceRequirements.petWeightKg) : '',
      temperatureC: existing.temperatureC || '',
      heartRateBpm: existing.heartRateBpm || '',
      coatCondition: existing.coatCondition || '',
      earCondition: existing.earCondition || '',
      nailCondition: existing.nailCondition || '',
      hydrationStatus: existing.hydrationStatus || '',
      behaviorNote: existing.behaviorNote || '',
      advice: existing.advice || '',
      nextVaccineDueDate: existing.nextVaccineDueDate ? String(existing.nextVaccineDueDate).slice(0, 10) : '',
      syncToProfile: true,
    });
  }, [currentOrder?.id]);

  const handleAcceptOrDecline = async (order, accept) => {
    setBusyId(order.id);
    try {
      const action = accept ? 'accept' : 'ignore';
      if (order.bookingMode === 'ADVANCE') {
        await respondToJobRequest(token, order.id, 'advance', {
          decision: accept ? 'ACCEPT' : 'REJECT',
        });
      } else {
        await respondToJobRequest(token, order.id, action);
      }
      showToast(accept ? 'Pet order accepted!' : 'Request dismissed.');
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleStageAction = async (order, stage) => {
    setBusyId(order.id);
    try {
      const res = await updateWorkerJobStatus(token, order.id, stage, {
        ...(stage === 'COMPLETED' ? { completionNotes: 'Completed via Pet Operations Cockpit' } : {}),
      });
      if (stage === 'COMPLETED') {
        showToast(
          res?.booking?.status === 'CLOSED'
            ? 'Payment Done! Pet order completed.'
            : 'Service marked finished — waiting for customer payment.'
        );
      } else {
        showToast(`Status updated to ${stage.replace('_', ' ')}.`);
      }
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Could not update booking status');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyOtp = async (bookingId, otp) => {
    setBusyId(bookingId);
    try {
      await verifyWorkerOtp(token, bookingId, String(otp || '').trim(), true);
      showToast('Start OTP verified & pet service started!');
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Invalid Start OTP');
    } finally {
      setBusyId(null);
    }
  };

  const handleProofUpload = async (bookingId, stage, imageUrl) => {
    setBusyId(bookingId);
    try {
      await uploadBookingProof(token, bookingId, {
        stage,
        imageUrl,
        caption: `Pet care ${stage.replace('_', ' ').toLowerCase()}`,
      });
      showToast(`${stage.replace('_', ' ')} photo uploaded!`);
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Proof upload failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyDocument = async (bookingId, docId, status, note) => {
    setVerifyBusyId(docId);
    try {
      await verifyPetDocumentOnBooking(bookingId, docId, { status, note }, token);
      showToast(
        status === 'VERIFIED_BY_WORKER'
          ? 'Certificate marked Verified & pet parent notified!'
          : 'Certificate flagged — pet parent notified.'
      );
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Could not verify certificate');
    } finally {
      setVerifyBusyId(null);
    }
  };

  const handleToggleChecklist = async (order, key) => {
    const prev = order.workflowState?.serviceChecklist || {};
    const nextVal = !prev[key];
    try {
      await updatePetChecklist(order.id, { [key]: nextVal }, token);
      setAssignedJobs((list) =>
        list.map((b) =>
          b.id === order.id
            ? {
                ...b,
                workflowState: {
                  ...(b.workflowState || {}),
                  serviceChecklist: { ...prev, [key]: nextVal },
                },
              }
            : b
        )
      );
      showToast(nextVal ? 'Care step checked ✓' : 'Care step unchecked');
    } catch (err) {
      showToast(err.message || 'Could not save checklist');
    }
  };

  const handleCareLogPhotoPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const prepared = await preparePetFileForUpload(file);
      if (prepared.mimeType === 'application/pdf') {
        showToast('Please attach a photo (JPG/PNG/WebP) for care check-ins.');
        return;
      }
      setLogPhotoDataUrl(prepared.fileDataUrl);
    } catch (err) {
      showToast(err.message || 'Invalid image');
    }
  };

  const handleAddCareLog = async (e) => {
    e.preventDefault();
    if (!currentOrder || currentOrder.isPendingRequest || !logNote.trim()) return;
    setLogBusy(true);
    try {
      await addPetCareLog(
        currentOrder.id,
        {
          category: logCategory,
          note: logNote.trim(),
          photoDataUrl: logPhotoDataUrl,
        },
        token
      );
      setLogNote('');
      setLogPhotoDataUrl(null);
      showToast('Care update logged & sent live to pet parent!');
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Could not send care update');
    } finally {
      setLogBusy(false);
    }
  };

  const handleSaveVitals = async (e) => {
    e.preventDefault();
    if (!currentOrder || currentOrder.isPendingRequest) return;
    setVitalsBusy(true);
    try {
      await savePetVitals(
        currentOrder.id,
        {
          weightKg: vitalsForm.weightKg ? Number(vitalsForm.weightKg) : null,
          temperatureC: vitalsForm.temperatureC.trim() || null,
          heartRateBpm: vitalsForm.heartRateBpm.trim() || null,
          coatCondition: vitalsForm.coatCondition.trim() || null,
          earCondition: vitalsForm.earCondition.trim() || null,
          nailCondition: vitalsForm.nailCondition.trim() || null,
          hydrationStatus: vitalsForm.hydrationStatus.trim() || null,
          behaviorNote: vitalsForm.behaviorNote.trim() || null,
          advice: vitalsForm.advice.trim() || null,
          nextVaccineDueDate: vitalsForm.nextVaccineDueDate || null,
          syncToProfile: Boolean(vitalsForm.syncToProfile),
        },
        token
      );
      setShowVitalsForm(false);
      showToast('Pet vitals & checkup report saved & shared with pet parent!');
      await loadOrders();
    } catch (err) {
      showToast(err.message || 'Could not save vitals');
    } finally {
      setVitalsBusy(false);
    }
  };

  const checklistItems = currentOrder
    ? getChecklistForServiceType(currentOrder.petTypeKey)
    : [];
  const checklistState =
    (!currentOrder?.isPendingRequest && currentOrder?.workflowState?.serviceChecklist) || {};

  return (
    <div className="worker-page">
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '16px',
            background: '#0f172a',
            color: '#fff',
            padding: '12px 18px',
            borderRadius: '12px',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
            fontWeight: 600,
            fontSize: '0.84rem',
            maxWidth: '340px',
          }}
        >
          <HiOutlineCheckCircle style={{ color: '#22c55e', fontSize: '1.2rem', flexShrink: 0 }} />
          <span>{toast}</span>
        </div>
      )}

      {/* Hero Header */}
      <div
        className="worker-hero-card"
        style={{
          background: 'linear-gradient(135deg, #be185d 0%, #831843 100%)',
          color: '#fff',
          padding: '22px 26px',
          borderRadius: '18px',
          marginBottom: '18px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.9, marginBottom: '4px' }}>
              Pet Care Operations Console
            </div>
            <h1 style={{ margin: 0, fontSize: '1.55rem', fontWeight: 800 }}>
              Pet Handler &amp; Vet Cockpit
            </h1>
            <p style={{ margin: '4px 0 0', opacity: 0.92, fontSize: '0.84rem' }}>
              View live pet profiles, verify uploaded certificates, record vitals &amp; share real-time care updates with pet parents.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={loadOrders}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.35)',
                background: 'rgba(255,255,255,0.16)',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              <HiOutlineArrowPath /> Refresh
            </button>
            <Link
              to="/worker/jobs"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '8px 14px',
                borderRadius: '10px',
                background: '#fff',
                color: '#9d174d',
                fontWeight: 800,
                fontSize: '0.8rem',
                textDecoration: 'none',
              }}
            >
              All Job Requests
            </Link>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px', marginBottom: '14px' }}>
        {FILTER_TABS.map((tab) => {
          const active = selectedTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedTab(tab.id)}
              style={{
                padding: '7px 14px',
                borderRadius: '10px',
                border: active ? '2px solid #db2777' : '1px solid #cbd5e1',
                background: active ? '#db2777' : '#fff',
                color: active ? '#fff' : '#475569',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="glass" style={{ padding: '40px', borderRadius: '16px', textAlign: 'center' }}>
          Loading live pet orders...
        </div>
      ) : filteredOrders.length === 0 ? (
        <div
          style={{
            background: '#fff',
            borderRadius: '18px',
            border: '1px dashed #cbd5e1',
            padding: '48px 24px',
            textAlign: 'center',
          }}
        >
          <HiOutlineBriefcase size={38} style={{ color: '#db2777', marginBottom: '10px' }} />
          <h3 style={{ margin: '0 0 6px', color: '#0f172a' }}>No live pet orders right now</h3>
          <p style={{ margin: '0 0 16px', color: '#64748b', fontSize: '0.86rem', maxWidth: '460px', marginLeft: 'auto', marginRight: 'auto' }}>
            {selectedTab === 'all'
              ? 'Go Online with fresh GPS to receive incoming Pet Grooming, Vet Checkup, Dog Walking, Boarding, Training & Relocation bookings with full pet details and uploaded certificates.'
              : 'No orders match this pet service category right now.'}
          </p>
          {selectedTab !== 'all' ? (
            <button type="button" onClick={() => setSelectedTab('all')} className="btn btn-primary btn-sm">
              Show All Pet Orders
            </button>
          ) : (
            <Link to="/worker/jobs" className="btn btn-primary btn-sm">
              Go to Live Job Requests
            </Link>
          )}
        </div>
      ) : (
        <div className="sc-cockpit-grid">
          {/* Left Queue */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#0f172a' }}>
                Pet Orders ({filteredOrders.length})
              </h3>
              <span style={{ fontSize: '0.72rem', background: '#fce7f3', color: '#be185d', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>
                Live DB
              </span>
            </div>

            {filteredOrders.map((item) => {
              const isSelected = currentOrder?.id === item.id;
              const petName = item.isPendingRequest
                ? item.petSummary?.petName || 'Pet'
                : item.serviceRequirements?.petName || 'Pet';
              const certCount = item.isPendingRequest
                ? item.petSummary?.documentCount || 0
                : Array.isArray(item.serviceRequirements?.petDocuments)
                  ? item.serviceRequirements.petDocuments.length
                  : 0;
              const payoutVal = item.isPendingRequest
                ? item.estimatedEarning || 0
                : item.earningLedger?.workerNetAmount ?? item.totalAmount ?? 0;

              return (
                <div
                  key={`${item.isPendingRequest ? 'p' : 'a'}-${item.id}`}
                  onClick={() => setSelectedId(item.id)}
                  style={{
                    background: '#fff',
                    border: isSelected ? '2px solid #db2777' : '1px solid #e2e8f0',
                    borderRadius: '14px',
                    padding: '14px',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 8px 20px -4px rgba(219, 39, 119, 0.18)' : 'none',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                    <span
                      style={{
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        color: item.isPendingRequest ? '#1d4ed8' : '#be185d',
                        background: item.isPendingRequest ? '#eff6ff' : '#fdf2f8',
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      {item.isPendingRequest ? 'Incoming Request' : item.status}
                    </span>
                    <strong style={{ color: '#16a34a', fontSize: '0.96rem' }}>
                      {formatInr(payoutVal)}
                    </strong>
                  </div>

                  <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a', marginBottom: '4px' }}>
                    {item.isPendingRequest
                      ? item.serviceName
                      : item.serviceRequirements?.petFlowLabel || item.service?.name}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                    <HiOutlineMapPin style={{ color: '#db2777', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.isPendingRequest ? item.approxLocation : item.address}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#475569', display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
                    <span>Pet: <strong>{petName}</strong></span>
                    <span>{certCount} cert(s)</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Operational Cockpit */}
          {currentOrder && (
            <div style={{ background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#be185d', marginBottom: '4px' }}>
                    {currentOrder.bookingCode} · {currentOrder.bookingMode}
                  </div>
                  <h2 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800, color: '#0f172a' }}>
                    {currentOrder.isPendingRequest
                      ? currentOrder.serviceName
                      : currentOrder.serviceRequirements?.petFlowLabel || currentOrder.service?.name}
                  </h2>
                  <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '4px' }}>
                    <HiOutlineMapPin style={{ verticalAlign: 'middle', color: '#db2777' }} />{' '}
                    {currentOrder.isPendingRequest ? currentOrder.approxLocation : currentOrder.address}
                  </div>
                </div>

                {/* Action buttons */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {currentOrder.isPendingRequest ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === currentOrder.id || !workerAccess?.canAccessIndependentJobs}
                        onClick={() => handleAcceptOrDecline(currentOrder, true)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '8px 16px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#16a34a',
                          color: '#fff',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineCheck /> Accept Order
                      </button>
                      <button
                        type="button"
                        disabled={busyId === currentOrder.id}
                        onClick={() => handleAcceptOrDecline(currentOrder, false)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '8px 14px',
                          borderRadius: '10px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#dc2626',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineXMark /> Decline
                      </button>
                    </>
                  ) : (
                    <>
                      {currentOrder.customer?.phone && (
                        <a
                          href={`tel:${String(currentOrder.customer.phone).replace(/[^0-9+]/g, '')}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '8px 14px',
                            borderRadius: '10px',
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            color: '#0f172a',
                            textDecoration: 'none',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                          }}
                        >
                          <HiOutlinePhone style={{ color: '#db2777' }} /> Call Parent
                        </a>
                      )}
                      {['ACCEPTED', 'CONFIRMED', 'ASSIGNED'].includes(currentOrder.status) && (
                        <button
                          type="button"
                          disabled={busyId === currentOrder.id}
                          onClick={() => handleStageAction(currentOrder, 'EN_ROUTE')}
                          className="btn btn-primary btn-sm"
                        >
                          Start Journey <HiOutlineArrowRight />
                        </button>
                      )}
                      {['ACCEPTED', 'CONFIRMED', 'ASSIGNED', 'EN_ROUTE'].includes(currentOrder.status) && (
                        <button
                          type="button"
                          disabled={busyId === currentOrder.id}
                          onClick={() => handleStageAction(currentOrder, 'ARRIVED')}
                          className="btn btn-outline btn-sm"
                        >
                          Mark Arrived (Send OTP)
                        </button>
                      )}
                      {currentOrder.status === 'IN_PROGRESS' && (
                        <button
                          type="button"
                          disabled={busyId === currentOrder.id}
                          onClick={() => handleStageAction(currentOrder, 'COMPLETED')}
                          style={{
                            padding: '8px 16px',
                            borderRadius: '10px',
                            border: 'none',
                            background: '#16a34a',
                            color: '#fff',
                            fontWeight: 700,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                          }}
                        >
                          Complete Service
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Pending Request Pet Summary (privacy-safe before accept) */}
              {currentOrder.isPendingRequest ? (
                <div style={{ padding: '16px', borderRadius: '14px', background: '#fdf2f8', border: '1px solid #fbcfe8', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: 800, color: '#831843', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineHeart /> Pet Summary (Full certificates &amp; vet contact unlock after accepting)
                  </div>
                  <div style={{ fontSize: '0.84rem', color: '#334155' }}>
                    <strong>Work Request:</strong> {currentOrder.workDescription}
                  </div>
                  {currentOrder.petSummary && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '0.8rem' }}>
                      <span><strong>Pet:</strong> {currentOrder.petSummary.petName}</span>
                      {currentOrder.petSummary.petType && <span><strong>Type:</strong> {currentOrder.petSummary.petType}</span>}
                      {currentOrder.petSummary.petBreed && <span><strong>Breed:</strong> {currentOrder.petSummary.petBreed}</span>}
                      {currentOrder.petSummary.petWeightKg != null && <span><strong>Weight:</strong> {currentOrder.petSummary.petWeightKg} kg</span>}
                      {currentOrder.petSummary.allergies && (
                        <span style={{ color: '#9a3412', fontWeight: 700 }}>
                          Allergies: {currentOrder.petSummary.allergies}
                        </span>
                      )}
                      {currentOrder.petSummary.specialNeeds && (
                        <span><strong>Special Needs:</strong> {currentOrder.petSummary.specialNeeds}</span>
                      )}
                      <span style={{ fontWeight: 700, color: '#be185d' }}>
                        {currentOrder.petSummary.documentCount} health certificate(s) attached
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* OTP & Before/After Proof Toolbar */}
                  <SpecializedJobToolbar
                    job={{
                      ...currentOrder,
                      isLiveBackend: true,
                      backendStatus: currentOrder.status,
                    }}
                    accentColor="#db2777"
                    busy={busyId === currentOrder.id}
                    onVerifyOtp={handleVerifyOtp}
                    onUploadProof={handleProofUpload}
                  />

                  {/* Full Pet Details, Safety Alerts, Package Info, Certificates & Care Timeline */}
                  <PetDetailsAndDocsCard
                    booking={currentOrder}
                    viewer="worker"
                    verifyBusyId={verifyBusyId}
                    onVerifyDocument={(docId, status, note) =>
                      handleVerifyDocument(currentOrder.id, docId, status, note)
                    }
                  />

                  {/* Tools Grid: Checklist + Live Care Update Logger */}
                  <div className="sc-responsive-2col">
                    {/* Service-specific Care Protocol Checklist */}
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: '14px', padding: '14px' }}>
                      <h4 style={{ margin: '0 0 10px', fontSize: '0.88rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <HiOutlineShieldCheck style={{ color: '#db2777' }} size={18} />
                        Care Protocol Checklist
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {checklistItems.map((item) => {
                          const checked = Boolean(checklistState[item.key]);
                          return (
                            <label
                              key={item.key}
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '8px',
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                                color: checked ? '#0f172a' : '#475569',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleChecklist(currentOrder, item.key)}
                                style={{ accentColor: '#db2777', marginTop: '2px' }}
                              />
                              <span style={{ fontWeight: checked ? 700 : 400 }}>{item.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Live Parent Care Log + Photo */}
                    <form onSubmit={handleAddCareLog} style={{ border: '1px solid #e2e8f0', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <HiOutlineClipboardDocumentCheck style={{ color: '#db2777' }} size={18} />
                        Send Live Care Update to Parent
                      </h4>
                      <select
                        className="input-field"
                        value={logCategory}
                        onChange={(e) => setLogCategory(e.target.value)}
                      >
                        {PET_CARE_LOG_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>{c.label}</option>
                        ))}
                      </select>
                      <textarea
                        rows={2}
                        className="input-field"
                        placeholder="e.g., Finished herbal bath, calm & playful. Drank water after walk."
                        value={logNote}
                        onChange={(e) => setLogNote(e.target.value)}
                      />
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <label className="sb gl sm sz-s" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <HiOutlineCamera size={15} />
                          {logPhotoDataUrl ? 'Change Photo' : 'Attach Photo'}
                          <input type="file" accept="image/*" onChange={handleCareLogPhotoPick} style={{ display: 'none' }} />
                        </label>
                        {logPhotoDataUrl && (
                          <img src={logPhotoDataUrl} alt="Care preview" style={{ width: '34px', height: '34px', borderRadius: '8px', objectFit: 'cover' }} />
                        )}
                        <button
                          type="submit"
                          disabled={logBusy || !logNote.trim()}
                          className="pb sz-s"
                          style={{ marginLeft: 'auto', background: '#db2777' }}
                        >
                          {logBusy ? 'Sending...' : 'Send Update'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Vitals & Checkup Report Recorder */}
                  <div style={{ border: '1px solid #bbf7d0', background: '#f0fdf4', borderRadius: '14px', padding: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <strong style={{ fontSize: '0.88rem', color: '#14532d' }}>
                        Pet Vitals &amp; Checkup Report (Shared with Parent)
                      </strong>
                      <button
                        type="button"
                        onClick={() => setShowVitalsForm((v) => !v)}
                        className="sb gl sm sz-s"
                      >
                        {showVitalsForm ? 'Hide Form' : currentOrder.workflowState?.petVitals ? 'Edit Vitals Report' : '+ Record Vitals / Advice'}
                      </button>
                    </div>
                    {showVitalsForm && (
                      <form onSubmit={handleSaveVitals} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '12px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            max="200"
                            className="input-field"
                            placeholder="Weight (kg)"
                            value={vitalsForm.weightKg}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, weightKg: e.target.value })}
                          />
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Temp (°C, e.g. 38.6)"
                            value={vitalsForm.temperatureC}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, temperatureC: e.target.value })}
                          />
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Pulse (bpm)"
                            value={vitalsForm.heartRateBpm}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, heartRateBpm: e.target.value })}
                          />
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Coat / Skin"
                            value={vitalsForm.coatCondition}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, coatCondition: e.target.value })}
                          />
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Ears"
                            value={vitalsForm.earCondition}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, earCondition: e.target.value })}
                          />
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Nails"
                            value={vitalsForm.nailCondition}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, nailCondition: e.target.value })}
                          />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
                          <input
                            type="text"
                            className="input-field"
                            placeholder="Hydration / Appetite"
                            value={vitalsForm.hydrationStatus}
                            onChange={(e) => setVitalsForm({ ...vitalsForm, hydrationStatus: e.target.value })}
                          />
                          <div>
                            <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#166534', display: 'block', marginBottom: '2px' }}>
                              Next Vaccine Due (optional)
                            </label>
                            <input
                              type="date"
                              className="input-field"
                              value={vitalsForm.nextVaccineDueDate}
                              onChange={(e) => setVitalsForm({ ...vitalsForm, nextVaccineDueDate: e.target.value })}
                            />
                          </div>
                        </div>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="Behavior observation during visit"
                          value={vitalsForm.behaviorNote}
                          onChange={(e) => setVitalsForm({ ...vitalsForm, behaviorNote: e.target.value })}
                        />
                        <textarea
                          rows={2}
                          className="input-field"
                          placeholder="After-care advice, diet recommendation, or follow-up reminder..."
                          value={vitalsForm.advice}
                          onChange={(e) => setVitalsForm({ ...vitalsForm, advice: e.target.value })}
                        />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: '#14532d', fontWeight: 600 }}>
                            <input
                              type="checkbox"
                              checked={vitalsForm.syncToProfile}
                              onChange={(e) => setVitalsForm({ ...vitalsForm, syncToProfile: e.target.checked })}
                            />
                            Sync weight &amp; next vaccine date to pet profile
                          </label>
                          <button type="submit" disabled={vitalsBusy} className="btn btn-primary btn-sm">
                            {vitalsBusy ? 'Saving...' : 'Save Vitals Report'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default function WorkerPetServices() {
  return (
    <WorkerAccessGuard capability="canAccessJobRequests" title="Pet Operations Locked">
      <WorkerPetServicesContent />
    </WorkerAccessGuard>
  );
}
