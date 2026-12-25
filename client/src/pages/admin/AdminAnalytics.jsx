import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowTrendingUp,
  HiOutlineUsers,
  HiOutlineBanknotes,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineArrowPath,
  HiOutlineArrowDownTray,
  HiOutlineBolt,
  HiOutlineShieldCheck,
  HiOutlineSquares2X2,
} from 'react-icons/hi2';
import { fetchAdminAnalytics } from '../../utils/bookingApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import { AlertBanner, SkeletonTable } from '../../components/ui';
import '../Dashboard.css';
import './AdminPages.css';

const RANGE_OPTIONS = [
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '6m', label: '6 Months' },
  { id: 'all', label: 'All Time' },
];

const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

const formatCompactInr = (val) => {
  const n = Number(val || 0);
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n}`;
};

const AdminAnalytics = () => {
  const { t } = useTranslation();
  const [range, setRange] = useState('6m');
  const [city, setCity] = useState('ALL');
  const [chartMetric, setChartMetric] = useState('revenue'); // revenue | bookings
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(
    async ({ bypassCache = false } = {}) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetchAdminAnalytics({
          range,
          city: city !== 'ALL' ? city : undefined,
          refresh: bypassCache,
        });
        setData(res);
      } catch (err) {
        setError(err.message || 'Unable to load analytics');
      } finally {
        setLoading(false);
      }
    },
    [range, city]
  );

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    const refreshLive = () => loadAnalytics({ bypassCache: true });
    const u1 = subscribeRealtimeEvent('booking:status_updated', refreshLive);
    const u2 = subscribeRealtimeEvent('booking:emergency_request', refreshLive);
    return () => {
      u1();
      u2();
    };
  }, [loadAnalytics]);

  const kpis = data?.kpis || {
    totalCustomers: 0,
    activeWorkers: 0,
    onlineWorkers: 0,
    b2bPartners: 0,
    totalBookings: 0,
    completedBookings: 0,
    totalRevenue: 0,
    netPlatformRevenue: 0,
    pendingWithdrawals: 0,
    pendingWithdrawalsCount: 0,
    pendingRefundsCount: 0,
    successRate: 100,
    totalServices: 0,
    pendingApplications: 0,
  };
  const rev = data?.revenueBreakdown || {};
  const byCategory = data?.byCategory || [];
  const monthlyData = data?.monthlyData || [];
  const topServices = data?.topServices || [];
  const statusBreakdown = data?.statusBreakdown || [];
  const modeSplit = data?.modeSplit || { fast: 0, advance: 0, emergency: 0 };
  const rangeSummary = data?.rangeSummary || { totalBookings: 0, completedBookings: 0, revenue: 0, platformEarnings: 0 };
  const availableCities = data?.availableCities || [];

  const maxChartVal = useMemo(() => {
    const values = monthlyData.map((d) => (chartMetric === 'bookings' ? d.bookings || 0 : d.revenue || 0));
    return Math.max(1, ...values);
  }, [monthlyData, chartMetric]);

  const totalStatusCount = useMemo(
    () => statusBreakdown.reduce((sum, item) => sum + Number(item.count || 0), 0),
    [statusBreakdown]
  );

  const totalTrendBookings = useMemo(
    () => monthlyData.reduce((acc, d) => acc + Number(d.bookings || 0), 0),
    [monthlyData]
  );

  const kpiCards = [
    {
      label: 'Total Customers',
      value: Number(kpis.totalCustomers || 0).toLocaleString('en-IN'),
      change: `${kpis.b2bPartners || 0} B2B orgs`,
      icon: <HiOutlineUsers />,
      color: '#3b82f6',
    },
    {
      label: 'Approved Workers',
      value: Number(kpis.activeWorkers || 0).toLocaleString('en-IN'),
      change: `${kpis.onlineWorkers || 0} online`,
      icon: <HiOutlineShieldCheck />,
      color: '#0284c7',
    },
    {
      label: 'Total Gross Revenue',
      value: formatInr(kpis.totalRevenue),
      change: `${kpis.completedBookings || 0} settled`,
      icon: <HiOutlineBanknotes />,
      color: '#d97706',
    },
    {
      label: 'Net Platform Earnings',
      value: formatInr(kpis.netPlatformRevenue),
      change: `${kpis.pendingWithdrawalsCount || 0} payouts due`,
      icon: <HiOutlineArrowTrendingUp />,
      color: '#059669',
    },
    {
      label: 'Completion & Fulfillment',
      value: `${kpis.successRate ?? 100}%`,
      change: `${kpis.completedBookings || 0} / ${kpis.totalBookings || 0}`,
      icon: <HiOutlineBolt />,
      color: '#4f46e5',
    },
    {
      label: 'Active Catalog Services',
      value: Number(kpis.totalServices || 0).toLocaleString('en-IN'),
      change: `${kpis.pendingApplications || 0} worker apps`,
      icon: <HiOutlineSquares2X2 />,
      color: '#0f766e',
    },
  ];

  const handleExportCsv = () => {
    const rows = [
      ['ServeCircle Analytics Report', `Range: ${data?.rangeLabel || range}`, `City: ${city}`],
      [],
      ['KPI', 'Value'],
      ['Total Customers', kpis.totalCustomers],
      ['Approved Workers', kpis.activeWorkers],
      ['Online Workers', kpis.onlineWorkers],
      ['Total Bookings', kpis.totalBookings],
      ['Completed Bookings', kpis.completedBookings],
      ['Total Gross Revenue (INR)', kpis.totalRevenue],
      ['Net Platform Revenue (INR)', kpis.netPlatformRevenue],
      ['Worker Net Payouts (INR)', rev.workerNetPayouts || 0],
      ['Pending Withdrawals (INR)', rev.withdrawalsPending || 0],
      ['Subscription Revenue (INR)', rev.subscriptionRevenue || 0],
      ['Ad Revenue (INR)', rev.adRevenue || 0],
      ['B2B Paid Invoices (INR)', rev.b2bRevenue || 0],
      [],
      ['Period', 'Bookings', 'Completed', 'Gross Value (INR)', 'Platform Earnings (INR)'],
      ...monthlyData.map((d) => [d.month, d.bookings, d.completed || 0, d.revenue, d.platformEarnings || 0]),
      [],
      ['Category', 'Bookings', 'Completed', 'Revenue (INR)', 'Platform Earnings (INR)'],
      ...byCategory.map((c) => [c.name, c.count, c.completed, c.revenue, c.commission]),
    ];

    const csv = rows
      .map((r) =>
        r
          .map((cell) => {
            const s = String(cell ?? '');
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `servecircle-analytics-${range}-${city.toLowerCase()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-content" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">{t('admin.analytics', 'Analytics & Revenue')}</h1>
          <p className="page-subtitle">
            Real-time PostgreSQL metrics ({data?.rangeLabel || 'Last 6 Months'}) · Scope: {city === 'ALL' ? 'All Cities' : city}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <select
            className="filter-select"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Filter analytics by city"
            style={{ minWidth: '140px', height: '40px' }}
          >
            <option value="ALL">All Cities</option>
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-outline"
            onClick={handleExportCsv}
            disabled={loading || !data}
          >
            <HiOutlineArrowDownTray /> Export CSV
          </button>

          <button
            type="button"
            className="btn btn-outline"
            onClick={() => loadAnalytics({ bypassCache: true })}
            disabled={loading}
          >
            <HiOutlineArrowPath /> {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Time Range Pills & Quick Nav */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div className="tabs-bar" role="tablist" aria-label="Analytics time range">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={range === opt.id}
              className={`tab-btn ${range === opt.id ? 'active' : ''}`}
              onClick={() => setRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <Link to="/admin/services" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
          <HiOutlineSquares2X2 /> Manage Services ({kpis.totalServices || 0}) →
        </Link>
      </div>

      {error && <AlertBanner tone="er" message={error} />}

      {/* KPI Cards (Overlap-free responsive grid) */}
      <div className="sc-analytics-kpi-grid">
        {kpiCards.map((stat) => (
          <div key={stat.label} className="stat-card sc-analytics-kpi-card">
            <div className="stat-icon" style={{ background: `${stat.color}15`, color: stat.color }}>
              {stat.icon}
            </div>
            <div className="sc-kpi-body">
              <div className="sc-kpi-top">
                <span className="stat-value">{loading ? '—' : stat.value}</span>
                <span className="stat-change positive">{stat.change}</span>
              </div>
              <div className="stat-label">{stat.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Selected Range Activity & Mode Distribution */}
      <div className="card" style={{ padding: '16px 20px', display: 'flex', gap: '18px 28px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '18px 28px', flexWrap: 'wrap', fontSize: '0.88rem' }}>
          <div><span style={{ color: '#64748b' }}>Period Bookings:</span> <strong>{rangeSummary.totalBookings}</strong></div>
          <div><span style={{ color: '#64748b' }}>Completed:</span> <strong style={{ color: '#059669' }}>{rangeSummary.completedBookings}</strong></div>
          <div><span style={{ color: '#64748b' }}>FAST Dispatch:</span> <strong>{modeSplit.fast}</strong></div>
          <div><span style={{ color: '#64748b' }}>ADVANCE Scheduled:</span> <strong>{modeSplit.advance}</strong></div>
          <div><span style={{ color: '#64748b' }}>24/7 Emergency:</span> <strong style={{ color: '#dc2626' }}>{modeSplit.emergency}</strong></div>
        </div>
        <div style={{ fontSize: '0.86rem', color: '#047857', fontWeight: 700 }}>
          Period Value: {formatInr(rangeSummary.revenue)}
        </div>
      </div>

      {/* Revenue / Volume Trend Bar Chart */}
      <div className="dash-section" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <h3 className="dash-section-title" style={{ marginBottom: 0 }}>
            <HiOutlineArrowTrendingUp style={{ verticalAlign: 'middle' }} /> {chartMetric === 'bookings' ? 'Booking Volume Trend' : 'Revenue Trend'} ({data?.rangeLabel || '6 Months'})
          </h3>
          <div className="tabs-bar" style={{ margin: 0 }}>
            <button
              type="button"
              className={`tab-btn ${chartMetric === 'revenue' ? 'active' : ''}`}
              onClick={() => setChartMetric('revenue')}
            >
              Value (₹)
            </button>
            <button
              type="button"
              className={`tab-btn ${chartMetric === 'bookings' ? 'active' : ''}`}
              onClick={() => setChartMetric('bookings')}
            >
              Bookings Count
            </button>
          </div>
        </div>

        <div className="chart-card">
          {loading ? (
            <SkeletonTable rows={4} columns={4} />
          ) : monthlyData.length === 0 ? (
            <p style={{ padding: '24px', color: '#64748b', margin: 0 }}>No booking trend data for this range yet.</p>
          ) : (
            <div className="bar-chart">
              {monthlyData.map((d, i) => {
                const rawVal = chartMetric === 'bookings' ? Number(d.bookings || 0) : Number(d.revenue || 0);
                const pctHeight = rawVal > 0 ? Math.max(8, Math.round((rawVal / maxChartVal) * 100)) : 3;
                const displayVal = chartMetric === 'bookings' ? String(rawVal) : formatCompactInr(rawVal);

                return (
                  <div key={`${d.month}-${i}`} className="bar-col">
                    <div className="bar-value">{displayVal}</div>
                    <div className="sc-bar-track">
                      <div
                        className="bar-fill"
                        style={{ height: `${pctHeight}%` }}
                        title={`${d.month}: ${d.bookings} bookings · ${formatInr(d.revenue)}`}
                      >
                        <div className="bar-inner" />
                      </div>
                    </div>
                    <div className="bar-label">{d.month}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Two Column Analytics Grid */}
      <div className="analytics-two-col">
        {/* Top Services */}
        <div className="dash-section" style={{ marginBottom: 0 }}>
          <h3 className="dash-section-title">
            <HiOutlineChartBar style={{ verticalAlign: 'middle' }} /> Top Services ({data?.rangeLabel || '6 Months'})
          </h3>
          <div className="top-services-list">
            {topServices.length === 0 ? (
              <p style={{ padding: '12px 4px', color: '#64748b', margin: 0 }}>No service bookings recorded in this period.</p>
            ) : (
              topServices.map((s, i) => (
                <div key={`${s.name}-${i}`} className="top-service-item">
                  <div className="ts-rank">#{i + 1}</div>
                  <div className="ts-info">
                    <span className="ts-name" title={s.name}>{s.name}</span>
                    <div className="ts-bar-wrap">
                      <div className="ts-bar" style={{ width: `${Math.max(6, s.pct || 0)}%` }} />
                    </div>
                  </div>
                  <div className="ts-stats">
                    <span className="ts-count">{s.count} bookings</span>
                    <span className="ts-revenue">{formatCompactInr(s.revenue)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Booking Status Distribution + Period Share */}
        <div className="dash-section" style={{ marginBottom: 0 }}>
          <h3 className="dash-section-title">
            <HiOutlineCalendarDays style={{ verticalAlign: 'middle' }} /> Status Breakdown ({data?.rangeLabel || '6 Months'})
          </h3>
          <div className="status-breakdown">
            {totalStatusCount === 0 ? (
              <p style={{ padding: '12px 4px', color: '#64748b', margin: 0 }}>No booking status activity in this period.</p>
            ) : (
              statusBreakdown.map((item) => {
                const pct = totalStatusCount > 0 ? Math.round((item.count / totalStatusCount) * 100) : 0;
                return (
                  <div key={item.key} className="status-row">
                    <div className="status-dot" style={{ background: item.color || '#3b82f6' }} />
                    <span className="status-name" title={item.label}>{item.label}</span>
                    <div className="status-bar-wrap">
                      <div className="status-bar" style={{ width: `${pct}%`, background: item.color || '#3b82f6' }} />
                    </div>
                    <span className="status-val">{item.count}</span>
                    <span className="status-pct">{pct}%</span>
                  </div>
                );
              })
            )}

            {monthlyData.length > 0 && totalTrendBookings > 0 && (
              <div style={{ borderTop: '1px solid rgba(22,70,214,0.1)', paddingTop: '12px', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Volume by Interval
                </div>
                {monthlyData.map((d, i) => {
                  const pct = totalTrendBookings > 0 ? Math.round((d.bookings / totalTrendBookings) * 100) : 0;
                  return (
                    <div key={`${d.month}-vol-${i}`} className="status-row">
                      <div className="status-dot" style={{ background: '#3b82f6' }} />
                      <span className="status-name">{d.month}</span>
                      <div className="status-bar-wrap">
                        <div className="status-bar" style={{ width: `${pct}%`, background: '#3b82f6' }} />
                      </div>
                      <span className="status-val">{d.bookings}</span>
                      <span className="status-pct">{pct}%</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Category Revenue Table */}
      <div className="dash-section" style={{ marginBottom: 0 }}>
        <h3 className="dash-section-title">Category-Wise Performance ({data?.rangeLabel || '6 Months'})</h3>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {byCategory.length === 0 ? (
            <p style={{ padding: '20px', color: '#64748b', margin: 0 }}>No category revenue recorded in this period.</p>
          ) : (
            <div className="sc-table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Bookings</th>
                    <th>Completed</th>
                    <th>Gross Value</th>
                    <th>Platform Earnings</th>
                  </tr>
                </thead>
                <tbody>
                  {byCategory.map((c) => (
                    <tr key={c.slug}>
                      <td><strong>{c.name}</strong></td>
                      <td>{c.count}</td>
                      <td>{c.completed}</td>
                      <td>{formatInr(c.revenue)}</td>
                      <td style={{ color: '#047857', fontWeight: 700 }}>{formatInr(c.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Detailed Financial & Payout Reconciliation */}
      <div className="dash-section" style={{ marginBottom: 0 }}>
        <h3 className="dash-section-title">
          <HiOutlineBanknotes style={{ verticalAlign: 'middle' }} /> Complete Revenue &amp; Payout Breakdown (All-Time Reconciled)
        </h3>
        <div className="sc-finance-grid">
          {[
            ['Booking GMV (Succeeded)', rev.bookingGmv, '#0f172a'],
            ['Advance Deposits Collected', rev.advanceDepositsCollected, '#0f172a'],
            ['Final Settlements', rev.finalSettlements, '#0f172a'],
            ['Visiting Fees & Tips', Number(rev.visitingFees || 0) + Number(rev.tipsCollected || 0), '#0f172a'],
            ['Platform Commission (25%)', rev.platformCommission, '#047857'],
            ['Customer Platform Fees', rev.customerPlatformFees, '#047857'],
            ['Subscription Revenue', rev.subscriptionRevenue, '#047857'],
            ['Ad Revenue', rev.adRevenue, '#047857'],
            ['B2B Paid Invoices', rev.b2bRevenue, '#047857'],
            ['B2B Unpaid Invoices', rev.b2bPendingRevenue, '#d97706'],
            ['Refunds Issued', rev.totalRefunds, '#dc2626'],
            ['Worker Net Payouts Earned', rev.workerNetPayouts, '#1e3a8a'],
            ['Pending Withdrawals (Held)', rev.withdrawalsPending, '#d97706'],
            ['Settled Withdrawals', rev.withdrawalsCompleted, '#059669'],
            ['COD Cash Held by Workers', rev.codCashCollectedByWorkers, '#475569'],
            ['COD Due to Platform', rev.codDueToPlatform, '#b45309'],
          ].map(([label, val, accent]) => (
            <div key={label} className="card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>{label}</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: accent, marginTop: '4px' }}>
                {formatInr(val)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default AdminAnalytics;
