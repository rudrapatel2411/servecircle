import { Fragment, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineMagnifyingGlass,
  HiOutlineFunnel,
  HiOutlineEye,
  HiOutlineCog6Tooth,
  HiOutlineCreditCard,
  HiOutlineBolt,
  HiOutlineShieldCheck,
} from 'react-icons/hi2';
import {
  cancelCustomerBooking,
  fetchAdminBookingDetail,
  fetchAdminBookings,
  fetchAdminCatalogConfig,
  fetchAdminConfigs,
  fetchAdminPayments,
  fetchAdminReviews,
  moderateAdminReview,
  pairJuniorToBooking,
  refundDemoPayment,
  updateAdminConfig,
  updateAdminServiceConfig,
  upsertAdminPlanEntitlement,
} from '../../utils/bookingApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import Pagination from '../../components/Pagination';
import '../Dashboard.css';
import './AdminPages.css';

const AdminBookings = () => {
  const { t } = useTranslation();
  const [activeSection, setActiveSection] = useState('bookings'); // bookings | catalog | configs | payments
  const [toast, setToast] = useState('');

  // Tab 1: Bookings & Matching Diagnostics
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [bookings, setBookings] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [detailBundle, setDetailBundle] = useState(null);
  const [juniorSelection, setJuniorSelection] = useState('');
  const [loadingBookings, setLoadingBookings] = useState(true);

  // Tab 2: Service & Subscription Entitlements
  const [catalogCfg, setCatalogCfg] = useState({ plans: [], services: [] });
  const [svcSearch, setSvcSearch] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Tab 3: PlatformConfig JSON
  const [configs, setConfigs] = useState([]);
  const [configDrafts, setConfigDrafts] = useState({});

  // Tab 4: Demo Payments & Review Moderation
  const [payments, setPayments] = useState([]);
  const [reviews, setReviews] = useState([]);

  const showNotice = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadBookings = () => {
    setLoadingBookings(true);
    fetchAdminBookings({
      status: statusFilter,
      bookingMode: modeFilter,
      search: search.trim() || undefined,
    })
      .then(setBookings)
      .catch(() => setBookings([]))
      .finally(() => setLoadingBookings(false));
  };

  useEffect(() => {
    loadBookings();
  }, [statusFilter, modeFilter]);

  useEffect(() => {
    const unsub = subscribeRealtimeEvent('booking:status_updated', () => {
      if (activeSection === 'bookings') loadBookings();
    });
    return () => unsub();
  }, [activeSection]);

  const handleExpandBooking = async (bookingId) => {
    if (expandedId === bookingId) {
      setExpandedId(null);
      setDetailBundle(null);
      return;
    }
    setExpandedId(bookingId);
    setDetailBundle(null);
    try {
      const detail = await fetchAdminBookingDetail(bookingId);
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
    fetchAdminPayments().then(setPayments).catch(() => {});
    fetchAdminReviews().then(setReviews).catch(() => {});
  };

  useEffect(() => {
    if (activeSection === 'catalog') handleLoadCatalogConfig();
    if (activeSection === 'configs') handleLoadConfigs();
    if (activeSection === 'payments') handleLoadPaymentsReviews();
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
          <h1 className="page-title">{t('admin.bookings', 'Booking Engine & Plan Config Hub')}</h1>
          <p className="page-subtitle">
            Inspect live matching radius stages, per-worker eligibility diagnostics, service/plan entitlements, and demo settlements.
          </p>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <div className="tabs-bar" style={{ flexWrap: 'wrap' }}>
        <button className={`tab-btn ${activeSection === 'bookings' ? 'active' : ''}`} onClick={() => setActiveSection('bookings')}>
          <HiOutlineBolt /> Bookings & Matching Diagnostics
        </button>
        <button className={`tab-btn ${activeSection === 'catalog' ? 'active' : ''}`} onClick={() => setActiveSection('catalog')}>
          <HiOutlineShieldCheck /> Service & Plan Entitlements
        </button>
        <button className={`tab-btn ${activeSection === 'configs' ? 'active' : ''}`} onClick={() => setActiveSection('configs')}>
          <HiOutlineCog6Tooth /> Matching & Commercial Rules (Demo)
        </button>
        <button className={`tab-btn ${activeSection === 'payments' ? 'active' : ''}`} onClick={() => setActiveSection('payments')}>
          <HiOutlineCreditCard /> Demo Payments & Review Moderation
        </button>
      </div>

      {/* SECTION 1: Bookings & Matching Diagnostics */}
      {activeSection === 'bookings' && (
        <>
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
            <div className="filter-group">
              <HiOutlineFunnel />
              <select className="filter-select" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
                <option value="ALL">All Modes</option>
                <option value="FAST">FAST</option>
                <option value="ADVANCE">ADVANCE</option>
              </select>
              <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All Statuses</option>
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
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Mode / Plan</th>
                  <th>Service</th>
                  <th>Customer</th>
                  <th>Assigned Worker</th>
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
                      <tr className={expandedId === b.id ? 'row-expanded' : ''}>
                        <td><strong>{b.bookingCode}</strong></td>
                        <td>
                          {b.bookingMode}
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {b.subscriptionSnapshot?.planCode || 'FREE'}
                            {b.subscriptionSnapshot?.ultraFastUnlocked ? ' (Ultra FAST)' : ''}
                          </div>
                        </td>
                        <td>
                          <div>{b.service?.name}</div>
                          <small style={{ color: '#64748b' }}>{b.category?.name}</small>
                        </td>
                        <td>{b.customer?.fullName}</td>
                        <td>{b.assignedWorker?.user?.fullName || '—'}</td>
                        <td><strong>₹{b.totalAmount}</strong></td>
                        <td><span className="badge badge-primary">{b.status}</span></td>
                        <td><span className="badge badge-warning">{b.paymentStatus}</span></td>
                        <td>
                          <button type="button" className="btn-icon-sm" onClick={() => handleExpandBooking(b.id)}>
                            <HiOutlineEye />
                          </button>
                        </td>
                      </tr>
                      {expandedId === b.id && (
                        <tr className="detail-row">
                          <td colSpan={9} style={{ background: '#f8fafc', padding: '18px' }}>
                            {!detailBundle ? (
                              <div>Loading PostgreSQL matching diagnostics & timeline...</div>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.84rem' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                                  <div><strong>Address:</strong> {detailBundle.booking.address}</div>
                                  <div><strong>Problem:</strong> {detailBundle.booking.problemDescription}</div>
                                  {detailBundle.booking.matchingSession && (
                                    <div>
                                      <strong>Matching Radar:</strong> {detailBundle.booking.matchingSession.status} · Stage{' '}
                                      {detailBundle.booking.matchingSession.currentStage} ({detailBundle.booking.matchingSession.currentRadiusKm} km)
                                    </div>
                                  )}
                                  {detailBundle.booking.supervisedJunior && (
                                    <div>
                                      <strong>Paired Junior:</strong> {detailBundle.booking.supervisedJunior.user?.fullName} ({detailBundle.booking.supervisedJunior.workerCode})
                                    </div>
                                  )}
                                </div>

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

                                {/* Live Per-Worker Eligibility Diagnostics */}
                                <div>
                                  <strong>Live Worker Eligibility Diagnostics (Why Each Pro Did / Did Not Match):</strong>
                                  <div style={{ maxHeight: '200px', overflowY: 'auto', marginTop: '6px', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#fff' }}>
                                    {(detailBundle.workerDiagnostics || []).map((wd) => (
                                      <div key={wd.workerProfileId} style={{ padding: '8px 12px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                                        <span>
                                          <strong>{wd.fullName}</strong> ({wd.workerCode}) · Level: {wd.skillLevel || 'None'}
                                        </span>
                                        <span style={{ color: wd.eligible ? '#15803d' : '#b91c1c' }}>
                                          {wd.eligible
                                            ? `ELIGIBLE (${wd.distanceKm?.toFixed(1) ?? '?'} km)`
                                            : wd.reasons.join(' | ')}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                {/* Admin Actions: Pair Junior / Cancel */}
                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  {detailBundle.booking.assignedWorkerId && !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(detailBundle.booking.status) && (
                                    <>
                                      <input
                                        className="input-field"
                                        style={{ maxWidth: '280px' }}
                                        placeholder="Junior WorkerProfile UUID to pair..."
                                        value={juniorSelection}
                                        onChange={(e) => setJuniorSelection(e.target.value)}
                                      />
                                      <button
                                        type="button"
                                        className="btn btn-outline btn-sm"
                                        disabled={!juniorSelection.trim()}
                                        onClick={async () => {
                                          try {
                                            await pairJuniorToBooking(b.id, juniorSelection.trim());
                                            showNotice('Paired Junior worker to this supervised job!');
                                            setDetailBundle(await fetchAdminBookingDetail(b.id));
                                          } catch (err) {
                                            showNotice(err.message || 'Could not pair Junior worker');
                                          }
                                        }}
                                      >
                                        Pair Junior (Supervised)
                                      </button>
                                    </>
                                  )}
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
            <input
              className="input-field"
              style={{ maxWidth: '280px' }}
              placeholder="Filter 114 catalog services..."
              value={svcSearch}
              onChange={(e) => setSvcSearch(e.target.value)}
            />
          </div>

          {loadingCatalog ? (
            <div>Loading service rules...</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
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
                        <td>
                          <strong>{svc.name}</strong>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{svc.slug} · ₹{svc.basePrice}</div>
                        </td>
                        <td>{svc.category?.name}</td>
                        <td>{svc.defaultBookingMode}</td>
                        <td>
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
                        <td>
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
                        <td>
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
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
          {configs.map((cfg) => (
            <div key={cfg.key} className="card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong style={{ fontSize: '1rem' }}>{cfg.key}</strong>
                {cfg.isDemoSetting && <span className="badge badge-warning">DEMO DEFAULT</span>}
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
            <h3 style={{ marginTop: 0 }}>Demo Payments & Refunds</h3>
            <table className="data-table">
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
                    <td><strong>{p.referenceCode}</strong></td>
                    <td>{p.booking?.bookingCode}</td>
                    <td>{p.method} · {p.purpose}</td>
                    <td>₹{p.amount}</td>
                    <td>{p.status}</td>
                    <td>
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
                          Demo Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: '20px' }}>
                      No demo payments logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ padding: '20px' }}>
            <h3 style={{ marginTop: 0 }}>Booking Reviews Moderation</h3>
            <table className="data-table">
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
                    <td>{r.booking?.bookingCode}</td>
                    <td>{r.customer?.fullName} → {r.workerProfile?.user?.fullName}</td>
                    <td><strong>{r.rating} ★</strong></td>
                    <td>{r.comment || '—'}</td>
                    <td>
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
      )}
    </div>
  );
};

export default AdminBookings;
