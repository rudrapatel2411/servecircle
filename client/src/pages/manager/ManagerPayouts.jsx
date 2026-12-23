import { useEffect, useState } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineBanknotes,
  HiOutlineCheckCircle,
  HiOutlineReceiptRefund,
  HiOutlineXCircle,
} from 'react-icons/hi2';
import {
  fetchManagerCancellations,
  fetchManagerWithdrawals,
  processManagerCancellationRefund,
  reviewManagerWithdrawal,
} from '../../utils/bookingApi';
import { playAlertSound, subscribeRealtimeEvent } from '../../utils/realtimeClient';
import '../Dashboard.css';
import '../admin/AdminPages.css';

function fmtInr(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

export default function ManagerPayouts() {
  const [activeTab, setActiveTab] = useState('withdrawals'); // 'withdrawals' | 'refunds'
  const [scopeAll, setScopeAll] = useState(true); // show all cities by default so managers never miss a pending request
  const [withdrawals, setWithdrawals] = useState([]);
  const [cancellations, setCancellations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [toast, setToast] = useState('');
  const [refundInputs, setRefundInputs] = useState({});
  const [utrInputs, setUtrInputs] = useState({});

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const cityParam = scopeAll ? 'ALL' : '';
      const [wRes, cRes] = await Promise.all([
        fetchManagerWithdrawals(cityParam).catch(() => ({ withdrawals: [] })),
        fetchManagerCancellations(cityParam).catch(() => ({ cancellations: [] })),
      ]);
      const wList = wRes?.withdrawals || [];
      const cList = cRes?.cancellations || [];
      setWithdrawals(wList);
      setCancellations(cList);
      setRefundInputs((prev) => {
        const next = { ...prev };
        for (const c of cList) {
          if (next[c.bookingId] === undefined) {
            next[c.bookingId] = String(c.refundAmount || 0);
          }
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [scopeAll]);

  useEffect(() => {
    const u1 = subscribeRealtimeEvent('worker:withdrawal_requested', (p) => {
      playAlertSound('important');
      showToast(`New withdrawal request: ₹${p?.withdrawal?.amount || ''} from ${p?.workerName || 'worker'}`);
      loadAll();
    });
    const u2 = subscribeRealtimeEvent('worker:withdrawal_updated', () => loadAll());
    const u3 = subscribeRealtimeEvent('booking:status_updated', () => loadAll());
    return () => {
      u1();
      u2();
      u3();
    };
  }, [scopeAll]);

  const handleWithdrawalDecision = async (w, status) => {
    let reason = '';
    if (status === 'FAILED') {
      reason = window.prompt(`Reason for rejecting withdrawal ${w.withdrawalCode} (₹${w.amount}):`, 'Account details mismatch / review required') || '';
      if (!reason.trim()) return;
    }
    setBusyId(w.id);
    try {
      await reviewManagerWithdrawal(w.id, {
        status,
        ...(status === 'COMPLETED' && utrInputs[w.id]?.trim() ? { utrNumber: utrInputs[w.id].trim() } : {}),
        ...(status === 'FAILED' ? { failureReason: reason.trim() } : {}),
      });
      showToast(
        status === 'COMPLETED'
          ? `Approved & settled ₹${w.amount} (${w.withdrawalCode}).`
          : `Rejected ${w.withdrawalCode}. ₹${w.amount} restored to worker balance.`
      );
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Could not update withdrawal.');
    } finally {
      setBusyId('');
    }
  };

  const handleRefundDecision = async (c, action) => {
    const amt = Math.max(0, Math.round(Number(refundInputs[c.bookingId] ?? c.refundAmount) || 0));
    const note =
      window.prompt(
        action === 'APPROVE_REFUND'
          ? `Confirm wallet refund of ₹${amt} for ${c.booking?.bookingCode}. Optional note:`
          : `Close cancellation case ${c.booking?.bookingCode} with NO refund. Reason:`,
        action === 'APPROVE_REFUND' ? 'Approved by Manager per cancellation policy' : 'No refund eligible per policy'
      ) || '';
    if (!note.trim()) return;
    setBusyId(c.bookingId);
    try {
      await processManagerCancellationRefund(c.bookingId, {
        action,
        refundAmount: action === 'APPROVE_REFUND' ? amt : 0,
        note: note.trim(),
      });
      showToast(
        action === 'APPROVE_REFUND'
          ? `Refund of ₹${amt} credited to customer's ServeCircle Wallet!`
          : `Cancellation case ${c.booking?.bookingCode} closed.`
      );
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Could not process refund.');
    } finally {
      setBusyId('');
    }
  };

  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'PENDING' || w.status === 'PROCESSING');
  const pendingRefunds = cancellations.filter((c) => c.refundStatus === 'PENDING_MANAGER_REVIEW');

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2>Withdrawals &amp; Cancellation Refund Approvals</h2>
          <p>
            Every worker payout request completes ONLY after your approval. Cancelled advance-paid bookings also wait here for fair wallet refund review.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className={`btn btn-sm ${scopeAll ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setScopeAll((v) => !v)}
          >
            Scope: {scopeAll ? 'All Cities' : 'My City Only'}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadAll} disabled={loading}>
            <HiOutlineArrowPath /> Refresh
          </button>
        </div>
      </div>

      {toast && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '14px', background: '#eff6ff', borderColor: '#93c5fd', color: '#1e3a8a', fontWeight: 700 }}>
          {toast}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="stats-container" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '18px' }}>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fffbeb', color: '#d97706' }}><HiOutlineBanknotes /></div>
          <div className="stat-details">
            <span className="stat-value">{pendingWithdrawals.length}</span>
            <span className="stat-label">Pending Withdrawals ({fmtInr(pendingWithdrawals.reduce((s, w) => s + w.amount, 0))})</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fef2f2', color: '#dc2626' }}><HiOutlineReceiptRefund /></div>
          <div className="stat-details">
            <span className="stat-value">{pendingRefunds.length}</span>
            <span className="stat-label">Pending Refund Reviews</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#ecfdf5', color: '#059669' }}><HiOutlineCheckCircle /></div>
          <div className="stat-details">
            <span className="stat-value">{withdrawals.filter((w) => w.status === 'COMPLETED').length}</span>
            <span className="stat-label">Approved Payouts</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'withdrawals' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('withdrawals')}
        >
          Worker Withdrawals ({pendingWithdrawals.length} pending)
        </button>
        <button
          type="button"
          className={`btn btn-sm ${activeTab === 'refunds' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('refunds')}
        >
          Cancellations &amp; Refunds ({pendingRefunds.length} pending)
        </button>
      </div>

      {activeTab === 'withdrawals' ? (
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Ref / Date</th>
                  <th>Worker</th>
                  <th>Destination</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>UTR / Action</th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((w) => {
                  const isPending = w.status === 'PENDING' || w.status === 'PROCESSING';
                  return (
                    <tr key={w.id}>
                      <td data-label="Ref / Date">
                        <strong>{w.withdrawalCode}</strong>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          {new Date(w.createdAt).toLocaleString('en-IN')}
                        </div>
                      </td>
                      <td data-label="Worker">
                        <strong>{w.workerProfile?.user?.fullName || 'Worker'}</strong>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          {w.workerProfile?.workerCode} · {w.workerProfile?.city || '—'} · {w.workerProfile?.user?.phone || ''}
                        </div>
                      </td>
                      <td data-label="Destination">
                        <strong>{w.payoutType}</strong>
                        <div style={{ fontSize: '0.76rem', color: '#475569' }}>{w.destinationMasked}</div>
                      </td>
                      <td data-label="Amount">
                        <strong style={{ fontSize: '1rem', color: '#0f172a' }}>{fmtInr(w.amount)}</strong>
                      </td>
                      <td data-label="Status">
                        <span className={`pill ${w.status === 'COMPLETED' ? 's-ok' : w.status === 'FAILED' ? 's-er' : 's-wn'}`}>
                          {w.status}
                        </span>
                        {w.utrNumber && <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: '2px' }}>UTR: {w.utrNumber}</div>}
                        {w.failureReason && <div style={{ fontSize: '0.7rem', color: '#b91c1c', marginTop: '2px' }}>{w.failureReason}</div>}
                      </td>
                      <td data-label="Action">
                        {isPending ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '170px' }}>
                            <input
                              type="text"
                              className="form-input"
                              style={{ padding: '5px 8px', fontSize: '0.76rem' }}
                              placeholder="Optional UTR / Ref"
                              value={utrInputs[w.id] || ''}
                              onChange={(e) => setUtrInputs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                            />
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                type="button"
                                disabled={busyId === w.id}
                                onClick={() => handleWithdrawalDecision(w, 'COMPLETED')}
                                className="btn btn-primary btn-sm"
                                style={{ background: '#059669', borderColor: '#059669', padding: '5px 10px' }}
                              >
                                <HiOutlineCheckCircle /> Accept
                              </button>
                              <button
                                type="button"
                                disabled={busyId === w.id}
                                onClick={() => handleWithdrawalDecision(w, 'FAILED')}
                                className="btn btn-outline btn-sm"
                                style={{ color: '#dc2626', borderColor: '#fecaca', padding: '5px 10px' }}
                              >
                                <HiOutlineXCircle /> Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                            {w.reviewedBy?.fullName ? `By ${w.reviewedBy.fullName}` : 'Finalized'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!loading && withdrawals.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                      No worker withdrawal requests found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Booking</th>
                  <th>Customer / Worker</th>
                  <th>Cancel Reason</th>
                  <th>Paid / Fee</th>
                  <th>Refund Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {cancellations.map((c) => {
                  const paidSum = (c.booking?.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
                  const needsReview = c.refundStatus === 'PENDING_MANAGER_REVIEW';
                  return (
                    <tr key={c.id}>
                      <td data-label="Booking">
                        <strong>{c.booking?.bookingCode}</strong>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          {c.booking?.service?.name} · {c.booking?.city}
                        </div>
                      </td>
                      <td data-label="Parties">
                        <div>{c.booking?.customer?.fullName} ({c.booking?.customer?.phone || '—'})</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Worker: {c.booking?.assignedWorker?.user?.fullName || 'Unassigned'}
                        </div>
                      </td>
                      <td data-label="Reason">
                        <div style={{ fontSize: '0.8rem', maxWidth: '240px' }}>
                          <strong>{c.cancelledByRole}:</strong> {c.reason}
                        </div>
                      </td>
                      <td data-label="Paid / Fee">
                        <div>Paid: <strong>{fmtInr(paidSum)}</strong></div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Fee: {fmtInr(c.cancellationFee)} · Sugg. Refund: {fmtInr(c.refundAmount)}
                        </div>
                      </td>
                      <td data-label="Status">
                        <span className={`pill ${c.refundStatus === 'REFUNDED_TO_WALLET' ? 's-ok' : needsReview ? 's-wn' : 's-in'}`}>
                          {c.refundStatus}
                        </span>
                        {c.refundNote && <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: '2px' }}>{c.refundNote}</div>}
                      </td>
                      <td data-label="Action">
                        {needsReview ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '170px' }}>
                            <input
                              type="number"
                              min="0"
                              max={paidSum || c.refundAmount}
                              className="form-input"
                              style={{ padding: '5px 8px', fontSize: '0.76rem' }}
                              value={refundInputs[c.bookingId] ?? String(c.refundAmount || 0)}
                              onChange={(e) => setRefundInputs((p) => ({ ...p, [c.bookingId]: e.target.value }))}
                            />
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                type="button"
                                disabled={busyId === c.bookingId}
                                onClick={() => handleRefundDecision(c, 'APPROVE_REFUND')}
                                className="btn btn-primary btn-sm"
                                style={{ background: '#059669', borderColor: '#059669', padding: '5px 10px' }}
                              >
                                Refund
                              </button>
                              <button
                                type="button"
                                disabled={busyId === c.bookingId}
                                onClick={() => handleRefundDecision(c, 'CLOSE_NO_REFUND')}
                                className="btn btn-outline btn-sm"
                                style={{ padding: '5px 10px' }}
                              >
                                Close
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.74rem', color: '#64748b' }}>Resolved</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!loading && cancellations.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>
                      No cancelled bookings or refund cases recorded.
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
}
