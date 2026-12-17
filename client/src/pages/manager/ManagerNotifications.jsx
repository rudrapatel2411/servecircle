import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowPath,
  HiOutlineBell,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineMegaphone,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import '../admin/AdminPages.css';

export default function ManagerNotifications() {
  const [notifications, setNotifications] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadNotifications = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await requestApi('/api/manager/notifications');
      setNotifications(data.notifications || []);
    } catch (err) {
      setError(err.message || 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    const u1 = subscribeRealtimeEvent('notification:new', () => loadNotifications());
    const u2 = subscribeRealtimeEvent('booking:emergency_request', () => loadNotifications());
    const onFocus = () => loadNotifications();
    window.addEventListener('focus', onFocus);
    return () => {
      u1();
      u2();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await requestApi(`/api/manager/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    } catch (err) {
      setError(err.message || 'Failed to mark as read');
    }
  };

  const handleMarkAllRead = async () => {
    setBusy(true);
    try {
      await requestApi('/api/manager/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      setError(err.message || 'Failed to mark all as read');
    } finally {
      setBusy(false);
    }
  };

  const filtered = notifications.filter((n) => {
    if (filter === 'unread') return !n.isRead;
    if (filter === 'broadcast') {
      return (
        n.type === 'notification:new' ||
        ['broadcast', 'promotion', 'alert', 'system'].includes(n.category)
      );
    }
    if (filter === 'emergency') {
      return n.type === 'EMERGENCY_DISPATCH_REQUEST' || n.type === 'SERVICE_COMPLETED';
    }
    return true;
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HiOutlineBell /> Notifications &amp; Broadcasts
            {unreadCount > 0 && <span className="badge badge-danger">{unreadCount} unread</span>}
          </h2>
          <p>View Admin broadcasts, emergency dispatch alerts, completed service updates, and worker/B2B alerts.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {unreadCount > 0 && (
            <button type="button" className="btn btn-outline btn-sm" onClick={handleMarkAllRead} disabled={busy}>
              <HiOutlineCheckCircle /> Mark All Read
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" onClick={loadNotifications} disabled={loading}>
            <HiOutlineArrowPath /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b' }}>
          {error}
        </div>
      )}

      <div className="tabs-bar" style={{ marginBottom: '16px', flexWrap: 'wrap' }}>
        {[
          { id: 'all', label: `All (${notifications.length})` },
          { id: 'unread', label: `Unread (${unreadCount})` },
          { id: 'broadcast', label: 'Admin Broadcasts' },
          { id: 'emergency', label: 'Emergencies & Completed' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${filter === t.id ? 'active' : ''}`}
            onClick={() => setFilter(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card" style={{ padding: '24px' }}>Loading notifications...</div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: '32px', textAlign: 'center', color: 'var(--sub)' }}>
          No notifications in this view.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filtered.map((n) => {
            const isBroadcast = n.type === 'notification:new' || ['broadcast', 'promotion', 'alert', 'system'].includes(n.category);
            const isEmergency = n.type === 'EMERGENCY_DISPATCH_REQUEST';
            return (
              <div
                key={n.id}
                className="card"
                style={{
                  padding: '16px 18px',
                  borderLeft: `4px solid ${isEmergency ? '#dc2626' : isBroadcast ? '#2563eb' : '#10b981'}`,
                  background: n.isRead ? '#fff' : '#f8fafc',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                      {isEmergency ? (
                        <HiOutlineExclamationTriangle style={{ color: '#dc2626' }} />
                      ) : isBroadcast ? (
                        <HiOutlineMegaphone style={{ color: '#2563eb' }} />
                      ) : (
                        <HiOutlineBell style={{ color: '#059669' }} />
                      )}
                      <strong style={{ fontSize: '0.96rem' }}>{n.title}</strong>
                      {!n.isRead && <span className="badge badge-info">New</span>}
                      {n.category && <span className="badge badge-warning">{n.category}</span>}
                    </div>
                    <p style={{ margin: '4px 0 6px', fontSize: '0.88rem', color: 'var(--ink)' }}>{n.message}</p>
                    <span style={{ fontSize: '0.76rem', color: 'var(--sub)' }}>
                      {new Date(n.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {n.actionUrl && (
                      <Link to={n.actionUrl} className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
                        Open →
                      </Link>
                    )}
                    {!n.isRead && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => handleMarkRead(n.id)}>
                        Mark Read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
