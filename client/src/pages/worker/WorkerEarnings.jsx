import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineArrowTrendingUp,
  HiOutlineBanknotes,
  HiOutlineClock,
  HiOutlineCreditCard,
  HiOutlineBolt,
  HiOutlineCheckBadge,
  HiOutlineBuildingLibrary,
  HiOutlineQrCode,
  HiOutlineExclamationTriangle,
  HiOutlineCheckCircle,
  HiOutlineSparkles,
} from 'react-icons/hi2';
import WorkerAuthPrompt from './WorkerAuthPrompt';
import WorkerAccessGuard from './WorkerAccessGuard';
import { useWorkerAuth } from './useWorkerAuth';
import {
  savePayoutAccount,
  fetchWorkerLedger,
  requestWithdrawal,
} from './workerApi';
import { formatDate, formatInr } from './workerHelpers';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import '../Dashboard.css';
import './WorkerPages.css';

const formatEnum = (v) =>
  String(v || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const methodLabel = (method) => {
  const m = String(method || '').toUpperCase();
  if (m === 'WALLET_DEMO') return 'Wallet';
  if (m === 'UPI_DEMO') return 'UPI';
  if (m === 'CARD_DEMO') return 'Card';
  if (m === 'CASH_DEMO') return 'Cash (COD)';
  if (m === 'ONLINE_DEMO') return 'Online';
  return formatEnum(m);
};

const statusPillClass = (status) => {
  const s = String(status || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'CREDITED' || s === 'PAID') return 's-ok';
  if (s === 'FAILED') return 's-er';
  return 's-wn';
};

const WorkerEarnings = () => {
  const { t } = useTranslation();
  const { token, user, isAuthenticated, signIn, authError, authLoading, workerStatus } = useWorkerAuth();

  const [ledger, setLedger] = useState(null);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [withdrawNotice, setWithdrawNotice] = useState(null);
  const [modalError, setModalError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);
  const [submittingWithdrawal, setSubmittingWithdrawal] = useState(false);

  const [payoutForm, setPayoutForm] = useState({
    payoutType: 'UPI',
    upiId: '',
    accountNumber: '',
    ifscCode: '',
    accountHolderName: '',
  });

  const loadData = async () => {
    if (!token) return;
    setError('');
    try {
      const earningsRes = await fetchWorkerLedger(token);
      setLedger(earningsRes);
    } catch (err) {
      setError(err.message || 'Unable to load earnings ledger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadData();
    const u1 = subscribeRealtimeEvent('booking:payment_updated', loadData);
    const u2 = subscribeRealtimeEvent('worker:withdrawal_updated', loadData);
    return () => {
      u1();
      u2();
    };
  }, [token]);

  const payoutAccount = ledger?.payoutAccount || null;
  const entries = ledger?.entries || [];
  const withdrawals = ledger?.withdrawals || [];
  const defaultCommPct = ledger?.defaultCommissionPct ?? 25;

  const grossEarnings = ledger?.grossEarnings ?? 0;
  const totalCommission = ledger?.totalCommission ?? 0;
  const totalTips = ledger?.totalTips ?? 0;
  const b2bTotalTakeHome = ledger?.b2bTotalTakeHome ?? 0;
  const totalTakeHome = ledger?.totalTakeHome ?? 0;
  const onlineCredited = ledger?.onlineCredited ?? 0;
  const codCashInHand = ledger?.codCashInHand ?? 0;
  const codLiability = ledger?.codLiability ?? 0;
  const totalWithdrawnCompleted = ledger?.totalWithdrawnCompleted ?? 0;
  const totalWithdrawnPending = ledger?.totalWithdrawnPending ?? 0;
  const availableBalance = ledger?.availableBalance ?? 0;

  const minAllowedWithdraw = useMemo(() => {
    if (availableBalance <= 0) return 0;
    return availableBalance < 100 ? availableBalance : 100;
  }, [availableBalance]);

  const openPayoutModal = () => {
    setModalError('');
    if (payoutAccount) {
      setPayoutForm({
        payoutType: payoutAccount.payoutType === 'BANK_ACCOUNT' ? 'BANK_ACCOUNT' : 'UPI',
        upiId: payoutAccount.upiId || '',
        accountNumber: payoutAccount.accountNumber || '',
        ifscCode: payoutAccount.ifscCode || '',
        accountHolderName: payoutAccount.accountHolderName || '',
      });
    } else {
      setPayoutForm({
        payoutType: 'UPI',
        upiId: '',
        accountNumber: '',
        ifscCode: '',
        accountHolderName: user?.fullName || user?.name || '',
      });
    }
    setShowPayoutModal(true);
  };

  const openWithdrawModal = () => {
    setModalError('');
    if (!payoutAccount) {
      openPayoutModal();
      return;
    }
    setWithdrawAmount(availableBalance > 0 ? String(availableBalance) : '');
    setWithdrawNotes('');
    setShowWithdrawModal(true);
  };

  const handleSavePayoutAccount = async (e) => {
    e.preventDefault();
    if (!token) return;
    setModalError('');
    setSavingAccount(true);
    try {
      await savePayoutAccount(token, payoutForm);
      setShowPayoutModal(false);
      setWithdrawNotice({
        tone: 'ok',
        title: 'Payout Account Saved',
        message: 'Your verified demo payout destination is ready for withdrawals.',
      });
      await loadData();
    } catch (err) {
      setModalError(err.message || 'Failed to save payout account');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleWithdrawalSubmit = async (e) => {
    e.preventDefault();
    setModalError('');
    const amountNum = Math.round(Number(withdrawAmount));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setModalError('Enter a valid withdrawal amount.');
      return;
    }
    if (amountNum > availableBalance) {
      setModalError(`Requested amount exceeds available balance (${formatInr(availableBalance)}).`);
      return;
    }
    if (amountNum < 100 && amountNum !== availableBalance) {
      setModalError(`Minimum withdrawal is ₹100 (or withdraw full balance ${formatInr(availableBalance)}).`);
      return;
    }
    if (!payoutAccount) {
      setShowWithdrawModal(false);
      openPayoutModal();
      return;
    }

    setSubmittingWithdrawal(true);
    try {
      const res = await requestWithdrawal(token, {
        amount: amountNum,
        notes: withdrawNotes.trim() || undefined,
      });
      const wd = res.withdrawal;
      setWithdrawNotice({
        tone: 'wn',
        title: `Withdrawal Request Sent to Manager (${wd?.withdrawalCode})`,
        message:
          res.message ||
          `₹${amountNum.toLocaleString('en-IN')} is held safely until Manager approves your payout. Remaining available balance: ${formatInr(res.availableBalance ?? 0)}.`,
      });
      setShowWithdrawModal(false);
      setWithdrawAmount('');
      setWithdrawNotes('');
      await loadData();
    } catch (err) {
      setModalError(err.message || 'Withdrawal request failed');
    } finally {
      setSubmittingWithdrawal(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <WorkerAuthPrompt
        onSignIn={signIn}
        loading={authLoading}
        error={authError}
        currentUser={user}
        workerStatus={workerStatus}
      />
    );
  }

  return (
    <div className="page-content worker-page-content" style={{ paddingBottom: '80px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">{t('worker.earnings', 'Earnings & Payouts')}</h1>
          <p className="page-subtitle">
            Net earnings after {defaultCommPct}% platform fee, tips, cash adjustments &amp; demo bank/UPI withdrawals.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="sb gl sm sz-s" onClick={openPayoutModal}>
            <HiOutlineCreditCard /> {payoutAccount ? 'Edit Account' : 'Link UPI / Bank'}
          </button>
          <button
            type="button"
            className="pb sz-s"
            onClick={openWithdrawModal}
            disabled={availableBalance <= 0}
          >
            <HiOutlineBolt /> Withdraw Funds
          </button>
        </div>
      </div>

      {/* Accurate KPI Cards */}
      <div className="dashboard-grid">
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#e1ebf5', color: '#224c82' }}>
            <HiOutlineBanknotes />
          </div>
          <div>
            <div className="stat-value">{formatInr(totalTakeHome)}</div>
            <div className="stat-label">Total Net Earned</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#dcfce7', color: '#166534' }}>
            <HiOutlineArrowTrendingUp />
          </div>
          <div>
            <div className="stat-value">{formatInr(availableBalance)}</div>
            <div className="stat-label">Available to Withdraw</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#dbeafe', color: '#2563eb' }}>
            <HiOutlineCheckBadge />
          </div>
          <div>
            <div className="stat-value">{formatInr(totalWithdrawnCompleted)}</div>
            <div className="stat-label">Withdrawn to Account</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon" style={{ background: '#fef3c7', color: '#b45309' }}>
            <HiOutlineClock />
          </div>
          <div>
            <div className="stat-value">{formatInr(codLiability)}</div>
            <div className="stat-label">COD Due to Platform</div>
          </div>
        </div>
      </div>

      {withdrawNotice && (
        <div
          className="card"
          style={{
            marginBottom: '16px',
            padding: '14px 18px',
            borderColor: withdrawNotice.tone === 'er' ? '#fca5a5' : withdrawNotice.tone === 'wn' ? '#fcd34d' : '#86efac',
            background: withdrawNotice.tone === 'er' ? '#fef2f2' : withdrawNotice.tone === 'wn' ? '#fffbeb' : '#f0fdf4',
            color: withdrawNotice.tone === 'er' ? '#991b1b' : withdrawNotice.tone === 'wn' ? '#92400e' : '#166534',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {withdrawNotice.tone === 'er' ? <HiOutlineExclamationTriangle /> : <HiOutlineCheckCircle />}
              {withdrawNotice.title}
            </strong>
            <div style={{ fontSize: '0.84rem', marginTop: '3px' }}>{withdrawNotice.message}</div>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setWithdrawNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="card" style={{ marginBottom: 16, borderColor: '#fecaca', color: '#991b1b' }}>
          {error}
        </div>
      )}

      {/* Payout Account & Wallet Math Grid */}
      <div className="sc-auto-grid-wide" style={{ marginBottom: '20px' }}>
        {/* Payout Destination */}
        <div className="gl gl-static" style={{ padding: '20px', borderRadius: '22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ink)' }}>
              <HiOutlineCreditCard style={{ color: 'var(--blue)' }} /> Payout Account
            </h3>
            <button type="button" className="btn btn-outline btn-sm" onClick={openPayoutModal}>
              {payoutAccount ? 'Edit' : '+ Link'}
            </button>
          </div>
          {payoutAccount ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.88rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span className="pl pill s-ok">Verified (Demo)</span>
                <strong style={{ color: 'var(--ink)' }}>
                  {payoutAccount.payoutType === 'UPI' ? 'UPI ID' : 'Bank Account'}
                </strong>
              </div>
              <div style={{ color: 'var(--ink)' }}>
                <strong>Destination:</strong>{' '}
                {payoutAccount.payoutType === 'UPI'
                  ? payoutAccount.upiId
                  : `****${String(payoutAccount.accountNumber || '').slice(-4)}`}
              </div>
              {payoutAccount.accountHolderName && (
                <div style={{ color: 'var(--sub)' }}>
                  <strong>Holder:</strong> {payoutAccount.accountHolderName}
                </div>
              )}
              {payoutAccount.ifscCode && (
                <div style={{ color: 'var(--sub)' }}>
                  <strong>IFSC:</strong> {payoutAccount.ifscCode}
                </div>
              )}
              <button
                type="button"
                className="pb sz-s"
                style={{ marginTop: '8px', alignSelf: 'flex-start' }}
                disabled={availableBalance <= 0}
                onClick={openWithdrawModal}
              >
                <HiOutlineBolt /> Withdraw {availableBalance > 0 ? formatInr(availableBalance) : ''}
              </button>
            </div>
          ) : (
            <div style={{ color: 'var(--sub)', fontSize: '0.86rem', padding: '6px 0' }}>
              Link your UPI ID or Bank Account to withdraw your earned money (demo transfer supported).
            </div>
          )}
        </div>

        {/* Exact Wallet Calculation Breakdown */}
        <div className="gl gl-static" style={{ padding: '20px', borderRadius: '22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ink)' }}>
              <HiOutlineBanknotes style={{ color: 'var(--wn)' }} /> Wallet &amp; Fee Breakdown
            </h3>
            <span className="pl pill s-wn">Fee: {defaultCommPct}%</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '0.86rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--sub)' }}>Gross Customer Billings:</span>
              <strong>{formatInr(grossEarnings)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--sub)' }}>Platform Commission ({defaultCommPct}% service / 15% visit):</span>
              <strong style={{ color: 'var(--er)' }}>- {formatInr(totalCommission)}</strong>
            </div>
            {totalTips > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--sub)' }}><HiOutlineSparkles style={{ verticalAlign: 'middle' }} /> Tips (100% pass-through):</span>
                <strong style={{ color: 'var(--ok)' }}>+ {formatInr(totalTips)}</strong>
              </div>
            )}
            {b2bTotalTakeHome > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--sub)' }}>B2B Site Payouts:</span>
                <strong style={{ color: 'var(--ok)' }}>+ {formatInr(b2bTotalTakeHome)}</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--gb2)', paddingTop: '7px' }}>
              <span style={{ color: 'var(--sub)' }}>Online Earnings Credited:</span>
              <strong style={{ color: 'var(--ok)' }}>{formatInr(onlineCredited)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--sub)' }}>Cash Collected (COD in hand: {formatInr(codCashInHand)}):</span>
              <strong style={{ color: 'var(--er)' }}>- {formatInr(codLiability)} due</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--sub)' }}>Withdrawn / Processing:</span>
              <strong style={{ color: 'var(--sub)' }}>- {formatInr(totalWithdrawnCompleted + totalWithdrawnPending)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--gb2)', paddingTop: '8px' }}>
              <strong style={{ color: 'var(--ink)' }}>Available to Withdraw:</strong>
              <strong style={{ color: 'var(--ok)', fontSize: '1.05rem' }}>{formatInr(availableBalance)}</strong>
            </div>
          </div>
          <p style={{ margin: '10px 0 0 0', fontSize: '0.74rem', color: 'var(--sub)' }}>
            *Discounts/coupons are funded by ServeCircle — you always keep your full share of base work &amp; approved extras.
          </p>
        </div>
      </div>

      {loading && <div className="chart-placeholder">Loading earnings ledger...</div>}

      {/* Withdrawal History */}
      {!loading && (
        <div className="dash-section">
          <div className="dash-section-header">
            <h3 className="dash-section-title">Withdrawal History ({withdrawals.length})</h3>
            {totalWithdrawnPending > 0 && (
              <span className="pl pill s-wn">Processing: {formatInr(totalWithdrawnPending)}</span>
            )}
          </div>
          {withdrawals.length === 0 ? (
            <div className="gl gl-static" style={{ padding: '20px', borderRadius: '18px', fontSize: '0.88rem', color: 'var(--sub)' }}>
              No withdrawals yet. Click <strong>Withdraw Funds</strong> to initiate a demo UPI or Bank transfer.
            </div>
          ) : (
            <div className="sc-table-scroll">
              <table className="data-table sc-table-cards">
                <thead>
                  <tr>
                    <th>Ref / UTR</th>
                    <th>Date</th>
                    <th>Destination</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {withdrawals.map((w) => (
                    <tr key={w.id}>
                      <td data-label="Ref / UTR">
                        <strong>{w.withdrawalCode}</strong>
                        {w.utrNumber && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--sub)', fontFamily: 'monospace' }}>
                            {w.utrNumber}
                          </div>
                        )}
                      </td>
                      <td data-label="Date">{formatDate(w.processedAt || w.createdAt)}</td>
                      <td data-label="Destination">{w.destinationMasked}</td>
                      <td data-label="Amount"><strong>{formatInr(w.amount)}</strong></td>
                      <td data-label="Status">
                        <span className={`pl pill ${statusPillClass(w.status)}`}>
                          {formatEnum(w.status)}
                        </span>
                        {w.failureReason && (
                          <div style={{ fontSize: '0.72rem', color: '#b91c1c', marginTop: '2px' }}>
                            {w.failureReason}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Job-by-Job Earnings Ledger */}
      {!loading && (
        <div className="dash-section">
          <div className="dash-section-header">
            <h3 className="dash-section-title">Earnings Ledger ({entries.length})</h3>
          </div>
          {entries.length === 0 ? (
            <div className="gl gl-static" style={{ padding: '20px', borderRadius: '18px', fontSize: '0.88rem', color: 'var(--sub)' }}>
              Completed &amp; paid jobs will appear here automatically with exact platform fee deduction and net earning credit.
            </div>
          ) : (
            <div className="sc-table-scroll">
              <table className="data-table sc-table-cards">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Service</th>
                    <th>Mode</th>
                    <th>Gross</th>
                    <th>Platform Fee</th>
                    <th>Tip</th>
                    <th>Net Earned</th>
                    <th>Wallet Impact</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td data-label="Booking">
                        <strong>{entry.booking?.bookingCode || '—'}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--sub)' }}>
                          {formatDate(entry.booking?.completedAt || entry.createdAt)}
                        </div>
                      </td>
                      <td data-label="Service">{entry.booking?.service?.name || 'Service'}</td>
                      <td data-label="Mode">{methodLabel(entry.paymentMethod)}</td>
                      <td data-label="Gross">{formatInr(entry.grossAmount)}</td>
                      <td data-label="Platform Fee" style={{ color: 'var(--er)' }}>
                        - {formatInr(entry.platformCommissionAmount)} ({entry.platformCommissionPct}%)
                      </td>
                      <td data-label="Tip" style={{ color: entry.passThroughAmount > 0 ? 'var(--ok)' : 'var(--sub)' }}>
                        {entry.passThroughAmount > 0 ? `+ ${formatInr(entry.passThroughAmount)}` : '—'}
                      </td>
                      <td data-label="Net Earned">
                        <strong style={{ color: 'var(--ok)' }}>{formatInr(entry.workerNetAmount)}</strong>
                      </td>
                      <td data-label="Wallet Impact">
                        <strong style={{ color: entry.netWalletImpact < 0 ? 'var(--er)' : 'var(--ok)' }}>
                          {entry.netWalletImpact < 0
                            ? `- ${formatInr(Math.abs(entry.netWalletImpact))} due`
                            : `+ ${formatInr(entry.netWalletImpact)}`}
                        </strong>
                      </td>
                      <td data-label="Status">
                        <span className={`pl pill ${statusPillClass(entry.status)}`}>
                          {formatEnum(entry.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Payout Account Setup Modal */}
      {showPayoutModal && (
        <div className="ov ov-sheet" onClick={(e) => e.target === e.currentTarget && setShowPayoutModal(false)}>
          <div className="gl gl-modal" style={{ borderRadius: '28px', maxWidth: '440px', width: '100%', padding: '24px' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ink)' }}>
              <HiOutlineCreditCard style={{ color: 'var(--blue)' }} /> Link Payout Account
            </h3>
            {modalError && (
              <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontSize: '0.82rem', marginBottom: '12px' }}>
                {modalError}
              </div>
            )}
            <form onSubmit={handleSavePayoutAccount}>
              <div className="seg sk" style={{ marginBottom: '14px' }}>
                <button
                  type="button"
                  className={`bt ${payoutForm.payoutType === 'UPI' ? 'on' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => setPayoutForm((p) => ({ ...p, payoutType: 'UPI' }))}
                >
                  <HiOutlineQrCode /> UPI ID
                </button>
                <button
                  type="button"
                  className={`bt ${payoutForm.payoutType === 'BANK_ACCOUNT' ? 'on' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => setPayoutForm((p) => ({ ...p, payoutType: 'BANK_ACCOUNT' }))}
                >
                  <HiOutlineBuildingLibrary /> Bank Account
                </button>
              </div>

              {payoutForm.payoutType === 'UPI' ? (
                <div style={{ marginBottom: '14px' }}>
                  <label className="lb">UPI ID (e.g. 9876543210@paytm or name@oksbi)</label>
                  <div className="fw sk">
                    <input
                      className="fld"
                      type="text"
                      required
                      placeholder="yourname@upi"
                      value={payoutForm.upiId}
                      onChange={(e) => setPayoutForm((p) => ({ ...p, upiId: e.target.value }))}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ marginBottom: '12px' }}>
                    <label className="lb">Account Holder Name</label>
                    <div className="fw sk">
                      <input
                        className="fld"
                        type="text"
                        required
                        placeholder="Name as per Bank Record"
                        value={payoutForm.accountHolderName}
                        onChange={(e) => setPayoutForm((p) => ({ ...p, accountHolderName: e.target.value }))}
                      />
                    </div>
                  </div>
                  <div style={{ marginBottom: '12px' }}>
                    <label className="lb">Bank Account Number (9–18 digits)</label>
                    <div className="fw sk">
                      <input
                        className="fld"
                        type="text"
                        required
                        inputMode="numeric"
                        placeholder="Account number"
                        value={payoutForm.accountNumber}
                        onChange={(e) => setPayoutForm((p) => ({ ...p, accountNumber: e.target.value.replace(/\D/g, '') }))}
                      />
                    </div>
                  </div>
                  <div style={{ marginBottom: '14px' }}>
                    <label className="lb">IFSC Code (11 chars)</label>
                    <div className="fw sk">
                      <input
                        className="fld"
                        type="text"
                        required
                        maxLength={11}
                        placeholder="HDFC0001234"
                        value={payoutForm.ifscCode}
                        onChange={(e) => setPayoutForm((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))}
                      />
                    </div>
                  </div>
                </>
              )}

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="sb gl sm" style={{ flex: 1 }} onClick={() => setShowPayoutModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="pb" style={{ flex: 1 }} disabled={savingAccount}>
                  {savingAccount ? 'Saving...' : 'Save Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Demo Withdrawal Request Modal */}
      {showWithdrawModal && (
        <div className="ov ov-sheet" onClick={(e) => e.target === e.currentTarget && setShowWithdrawModal(false)}>
          <div className="gl gl-modal" style={{ borderRadius: '28px', maxWidth: '440px', width: '100%', padding: '24px' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--ink)' }}>
              <HiOutlineBolt style={{ color: 'var(--wn)' }} /> Demo Withdrawal to Account
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--sub)', margin: '0 0 12px' }}>
              Available Balance: <strong style={{ color: 'var(--ok)' }}>{formatInr(availableBalance)}</strong> · No real bank transfer occurs.
            </p>
            {modalError && (
              <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontSize: '0.82rem', marginBottom: '12px' }}>
                {modalError}
              </div>
            )}
            <form onSubmit={handleWithdrawalSubmit}>
              <div style={{ marginBottom: '10px' }}>
                <label className="lb">Withdrawal Amount (₹)</label>
                <div className="fw sk">
                  <input
                    className="fld"
                    type="number"
                    min={minAllowedWithdraw}
                    max={availableBalance}
                    required
                    placeholder="Amount"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                  {[0.25, 0.5, 1].map((pct) => {
                    const val = Math.round(availableBalance * pct);
                    if (val <= 0) return null;
                    return (
                      <button
                        key={pct}
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                        onClick={() => setWithdrawAmount(String(val))}
                      >
                        {pct === 1 ? `Max (${formatInr(val)})` : `${pct * 100}% (${formatInr(val)})`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '12px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.8rem', color: '#92400e', lineHeight: 1.45 }}>
                <strong>Manager Approval Required:</strong> Your withdrawal request goes straight to the Manager panel. Amount stays held safely while pending — if approved, payout completes with UTR; if rejected, balance returns immediately.
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label className="lb">Note (optional)</label>
                <div className="fw sk">
                  <input
                    className="fld"
                    type="text"
                    placeholder="e.g. Weekly earnings payout"
                    value={withdrawNotes}
                    onChange={(e) => setWithdrawNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="sk" style={{ padding: '12px 14px', borderRadius: '14px', marginBottom: '16px', fontSize: '0.8rem', color: 'var(--sub)' }}>
                Transferring to:{' '}
                <strong style={{ color: 'var(--ink)' }}>
                  {payoutAccount
                    ? payoutAccount.payoutType === 'UPI'
                      ? payoutAccount.upiId
                      : `Bank ****${String(payoutAccount.accountNumber || '').slice(-4)} · ${payoutAccount.ifscCode}`
                    : 'None configured'}
                </strong>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="sb gl sm" style={{ flex: 1 }} onClick={() => setShowWithdrawModal(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pb"
                  style={{ flex: 1.4 }}
                  disabled={submittingWithdrawal || !withdrawAmount || Number(withdrawAmount) <= 0 || Number(withdrawAmount) > availableBalance}
                >
                  {submittingWithdrawal ? 'Sending Request...' : 'Send Request to Manager'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default function GuardedWorkerEarnings() {
  return (
    <WorkerAccessGuard capability="canAccessEarnings" title="Earnings Access Locked">
      <WorkerEarnings />
    </WorkerAccessGuard>
  );
}
