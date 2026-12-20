import { useEffect, useState } from 'react';
import {
  HiOutlineArrowDownTray,
  HiOutlineArrowPath,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineCheckCircle,
  HiOutlineFunnel,
  HiOutlineMagnifyingGlass,
  HiOutlineSparkles,
  HiOutlineUser,
  HiOutlineWrenchScrewdriver,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import '../Dashboard.css';
import '../admin/AdminPages.css';

const TIER_COLORS = {
  FREE: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  PLUS: { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  PRO: { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' },
  ULTRA: { bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
};

export default function ManagerActivity({ mode = 'manager' }) {
  const apiEndpoint = mode === 'admin' ? '/api/admin/activity' : '/api/manager/activity';
  const [activities, setActivities] = useState([]);
  const [summary, setSummary] = useState({});
  const [subscriptionBreakdown, setSubscriptionBreakdown] = useState([]);
  const [categories, setCategories] = useState([]);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [categorySlug, setCategorySlug] = useState('ALL');
  const [subscriptionTier, setSubscriptionTier] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [paymentMethod, setPaymentMethod] = useState('ALL');
  const [bookingMode, setBookingMode] = useState('ALL');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadActivity = async (overrides = {}) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      const fDate = overrides.fromDate !== undefined ? overrides.fromDate : fromDate;
      const tDate = overrides.toDate !== undefined ? overrides.toDate : toDate;
      const cat = overrides.categorySlug !== undefined ? overrides.categorySlug : categorySlug;
      const tier = overrides.subscriptionTier !== undefined ? overrides.subscriptionTier : subscriptionTier;
      const st = overrides.status !== undefined ? overrides.status : status;
      const pm = overrides.paymentMethod !== undefined ? overrides.paymentMethod : paymentMethod;
      const bm = overrides.bookingMode !== undefined ? overrides.bookingMode : bookingMode;
      const q = overrides.search !== undefined ? overrides.search : search;

      if (fDate) params.set('fromDate', fDate);
      if (tDate) params.set('toDate', tDate);
      if (cat && cat !== 'ALL') params.set('categorySlug', cat);
      if (tier && tier !== 'ALL') params.set('subscriptionTier', tier);
      if (st && st !== 'ALL') params.set('status', st);
      if (pm && pm !== 'ALL') params.set('paymentMethod', pm);
      if (bm && bm !== 'ALL') params.set('bookingMode', bm);
      if (q && q.trim()) params.set('search', q.trim());

      const data = await requestApi(`${apiEndpoint}?${params.toString()}`);
      setActivities(data.activities || []);
      setSummary(data.summary || {});
      setSubscriptionBreakdown(data.subscriptionBreakdown || []);
      if (Array.isArray(data.categories)) setCategories(data.categories);
    } catch (err) {
      setError(err.message || 'Failed to load activity ledger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadActivity();
  }, [categorySlug, subscriptionTier, status, paymentMethod, bookingMode, fromDate, toDate]);

  const handleReset = () => {
    setFromDate('');
    setToDate('');
    setCategorySlug('ALL');
    setSubscriptionTier('ALL');
    setStatus('ALL');
    setPaymentMethod('ALL');
    setBookingMode('ALL');
    setSearch('');
    loadActivity({ fromDate: '', toDate: '', categorySlug: 'ALL', subscriptionTier: 'ALL', status: 'ALL', paymentMethod: 'ALL', bookingMode: 'ALL', search: '' });
  };

  const handleExportCsv = () => {
    const headers = [
      'Date', 'BookingCode', 'Mode', 'Customer', 'Phone', 'City', 'Service', 'Category',
      'Worker', 'WorkerCode', 'Subscription', 'PaymentMethod', 'PaymentStatus', 'Status',
      'WorkBase', 'Discount', 'Coupon', 'ExtraQuote', 'PlatformFee', 'CompanyProfit', 'WorkerPayout', 'CustomerTotal',
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = activities.map((a) => {
      const f = a.financials || {};
      return [
        new Date(a.createdAt).toISOString(),
        a.bookingCode,
        a.isEmergency ? 'EMERGENCY' : a.bookingMode,
        a.customer?.fullName || '',
        a.customer?.phone || '',
        a.city || '',
        a.service?.name || '',
        a.category?.name || '',
        a.assignedWorker?.user?.fullName || 'Not Assigned',
        a.assignedWorker?.workerCode || '',
        a.subscriptionTier,
        a.paymentMethodLabel || a.paymentMethod || '',
        a.paymentStatus,
        a.status,
        f.baseWorkAmount ?? a.totalAmount,
        f.discountAmount ?? 0,
        f.couponCode || '',
        f.extraWorkAmount ?? 0,
        f.platformFee ?? 0,
        f.companyProfit ?? 0,
        f.workerPayout ?? 0,
        a.totalAmount,
      ].map(esc).join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `servecircle-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HiOutlineChartBar /> Customer &amp; Worker Activity Ledger
          </h2>
          <p>
            Track every service booked by customers, which worker completed it, date-wise history, categories, and subscription-wise activity.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={handleExportCsv} disabled={loading || activities.length === 0}>
            <HiOutlineArrowDownTray /> Export CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => loadActivity()} disabled={loading}>
            <HiOutlineArrowPath /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b' }}>
          {error}
        </div>
      )}

      {/* Overall Summary KPIs */}
      <div className="stats-container" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px', marginBottom: '18px' }}>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#eff6ff', color: '#2563eb' }}><HiOutlineWrenchScrewdriver /></div>
          <div className="stat-details">
            <span className="stat-value">{loading ? '—' : summary.totalCount ?? 0}</span>
            <span className="stat-label">Total Bookings</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#ecfdf5', color: '#059669' }}><HiOutlineCheckCircle /></div>
          <div className="stat-details">
            <span className="stat-value">{loading ? '—' : summary.completedCount ?? 0}</span>
            <span className="stat-label">Completed Services</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fffbeb', color: '#d97706' }}><HiOutlineCalendarDays /></div>
          <div className="stat-details">
            <span className="stat-value">{loading ? '—' : summary.activeCount ?? 0}</span>
            <span className="stat-label">Active / Ongoing</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}><HiOutlineSparkles /></div>
          <div className="stat-details">
            <span className="stat-value">₹{Number(summary.totalRevenueInr || 0).toLocaleString('en-IN')}</span>
            <span className="stat-label">Total Revenue</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#ecfdf5', color: '#047857' }}><HiOutlineChartBar /></div>
          <div className="stat-details">
            <span className="stat-value" style={{ color: '#047857' }}>₹{Number(summary.totalCompanyProfitInr || 0).toLocaleString('en-IN')}</span>
            <span className="stat-label">Company Profit (Platform Fee)</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#eff6ff', color: '#1d4ed8' }}><HiOutlineUser /></div>
          <div className="stat-details">
            <span className="stat-value">₹{Number(summary.totalWorkerPayoutInr || 0).toLocaleString('en-IN')}</span>
            <span className="stat-label">Worker Payouts</span>
          </div>
        </div>
      </div>

      {/* Subscription-Wise Activity Cards */}
      <div className="card" style={{ padding: '16px 18px', marginBottom: '18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Subscription-Wise Activity</h3>
          {subscriptionTier !== 'ALL' && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setSubscriptionTier('ALL')}>
              Show All Plans
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
          {subscriptionBreakdown.map((sb) => {
            const theme = TIER_COLORS[sb.tier] || TIER_COLORS.FREE;
            const active = subscriptionTier === sb.tier;
            return (
              <button
                key={sb.tier}
                type="button"
                onClick={() => setSubscriptionTier(active ? 'ALL' : sb.tier)}
                className="card"
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  cursor: 'pointer',
                  background: theme.bg,
                  border: active ? `2px solid ${theme.color}` : `1px solid ${theme.border}`,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '0.85rem', color: theme.color }}>{sb.tier} PLAN</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, marginTop: '4px', color: '#0f172a' }}>
                  {sb.count} <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--sub)' }}>bookings</span>
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--sub)', marginTop: '2px' }}>
                  {sb.completedCount} done · ₹{Number(sb.revenueInr || 0).toLocaleString('en-IN')} · Profit ₹{Number(sb.profitInr || 0).toLocaleString('en-IN')}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters & Search */}
      <div className="card" style={{ padding: '16px 18px', marginBottom: '18px' }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadActivity();
          }}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', alignItems: 'end' }}
        >
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>From Date</label>
            <input className="input-field" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>To Date</label>
            <input className="input-field" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Service Category</label>
            <select className="input-field" value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}>
              <option value="ALL">All Categories</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Status</label>
            <select className="input-field" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="CLOSED">Closed</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="SEARCHING">Searching</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Payment Mode</label>
            <select className="input-field" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="ALL">All Payment Modes</option>
              <option value="UPI_DEMO">UPI</option>
              <option value="CARD_DEMO">Card</option>
              <option value="WALLET_DEMO">Wallet</option>
              <option value="CASH_DEMO">Cash</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Booking Mode</label>
            <select className="input-field" value={bookingMode} onChange={(e) => setBookingMode(e.target.value)}>
              <option value="ALL">All Modes</option>
              <option value="FAST">FAST</option>
              <option value="ADVANCE">ADVANCE</option>
              <option value="EMERGENCY">Emergency</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '4px' }}>Search (Customer / Worker / Service)</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                className="input-field"
                type="text"
                placeholder="Name, phone, code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm" title="Search">
                <HiOutlineMagnifyingGlass />
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleReset} style={{ width: '100%' }}>
              <HiOutlineFunnel /> Reset
            </button>
          </div>
        </form>
      </div>

      {/* Activity Table */}
      <div className="card" style={{ padding: '18px' }}>
        <h3 style={{ margin: '0 0 12px', fontSize: '1rem' }}>
          Detailed Activity Log ({activities.length})
        </h3>
        {loading ? (
          <p style={{ color: 'var(--sub)' }}>Loading activity records...</p>
        ) : activities.length === 0 ? (
          <p style={{ color: 'var(--sub)', margin: 0 }}>No activity records match the selected filters.</p>
        ) : (
          <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Date &amp; Code</th>
                  <th>Customer</th>
                  <th>Service &amp; Category</th>
                  <th>Worker</th>
                  <th>Subscription</th>
                  <th>Financials, Quotation &amp; Profit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((a) => {
                  const tierTheme = TIER_COLORS[a.subscriptionTier] || TIER_COLORS.FREE;
                  const f = a.financials || {};
                  const approvedQuotes = (a.quotations || []).filter((q) => q.status === 'APPROVED');
                  const latestQuote = (a.quotations || [])[0];
                  return (
                    <tr key={a.id}>
                      <td data-label="Date & Code">
                        <strong>{a.bookingCode}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--sub)' }}>
                          {new Date(a.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <span className={`badge ${a.isEmergency ? 'badge-danger' : 'badge-info'}`} style={{ marginTop: '4px' }}>
                          {a.isEmergency ? '🚨 EMERGENCY' : a.bookingMode}
                        </span>
                      </td>
                      <td data-label="Customer">
                        <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <HiOutlineUser /> {a.customer?.fullName || 'Customer'}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--sub)' }}>{a.customer?.phone || '—'}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--sub)' }}>{a.city}</div>
                      </td>
                      <td data-label="Service & Category">
                        <strong>{a.service?.name || 'Service'}</strong>
                        <div style={{ fontSize: '0.76rem', color: 'var(--sub)' }}>{a.category?.name || '—'}</div>
                      </td>
                      <td data-label="Worker">
                        {a.assignedWorker ? (
                          <>
                            <strong>{a.assignedWorker.user?.fullName}</strong>
                            <div style={{ fontSize: '0.75rem', color: 'var(--sub)' }}>
                              {a.assignedWorker.workerCode} · {a.assignedWorker.user?.phone || '—'}
                            </div>
                          </>
                        ) : (
                          <span style={{ color: 'var(--sub)', fontSize: '0.8rem' }}>Not Assigned</span>
                        )}
                      </td>
                      <td data-label="Subscription">
                        <span
                          className="badge"
                          style={{ background: tierTheme.bg, color: themeTextColor(tierTheme.color), border: `1px solid ${tierTheme.border}` }}
                        >
                          {a.subscriptionTier}
                        </span>
                      </td>
                      <td data-label="Financials, Quotation & Profit">
                        <div style={{ fontSize: '0.78rem', lineHeight: 1.55 }}>
                          <div>Work Base: <strong>₹{f.baseWorkAmount ?? a.totalAmount}</strong></div>
                          {f.discountAmount > 0 && (
                            <div style={{ color: '#059669', fontWeight: 600 }}>
                              Discount: -₹{f.discountAmount} {f.couponCode ? `(${f.couponCode})` : ''}
                            </div>
                          )}
                          {(f.extraWorkAmount > 0 || latestQuote) && (
                            <div style={{ color: '#6d28d9', fontWeight: 600 }}>
                              Quote: {approvedQuotes.length > 0 ? `+₹${f.extraWorkAmount}` : `₹${latestQuote?.extraAmount || 0} (${latestQuote?.status})`}
                              {latestQuote?.reason ? ` · ${latestQuote.reason}` : ''}
                            </div>
                          )}
                          {f.platformFee > 0 && (
                            <div style={{ color: 'var(--sub)' }}>Platform Fee: ₹{f.platformFee}</div>
                          )}
                          <div style={{ color: '#047857', fontWeight: 700 }}>
                            Company Profit: ₹{f.companyProfit ?? 0} ({f.commissionPct ?? 25}%)
                          </div>
                          <div style={{ color: '#1d4ed8', fontWeight: 700 }}>
                            Worker Payout: ₹{f.workerPayout ?? 0}
                            {f.passThroughAmount > 0 ? ` (incl. ₹${f.passThroughAmount} pass-through)` : ''}
                          </div>
                          <div style={{ fontWeight: 800, marginTop: '2px', borderTop: '1px dashed #cbd5e1', paddingTop: '2px' }}>
                            Customer Total: ₹{Number(a.totalAmount || 0).toLocaleString('en-IN')}
                          </div>
                        </div>
                      </td>
                      <td data-label="Status">
                        <span className={`badge ${a.status === 'COMPLETED' || a.status === 'CLOSED' ? 'badge-success' : a.status === 'CANCELLED' ? 'badge-danger' : 'badge-warning'}`}>
                          {a.status}
                        </span>
                        <div style={{ marginTop: '6px' }}>
                          <span className="badge badge-info">
                            Paid via: {a.paymentMethodLabel || 'Cash'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--sub)', marginTop: '4px' }}>
                          {a.paymentStatus}{a.review?.rating ? ` · ★ ${a.review.rating}` : ''}
                        </div>
                        {a.cancellation?.reason && (
                          <div style={{ fontSize: '0.72rem', color: '#b91c1c', marginTop: '3px' }}>
                            Cancel: {a.cancellation.reason}
                          </div>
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
    </div>
  );
}

function themeTextColor(c) {
  return c;
}
