import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineClipboardDocumentCheck,
  HiOutlineAcademicCap,
  HiOutlineCalendarDays,
  HiOutlineUsers,
  HiOutlineMapPin,
  HiOutlineArrowRight,
  HiOutlineArrowPath,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession.js';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient.js';
import '../Dashboard.css';
import '../admin/AdminPages.css';

export default function ManagerDashboard() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [pendingEmergencies, setPendingEmergencies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, emRes] = await Promise.all([
        requestApi('/api/manager/dashboard'),
        requestApi('/api/manager/emergency-bookings').catch(() => ({ bookings: [] })),
      ]);
      setData(res);
      setPendingEmergencies((emRes?.bookings || []).filter((b) => b.status === 'SEARCHING'));
    } catch (err) {
      setError(err.message || 'Failed to load manager dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    const unsub1 = subscribeRealtimeEvent('booking:emergency_request', () => loadDashboard());
    const unsub2 = subscribeRealtimeEvent('booking:status_updated', () => loadDashboard());
    return () => {
      unsub1();
      unsub2();
    };
  }, []);

  const stats = data?.stats || {};
  const cityLabel = data?.activeCityFilter || data?.assignedCity || 'All Cities';

  const kpis = [
    {
      label: t('manager.workers', 'Pending Worker Apps'),
      value: stats.pendingApplications ?? 0,
      icon: <HiOutlineClipboardDocumentCheck />,
      color: '#2563eb',
      bg: '#eff6ff',
      to: '/manager/workers',
    },
    {
      label: t('navExtra.schedule', 'Scheduled Assessments'),
      value: stats.scheduledAppointments ?? 0,
      icon: <HiOutlineCalendarDays />,
      color: '#7c3aed',
      bg: '#f5f3ff',
      to: '/manager/workers',
    },
    {
      label: t('manager.training', 'Pending Test Grades'),
      value: stats.pendingGradeTests ?? 0,
      icon: <HiOutlineAcademicCap />,
      color: '#d97706',
      bg: '#fffbeb',
      to: '/manager/training',
    },
    {
      label: t('admin.workers', 'City Workers'),
      value: stats.totalWorkers ?? 0,
      icon: <HiOutlineUsers />,
      color: '#059669',
      bg: '#ecfdf5',
      to: '/manager/workers',
    },
  ];

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8', fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px' }}>
            <HiOutlineMapPin /> City: {cityLabel}
          </div>
          <h2>{t('panels.manager', 'Manager Operations')}</h2>
          <p>Review worker skill applications, track all/done bookings, and manage rookie training &amp; tests.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Link to="/manager/bookings?status=DONE" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Done Bookings <HiOutlineArrowRight />
          </Link>
          <button className="btn btn-outline btn-sm" onClick={loadDashboard} disabled={loading}>
            <HiOutlineArrowPath /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b' }}>
          {error}
        </div>
      )}

      {pendingEmergencies.length > 0 && (
        <div
          className="card"
          style={{
            padding: '16px 20px',
            marginBottom: '18px',
            border: '2px solid #ef4444',
            background: '#fff5f5',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
            <strong style={{ color: '#991b1b', fontSize: '0.98rem' }}>
              🚨 Incoming Emergency Requests ({pendingEmergencies.length})
            </strong>
            <Link to="/manager/emergency" style={{ color: '#b91c1c', fontWeight: 700, fontSize: '0.85rem' }}>
              Open Emergency Desk →
            </Link>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {pendingEmergencies.slice(0, 4).map((em) => (
              <div
                key={em.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#fff',
                  border: '1px solid #fecaca',
                }}
              >
                <div>
                  <strong style={{ color: '#b91c1c', fontSize: '0.86rem' }}>
                    {em.bookingCode} · {em.emergencyScenario || em.service?.name}
                  </strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--sub)' }}>
                    {em.customer?.fullName} {em.customer?.phone ? `· ${em.customer.phone}` : ''} — {em.address}
                  </div>
                </div>
                <Link
                  to={`/manager/emergency?bookingId=${encodeURIComponent(em.id)}`}
                  className="btn btn-primary btn-sm"
                  style={{ background: '#dc2626', borderColor: '#dc2626', textDecoration: 'none' }}
                >
                  Call &amp; Send Worker →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="stats-container" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px', marginBottom: '20px' }}>
        {kpis.map((item) => (
          <Link key={item.label} to={item.to} className="stat-card" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="stat-icon" style={{ background: item.bg, color: item.color }}>{item.icon}</div>
            <div className="stat-details">
              <span className="stat-value">{loading ? '—' : item.value}</span>
              <span className="stat-label">{item.label}</span>
            </div>
          </Link>
        ))}
      </div>

      {/* Revenue & Approvals Breakdown */}
      <div className="stats-container" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px', marginBottom: '20px' }}>
        <Link to="/manager/activity" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', border: '1.5px solid #bbf7d0' }}>
          <div className="stat-icon" style={{ background: '#ecfdf5', color: '#059669' }}><HiOutlineArrowRight /></div>
          <div className="stat-details">
            <span className="stat-value">₹{Number(data?.revenue?.totalGrossRevenue || 0).toLocaleString('en-IN')}</span>
            <span className="stat-label">Total Revenue ({cityLabel})</span>
          </div>
        </Link>
        <Link to="/manager/activity" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', border: '1.5px solid #bfdbfe' }}>
          <div className="stat-icon" style={{ background: '#eff6ff', color: '#1d4ed8' }}><HiOutlineArrowRight /></div>
          <div className="stat-details">
            <span className="stat-value">₹{Number(data?.revenue?.netPlatformRevenue || 0).toLocaleString('en-IN')}</span>
            <span className="stat-label">Net Platform Earnings</span>
          </div>
        </Link>
        <Link to="/manager/payouts" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', border: (data?.kpis?.pendingWithdrawalsCount || 0) > 0 ? '2px solid #f59e0b' : undefined }}>
          <div className="stat-icon" style={{ background: '#fffbeb', color: '#d97706' }}><HiOutlineCalendarDays /></div>
          <div className="stat-details">
            <span className="stat-value">{data?.kpis?.pendingWithdrawalsCount ?? 0}</span>
            <span className="stat-label">Pending Withdrawals (₹{Number(data?.kpis?.pendingWithdrawals || 0).toLocaleString('en-IN')})</span>
          </div>
        </Link>
        <Link to="/manager/payouts" className="stat-card" style={{ textDecoration: 'none', color: 'inherit', border: (data?.kpis?.pendingRefundsCount || 0) > 0 ? '2px solid #ef4444' : undefined }}>
          <div className="stat-icon" style={{ background: '#fef2f2', color: '#dc2626' }}><HiOutlineClipboardDocumentCheck /></div>
          <div className="stat-details">
            <span className="stat-value">{data?.kpis?.pendingRefundsCount ?? 0}</span>
            <span className="stat-label">Pending Refund Reviews</span>
          </div>
        </Link>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>All &amp; Done Bookings</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Inspect live bookings, view completed &amp; closed (Done) bookings across all cities, check quotations, and dispatch workers.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link to="/manager/bookings?status=DONE" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
              View Done Bookings <HiOutlineArrowRight />
            </Link>
            <Link to="/manager/bookings" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
              All Bookings
            </Link>
          </div>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>Withdrawals &amp; Refunds</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Approve or reject worker payout requests and review advance refunds for cancelled bookings across Food, Travel, Events &amp; all services.
          </p>
          <Link to="/manager/payouts" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open Payout Approvals <HiOutlineArrowRight />
          </Link>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>Worker Assessments &amp; Onboarding</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Review skill applications, schedule practical/online assessments, record attendance, grade tests, and manage worker level progression &amp; QR IDs.
          </p>
          <Link to="/manager/workers" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open Assessments <HiOutlineArrowRight />
          </Link>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>Rookie Training &amp; Tests</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Approve or direct-schedule rookie training batches, mark daily attendance, grade weekly/final tests, manage training videos, and promote to Junior.
          </p>
          <Link to="/manager/training" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open Rookie Training <HiOutlineArrowRight />
          </Link>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>Support &amp; Complaints</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Review city complaints, update ticket status (In Progress, Escalated, Resolved, Closed), and log resolution notes.
          </p>
          <Link to="/manager/complaints" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open Complaints <HiOutlineArrowRight />
          </Link>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>Coupons &amp; Offers</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Create and manage promo codes, discount percentages/amounts, usage limits, and validity windows.
          </p>
          <Link to="/manager/coupons" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open Coupons <HiOutlineArrowRight />
          </Link>
        </div>

        <div className="card" style={{ padding: '20px' }}>
          <h3 style={{ margin: '0 0 8px' }}>B2B Society &amp; Enterprise Portal</h3>
          <p style={{ color: 'var(--sub)', fontSize: '0.9rem', marginBottom: '14px' }}>
            Review B2B AMC contracts, assign crew to bulk work orders, reply to society support tickets, and manage B2B invoices.
          </p>
          <Link to="/manager/b2b" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
            Open B2B Operations <HiOutlineArrowRight />
          </Link>
        </div>
      </div>
    </div>
  );
}
