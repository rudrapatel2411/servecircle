import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  HiOutlineBanknotes,
  HiOutlineUsers,
  HiOutlineShieldCheck,
  HiOutlineExclamationTriangle,
  HiOutlineArrowTrendingUp,
} from 'react-icons/hi2';
import { fetchAdminAnalytics, fetchAdminBookings } from '../../utils/bookingApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import '../Dashboard.css';

const AdminDashboard = () => {
  const { t } = useTranslation();
  const [analytics, setAnalytics] = useState(null);
  const [recentBookings, setRecentBookings] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadOverview = () => {
    Promise.all([
      fetchAdminAnalytics().catch(() => null),
      fetchAdminBookings({ limit: 8 }).catch(() => []),
    ])
      .then(([ana, bks]) => {
        if (ana) setAnalytics(ana);
        setRecentBookings((bks || []).slice(0, 8));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOverview();
    const unsub = subscribeRealtimeEvent('booking:status_updated', loadOverview);
    return () => unsub();
  }, []);

  const totalBookings = analytics?.totalBookings ?? 0;
  const completedBookings = analytics?.completedBookings ?? 0;
  const successRate =
    totalBookings > 0 ? `${Math.round((completedBookings / totalBookings) * 100)}%` : '—';

  const stats = [
    {
      icon: <HiOutlineBanknotes />,
      value: String(totalBookings),
      label: 'Total Bookings',
      trend: `${analytics?.searchingBookings ?? 0} Searching · ${analytics?.activeBookings ?? 0} Active`,
      color: 'var(--sc-dark-accent, #1E40AF)',
      bg: 'var(--sc-surface-secondary, #E2E8F0)',
    },
    {
      icon: <HiOutlineUsers />,
      value: String(analytics?.onlineWorkers ?? 0),
      label: 'Online Senior Workers',
      trend: 'Live Presence DB',
      color: 'var(--sc-primary-accent, #536D57)',
      bg: 'rgba(83, 109, 87, 0.12)',
    },
    {
      icon: <HiOutlineShieldCheck />,
      value: successRate,
      label: 'Completion Rate',
      trend: `${completedBookings} Completed`,
      color: 'var(--sc-forest-deep, #364335)',
      bg: 'var(--sc-bg-primary, #FAF9F6)',
    },
    {
      icon: <HiOutlineExclamationTriangle />,
      value: String(analytics?.openComplaints ?? 0),
      label: t('admin.openComplaints', 'Open Incidents'),
      trend: `₹${analytics?.totalDemoRevenue ?? 0} Demo Revenue`,
      color: '#A63B34',
      bg: '#FEE2E2',
    },
  ];

  return (
    <div className="page-content" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Admin Dashboard</h1>
          <p className="page-subtitle">PostgreSQL platform overview, online worker presence, and booking operations.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link to="/admin/bookings" className="btn btn-primary btn-sm">
            Operations & Matching Hub →
          </Link>
        </div>
      </div>

      <div className="stats-container" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', margin: 0 }}>
        {stats.map((stat, i) => (
          <div key={i} className="stat-card animate-fade-in-up" style={{ animationDelay: `${i * 0.1}s`, border: '1px solid var(--sc-surface-secondary, #E2E8F0)', borderRadius: 'var(--radius-lg, 18px)' }}>
            <div className="stat-icon" style={{ background: stat.bg, color: stat.color }}>{stat.icon}</div>
            <div className="stat-details">
              <span className="stat-value">{stat.value}</span>
              <span className="stat-label">{stat.label}</span>
              {stat.trend && (
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--sc-primary-accent, #536D57)', marginTop: '4px' }}>
                  {stat.trend}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Operations Quick Links */}
      <div className="dash-section">
        <h3 className="dash-section-title"><HiOutlineArrowTrendingUp style={{ verticalAlign: 'middle' }} /> Mode & Plan Distribution</h3>
        <div className="card" style={{ padding: '18px', display: 'flex', gap: '24px', flexWrap: 'wrap', fontSize: '0.9rem' }}>
          <div><strong>FAST Bookings:</strong> {analytics?.byMode?.find((m) => m.bookingMode === 'FAST')?._count ?? 0}</div>
          <div><strong>ADVANCE Bookings:</strong> {analytics?.byMode?.find((m) => m.bookingMode === 'ADVANCE')?._count ?? 0}</div>
          <div><strong>Total Verified Services:</strong> {analytics?.totalServices ?? 114}</div>
          <div><strong>Pending Worker Apps:</strong> {analytics?.pendingApplications ?? 0}</div>
        </div>
      </div>

      {/* Recent Live Bookings */}
      <div className="dash-section">
        <div className="dash-section-header">
          <h3 className="dash-section-title">{t('admin.bookings')}</h3>
          <Link to="/admin/bookings" className="dash-view-all">{t('common.viewAll')} →</Link>
        </div>
        {loading ? (
          <div className="empty-state"><p>Loading analytics...</p></div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Mode</th>
                <th>Service</th>
                <th>Customer</th>
                <th>Worker</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {recentBookings.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.bookingCode}</strong></td>
                  <td>{b.bookingMode}</td>
                  <td>{b.service?.name}</td>
                  <td>{b.customer?.fullName}</td>
                  <td>{b.assignedWorker?.user?.fullName || 'Matching'}</td>
                  <td><span className="badge badge-primary">{b.status}</span></td>
                </tr>
              ))}
              {recentBookings.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-3)', padding: '24px' }}>
                    No bookings recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
