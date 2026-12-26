import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineMagnifyingGlass,
  HiOutlineFunnel,
  HiOutlineEye,
  HiOutlineCog6Tooth,
  HiOutlineCreditCard,
  HiOutlineBolt,
  HiOutlineShieldCheck,
  HiOutlineMapPin,
} from 'react-icons/hi2';
import {
  cancelCustomerBooking,
  dispatchWorkerToBooking,
  dispatchWorkerToManagerBooking,
  fetchAdminBookingDetail,
  fetchAdminBookings,
  fetchAdminCatalogConfig,
  fetchAdminConfigs,
  fetchAdminOpsHeatmap,
  fetchAdminPayments,
  fetchAdminReviews,
  fetchManagerBookingDetail,
  fetchManagerBookings,
  moderateAdminReview,
  refundDemoPayment,
  updateAdminConfig,
  updateAdminServiceConfig,
  updateAdminWithdrawalStatus,
  upsertAdminPlanEntitlement,
} from '../../utils/bookingApi';
import { playAlertSound, subscribeRealtimeEvent, triggerAlertVibration } from '../../utils/realtimeClient';
import LocationMapPicker from '../../components/LocationMapPicker';
import AdminDispatchRadarMap from '../../components/AdminDispatchRadarMap';
import { FareBreakdownCard, QuotationSummaryList } from '../../components/QuotationSummaryList';
import Pagination from '../../components/Pagination';
import { SkeletonList, SkeletonTable, StatusPill } from '../../components/ui';
import '../Dashboard.css';
import './AdminPages.css';

const AdminBookings = ({ mode = 'admin' }) => {
  const isManagerMode = mode === 'manager';
  const loadListApi = isManagerMode ? fetchManagerBookings : fetchAdminBookings;
  const loadDetailApi = isManagerMode ? fetchManagerBookingDetail : fetchAdminBookingDetail;
  const dispatchApi = isManagerMode ? dispatchWorkerToManagerBooking : dispatchWorkerToBooking;
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const focusBookingId = searchParams.get('bookingId');
  const urlStatusParam = searchParams.get('status');
  const [activeSection, setActiveSection] = useState('bookings'); // bookings | catalog | configs | payments
  const [toast, setToast] = useState('');

  // Tab 1: Bookings & Matching Diagnostics
  const [statusFilter, setStatusFilter] = useState(urlStatusParam || 'ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [showAllWorkersInDetail, setShowAllWorkersInDetail] = useState(false);
  const [dispatchingWorkerId, setDispatchingWorkerId] = useState('');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [bookings, setBookings] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [detailBundle, setDetailBundle] = useState(null);
  const [loadingBookings, setLoadingBookings] = useState(true);

  // Tab 2: Service & Subscription Entitlements
  const [catalogCfg, setCatalogCfg] = useState({ plans: [], services: [] });
  const [svcSearch, setSvcSearch] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Tab 3: PlatformConfig JSON
  const [configs, setConfigs] = useState([]);
  const [configDrafts, setConfigDrafts] = useState({});

  // Tab 4: Demo Payments, Withdrawals & Review Moderation
  const [payments, setPayments] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [reviews, setReviews] = useState([]);

  // Tab 5: Live Dispatch Radar & Demand Heatmap
  const [opsRadar, setOpsRadar] = useState(null);
  const [loadingRadar, setLoadingRadar] = useState(false);

  const showNotice = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadBookings = () => {
    setLoadingBookings(true);
    loadListApi({
      status: statusFilter,
      bookingMode: modeFilter,
      isEmergency: emergencyOnly,
      ...(isManagerMode && cityFilter === 'ALL' ? { city: 'ALL' } : {}),
      search: search.trim() || undefined,
    })
      .then((list) => {
        setBookings(list);
        const targetId = focusBookingId || list.find((item) => item.isEmergency && item.status === 'SEARCHING')?.id;
        if (targetId && !expandedId) {
          openAndInspectBooking(targetId);
        }
      })
      .catch(() => setBookings([]))
      .finally(() => setLoadingBookings(false));
  };

  useEffect(() => {
    if (urlStatusParam && urlStatusParam !== statusFilter) {
      setStatusFilter(urlStatusParam);
      setCurrentPage(1);
    }
  }, [urlStatusParam]);

  useEffect(() => {
    loadBookings();
  }, [statusFilter, modeFilter, emergencyOnly, cityFilter, focusBookingId]);

  useEffect(() => {
    const u1 = subscribeRealtimeEvent('booking:status_updated', () => {
      if (activeSection === 'bookings') loadBookings();
      if (activeSection === 'radar') handleLoadOpsRadar();
    });
    const u2 = subscribeRealtimeEvent('booking:emergency_request', (p) => {
      playAlertSound('URGENT');
      triggerAlertVibration('URGENT');
      showNotice(`🚨 NEW EMERGENCY REQUEST: ${p?.emergencyScenario || p?.serviceName || p?.bookingCode || ''}`);
      loadBookings();
      if (activeSection === 'radar') handleLoadOpsRadar();
      if (p?.bookingId) {
        openAndInspectBooking(p.bookingId);
      }
    });
    return () => {
      u1();
      u2();
    };
  }, [activeSection]);

  const openAndInspectBooking = async (bookingId) => {
    setExpandedId(bookingId);
    setDetailBundle(null);
    setShowAllWorkersInDetail(false);
    try {
      const detail = await loadDetailApi(bookingId);
      setDetailBundle(detail);
    } catch (err) {
      showNotice(err.message || 'Could not load booking diagnostics');
    }
  };

  const handleDispatchWorker = async (bookingId, worker, forceAssign = false) => {
    setDispatchingWorkerId(worker.workerProfileId);
    try {
      await dispatchApi(bookingId, {
        workerProfileId: worker.workerProfileId,
        forceAssign,
        adminNote: `Direct dispatch by ${isManagerMode ? 'Manager' : 'Admin'} (${worker.fullName})`,
      });
      showNotice(`Dispatched ${worker.fullName} (${worker.workerCode}) directly to customer!`);
      await loadBookings();
      setDetailBundle(await loadDetailApi(bookingId));
    } catch (err) {
      showNotice(err.message || 'Failed to dispatch worker');
    } finally {
      setDispatchingWorkerId('');
    }
  };

  const handleExpandBooking = async (bookingId) => {
    if (expandedId === bookingId) {
      setExpandedId(null);
      setDetailBundle(null);
      return;
    }
    setExpandedId(bookingId);
    setDetailBundle(null);
    try {
      const detail = await loadDetailApi(bookingId);
      setDetailBundle(detail);
    } catch (err) {
      showNotice(err.message || 'Could not load booking diagnostics');
    }
  };

  const handleLoadCatalogConfig = () => {
    setLoadingCatalog(true);
    fetchAdminCatalogConfig()
      .then((res) => setCatalogCfg({ plans: res.plans || [], services: res.services || [] }))
      .catch(() => {})
      .finally(() => setLoadingCatalog(false));
  };

  const handleLoadConfigs = () => {
    fetchAdminConfigs()
      .then((list) => {
        setConfigs(list);
        const drafts = {};
        for (const c of list) {
          drafts[c.key] = JSON.stringify(c.value, null, 2);
        }
        setConfigDrafts(drafts);
      })
      .catch(() => {});
  };

  const handleLoadPaymentsReviews = () => {
    fetchAdminPayments()
      .then((res) => {
        setPayments(Array.isArray(res) ? res : res?.payments || []);
        setWithdrawals(Array.isArray(res) ? [] : res?.withdrawals || []);
      })
      .catch(() => {});
    fetchAdminReviews().then(setReviews).catch(() => {});
  };

  const handleLoadOpsRadar = () => {
    setLoadingRadar(true);
    fetchAdminOpsHeatmap()
      .then((res) => setOpsRadar(res))
      .catch(() => {})
      .finally(() => setLoadingRadar(false));
  };

  useEffect(() => {
    if (activeSection === 'catalog') handleLoadCatalogConfig();
    if (activeSection === 'configs') handleLoadConfigs();
    if (activeSection === 'payments') handleLoadPaymentsReviews();
    if (activeSection === 'radar') handleLoadOpsRadar();
  }, [activeSection]);

  const filteredBookings = bookings.filter((b) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(b.bookingCode || '').toLowerCase().includes(q) ||
      String(b.service?.name || '').toLowerCase().includes(q) ||
      String(b.customer?.fullName || '').toLowerCase().includes(q)
    );
  });

  const filteredServices = (catalogCfg.services || []).filter((s) => {
    if (!svcSearch.trim()) return true;
    const q = svcSearch.trim().toLowerCase();
    return s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q) || s.category?.name?.toLowerCase().includes(q);
  });

  return (
    <div className="page-content" style={{ paddingBottom: '80px' }}>
      {toast && (
        <div className="sc-toast success">
          <span>{toast}</span>
        </div>
      )}

      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">
            {isManagerMode
              ? 'Manager Bookings & Done History'
              : t('adminExtra.bookingsHubTitle', 'Booking Engine & Plan Config Hub')}
          </h1>
          <p className="page-subtitle">
            {isManagerMode
              ? 'View all live, emergency, and completed/done bookings across all cities or your assigned city.'
              : t('adminExtra.bookingsHubSub', 'Monitor dispatch radius, worker matching, booking plans, and settlements.')}
          </p>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      {!isManagerMode && (
        <div className="tabs-bar" style={{ flexWrap: 'wrap' }}>
          <button className={`tab-btn ${activeSection === 'bookings' ? 'active' : ''}`} onClick={() => setActiveSection('bookings')}>
            <HiOutlineBolt /> Bookings & Matching Diagnostics
          </button>
          <button className={`tab-btn ${activeSection === 'catalog' ? 'active' : ''}`} onClick={() => setActiveSection('catalog')}>
            <HiOutlineShieldCheck /> Service & Plan Entitlements
          </button>
          <button className={`tab-btn ${activeSection === 'configs' ? 'active' : ''}`} onClick={() => setActiveSection('configs')}>
            <HiOutlineCog6Tooth /> Matching & Commercial Rules
          </button>
          <button className={`tab-btn ${activeSection === 'payments' ? 'active' : ''}`} onClick={() => setActiveSection('payments')}>
            <HiOutlineCreditCard /> Payments & Review Moderation
          </button>
          <button className={`tab-btn ${activeSection === 'radar' ? 'active' : ''}`} onClick={() => setActiveSection('radar')}>
            <HiOutlineMapPin /> {t('adminExtra.liveRadarTab', 'Live Dispatch Radar')}
          </button>
        </div>
      )}

      {/* SECTION 1: Bookings & Matching Diagnostics */}
      {activeSection === 'bookings' && (
        <>
          {bookings.some((b) => b.isEmergency && b.status === 'SEARCHING') && (
            <div
              className="gl gl-static"
              style={{
                padding: '16px 20px',
                marginBottom: '16px',
                background: 'linear-gradient(155deg, rgba(254, 242, 242, 0.85), rgba(255, 255, 255, 0.72))',
                borderColor: 'rgba(224, 53, 43, 0.3)',
                borderRadius: '22px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                <strong style={{ color: 'var(--emg)', fontSize: '0.96rem' }}>
                  🚨 Live Emergency Dispatch Queue ({bookings.filter((b) => b.isEmergency && b.status === 'SEARCHING').length} awaiting worker)
                </strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--er)' }}>
                  Select a request below to inspect live nearby workers & dispatch directly
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
                {bookings
                  .filter((b) => b.isEmergency && b.status === 'SEARCHING')
                  .map((eb) => (
                    <div
                      key={eb.id}
                      className="sk"
                      style={{
                        border: '1px solid rgba(224, 53, 43, 0.22)',
                        borderRadius: '14px',
                        padding: '12px 14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, color: 'var(--emg)', fontSize: '0.84rem' }}>
                          {eb.bookingCode} · {eb.emergencyScenario || eb.service?.name}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--ink)', marginTop: '2px' }}>
                          <strong>{eb.customer?.fullName}</strong> {eb.customer?.phone ? `· ${eb.customer.phone}` : ''}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--sub)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {eb.address}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="pb sos sz-s"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={() => openAndInspectBooking(eb.id)}
                      >
                        Dispatch Worker
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="tabs-bar" style={{ flexWrap: 'wrap', marginBottom: '12px' }}>
            {[
              { id: 'ALL', label: 'All Bookings' },
              { id: 'ACTIVE', label: 'Live / Active' },
              { id: 'DONE', label: 'Done (Completed & Closed)' },
              { id: 'CANCELLED', label: 'Cancelled' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`tab-btn ${statusFilter === pill.id ? 'active' : ''}`}
                onClick={() => {
                  setStatusFilter(pill.id);
                  setCurrentPage(1);
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="admin-toolbar" style={{ flexWrap: 'wrap' }}>
            <div className="search-input-wrap">
              <HiOutlineMagnifyingGlass className="search-icon" />
              <input
                type="text"
                className="search-input"
                placeholder="Search by booking code, service, customer..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
              />
            </div>
            <div className="filter-group" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={emergencyOnly ? 'pb sos sz-s' : 'sb gl sm sz-s'}
                style={emergencyOnly ? undefined : { color: 'var(--emg)' }}
                onClick={() => {
                  setEmergencyOnly((v) => !v);
                  setCurrentPage(1);
                }}
              >
                <HiOutlineFunnel size={14} /> 🚨 Emergency Only
              </button>
              {isManagerMode && (
                <select
                  className="filter-select"
                  value={cityFilter}
                  onChange={(e) => {
                    setCityFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                >
                  <option value="ALL">All Cities (Exhibition + Local)</option>
                  <option value="ASSIGNED">My Assigned City Only</option>
                </select>
              )}
              <select className="filter-select" value={modeFilter} onChange={(e) => { setModeFilter(e.target.value); setCurrentPage(1); }}>
                <option value="ALL">All Modes</option>
                <option value="FAST">FAST</option>
                <option value="ADVANCE">ADVANCE</option>
              </select>
              <select className="filter-select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}>
                <option value="ALL">All Statuses</option>
                <option value="DONE">Done (Completed &amp; Closed)</option>
                <option value="ACTIVE">Live / Active Only</option>
                {['SEARCHING', 'NO_WORKER_FOUND', 'PENDING_WORKER_ACCEPTANCE', 'AWAITING_PAYMENT', 'CONFIRMED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button type="button" className="btn btn-outline btn-sm" onClick={loadBookings}>
                Refresh
              </button>
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Mode / Plan</th>
                  <th>Service</th>
                  <th>Customer</th>
                  <th>Assigned Worker</th>
                  <th>Date &amp; Time</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {!loadingBookings &&
                  filteredBookings.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((b) => (
                    <Fragment key={b.id}>
                      <tr className={expandedId === b.id ? 'row-expanded' : ''} style={b.isEmergency ? { background: '#fff5f5' } : undefined}>
                        <td data-label="Code">
                          <strong>{b.bookingCode}</strong>
                          {b.isEmergency && (
                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#dc2626' }}>
                              🚨 EMERGENCY
                            </div>
                          )}
                        </td>
                        <td data-label="Mode / Plan">
                          {b.bookingMode}
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {b.subscriptionSnapshot?.planCode || 'FREE'}
                            {b.subscriptionSnapshot?.ultraFastUnlocked ? ' (Ultra FAST)' : ''}
                          </div>
                        </td>
                        <td data-label="Service">
                          <div>{b.service?.name}</div>
                          <small style={{ color: '#64748b' }}>{b.category?.name}</small>
                        </td>
                        <td data-label="Customer">{b.customer?.fullName}</td>
                        <td data-label="Worker">{b.assignedWorker?.user?.fullName || '—'}</td>
                        <td data-label="Date & Time" style={{ whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                          {new Date(b.scheduledStartAt || b.createdAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true,
                          })}
                        </td>
                        <td data-label="Total"><strong>₹{b.totalAmount}</strong></td>
                        <td data-label="Status"><StatusPill status={b.status} /></td>
                        <td data-label="Payment"><StatusPill status={b.paymentStatus} /></td>
                        <td data-label="Inspect">
                          <button type="button" className="btn-icon-sm" onClick={() => handleExpandBooking(b.id)}>
                            <HiOutlineEye />
                          </button>
                        </td>
                      </tr>
                      {expandedId === b.id && (
                        <tr className="detail-row">
                          <td colSpan={10} style={{ background: '#f8fafc', padding: '14px' }}>
                            <div className="sc-detail-expansion" style={{ position: 'sticky', left: 0, width: 'min(100%, calc(100vw - 44px))' }}>
                              {!detailBundle ? (
                                <SkeletonList rows={3} />
                              ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.84rem' }}>
                                {/* Side-by-Side Customer & Worker Detailed Cards */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '12px' }}>
                                  {/* Customer Details */}
                                  <div style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid #dbeafe', background: '#fff', display: 'grid', gap: '5px' }}>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                      Customer Details
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                      {detailBundle.booking.customer?.avatarUrl ? (
                                        <img
                                          src={detailBundle.booking.customer.avatarUrl}
                                          alt={detailBundle.booking.customer.fullName || 'Customer'}
                                          style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', border: '1px solid #bfdbfe' }}
                                        />
                                      ) : (
                                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#eff6ff', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                                          {(detailBundle.booking.customer?.fullName || 'C').slice(0, 1).toUpperCase()}
                                        </div>
                                      )}
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ fontWeight: 800, color: '#0f172a' }}>{detailBundle.booking.customer?.fullName || 'Customer'}</div>
                                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{detailBundle.booking.customer?.email || '—'}</div>
                                      </div>
                                    </div>
                                    {detailBundle.booking.customer?.phone && (
                                      <a href={`tel:${detailBundle.booking.customer.phone}`} style={{ color: '#1d4ed8', fontWeight: 700, textDecoration: 'none' }}>
                                        📞 {detailBundle.booking.customer.phone}
                                      </a>
                                    )}
                                    <div><strong>City:</strong> {detailBundle.booking.city || detailBundle.booking.customer?.city || '—'}</div>
                                    <div><strong>Address:</strong> {detailBundle.booking.address || '—'}</div>
                                    {detailBundle.booking.landmark && (
                                      <div><strong>Landmark:</strong> {detailBundle.booking.landmark}</div>
                                    )}
                                    <div><strong>Plan:</strong> {detailBundle.booking.subscriptionSnapshot?.planCode || 'FREE'} ({detailBundle.booking.bookingMode})</div>
                                  </div>

                                  {/* Worker Details */}
                                  <div style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid #d1fae5', background: '#fff', display: 'grid', gap: '5px' }}>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                      Assigned Worker Details
                                    </div>
                                    {detailBundle.booking.assignedWorker ? (
                                      <>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                          {detailBundle.booking.assignedWorker.user?.avatarUrl ? (
                                            <img
                                              src={detailBundle.booking.assignedWorker.user.avatarUrl}
                                              alt={detailBundle.booking.assignedWorker.user?.fullName || 'Worker'}
                                              style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', border: '1px solid #a7f3d0' }}
                                            />
                                          ) : (
                                            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#ecfdf5', color: '#047857', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                                              {(detailBundle.booking.assignedWorker.user?.fullName || 'W').slice(0, 1).toUpperCase()}
                                            </div>
                                          )}
                                          <div style={{ minWidth: 0 }}>
                                            <div style={{ fontWeight: 800, color: '#0f172a' }}>
                                              {detailBundle.booking.assignedWorker.user?.fullName || 'Worker'}{' '}
                                              <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>
                                                ({detailBundle.booking.assignedWorker.workerCode})
                                              </span>
                                            </div>
                                            <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{detailBundle.booking.assignedWorker.user?.email || '—'}</div>
                                          </div>
                                        </div>
                                        {detailBundle.booking.assignedWorker.user?.phone && (
                                          <a href={`tel:${detailBundle.booking.assignedWorker.user.phone}`} style={{ color: '#047857', fontWeight: 700, textDecoration: 'none' }}>
                                            📞 {detailBundle.booking.assignedWorker.user.phone}
                                          </a>
                                        )}
                                        <div>
                                          <strong>Rating:</strong> ⭐ {Number(detailBundle.booking.assignedWorker.ratingAvg || 5).toFixed(1)} ·{' '}
                                          {detailBundle.booking.assignedWorker.completedBookingsCount || 0} jobs done
                                        </div>
                                        <div><strong>City:</strong> {detailBundle.booking.assignedWorker.city || '—'}</div>
                                        <div>
                                          <strong>Status:</strong>{' '}
                                          {String(detailBundle.booking.assignedWorker.dutyStatus || 'offline').toUpperCase()} ·{' '}
                                          {detailBundle.booking.assignedWorker.socketConnected ? '🟢 Portal Live' : '⚪ Offline'}
                                        </div>
                                        {detailBundle.booking.otpRecord?.verifiedAt && (
                                          <div>
                                            <strong>Start OTP Verified:</strong>{' '}
                                            {new Date(detailBundle.booking.otpRecord.verifiedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })}
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <div style={{ color: '#64748b', padding: '12px 0' }}>No worker assigned yet.</div>
                                    )}
                                  </div>
                                </div>

                                {/* Service Scope & Timeline */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', padding: '12px 14px', borderRadius: '12px', border: '1px solid #e2e8f0', background: '#fff' }}>
                                  <div><strong>Service:</strong> {detailBundle.booking.service?.name} ({detailBundle.booking.category?.name})</div>
                                  <div><strong>Required Skill:</strong> {detailBundle.booking.requiredSkill?.name || 'Service Skill'}</div>
                                  <div><strong>Problem:</strong> {detailBundle.booking.problemDescription || '—'}</div>
                                  <div>
                                    <strong>Booked:</strong>{' '}
                                    {new Date(detailBundle.booking.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                  </div>
                                  {detailBundle.booking.scheduledStartAt && (
                                    <div>
                                      <strong>Scheduled:</strong>{' '}
                                      {new Date(detailBundle.booking.scheduledStartAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                    </div>
                                  )}
                                  {detailBundle.booking.startedAt && (
                                    <div>
                                      <strong>Started:</strong>{' '}
                                      {new Date(detailBundle.booking.startedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                    </div>
                                  )}
                                  {(detailBundle.booking.closedAt || detailBundle.booking.completedAt) && (
                                    <div>
                                      <strong>Completed:</strong>{' '}
                                      {new Date(detailBundle.booking.closedAt || detailBundle.booking.completedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                    </div>
                                  )}
                                  {detailBundle.booking.review?.rating && (
                                    <div>
                                      <strong>Customer Rating:</strong>{' '}
                                      <span style={{ color: '#d97706', fontWeight: 800 }}>
                                        {detailBundle.booking.review.rating}/5 ★
                                      </span>
                                      {detailBundle.booking.review.tipAmount > 0 ? ` · Tip ₹${detailBundle.booking.review.tipAmount}` : ''}
                                      {detailBundle.booking.review.comment ? ` — "${detailBundle.booking.review.comment}"` : ''}
                                    </div>
                                  )}
                                </div>

                                {/* Bill Breakdown & Extra-Work Quotations */}
                                <FareBreakdownCard booking={detailBundle.booking} compact />
                                {(detailBundle.booking.quotations || []).length > 0 && (
                                  <QuotationSummaryList quotations={detailBundle.booking.quotations} viewer="admin" compact />
                                )}

                                {typeof detailBundle.booking.latitude === 'number' && typeof detailBundle.booking.longitude === 'number' && (
                                  <div>
                                    <LocationMapPicker
                                      latitude={detailBundle.booking.latitude}
                                      longitude={detailBundle.booking.longitude}
                                      workerLocation={
                                        detailBundle.booking.assignedWorker?.latitude != null
                                          ? {
                                              latitude: detailBundle.booking.assignedWorker.latitude,
                                              longitude: detailBundle.booking.assignedWorker.longitude,
                                            }
                                          : null
                                      }
                                      height="180px"
                                      interactive={false}
                                      showRouteLine={Boolean(detailBundle.booking.assignedWorker?.latitude != null)}
                                      customerLabel="Customer Location"
                                      workerLabel={detailBundle.booking.assignedWorker?.user?.fullName || 'Assigned Worker'}
                                    />
                                  </div>
                                )}

                                <div style={{ padding: '0.85rem', borderRadius: '12px', border: '1px solid #e2e8f0', background: '#fff' }}>
                                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.6rem' }}>
                                    Service Before &amp; After Proof Photos ({detailBundle.booking.proofs?.length || 0})
                                  </div>
                                  {Array.isArray(detailBundle.booking.proofs) && detailBundle.booking.proofs.length > 0 ? (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '0.75rem' }}>
                                      {detailBundle.booking.proofs.map((proof) => (
                                        <a
                                          key={proof.id}
                                          href={proof.imageUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          style={{ display: 'block', borderRadius: '10px', overflow: 'hidden', border: '1px solid #cbd5e1', background: '#fff', textDecoration: 'none' }}
                                        >
                                          <img
                                            src={proof.imageUrl}
                                            alt={proof.stage}
                                            loading="lazy"
                                            style={{ width: '100%', height: '110px', objectFit: 'cover', display: 'block', background: '#f1f5f9' }}
                                          />
                                          <div style={{ padding: '6px 8px', fontSize: '0.7rem', color: '#334155' }}>
                                            <strong>{proof.stage.replace('_', ' ')}</strong>
                                            {proof.caption ? <div style={{ color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{proof.caption}</div> : null}
                                          </div>
                                        </a>
                                      ))}
                                    </div>
                                  ) : (
                                    <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                                      No before/after proof photos uploaded for this booking yet.
                                    </div>
                                  )}
                                </div>

                                {/* Live Related Workers & Eligibility Diagnostics — ONLY for Emergency or bookings needing dispatch */}
                                {(detailBundle.booking.isEmergency ||
                                  ['SEARCHING', 'NO_WORKER_FOUND', 'PENDING_WORKER_ACCEPTANCE', 'WORKER_REJECTED'].includes(detailBundle.booking.status)) && (
                                <>
                                {detailBundle.booking.matchingSession && (
                                  <div style={{ padding: '8px 12px', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8f0' }}>
                                    <strong>Matching Radar:</strong> {detailBundle.booking.matchingSession.status} · Stage{' '}
                                    {detailBundle.booking.matchingSession.currentStage} ({detailBundle.booking.matchingSession.currentRadiusKm} km)
                                  </div>
                                )}

                                {/* Worker Requests Sent */}
                                <div>
                                  <strong>Dispatched Worker Requests ({detailBundle.booking.workerRequests?.length || 0}):</strong>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                                    {(detailBundle.booking.workerRequests || []).map((wr) => (
                                      <div key={wr.id} style={{ padding: '6px 10px', borderRadius: '8px', background: '#fff', border: '1px solid #e2e8f0' }}>
                                        <strong>{wr.workerProfile?.user?.fullName}</strong> ({wr.workerProfile?.workerCode}) —{' '}
                                        <span style={{ fontWeight: 700 }}>{wr.status}</span> · Stage {wr.stageNumber}{' '}
                                        {wr.distanceKm != null ? `(${wr.distanceKm.toFixed(1)} km)` : ''}
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                {/* Live Related Workers — Direct Dispatch Roster */}
                                <div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                                    <strong>
                                      {detailBundle.booking.isEmergency
                                        ? '🚨 Live Related Workers — Direct Emergency Dispatch:'
                                        : 'Live Related Workers & Eligibility Diagnostics:'}
                                    </strong>
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-sm"
                                      onClick={() => setShowAllWorkersInDetail((v) => !v)}
                                    >
                                      {showAllWorkersInDetail ? 'Show Matching Service Workers Only' : 'Show All Workers'}
                                    </button>
                                  </div>
                                  <div style={{ maxHeight: '290px', overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: '12px', background: '#fff' }}>
                                    {(() => {
                                      const allDiag = (detailBundle.workerDiagnostics || []).filter(
                                        (wd) => wd.skillLevel === 'SENIOR' || detailBundle.booking.assignedWorkerId === wd.workerProfileId
                                      );
                                      const relatedOnly = allDiag.filter((wd) => wd.hasExactSkill || wd.hasCategorySkill);
                                      const rows = showAllWorkersInDetail || relatedOnly.length === 0 ? allDiag : relatedOnly;
                                      return rows.map((wd) => {
                                        const isAlreadyAssigned = detailBundle.booking.assignedWorkerId === wd.workerProfileId;
                                        const canDispatchStage = !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(detailBundle.booking.status);
                                        const needsForce = wd.isOccupied && !isAlreadyAssigned;
                                        return (
                                          <div
                                            key={wd.workerProfileId}
                                            style={{
                                              padding: '10px 14px',
                                              borderBottom: '1px solid var(--gb2)',
                                              display: 'flex',
                                              justifyContent: 'space-between',
                                              alignItems: 'center',
                                              gap: '12px',
                                              flexWrap: 'wrap',
                                              background: isAlreadyAssigned
                                                ? 'rgba(22, 163, 74, 0.08)'
                                                : wd.hasExactSkill
                                                ? 'rgba(255, 255, 255, 0.56)'
                                                : 'rgba(235, 242, 252, 0.42)',
                                            }}
                                          >
                                            <div style={{ minWidth: '240px', flex: 1 }}>
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                <strong style={{ color: 'var(--ink)' }}>{wd.fullName}</strong>
                                                <span style={{ fontSize: '0.74rem', color: 'var(--sub)' }}>({wd.workerCode})</span>
                                                <span className={`pl pill ${wd.skillLevel === 'SENIOR' ? 's-in' : 's-wn'}`}>
                                                  {wd.skillLevel || 'GENERAL'}{wd.matchedSkillName ? ` · ${wd.matchedSkillName}` : ''}
                                                </span>
                                                <span className={`pl pill ${wd.dutyStatus === 'online' ? 's-ok' : 's-def'}`}>
                                                  {String(wd.dutyStatus || 'offline').toUpperCase()}
                                                </span>
                                                <span
                                                  style={{
                                                    fontSize: '0.68rem',
                                                    fontWeight: 700,
                                                    color: wd.isOccupied ? 'var(--er)' : 'var(--ok)',
                                                  }}
                                                >
                                                  {wd.isOccupied ? 'Occupied' : 'Free'}
                                                </span>
                                              </div>
                                              <div style={{ fontSize: '0.76rem', color: 'var(--sub)', marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                                                {wd.phone && (
                                                  <a href={`tel:${wd.phone}`} style={{ color: 'var(--blue)', fontWeight: 700, textDecoration: 'none' }}>
                                                    📞 {wd.phone}
                                                  </a>
                                                )}
                                                <span>📍 {wd.city}</span>
                                                <span>
                                                  {wd.distanceKm != null ? `${wd.distanceKm.toFixed(2)} km · ETA ~${wd.etaMin} min` : 'GPS pending'}
                                                </span>
                                                <span>{wd.socketConnected ? '🟢 Portal Live' : '⚪ Portal Offline'}</span>
                                                <span>⭐ {Number(wd.ratingAvg || 5).toFixed(1)} ({wd.completedBookingsCount || 0} jobs)</span>
                                              </div>
                                              {!wd.eligibleNow && wd.reasons?.length > 0 && (
                                                <div style={{ fontSize: '0.72rem', color: 'var(--wn)', marginTop: '2px' }}>
                                                  Note: {wd.reasons.join(' | ')}
                                                </div>
                                              )}
                                            </div>
                                            <div>
                                              {isAlreadyAssigned ? (
                                                <span className="pl pill s-ok">Assigned Now</span>
                                              ) : canDispatchStage ? (
                                                <button
                                                  type="button"
                                                  className={detailBundle.booking.isEmergency ? 'pb sos sz-s' : 'pb sz-s'}
                                                  disabled={dispatchingWorkerId === wd.workerProfileId}
                                                  onClick={() => handleDispatchWorker(b.id, wd, needsForce)}
                                                >
                                                  {dispatchingWorkerId === wd.workerProfileId
                                                    ? 'Dispatching...'
                                                    : needsForce
                                                    ? 'Force Dispatch'
                                                    : 'Dispatch Worker'}
                                                </button>
                                              ) : null}
                                            </div>
                                          </div>
                                        );
                                      });
                                    })()}
                                  </div>
                                </div>
                                </>
                                )}

                                {/* Admin Actions: Cancel */}
                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  {!['COMPLETED', 'CLOSED', 'CANCELLED'].includes(detailBundle.booking.status) && (
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-sm"
                                      style={{ color: '#b91c1c', borderColor: '#fecaca' }}
                                      onClick={async () => {
                                        await cancelCustomerBooking(b.id, 'Cancelled by Admin');
                                        showNotice(`Cancelled ${b.bookingCode}`);
                                        loadBookings();
                                      }}
                                    >
                                      Admin Cancel Booking
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
              </tbody>
            </table>
          </div>

          {filteredBookings.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalItems={filteredBookings.length}
              pageSize={pageSize}
              pageSizeOptions={[10, 20, 50]}
              onPageChange={(p) => { setCurrentPage(p); setExpandedId(null); }}
              onPageSizeChange={(s) => { setPageSize(s); setCurrentPage(1); }}
              itemName="bookings"
            />
          )}
        </>
      )}

      {/* SECTION 2: Service & Subscription Entitlements */}
      {activeSection === 'catalog' && (
        <div className="card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0 }}>Service Modes & Plan-Wise Entitlements</h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-3)' }}>
                Control service default modes and per-plan overrides (including Ultra FAST unlocks on ADVANCE-oriented services).
              </p>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                className="input-field"
                style={{ maxWidth: '280px' }}
                placeholder="Filter catalog services..."
                value={svcSearch}
                onChange={(e) => setSvcSearch(e.target.value)}
              />
              <Link to="/admin/services" className="pb sz-s" style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}>
                + Add / Edit Services →
              </Link>
            </div>
          </div>

          {loadingCatalog ? (
            <SkeletonTable rows={5} columns={5} />
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table sc-table-cards">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Category / Skill</th>
                    <th>Default</th>
                    <th>FAST</th>
                    <th>ADVANCE</th>
                    <th>Plan Overrides (e.g. ULTRA FAST Unlock)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredServices.slice(0, 30).map((svc) => {
                    const ultraPlan = catalogCfg.plans.find((p) => p.code === 'ULTRA');
                    const ultraOverride = (svc.planEntitlements || []).find((e) => e.planId === ultraPlan?.id);
                    const isUltraFastOn = Boolean(ultraOverride?.allowFast && ultraOverride?.ultraFastUnlocked);

                    return (
                      <tr key={svc.id}>
                        <td data-label="Service">
                          <strong>{svc.name}</strong>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{svc.slug} · ₹{svc.basePrice}</div>
                        </td>
                        <td data-label="Category">{svc.category?.name}</td>
                        <td data-label="Default">{svc.defaultBookingMode}</td>
                        <td data-label="FAST">
                          <button
                            type="button"
                            className={`btn btn-sm ${svc.allowFast ? 'btn-primary' : 'btn-outline'}`}
                            onClick={async () => {
                              await updateAdminServiceConfig(svc.id, { allowFast: !svc.allowFast });
                              handleLoadCatalogConfig();
                              showNotice(`Updated ${svc.name} default FAST flag.`);
                            }}
                          >
                            {svc.allowFast ? 'Enabled' : 'Disabled'}
                          </button>
                        </td>
                        <td data-label="ADVANCE">
                          <button
                            type="button"
                            className={`btn btn-sm ${svc.allowAdvance ? 'btn-primary' : 'btn-outline'}`}
                            onClick={async () => {
                              await updateAdminServiceConfig(svc.id, { allowAdvance: !svc.allowAdvance });
                              handleLoadCatalogConfig();
                              showNotice(`Updated ${svc.name} default ADVANCE flag.`);
                            }}
                          >
                            {svc.allowAdvance ? 'Enabled' : 'Disabled'}
                          </button>
                        </td>
                        <td data-label="Plan Override">
                          {ultraPlan && (
                            <button
                              type="button"
                              className={`btn btn-sm ${isUltraFastOn ? 'btn-primary' : 'btn-outline'}`}
                              onClick={async () => {
                                await upsertAdminPlanEntitlement({
                                  planId: ultraPlan.id,
                                  serviceId: svc.id,
                                  canAccessService: true,
                                  allowFast: !isUltraFastOn,
                                  allowAdvance: svc.allowAdvance,
                                  ultraFastUnlocked: !isUltraFastOn,
                                });
                                handleLoadCatalogConfig();
                                showNotice(`Updated Ultra FAST override for ${svc.name}`);
                              }}
                            >
                              {isUltraFastOn ? 'Ultra FAST: ON' : 'Ultra FAST: OFF'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: Configurable Matching & Commercial Configs */}
      {activeSection === 'configs' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '16px' }}>
          {configs.map((cfg) => (
            <div key={cfg.key} className="card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong style={{ fontSize: '1rem' }}>{cfg.key}</strong>
                {cfg.isDemoSetting && <span className="badge badge-warning">DEFAULT</span>}
              </div>
              <p style={{ margin: '0 0 10px', fontSize: '0.82rem', color: 'var(--ink-3)' }}>{cfg.description}</p>
              <textarea
                rows={9}
                className="input-field"
                style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}
                value={configDrafts[cfg.key] || ''}
                onChange={(e) => setConfigDrafts((d) => ({ ...d, [cfg.key]: e.target.value }))}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ marginTop: '10px' }}
                onClick={async () => {
                  try {
                    const parsed = JSON.parse(configDrafts[cfg.key]);
                    await updateAdminConfig(cfg.key, parsed);
                    showNotice(`Saved ${cfg.key} configuration.`);
                    handleLoadConfigs();
                  } catch (err) {
                    showNotice(err.message || 'Invalid JSON syntax');
                  }
                }}
              >
                Save Config JSON
              </button>
            </div>
          ))}
        </div>
      )}

      {/* SECTION 4: Demo Payments & Review Moderation */}
      {activeSection === 'payments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="card" style={{ padding: '20px' }}>
            <h3 style={{ marginTop: 0 }}>Payments &amp; Refunds</h3>
            <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Booking</th>
                  <th>Method / Purpose</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Reference"><strong>{p.referenceCode}</strong></td>
                    <td data-label="Booking">{p.booking?.bookingCode}</td>
                    <td data-label="Method">{p.method} · {p.purpose}</td>
                    <td data-label="Amount">₹{p.amount}</td>
                    <td data-label="Status"><span className={`pl pill ${p.status === 'SUCCEEDED' ? 's-ok' : 's-wn'}`}>{p.status}</span></td>
                    <td data-label="Action">
                      {p.status === 'SUCCEEDED' && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={async () => {
                            await refundDemoPayment(p.id, 'Admin Demo Refund');
                            showNotice(`Refunded demo payment ${p.referenceCode}`);
                            handleLoadPaymentsReviews();
                          }}
                        >
                          Refund Payment
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: '20px' }}>
                      No payment transactions logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <h3 style={{ marginTop: 0 }}>Worker Demo Withdrawals</h3>
            <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Ref / UTR</th>
                  <th>Worker</th>
                  <th>Destination</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td data-label="Ref / UTR">
                      <strong>{w.withdrawalCode}</strong>
                      {w.utrNumber && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--ink-3)', fontFamily: 'monospace' }}>
                          {w.utrNumber}
                        </div>
                      )}
                    </td>
                    <td data-label="Worker">
                      {w.workerProfile?.user?.fullName || 'Worker'} ({w.workerProfile?.workerCode || ''})
                    </td>
                    <td data-label="Destination">{w.destinationMasked}</td>
                    <td data-label="Amount"><strong>₹{w.amount}</strong></td>
                    <td data-label="Status">
                      <span className={`pl pill ${w.status === 'COMPLETED' ? 's-ok' : w.status === 'FAILED' ? 's-er' : 's-wn'}`}>
                        {w.status}
                      </span>
                    </td>
                    <td data-label="Action">
                      {(w.status === 'PENDING' || w.status === 'PROCESSING') && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              await updateAdminWithdrawalStatus(w.id, { status: 'COMPLETED' });
                              showNotice(`Settled demo withdrawal ${w.withdrawalCode}`);
                              handleLoadPaymentsReviews();
                            }}
                          >
                            Settle
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={async () => {
                              await updateAdminWithdrawalStatus(w.id, {
                                status: 'FAILED',
                                failureReason: 'Rejected during admin demo settlement review',
                              });
                              showNotice(`Marked ${w.withdrawalCode} failed (balance restored).`);
                              handleLoadPaymentsReviews();
                            }}
                          >
                            Fail
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {withdrawals.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: '20px' }}>
                      No worker demo withdrawal requests yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <h3 style={{ marginTop: 0 }}>Booking Reviews Moderation</h3>
            <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Customer → Worker</th>
                  <th>Rating</th>
                  <th>Comment</th>
                  <th>Moderation</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Booking">{r.booking?.bookingCode}</td>
                    <td data-label="Participants">{r.customer?.fullName} → {r.workerProfile?.user?.fullName}</td>
                    <td data-label="Rating"><strong>{r.rating} ★</strong></td>
                    <td data-label="Comment">{r.comment || '—'}</td>
                    <td data-label="Moderation">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={async () => {
                          await moderateAdminReview(r.id, !r.isModerated, r.isModerated ? 'Restored by Admin' : 'Flagged by Admin');
                          showNotice(r.isModerated ? 'Review restored.' : 'Review hidden by Admin.');
                          handleLoadPaymentsReviews();
                        }}
                      >
                        {r.isModerated ? 'Unhide Review' : 'Moderate / Hide'}
                      </button>
                    </td>
                  </tr>
                ))}
                {reviews.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: '20px' }}>
                      No booking reviews yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: Live Dispatch Radar & Demand Heatmap */}
      {!isManagerMode && activeSection === 'radar' && (
        <div style={{ display: 'grid', gap: '16px' }}>
          <div className="card" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0 }}>{t('adminExtra.liveRadarTitle', 'Live Dispatch Radar & Demand Heatmap')}</h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--ink-3)' }}>
                  Real-time GPS positions of approved pros, active matching radius rings (4 → 8 → 15 km), and unmet-demand zones.
                </p>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleLoadOpsRadar} disabled={loadingRadar}>
                {loadingRadar ? t('common.loading', 'Refreshing...') : t('adminExtra.refreshRadar', 'Refresh Radar')}
              </button>
            </div>

            {opsRadar?.summary && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', marginBottom: '14px' }}>
                <div className="sk" style={{ padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>Searching Now</div>
                  <strong style={{ fontSize: '1.15rem', color: '#2563eb' }}>{opsRadar.summary.searching}</strong>
                </div>
                <div className="sk" style={{ padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>Emergency Open</div>
                  <strong style={{ fontSize: '1.15rem', color: '#dc2626' }}>{opsRadar.summary.emergencyOpen}</strong>
                </div>
                <div className="sk" style={{ padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>Workers Online/Ready</div>
                  <strong style={{ fontSize: '1.15rem', color: '#16a34a' }}>{opsRadar.summary.workersOnline}</strong>
                </div>
                <div className="sk" style={{ padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>Active In Execution</div>
                  <strong style={{ fontSize: '1.15rem', color: '#0f766e' }}>{opsRadar.summary.activeExecution}</strong>
                </div>
                <div className="sk" style={{ padding: '10px 12px', borderRadius: '12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>Unmet Demand (7d)</div>
                  <strong style={{ fontSize: '1.15rem', color: '#b91c1c' }}>{opsRadar.summary.noWorkerFound}</strong>
                </div>
              </div>
            )}

            <AdminDispatchRadarMap
              data={opsRadar}
              onInspectBooking={(id) => {
                setActiveSection('bookings');
                openAndInspectBooking(id);
              }}
            />
          </div>

          {Array.isArray(opsRadar?.cityHotspots) && opsRadar.cityHotspots.length > 0 && (
            <div className="card" style={{ padding: '18px' }}>
              <h3 style={{ marginTop: 0, marginBottom: '10px' }}>City Demand vs Supply Breakdown</h3>
              <div className="sc-table-scroll">
                <table className="data-table sc-table-cards">
                  <thead>
                    <tr>
                      <th>City</th>
                      <th>Recent Bookings (24h/7d)</th>
                      <th>Unmet Demand (No Worker Found)</th>
                      <th>Alert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {opsRadar.cityHotspots.map((ch) => (
                      <tr key={ch.city}>
                        <td data-label="City"><strong>{ch.city}</strong></td>
                        <td data-label="Bookings">{ch.bookings24h}</td>
                        <td data-label="Unmet">{ch.unmetDemand}</td>
                        <td data-label="Alert">
                          {ch.unmetDemand > 0 ? (
                            <span className="pill s-danger">Needs Worker Supply</span>
                          ) : (
                            <span className="pill s-ok">Balanced</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminBookings;
