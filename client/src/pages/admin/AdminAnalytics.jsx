import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineArrowTrendingUp, HiOutlineUsers, HiOutlineBanknotes,
  HiOutlineCalendarDays, HiOutlineChartBar, HiOutlineArrowPath
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import '../Dashboard.css';
import './AdminPages.css';

const AdminAnalytics = () => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await requestApi('/api/admin/analytics');
      setData(res);
    } catch (err) {
      setError(err.message || 'Unable to load analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  const kpis = data?.kpis || {
    totalCustomers: 0,
    activeWorkers: 0,
    b2bPartners: 0,
    totalRevenue: 0,
    netPlatformRevenue: 0,
    completedBookings: 0,
    pendingWithdrawals: 0,
    pendingWithdrawalsCount: 0,
    pendingRefundsCount: 0,
  };
  const rev = data?.revenueBreakdown || {};
  const byCategory = data?.byCategory || [];
  const monthlyData = data?.monthlyData || [];
  const topServices = data?.topServices || [];
  const maxRevenue = Math.max(1, ...monthlyData.map((d) => d.revenue || 0));

  const userGrowth = [
    { label: 'Total Customers', value: kpis.totalCustomers.toLocaleString('en-IN'), change: 'Live DB', icon: <HiOutlineUsers />, color: '#3b82f6' },
    { label: 'Approved Workers', value: kpis.activeWorkers.toLocaleString('en-IN'), change: 'Live DB', icon: <HiOutlineUsers />, color: '#3b7dc1' },
    { label: 'Total Gross Revenue', value: `₹${Number(kpis.totalRevenue || 0).toLocaleString('en-IN')}`, change: `${kpis.completedBookings} done`, icon: <HiOutlineBanknotes />, color: '#f59e0b' },
    { label: 'Net Platform Earnings', value: `₹${Number(kpis.netPlatformRevenue || 0).toLocaleString('en-IN')}`, change: `${kpis.pendingWithdrawalsCount || 0} payouts due`, icon: <HiOutlineArrowTrendingUp />, color: '#059669' },
  ];

  const totalTrendBookings = monthlyData.reduce((acc, d) => acc + (d.bookings || 0), 0);

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('admin.analytics')}</h1>
          <p className="page-subtitle">Real-time platform performance from PostgreSQL</p>
        </div>
        <button className="btn btn-outline" onClick={loadAnalytics} disabled={loading}>
          <HiOutlineArrowPath /> {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="card" style={{ padding: '14px 18px', marginBottom: '16px', color: '#b91c1c', borderColor: '#fecaca', background: '#fef2f2' }}>
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="dashboard-grid">
        {userGrowth.map((stat, i) => (
          <div key={i} className="stat-card animate-fade-in-up" style={{ animationDelay: `${i * 0.08}s` }}>
            <div className="stat-icon" style={{ background: `${stat.color}15`, color: stat.color }}>{stat.icon}</div>
            <div>
              <div className="stat-value">{loading ? '—' : stat.value}</div>
              <div className="stat-label">{stat.label}</div>
            </div>
            <span className="stat-change positive">{stat.change}</span>
          </div>
        ))}
      </div>

      {/* Detailed Financial & Payout Reconciliation */}
      <div className="dash-section">
        <h3 className="dash-section-title">
          <HiOutlineBanknotes style={{ verticalAlign: 'middle' }} /> Complete Revenue &amp; Payout Breakdown (PostgreSQL Reconciled)
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          {[
            ['Booking GMV (Succeeded)', rev.bookingGmv],
            ['Advance Deposits Collected', rev.advanceDepositsCollected],
            ['Final Settlements', rev.finalSettlements],
            ['Visiting Fees & Tips', Number(rev.visitingFees || 0) + Number(rev.tipsCollected || 0)],
            ['Platform Commission (25%)', rev.platformCommission],
            ['Customer Platform Fees', rev.customerPlatformFees],
            ['Subscription Revenue', rev.subscriptionRevenue],
            ['Ad Revenue', rev.adRevenue],
            ['B2B Paid Invoices', rev.b2bRevenue],
            ['B2B Unpaid Invoices', rev.b2bPendingRevenue],
            ['Refunds Issued', rev.totalRefunds],
            ['Worker Net Payouts Earned', rev.workerNetPayouts],
            ['Pending Withdrawals (Held)', rev.withdrawalsPending],
            ['Settled Withdrawals', rev.withdrawalsCompleted],
            ['COD Cash Held by Workers', rev.codCashCollectedByWorkers],
            ['COD Due to Platform', rev.codDueToPlatform],
          ].map(([label, val]) => (
            <div key={label} className="card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>{label}</div>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0f172a', marginTop: '4px' }}>
                ₹{Number(val || 0).toLocaleString('en-IN')}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Category Revenue Table */}
      {byCategory.length > 0 && (
        <div className="dash-section">
          <h3 className="dash-section-title">Category-Wise Revenue (Last 6 Months)</h3>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="sc-table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Bookings</th>
                    <th>Completed</th>
                    <th>Gross Revenue</th>
                    <th>Platform Earnings</th>
                  </tr>
                </thead>
                <tbody>
                  {byCategory.map((c) => (
                    <tr key={c.slug}>
                      <td><strong>{c.name}</strong></td>
                      <td>{c.count}</td>
                      <td>{c.completed}</td>
                      <td>₹{Number(c.revenue || 0).toLocaleString('en-IN')}</td>
                      <td style={{ color: '#047857', fontWeight: 700 }}>₹{Number(c.commission || 0).toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Revenue Chart */}
      <div className="dash-section">
        <h3 className="dash-section-title">
          <HiOutlineArrowTrendingUp style={{ verticalAlign: 'middle' }} /> Revenue Trend (Last 6 Months)
        </h3>
        <div className="chart-card">
          {monthlyData.length === 0 ? (
            <p style={{ padding: '24px', color: '#64748b' }}>No booking trend data yet.</p>
          ) : (
            <div className="bar-chart">
              {monthlyData.map((d, i) => (
                <div key={i} className="bar-col">
                  <div className="bar-value">
                    {d.revenue >= 1000 ? `₹${(d.revenue / 1000).toFixed(1)}K` : `₹${d.revenue}`}
                  </div>
                  <div
                    className="bar-fill"
                    style={{ height: `${Math.max(d.revenue > 0 ? 12 : 4, (d.revenue / maxRevenue) * 200)}px` }}
                    title={`${d.month}: ${d.bookings} bookings, ₹${d.revenue}`}
                  >
                    <div className="bar-inner" />
                  </div>
                  <div className="bar-label">{d.month}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Two Column Layout */}
      <div className="analytics-two-col">
        {/* Top Services */}
        <div className="dash-section">
          <h3 className="dash-section-title">
            <HiOutlineChartBar style={{ verticalAlign: 'middle' }} /> Top Services (6 Months)
          </h3>
          <div className="top-services-list">
            {topServices.length === 0 ? (
              <p style={{ padding: '16px', color: '#64748b' }}>No service bookings recorded in the last 6 months.</p>
            ) : (
              topServices.map((s, i) => (
                <div key={i} className="top-service-item">
                  <div className="ts-rank">#{i + 1}</div>
                  <div className="ts-info">
                    <span className="ts-name">{s.name}</span>
                    <div className="ts-bar-wrap">
                      <div className="ts-bar" style={{ width: `${s.pct}%` }} />
                    </div>
                  </div>
                  <div className="ts-stats">
                    <span className="ts-count">{s.count} bookings</span>
                    <span className="ts-revenue">
                      {s.revenue >= 1000 ? `₹${(s.revenue / 1000).toFixed(1)}K` : `₹${s.revenue}`}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Booking Breakdown */}
        <div className="dash-section">
          <h3 className="dash-section-title">
            <HiOutlineCalendarDays style={{ verticalAlign: 'middle' }} /> Monthly Volume Snapshot
          </h3>
          <div className="status-breakdown">
            {monthlyData.map((d, i) => {
              const pct = totalTrendBookings > 0 ? Math.round((d.bookings / totalTrendBookings) * 100) : 0;
              return (
                <div key={i} className="status-row">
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
        </div>
      </div>
    </div>
  );
};

export default AdminAnalytics;
