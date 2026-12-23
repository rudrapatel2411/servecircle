import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineCheckCircle,
  HiOutlineStar,
  HiOutlineRocketLaunch,
  HiOutlineShieldCheck,
  HiOutlineSparkles,
  HiOutlineBolt,
  HiOutlineClock,
  HiOutlineTag,
  HiOutlineCreditCard,
  HiOutlineArrowPath,
} from 'react-icons/hi2';
import {
  expireDemoSubscription,
  fetchMySubscription,
  fetchSubscriptionHistory,
} from '../../utils/bookingApi';
import { invalidateClientAdCaches } from '../../utils/adApi';
import { AlertBanner, ConfirmDialog, SkeletonCardGrid, StatusPill } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

const PLAN_VISUAL = {
  FREE: { color: '#475569', icon: <HiOutlineCheckCircle /> },
  PLUS: { color: '#2563eb', icon: <HiOutlineStar /> },
  PRO: { color: '#d97706', icon: <HiOutlineRocketLaunch />, popular: true },
  ULTRA: { color: '#7c3aed', icon: <HiOutlineShieldCheck /> },
};

const CYCLE_OPTIONS = [
  { key: 'MONTHLY', label: '1 Month', badge: '' },
  { key: 'HALF_YEARLY', label: '6 Months', badge: 'Save ~16%' },
  { key: 'YEARLY', label: '1 Year', badge: 'Best Value · ~28%' },
];

const formatDateTime = (iso) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const CustomerSubscriptions = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [plans, setPlans] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [daysRemaining, setDaysRemaining] = useState(null);
  const [totalDurationDays, setTotalDurationDays] = useState(null);
  const [progressPct, setProgressPct] = useState(0);
  const [isExpiringSoon, setIsExpiringSoon] = useState(false);
  const [monthlySavingsUsedInr, setMonthlySavingsUsedInr] = useState(0);
  const [publicOffers, setPublicOffers] = useState([]);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [billingCycle, setBillingCycle] = useState('HALF_YEARLY');

  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [toast, setToast] = useState({ type: 'success', text: '' });

  const showToast = (text, type = 'success') => {
    setToast({ type, text });
    setTimeout(() => setToast({ type: 'success', text: '' }), 5000);
  };

  const loadSubscription = async () => {
    setLoading(true);
    try {
      const [data, history] = await Promise.all([
        fetchMySubscription(),
        fetchSubscriptionHistory().catch(() => ({ payments: [] })),
      ]);
      setPlans(data.plans || []);
      setActivePlan(data.activePlan || null);
      setSubscription(data.subscription || null);
      setDaysRemaining(typeof data.daysRemaining === 'number' ? data.daysRemaining : null);
      setTotalDurationDays(typeof data.totalDurationDays === 'number' ? data.totalDurationDays : null);
      setProgressPct(Number(data.progressPct || 0));
      setIsExpiringSoon(Boolean(data.isExpiringSoon));
      setMonthlySavingsUsedInr(Number(data.monthlySavingsUsedInr || 0));
      setPublicOffers(data.publicOffers || []);
      setPaymentHistory(history.payments || []);

      if (data.expiredDuringCheck) {
        showToast('Your previous paid plan expired and automatically reverted to Free tier.', 'warning');
      }
    } catch (err) {
      showToast(err.message || 'Unable to load subscription details.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubscription();
  }, []);

  const handleCancelToFree = async () => {
    setSwitching(true);
    try {
      await expireDemoSubscription();
      invalidateClientAdCaches();
      setConfirmCancelOpen(false);
      await loadSubscription();
      window.dispatchEvent(
        new CustomEvent('servecircle:subscription-updated', { detail: { activePlan: { code: 'FREE', name: 'Free' } } })
      );
      showToast('Membership reverted to Free plan.', 'warning');
    } catch (err) {
      showToast(err.message || 'Could not cancel plan', 'error');
    } finally {
      setSwitching(false);
    }
  };

  const goToCheckout = (planCode, cycle = billingCycle, offerCode = '') => {
    const qs = new URLSearchParams({ plan: planCode, cycle });
    if (offerCode) qs.set('offer', offerCode);
    navigate(`/customer/subscriptions/checkout?${qs.toString()}`);
  };

  const currentCode = activePlan?.code || 'FREE';
  const monthlyCap = Number(activePlan?.monthlyDiscountCapInr || 0);
  const savingsCapPct = monthlyCap > 0 ? Math.min(100, Math.round((monthlySavingsUsedInr / monthlyCap) * 100)) : 0;

  return (
    <div className="page-content" style={{ paddingBottom: '90px' }}>
      {toast.text && (
        <div className={`sc-toast ${toast.type === 'error' ? 'error' : 'success'}`}>
          <HiOutlineCheckCircle style={{ fontSize: '1.3rem' }} />
          <span>{toast.text}</span>
        </div>
      )}

      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-start' }}>
        <div>
          <h1 className="page-title">{t('customer.subscriptions')}</h1>
          <p className="page-subtitle">
            Choose 1 Month, 6 Months, or 1 Year plans with real date-wise validity, GST-inclusive pricing, and instant savings.
          </p>
        </div>
        <button type="button" className="sb gl sm sz-s" onClick={loadSubscription} disabled={loading}>
          <HiOutlineArrowPath /> Refresh
        </button>
      </div>

      {/* Active Plan Banner with Days Remaining & Expiry Progress */}
      <div
        className="gl gl-static current-plan-banner"
        style={{
          borderRadius: '24px',
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          marginBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', width: '100%' }}>
          <div className="current-plan-info" style={{ gap: '12px' }}>
            <HiOutlineSparkles style={{ fontSize: '1.6rem', color: isExpiringSoon ? '#dc2626' : '#9A5B13' }} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                  Active Plan: {activePlan?.name || currentCode}
                </span>
                {currentCode !== 'FREE' && daysRemaining !== null && (
                  <StatusPill
                    tone={isExpiringSoon ? 'wn' : 'ok'}
                    label={
                      daysRemaining === 0
                        ? 'Expiring Today'
                        : `${daysRemaining} Day${daysRemaining === 1 ? '' : 's'} Remaining`
                    }
                  />
                )}
                {currentCode === 'FREE' && <StatusPill tone="inf" label="No Expiry" />}
              </div>
              {subscription?.expiresAt && currentCode !== 'FREE' ? (
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-2, #4E5F85)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <HiOutlineClock />
                  <span>
                    Valid until <strong>{formatDateTime(subscription.expiresAt)}</strong>
                    {subscription.billingCycle ? ` · ${subscription.billingCycle.replace('_', ' ')}` : ''}
                  </span>
                </div>
              ) : (
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-2, #4E5F85)', marginTop: '2px' }}>
                  Upgrade to Plus, Pro, or Ultra for lower fees, faster priority, and longer warranty.
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {currentCode !== 'FREE' && (
              <>
                <button
                  type="button"
                  className="pb sz-s"
                  onClick={() => goToCheckout(currentCode, billingCycle)}
                >
                  Renew / Extend
                </button>
                <button
                  type="button"
                  className="sb gl sm sz-s"
                  disabled={switching}
                  onClick={() => setConfirmCancelOpen(true)}
                >
                  Cancel to Free
                </button>
              </>
            )}
          </div>
        </div>

        {/* Validity & Monthly Savings Progress Bars */}
        {currentCode !== 'FREE' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', width: '100%' }}>
            <div style={{ background: 'rgba(15, 23, 42, 0.04)', padding: '10px 14px', borderRadius: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 700, marginBottom: '6px' }}>
                <span>Plan Validity Progress</span>
                <span>{daysRemaining ?? 0} / {totalDurationDays ?? 30} days left</span>
              </div>
              <div className="pg sk">
                <div className="f" style={{ width: `${Math.max(4, 100 - progressPct)}%`, background: isExpiringSoon ? '#d97706' : 'var(--blue)' }} />
              </div>
            </div>

            {monthlyCap > 0 && (
              <div style={{ background: 'rgba(15, 23, 42, 0.04)', padding: '10px 14px', borderRadius: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 700, marginBottom: '6px' }}>
                  <span>Monthly Discount Used</span>
                  <span>₹{monthlySavingsUsedInr} / ₹{monthlyCap}</span>
                </div>
                <div className="pg sk">
                  <div className="f" style={{ width: `${savingsCapPct}%` }} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {isExpiringSoon && currentCode !== 'FREE' && (
        <AlertBanner
          tone="wn"
          message={`Your ${activePlan?.name} plan expires in ${daysRemaining} day(s). Renew now to keep your remaining days and benefits uninterrupted!`}
          style={{ marginBottom: '18px' }}
        />
      )}

      {/* Published Live Subscription Offers */}
      {publicOffers.length > 0 && (
        <div
          className="gl gl-static"
          style={{ borderRadius: '20px', padding: '14px 18px', marginBottom: '20px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '0.88rem', marginBottom: '10px', color: 'var(--navy)' }}>
            <HiOutlineTag /> Active Subscription Offers
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
            {publicOffers.map((offer) => {
              const targetPlan = offer.applicablePlans?.[0] || 'PRO';
              return (
                <div
                  key={offer.id}
                  style={{
                    border: '1px dashed var(--blue)',
                    borderRadius: '12px',
                    padding: '10px 12px',
                    background: 'rgba(37, 99, 235, 0.04)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 900, fontSize: '0.85rem', color: 'var(--blue)' }}>
                      {offer.code} · {offer.discountType === 'PERCENTAGE' ? `${offer.discountValue}% OFF` : `₹${offer.discountValue} OFF`}
                    </div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--ink-2)' }}>{offer.description}</div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--ink-3)', marginTop: '2px' }}>
                      {offer.applicablePlans?.length ? `Plans: ${offer.applicablePlans.join(', ')}` : 'All paid plans'} · Ends {new Date(offer.validUntil).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="pb sz-s"
                    onClick={() => goToCheckout(targetPlan, billingCycle, offer.code)}
                  >
                    Apply
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Duration Toggle: 1 Month / 6 Months / 1 Year */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '22px' }}>
        <div
          className="gl gl-static"
          style={{
            display: 'inline-flex',
            gap: '6px',
            padding: '6px',
            borderRadius: '999px',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          {CYCLE_OPTIONS.map((opt) => {
            const active = billingCycle === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setBillingCycle(opt.key)}
                style={{
                  border: 'none',
                  borderRadius: '999px',
                  padding: '8px 16px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: active ? 'var(--blue, #2563eb)' : 'transparent',
                  color: active ? '#fff' : 'var(--ink-2, #334155)',
                  transition: 'all 0.15s ease',
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{opt.label}</span>
                {opt.badge && (
                  <span
                    style={{
                      fontSize: '0.67rem',
                      padding: '2px 7px',
                      borderRadius: '999px',
                      background: active ? 'rgba(255,255,255,0.22)' : 'rgba(22, 163, 74, 0.12)',
                      color: active ? '#fff' : '#15803d',
                      fontWeight: 800,
                    }}
                  >
                    {opt.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <SkeletonCardGrid count={4} className="plans-grid" />
      ) : (
        <div className="plans-grid">
          {plans.map((plan) => {
            const isCurrent = plan.code === currentCode;
            const visual = PLAN_VISUAL[plan.code] || PLAN_VISUAL.FREE;
            const features = Array.isArray(plan.benefitsJson)
              ? plan.benefitsJson
              : Array.isArray(plan.perks)
              ? plan.perks
              : [];
            const isFree = plan.code === 'FREE' || plan.monthlyPriceInr === 0;
            const cycleInfo = plan.cyclePricing?.[billingCycle] || {
              amountInr: plan.monthlyPriceInr,
              monthlyEquivalentInr: plan.monthlyPriceInr,
              compareAtInr: plan.monthlyPriceInr,
              savingsInr: 0,
              savingsPct: 0,
              label: '1 Month',
            };

            return (
              <div
                key={plan.id}
                className={`plan-card ${isCurrent ? 'current' : ''} ${visual.popular ? 'popular' : ''}`}
                style={{
                  borderRadius: '18px',
                  border: isCurrent ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                }}
              >
                {visual.popular && <div className="popular-badge">{t('pricing.popular')}</div>}
                {isCurrent && <div className="current-badge">{t('pricing.currentPlan')}</div>}

                <div className="plan-icon" style={{ color: visual.color, background: `${visual.color}18` }}>
                  {visual.icon}
                </div>
                <h3 className="plan-name">{plan.name}</h3>

                <div className="plan-price" style={{ flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                    <span className="price-amount">
                      {isFree ? 'FREE' : `₹${cycleInfo.amountInr.toLocaleString('en-IN')}`}
                    </span>
                    {!isFree && (
                      <span className="price-period">/ {cycleInfo.label}</span>
                    )}
                  </div>
                  {!isFree && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
                      <span>~₹{cycleInfo.monthlyEquivalentInr}/mo (GST incl.)</span>
                      {cycleInfo.savingsInr > 0 && (
                        <span style={{ background: 'rgba(22, 163, 74, 0.12)', color: '#15803d', fontWeight: 800, padding: '1px 7px', borderRadius: '999px' }}>
                          Save ₹{cycleInfo.savingsInr}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <p style={{ fontSize: '0.78rem', color: 'var(--ink-3)', marginBottom: '12px', marginTop: '8px' }}>
                  {plan.tagline || 'Flexible household service protection tier'}
                </p>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '6px',
                    fontSize: '0.73rem',
                    marginBottom: '12px',
                    background: 'rgba(15, 23, 42, 0.03)',
                    padding: '8px 10px',
                    borderRadius: '10px',
                  }}
                >
                  <span>Discount: <strong>{plan.discountPct}%{plan.maxDiscountPerBookingInr > 0 ? ` (₹${plan.maxDiscountPerBookingInr} cap)` : ''}</strong></span>
                  <span>Fee: <strong>{plan.platformFeePct === 0 ? '₹0' : `${plan.platformFeePct}%${plan.platformFeeCapInr > 0 ? ` (₹${plan.platformFeeCapInr} cap)` : ''}`}</strong></span>
                  <span>Cashback: <strong>{plan.cashbackPct ?? 1}% pts</strong></span>
                  <span>Warranty: <strong>{plan.warrantyDays}d</strong></span>
                </div>

                {plan.code === 'ULTRA' && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: '#6d28d9',
                      background: '#f5f3ff',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      marginBottom: '10px',
                    }}
                  >
                    <HiOutlineBolt />
                    <span>FAST unlock on select ADVANCE services</span>
                  </div>
                )}

                <ul className="plan-features">
                  {features.map((f, i) => (
                    <li key={i} className="feature-item included">
                      <HiOutlineCheckCircle className="feature-icon" /> {f}
                    </li>
                  ))}
                  {plan.allowSeniorPreference && (
                    <li className="feature-item included">
                      <HiOutlineCheckCircle className="feature-icon" /> Senior Specialist only matching
                    </li>
                  )}
                </ul>

                {isFree ? (
                  <button
                    type="button"
                    className="sb gl sm plan-btn"
                    disabled={isCurrent}
                    onClick={() => !isCurrent && setConfirmCancelOpen(true)}
                    style={{ width: '100%' }}
                  >
                    {isCurrent ? t('pricing.currentPlan') : 'Switch to Free'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`${isCurrent ? 'sb gl sm' : 'pb'} plan-btn`}
                    onClick={() => goToCheckout(plan.code, billingCycle)}
                    style={{ width: '100%' }}
                  >
                    {isCurrent ? `Renew ${plan.name} (${cycleInfo.label})` : `Buy ${plan.name} · ₹${cycleInfo.amountInr.toLocaleString('en-IN')}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Subscription Payment History */}
      <div className="dash-section" style={{ marginTop: 36 }}>
        <h3 className="dash-section-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <HiOutlineCreditCard /> Subscription Payment History
        </h3>
        {paymentHistory.length === 0 ? (
          <div className="gl gl-static" style={{ borderRadius: '16px', padding: '18px', fontSize: '0.85rem', color: 'var(--ink-3)' }}>
            No paid subscription transactions yet. Select Plus, Pro, or Ultra above to test the demo checkout flow.
          </div>
        ) : (
          <div className="data-table-container sc-table-scroll gl gl-static" style={{ borderRadius: '16px' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Ref</th>
                  <th>Plan</th>
                  <th>Cycle</th>
                  <th>Paid</th>
                  <th>Offer</th>
                  <th>Method</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {paymentHistory.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDateTime(p.createdAt)}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.78rem' }}>{p.transactionRef}</td>
                    <td><strong>{p.plan?.name || p.planId}</strong></td>
                    <td>{String(p.billingCycle || '').replace('_', ' ')}</td>
                    <td>
                      ₹{p.paidAmountInr}
                      {p.discountAmountInr > 0 && (
                        <span style={{ fontSize: '0.72rem', color: '#15803d', marginLeft: '4px' }}>
                          (-₹{p.discountAmountInr})
                        </span>
                      )}
                    </td>
                    <td>{p.couponCode || '—'}</td>
                    <td>{String(p.method || '').replace('_DEMO', '')}</td>
                    <td>
                      <StatusPill tone={p.status === 'SUCCESS' ? 'ok' : 'er'} label={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Rules FAQ */}
      <div className="dash-section" style={{ marginTop: 28 }}>
        <h3 className="dash-section-title">How ServeCircle Subscription Rules Work</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {[
            {
              q: 'How do 1 Month, 6 Months, and 1 Year renewals work?',
              a: 'Expiry uses real calendar months (+1, +6, or +12 months). Renewing the same active plan stacks onto your existing expiry date so you never lose remaining days.',
            },
            {
              q: 'Can I combine a promo coupon with my plan discount on a service booking?',
              a: 'ServeCircle applies a smart Best-of-Two rule (up to 18% combined cap) — you always get whichever discount saves you more, without double-stacking.',
            },
            {
              q: 'What happens when my subscription expires?',
              a: 'You automatically revert to the Free plan. Existing confirmed bookings keep their original snapshot (discount, fee, and warranty days) intact.',
            },
          ].map((faq, i) => (
            <details key={i} className="ac gl gl-static" style={{ borderRadius: '22px' }}>
              <summary style={{ padding: '12px 16px' }}>
                <span>{faq.q}</span>
              </summary>
              <div className="ac-b">{faq.a}</div>
            </details>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancelOpen}
        title="Revert to Free plan?"
        message="Your active paid plan will be cancelled immediately and new bookings will use Free tier pricing and matching. Existing bookings keep their snapshot."
        confirmLabel="Cancel to Free"
        busy={switching}
        onConfirm={handleCancelToFree}
        onCancel={() => !switching && setConfirmCancelOpen(false)}
      />
    </div>
  );
};

export default CustomerSubscriptions;
