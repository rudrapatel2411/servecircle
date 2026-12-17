import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  HiOutlineArrowPath,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineMapPin,
  HiOutlinePaperAirplane,
  HiOutlinePhone,
  HiOutlineUser,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import '../admin/AdminPages.css';

export default function ManagerEmergency({ mode = 'manager' }) {
  const isAdminMode = mode === 'admin';
  const listEndpoint = isAdminMode ? '/api/admin/bookings?isEmergency=true' : '/api/manager/emergency-bookings';
  const detailBase = isAdminMode ? '/api/admin/bookings' : '/api/manager/emergency-bookings';
  const [searchParams, setSearchParams] = useSearchParams();
  const focusBookingId = searchParams.get('bookingId') || '';

  const [bookings, setBookings] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detailBundle, setDetailBundle] = useState(null);
  const [showAllWorkers, setShowAllWorkers] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [dispatchingId, setDispatchingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadBookings = async (preferId = '') => {
    setLoading(true);
    setError('');
    try {
      const data = await requestApi(listEndpoint);
      const list = data.bookings || [];
      setBookings(list);

      const targetId =
        preferId ||
        focusBookingId ||
        selectedId ||
        list.find((b) => b.status === 'SEARCHING')?.id ||
        list[0]?.id ||
        '';

      if (targetId && list.some((b) => b.id === targetId)) {
        await loadDetail(targetId);
      } else {
        setSelectedId('');
        setDetailBundle(null);
      }
    } catch (err) {
      setError(err.message || 'Failed to load emergency requests');
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (bookingId) => {
    setSelectedId(bookingId);
    setLoadingDetail(true);
    setShowAllWorkers(false);
    setError('');
    try {
      const data = await requestApi(`${detailBase}/${encodeURIComponent(bookingId)}`);
      setDetailBundle(data);
    } catch (err) {
      setError(err.message || 'Failed to load worker list');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    loadBookings();
  }, [focusBookingId]);

  useEffect(() => {
    const unsub1 = subscribeRealtimeEvent('booking:emergency_request', (p) => {
      setNotice(`🚨 NEW EMERGENCY REQUEST: ${p?.emergencyScenario || p?.serviceName || p?.bookingCode || ''}`);
      loadBookings(p?.bookingId || '');
    });
    const unsub2 = subscribeRealtimeEvent('booking:status_updated', () => {
      loadBookings(selectedId);
    });
    return () => {
      unsub1();
      unsub2();
    };
  }, [selectedId]);

  const handleDirectSend = async (worker, forceAssign = false) => {
    if (!detailBundle?.booking?.id) return;
    setError('');
    setNotice('');
    setDispatchingId(worker.workerProfileId);
    try {
      await requestApi(`${detailBase}/${encodeURIComponent(detailBundle.booking.id)}/dispatch-worker`, {
        method: 'POST',
        body: {
          workerProfileId: worker.workerProfileId,
          forceAssign,
          note: `${isAdminMode ? 'Admin' : 'Manager'} direct emergency dispatch after phone confirmation`,
        },
      });
      setNotice(`✅ Assigned ${worker.fullName} (${worker.workerCode}) to ${detailBundle.booking.bookingCode}. Normal service workflow is now active.`);
      setSearchParams({}, { replace: true });
      await loadBookings(detailBundle.booking.id);
    } catch (err) {
      setError(err.message || 'Failed to assign worker');
    } finally {
      setDispatchingId('');
    }
  };

  const pendingEmergencies = bookings.filter((b) => b.status === 'SEARCHING');
  const allWorkers = detailBundle?.workerDiagnostics || [];
  const relatedWorkers = allWorkers.filter((w) => w.hasExactSkill || w.hasCategorySkill);
  const displayedWorkers = showAllWorkers || relatedWorkers.length === 0 ? allWorkers : relatedWorkers;

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HiOutlineExclamationTriangle /> Emergency Dispatch Desk
          </h2>
          <p>
            Receive live emergency requests, call service-related workers to confirm availability, and click Direct Send to assign them.
          </p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => loadBookings(selectedId)} disabled={loading}>
          <HiOutlineArrowPath /> Refresh
        </button>
      </div>

      {notice && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#bbf7d0', background: '#f0fdf4', color: '#166534', fontWeight: 700 }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {/* Pending Emergency Queue */}
      <div className="card" style={{ padding: '18px', marginBottom: '18px', border: pendingEmergencies.length > 0 ? '2px solid #ef4444' : undefined, background: pendingEmergencies.length > 0 ? '#fff5f5' : undefined }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, color: pendingEmergencies.length > 0 ? '#991b1b' : 'var(--ink)' }}>
            🚨 Pending Emergency Requests ({pendingEmergencies.length})
          </h3>
          <span style={{ fontSize: '0.82rem', color: 'var(--sub)' }}>
            Total Emergency Orders: {bookings.length}
          </span>
        </div>

        {loading ? (
          <p style={{ color: 'var(--sub)' }}>Loading emergency requests...</p>
        ) : bookings.length === 0 ? (
          <p style={{ color: 'var(--sub)', margin: 0 }}>No emergency requests right now.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
            {bookings.map((b) => {
              const isSelected = selectedId === b.id;
              const isSearching = b.status === 'SEARCHING';
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => loadDetail(b.id)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    padding: '14px',
                    cursor: 'pointer',
                    border: isSelected ? '2px solid #2563eb' : isSearching ? '1px solid #fca5a5' : '1px solid #e2e8f0',
                    background: isSelected ? '#eff6ff' : '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <strong style={{ fontSize: '0.88rem', color: isSearching ? '#b91c1c' : '#0f172a' }}>
                      {b.bookingCode}
                    </strong>
                    <span className={`badge ${isSearching ? 'badge-danger' : 'badge-success'}`}>
                      {isSearching ? 'AWAITING WORKER' : b.status}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: '4px' }}>
                    {b.emergencyScenario || b.service?.name}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--sub)' }}>
                    {b.customer?.fullName} {b.customer?.phone ? `· ${b.customer.phone}` : ''}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--sub)', marginTop: '2px' }}>
                    <HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {b.city} — {b.address}
                  </div>
                  {b.assignedWorker && (
                    <div style={{ fontSize: '0.78rem', color: '#166534', fontWeight: 700, marginTop: '6px' }}>
                      Assigned: {b.assignedWorker.user?.fullName} ({b.assignedWorker.user?.phone})
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Emergency Detail + Related Workers Roster */}
      {detailBundle?.booking && (
        <div className="card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', paddingBottom: '14px', borderBottom: '1px solid #e2e8f0', marginBottom: '16px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>
                  {detailBundle.booking.bookingCode} — {detailBundle.booking.emergencyScenario || detailBundle.booking.service?.name}
                </h3>
                <span className={`badge ${detailBundle.booking.status === 'SEARCHING' ? 'badge-danger' : 'badge-success'}`}>
                  {detailBundle.booking.status}
                </span>
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink)', marginTop: '6px' }}>
                <HiOutlineUser style={{ verticalAlign: 'middle' }} /> <strong>{detailBundle.booking.customer?.fullName}</strong>
                {detailBundle.booking.customer?.phone && (
                  <>
                    {' · '}
                    <a href={`tel:${detailBundle.booking.customer.phone}`} style={{ color: '#2563eb', fontWeight: 700 }}>
                      <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> {detailBundle.booking.customer.phone}
                    </a>
                  </>
                )}
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--sub)', marginTop: '4px' }}>
                <HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {detailBundle.booking.city} · {detailBundle.booking.address}
              </div>
            </div>

            {detailBundle.booking.assignedWorker && (
              <div style={{ padding: '10px 14px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', fontSize: '0.84rem' }}>
                <div><strong><HiOutlineCheckCircle style={{ verticalAlign: 'middle' }} /> Dispatched Worker:</strong> {detailBundle.booking.assignedWorker.user?.fullName}</div>
                <div>
                  Phone:{' '}
                  <a href={`tel:${detailBundle.booking.assignedWorker.user?.phone}`} style={{ color: '#15803d', fontWeight: 700 }}>
                    {detailBundle.booking.assignedWorker.user?.phone}
                  </a>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <h4 style={{ margin: 0 }}>
              Service-Related Workers ({relatedWorkers.length} matching · {allWorkers.length} total)
            </h4>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowAllWorkers((v) => !v)}
            >
              {showAllWorkers ? 'Show Matching Service Workers Only' : 'Show All Workers'}
            </button>
          </div>

          {loadingDetail ? (
            <p style={{ color: 'var(--sub)' }}>Loading worker details...</p>
          ) : displayedWorkers.length === 0 ? (
            <p style={{ color: 'var(--sub)' }}>No workers found for this service.</p>
          ) : (
            <div className="sc-table-scroll">
              <table className="data-table sc-table-cards">
                <thead>
                  <tr>
                    <th>Worker</th>
                    <th>Phone</th>
                    <th>Skill Match</th>
                    <th>Status</th>
                    <th>Distance / ETA</th>
                    <th>Call &amp; Direct Send</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedWorkers.map((w) => {
                    const isAssignedHere = detailBundle.booking.assignedWorkerId === w.workerProfileId;
                    const canSend = detailBundle.booking.status === 'SEARCHING';
                    return (
                      <tr key={w.workerProfileId}>
                        <td data-label="Worker">
                          <strong>{w.fullName}</strong>
                          <div style={{ fontSize: '0.76rem', color: 'var(--sub)' }}>
                            {w.workerCode} · {w.city || '—'} · ★ {Number(w.ratingAvg || 5).toFixed(1)}
                          </div>
                        </td>
                        <td data-label="Phone">
                          <span style={{ fontWeight: 600 }}>{w.phone || '—'}</span>
                        </td>
                        <td data-label="Skill Match">
                          <span className={`badge ${w.hasExactSkill ? 'badge-success' : w.hasCategorySkill ? 'badge-info' : 'badge-warning'}`}>
                            {w.hasExactSkill ? 'Exact Skill' : w.hasCategorySkill ? 'Same Category' : 'Other'}
                          </span>
                          {w.matchedSkillName && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--sub)', marginTop: '2px' }}>{w.matchedSkillName}</div>
                          )}
                        </td>
                        <td data-label="Status">
                          <span className={`badge ${w.dutyStatus === 'online' ? 'badge-success' : 'badge-warning'}`}>
                            {w.dutyStatus === 'online' ? 'Online' : 'Offline'}
                          </span>
                          {w.isOccupied && (
                            <div style={{ fontSize: '0.74rem', color: '#b45309', fontWeight: 700, marginTop: '2px' }}>
                              Occupied
                            </div>
                          )}
                        </td>
                        <td data-label="Distance / ETA">
                          {w.distanceKm != null ? `${w.distanceKm.toFixed(1)} km · ~${w.etaMin} min` : 'GPS pending'}
                        </td>
                        <td data-label="Call & Direct Send">
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            {w.phone && (
                              <a
                                href={`tel:${w.phone}`}
                                className="btn btn-outline btn-sm"
                                style={{ textDecoration: 'none' }}
                              >
                                <HiOutlinePhone /> Call
                              </a>
                            )}
                            {isAssignedHere ? (
                              <span className="badge badge-success">Assigned</span>
                            ) : canSend ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={dispatchingId === w.workerProfileId}
                                onClick={() => handleDirectSend(w, w.isOccupied)}
                                style={{ background: '#dc2626', borderColor: '#dc2626' }}
                              >
                                <HiOutlinePaperAirplane />
                                {dispatchingId === w.workerProfileId
                                  ? 'Sending...'
                                  : w.isOccupied
                                  ? 'Force Send'
                                  : 'Direct Send'}
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.78rem', color: 'var(--sub)' }}>Dispatched</span>
                            )}
                          </div>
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
    </div>
  );
}
