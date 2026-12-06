import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineWallet,
  HiOutlineArrowUpCircle,
  HiOutlineArrowDownCircle,
  HiOutlinePlusCircle,
  HiOutlineGift,
  HiOutlineBanknotes,
  HiOutlineSparkles,
  HiOutlineExclamationTriangle,
} from 'react-icons/hi2';
import {
  fetchMyWallet,
  redeemWalletPoints,
  settleWalletDue,
  topupMyWallet,
} from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';

const typeConfig = {
  TOPUP: { icon: <HiOutlineArrowUpCircle />, color: 'var(--blue)', label: 'Top-up' },
  BOOKING_PAYMENT: { icon: <HiOutlineArrowDownCircle />, color: 'var(--status-danger-text)', label: 'Booking Payment' },
  VISITING_FEE: { icon: <HiOutlineExclamationTriangle />, color: 'var(--status-danger-text)', label: 'Visiting Fee (₹199)' },
  TIP: { icon: <HiOutlineSparkles />, color: 'var(--blue)', label: 'Specialist Tip' },
  BONUS: { icon: <HiOutlineGift />, color: 'var(--accent-violet-text)', label: 'Bonus' },
  REFUND: { icon: <HiOutlineBanknotes />, color: 'var(--blue)', label: 'Refund' },
  POINTS_REDEEM: { icon: <HiOutlineSparkles />, color: 'var(--status-warning-text)', label: 'Points Redeemed' },
  CASHBACK_EARNED: { icon: <HiOutlineSparkles />, color: '#16a34a', label: 'ServePoints Cashback' },
};

const CustomerWallet = () => {
  const { t } = useTranslation();

  const [showTopup, setShowTopup] = useState(false);
  const [topupAmount, setTopupAmount] = useState('');
  const [walletBalance, setWalletBalance] = useState(0);
  const [pendingDue, setPendingDue] = useState(0);
  const [servePoints, setServePoints] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [isLiveSource, setIsLiveSource] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  };

  const applyWalletResponse = (data) => {
    setWalletBalance(data.balance ?? 0);
    setPendingDue(data.pendingDue ?? 0);
    setServePoints(data.servePoints ?? 0);
    setTransactions(data.transactions || []);
    setIsLiveSource(true);
  };

  const loadWallet = async () => {
    try {
      const data = await fetchMyWallet();
      applyWalletResponse(data);
    } catch (err) {
      showToast(err.message || 'Could not load wallet from server');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWallet();
  }, []);

  const totalSpent = transactions
    .filter((tx) => tx.amount < 0)
    .reduce((s, tx) => s + Math.abs(tx.amount), 0);
  const totalEarned = transactions
    .filter((tx) => tx.amount > 0)
    .reduce((s, tx) => s + tx.amount, 0);

  const quickAmounts = [500, 1000, 2000, 5000];

  const handleTopup = async (e) => {
    e.preventDefault();
    const amt = parseInt(topupAmount, 10);
    if (isNaN(amt) || amt < 10) return;
    setBusy(true);
    try {
      const data = await topupMyWallet(amt, 'UPI');
      applyWalletResponse(data);
      setTopupAmount('');
      setShowTopup(false);
      showToast(
        data.dueSettled > 0
          ? `Added ₹${amt} and auto-settled ₹${data.dueSettled} pending visiting fee.`
          : `Added ₹${amt} to your ServeCircle Wallet.`
      );
    } catch (err) {
      showToast(err.message || 'Top-up failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemPoints = async (pointsToRedeem) => {
    if (pointsToRedeem > servePoints || pointsToRedeem <= 0) return;
    setBusy(true);
    try {
      const data = await redeemWalletPoints(pointsToRedeem);
      applyWalletResponse(data);
      showToast(`Redeemed ${pointsToRedeem} ServePoints into ₹${pointsToRedeem} wallet balance.`);
    } catch (err) {
      showToast(err.message || 'Redemption failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSettleDue = async (method) => {
    setBusy(true);
    try {
      const data = await settleWalletDue(method);
      applyWalletResponse(data);
      showToast(`Settled ₹${data.settledAmount} Platform Visiting Fee via ${method.replace('_DEMO', '')}.`);
    } catch (err) {
      showToast(err.message || 'Settlement failed');
    } finally {
      setBusy(false);
    }
  };

  const getTierDetails = (points) => {
    if (points >= 1000) return { name: 'Diamond Pro', color: 'var(--blue-hi)', bg: 'rgba(96, 165, 250, 0.1)', nextTier: 'Max Tier Achieved' };
    if (points >= 500) return { name: 'Gold Tier', color: 'var(--status-warning-text)', bg: 'rgba(245, 158, 11, 0.1)', nextTier: `${1000 - points} points to Diamond Pro` };
    if (points >= 200) return { name: 'Silver Tier', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.15)', nextTier: `${500 - points} points to Gold` };
    return { name: 'Bronze Tier', color: 'var(--status-warning-text)', bg: 'rgba(180, 83, 9, 0.1)', nextTier: `${200 - points} points to Silver` };
  };

  const tier = getTierDetails(servePoints);

  return (
    <div className="page-content" style={{ minHeight: '92vh' }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('customer.wallet')}</h1>
          <p className="page-subtitle">Manage your live wallet balance, ₹199 visiting-fee settlements, transaction ledger, and ServePoints.</p>
        </div>
      </div>

      {toast && (
        <div className="sc-card" style={{ padding: '12px 16px', marginBottom: '20px', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontWeight: 600 }}>
          {toast}
        </div>
      )}

      {pendingDue > 0 && (
        <div className="sc-card" style={{ padding: '18px 20px', marginBottom: '24px', background: '#fef2f2', border: '2px solid #dc2626', borderRadius: '18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <strong style={{ color: '#991b1b', fontSize: '1rem' }}>
              Unpaid Platform Visiting Fee Due: ₹{pendingDue}
            </strong>
            <div style={{ fontSize: '0.84rem', color: '#7f1d1d', marginTop: '4px' }}>
              Required from declined quotation. Settle now via UPI or Card to unlock new bookings.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" disabled={busy} onClick={() => handleSettleDue('UPI_DEMO')} className="btn btn-primary btn-sm">
              Pay ₹{pendingDue} via UPI
            </button>
            <button type="button" disabled={busy} onClick={() => handleSettleDue('CARD_DEMO')} className="btn btn-outline btn-sm">
              Pay via Card
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: '24px', marginBottom: '32px' }}>
        {/* Wallet Balance Card */}
        <div className="wallet-hero" style={{ height: '100%', margin: 0 }}>
          <div className="wallet-balance-card" style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div className="wallet-balance-top" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <HiOutlineWallet className="wallet-icon" />
                <span className="wallet-label">Available Balance</span>
              </div>
              <span style={{
                fontSize: '0.68rem',
                padding: '2px 8px',
                borderRadius: '12px',
                fontWeight: 700,
                background: isLiveSource ? 'rgba(34,197,94,0.15)' : 'rgba(234,179,8,0.15)',
                color: isLiveSource ? 'var(--status-success-text)' : 'var(--status-warning-text)',
                border: `1px solid ${isLiveSource ? 'var(--status-success-ring)' : 'var(--status-warning-tint)'}`,
              }}>
                {loading ? 'Syncing...' : isLiveSource ? '● Live Balance' : '○ Offline'}
              </span>
            </div>
            <div className="wallet-amount" style={{ fontSize: '2.5rem' }}>₹{walletBalance.toLocaleString()}</div>
            <div className="wallet-stats-row" style={{ margin: '16px 0' }}>
              <div className="wallet-stat">
                <span className="wallet-stat-label">Total Added</span>
                <span className="wallet-stat-value plus">+₹{totalEarned.toLocaleString()}</span>
              </div>
              <div className="wallet-stat">
                <span className="wallet-stat-label">Total Spent</span>
                <span className="wallet-stat-value minus">-₹{totalSpent.toLocaleString()}</span>
              </div>
            </div>
            <button className="btn btn-primary wallet-topup-btn" style={{ width: '100%' }} onClick={() => setShowTopup(!showTopup)}>
              <HiOutlinePlusCircle /> Add Money
            </button>
          </div>
        </div>

        {/* ServePoints Loyalty Ledger */}
        <div style={{
          background: 'var(--navy-900)',
          border: '1px solid var(--navy-800)',
          borderRadius: 'var(--radius-xl)',
          padding: '24px',
          color: 'white',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', color: 'rgba(255, 255, 255, 0.85)', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineSparkles style={{ color: 'var(--status-warning-text)' }} /> Loyalty Rewards
              </span>
              <span style={{
                background: tier.bg,
                color: tier.color,
                border: `1px solid ${tier.color}33`,
                padding: '4px 12px',
                borderRadius: '50px',
                fontSize: '0.72rem',
                fontWeight: 900,
                textTransform: 'uppercase',
              }}>
                {tier.name}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '14px', alignItems: 'baseline', marginBottom: '6px' }}>
              <span style={{ fontSize: '3rem', fontWeight: 950, color: 'var(--bg-page)', lineHeight: 1 }}>{servePoints}</span>
              <span style={{ fontSize: '0.85rem', color: 'var(--ink-3)', fontWeight: 700 }}>ServePoints</span>
            </div>

            <span style={{ fontSize: '0.72rem', color: 'var(--ink-3)', display: 'block', marginBottom: '16px' }}>
              {tier.nextTier}
            </span>

            <div style={{
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.05)',
              borderRadius: '12px',
              padding: '12px 14px',
              fontSize: '0.75rem',
              color: 'var(--glass-edge)',
              lineHeight: 1.4,
              marginBottom: '20px',
            }}>
              <strong>1 Point = ₹1</strong> directly into your Wallet balance.
            </div>
          </div>

          <div>
            <button
              onClick={() => handleRedeemPoints(100)}
              disabled={busy || servePoints < 100}
              className="btn"
              style={{
                width: '100%',
                background: servePoints >= 100 ? 'linear-gradient(90deg, var(--status-warning-text), var(--status-warning-text))' : 'rgba(255,255,255,0.05)',
                color: servePoints >= 100 ? 'var(--ink)' : 'rgba(255, 255, 255, 0.4)',
                border: 'none',
                fontWeight: 900,
                borderRadius: '12px',
                padding: '10px 12px',
                fontSize: '0.78rem',
                whiteSpace: 'nowrap',
                cursor: servePoints >= 100 ? 'pointer' : 'not-allowed',
              }}
            >
              Redeem 100 Points for ₹100 Cashback
            </button>
          </div>
        </div>
      </div>

      {/* Top-up Section */}
      {showTopup && (
        <form onSubmit={handleTopup} className="dash-section topup-section animate-fade-in-up" style={{ background: 'var(--glass)', border: '1px solid var(--glass-edge)', borderRadius: '26px', boxShadow: 'var(--sh-card)', padding: '24px', marginBottom: '32px' }}>
          <h3 className="dash-section-title" style={{ fontSize: '1.15rem', color: 'var(--navy-800)', fontWeight: 800, marginBottom: '16px' }}>Add Money to Wallet</h3>
          <div className="quick-amounts" style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
            {quickAmounts.map((amt) => (
              <button
                key={amt}
                type="button"
                className={`quick-amount-btn ${topupAmount === String(amt) ? 'selected' : ''}`}
                onClick={() => setTopupAmount(String(amt))}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid var(--glass-edge)',
                  background: topupAmount === String(amt) ? 'var(--primary-600)' : 'white',
                  color: topupAmount === String(amt) ? 'white' : 'var(--gray-700)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ₹{amt}
              </button>
            ))}
          </div>
          <div className="topup-input-row" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <span className="rupee-prefix" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--navy-800)' }}>₹</span>
            <input
              type="number"
              min={10}
              max={100000}
              className="input-field topup-input"
              placeholder="Enter amount (min ₹10)"
              value={topupAmount}
              onChange={(e) => setTopupAmount(e.target.value)}
              style={{ flex: 1, padding: '12px', border: '1px solid var(--glass-edge)', borderRadius: '10px' }}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !topupAmount || parseInt(topupAmount, 10) < 10} style={{ padding: '12px 24px', fontWeight: 700 }}>
              Add ₹{topupAmount || '0'}
            </button>
          </div>
        </form>
      )}

      {/* Transaction History */}
      <div className="dash-section" style={{ background: 'var(--glass)', border: '1px solid var(--glass-edge)', borderRadius: '26px', padding: '24px' }}>
        <h3 className="dash-section-title" style={{ fontSize: '1.15rem', color: 'var(--navy-800)', fontWeight: 800, marginBottom: '20px' }}>
          Transaction History ({transactions.length})
        </h3>
        <div className="transactions-list" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {transactions.length === 0 ? (
            <div style={{ color: '#64748b', fontSize: '0.9rem' }}>No wallet transactions yet.</div>
          ) : (
            transactions.map((txn) => {
              const config = typeConfig[txn.type] || { icon: <HiOutlineGift />, color: 'var(--accent-violet-text)', label: txn.type };
              return (
                <div key={txn.id} className="transaction-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px', border: '1px solid var(--gray-100)', borderRadius: '12px', background: '#fff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div className="txn-icon" style={{ width: '44px', height: '44px', borderRadius: '10px', background: `${config.color}15`, color: config.color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.35rem' }}>
                      {config.icon}
                    </div>
                    <div className="txn-info" style={{ display: 'flex', flexDirection: 'column' }}>
                      <span className="txn-desc" style={{ fontSize: '0.9rem', fontWeight: 750, color: 'var(--navy-800)' }}>{txn.description}</span>
                      <span className="txn-date" style={{ fontSize: '0.72rem', color: 'var(--gray-400)', marginTop: '2px' }}>
                        {new Date(txn.createdAt).toLocaleString('en-IN')} · {txn.method}
                      </span>
                    </div>
                  </div>
                  <div className="txn-amount-col" style={{ textAlign: 'right', display: 'flex', flexDirection: 'column' }}>
                    {txn.type === 'CASHBACK_EARNED' ? (
                      <span className="txn-amount plus" style={{ fontSize: '1rem', fontWeight: 900, color: '#16a34a' }}>
                        +{txn.pointsDelta || 0} pts
                      </span>
                    ) : (
                      <span className={`txn-amount ${txn.amount >= 0 ? 'plus' : 'minus'}`} style={{ fontSize: '1rem', fontWeight: 900, color: txn.amount >= 0 ? 'var(--blue)' : 'var(--status-danger-text)' }}>
                        {txn.amount >= 0 ? '+' : '-'}₹{Math.abs(txn.amount)}
                      </span>
                    )}
                    <span className="txn-balance" style={{ fontSize: '0.72rem', color: 'var(--gray-400)', marginTop: '2px' }}>Bal: ₹{txn.balanceAfter}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default CustomerWallet;
