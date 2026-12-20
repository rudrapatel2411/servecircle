import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineUserGroup,
  HiOutlineClock,
} from 'react-icons/hi2';
import { fetchB2BClientOverview } from '../../utils/b2bApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const STATUS_BADGE = {
  REQUESTED: { bg: '#fef3c7', text: '#92400e', label: 'Sent to Admin' },
  ASSIGNED: { bg: '#dbeafe', text: '#1e40af', label: 'Workers Assigned' },
  IN_PROGRESS: { bg: '#e0e7ff', text: '#3730a3', label: 'Work In Progress' },
  COMPLETED: { bg: '#dcfce7', text: '#166534', label: 'Completed' },
  CANCELLED: { bg: '#fee2e2', text: '#991b1b', label: 'Cancelled' },
};

const B2BClientHistory = () => {
  const navigate = useNavigate();
  const [workOrders, setWorkOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');

  const loadOrders = useCallback(async () => {
    try {
      const data = await fetchB2BClientOverview();
      setWorkOrders(data.workOrders || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
    return subscribeRealtimeEvent('b2b:work_order_updated', loadOrders);
  }, [loadOrders]);

  const filtered = workOrders.filter((w) => filter === 'ALL' || w.status === filter);

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Work Order History & Live Tracking</h1>
          <p className="page-subtitle">Track Admin crew dispatch, assigned specialists, and on-site completion status.</p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/b2b/services')}>
          + Book New Work Order
        </button>
      </div>

      <div className="tabs-bar" style={{ marginBottom: '20px' }}>
        {['ALL', 'REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED'].map((tab) => (
          <button
            key={tab}
            type="button"
            className={`tab-btn ${filter === tab ? 'active' : ''}`}
            onClick={() => setFilter(tab)}
          >
            {tab === 'ALL'
              ? 'All'
              : tab.replace('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonCardGrid count={4} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>No work orders found in this status.</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/b2b/services')}>
            Schedule a Work Order
          </button>
        </div>
      ) : (
        <div className="sc-auto-grid-wide">
          {filtered.map((wo) => {
            const st = STATUS_BADGE[wo.status] || STATUS_BADGE.REQUESTED;
            return (
              <div key={wo.id} className="b2b-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#2563eb' }}>{wo.orderCode}</span>
                    <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, background: st.bg, color: st.text }}>
                      {st.label}
                    </span>
                  </div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '1.05rem', color: '#0f172a' }}>{wo.serviceName}</h3>
                  <div style={{ display: 'grid', gap: '6px', fontSize: '0.84rem', color: '#475569' }}>
                    <div><HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> <strong>{wo.locationLabel}</strong> — {wo.fullSiteAddress}</div>
                    <div><HiOutlineClock style={{ verticalAlign: 'middle' }} /> {wo.executionDate} · {wo.timeSlot}</div>
                    <div><HiOutlineUserGroup style={{ verticalAlign: 'middle' }} /> Crew Required: {wo.workersRequired} workers</div>
                    <div><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Site POC: {wo.contactName} ({wo.contactPhone})</div>
                  </div>

                  {wo.assignments?.length > 0 && (
                    <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1e40af', marginBottom: '4px', textTransform: 'uppercase' }}>
                        Assigned ServeCircle Crew
                      </div>
                      {wo.assignments.map((a) => (
                        <div key={a.id} style={{ fontSize: '0.82rem', color: '#0f172a', display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '2px 0' }}>
                          <span><strong>{a.workerProfile?.user?.fullName}</strong> ({a.roleLabel})</span>
                          <a href={`tel:${a.workerProfile?.user?.phone}`} style={{ color: '#1d4ed8', fontWeight: 700, textDecoration: 'none' }}>
                            {a.workerProfile?.user?.phone}
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.78rem', color: '#64748b' }}>Total (incl. 18% GST)</span>
                  <strong className="sc-tnum" style={{ fontSize: '1.1rem', color: '#0f172a' }}>
                    ₹{(wo.totalAmountInr || 0).toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default B2BClientHistory;
