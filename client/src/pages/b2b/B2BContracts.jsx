import { useState, useEffect, useCallback } from 'react';
import { HiOutlinePhone } from 'react-icons/hi2';
import { fetchAdminB2BOverview, reviewAdminB2BContract } from '../../utils/b2bApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BContracts = () => {
  const [contracts, setContracts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const loadData = useCallback(async () => {
    try {
      const res = await fetchAdminB2BOverview();
      setContracts(res.contracts || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    return subscribeRealtimeEvent('b2b:contract_requested', loadData);
  }, [loadData]);

  const handleAction = async (id, status) => {
    setBusyId(id);
    try {
      await reviewAdminB2BContract(id, {
        status,
        adminNote: status === 'ACTIVE' ? 'Approved & activated by Admin Desk.' : `Updated to ${status} by Admin.`,
      });
      await loadData();
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Admin B2B AMC Contracts</h1>
          <p className="page-subtitle">Approve incoming society/corporate AMC proposals and monitor active agreements.</p>
        </div>
      </div>

      {loading ? (
        <SkeletonCardGrid count={3} />
      ) : contracts.length === 0 ? (
        <div className="empty-state">No B2B contracts found.</div>
      ) : (
        <div className="sc-auto-grid-wide">
          {contracts.map((c) => (
            <div key={c.id} className="b2b-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                  <strong style={{ color: '#2563eb', fontSize: '0.82rem' }}>{c.contractCode}</strong>
                  <span className={`badge ${c.status === 'ACTIVE' ? 'badge-success' : c.status === 'PENDING_APPROVAL' ? 'badge-warning' : 'badge-neutral'}`}>
                    {c.status.replace('_', ' ')}
                  </span>
                </div>
                <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>{c.title}</h3>
                <div style={{ fontSize: '0.84rem', color: '#475569', display: 'grid', gap: '4px' }}>
                  <div><strong>Organization:</strong> {c.organization?.name}</div>
                  <div><strong>Category:</strong> {c.categoryName} · {c.frequency}</div>
                  <div><strong>Crew Allocated:</strong> {c.workersAllocated} workers</div>
                  <div><strong>Scope:</strong> {c.locationSummary}</div>
                  <div>
                    <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> POC: {c.contactName} —{' '}
                    <a href={`tel:${c.contactPhone}`} style={{ color: '#1d4ed8', fontWeight: 700 }}>{c.contactPhone}</a>
                  </div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong className="sc-tnum" style={{ color: '#1e40af', fontSize: '1.1rem' }}>
                  ₹{(c.monthlyValueInr || 0).toLocaleString('en-IN')}/mo
                </strong>
                <div className="sc-actions-wrap">
                  {c.status !== 'ACTIVE' && (
                    <button className="btn btn-primary btn-sm" disabled={busyId === c.id} onClick={() => handleAction(c.id, 'ACTIVE')}>
                      Approve & Activate
                    </button>
                  )}
                  {c.status === 'ACTIVE' && (
                    <button className="btn btn-outline btn-sm" disabled={busyId === c.id} onClick={() => handleAction(c.id, 'PAUSED')}>
                      Pause
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default B2BContracts;
