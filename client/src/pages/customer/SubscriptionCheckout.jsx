import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
  HiOutlineCreditCard,
  HiOutlineExclamationCircle,
  HiOutlineShieldCheck,
  HiOutlineTag,
  HiOutlineWallet,
  HiOutlineDevicePhoneMobile,
} from 'react-icons/hi2';
import {
  checkoutSubscription,
  fetchMySubscription,
  validateSubscriptionOffer,
} from '../../utils/bookingApi';
import { invalidateClientAdCaches } from '../../utils/adApi';
import { AlertBanner, StatusPill } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

const CYCLES = [
  { key: 'MONTHLY', label: '1 Month', maxOfferPct: 25 },
  { key: 'HALF_YEARLY', label: '6 Months', maxOfferPct: 15 },
  { key: 'YEARLY', label: '1 Year', maxOfferPct: 10 },
];

const PAYMENT_METHODS = [
  { key: 'UPI_DEMO', label: 'UPI (Demo)', desc: 'Instant demo UPI approval', icon: HiOutlineDevicePhoneMobile },
  { key: 'CARD_DEMO', label: 'Card (Demo)', desc: 'Visa / Mastercard / RuPay simulation', icon: HiOutlineCreditCard },
  { key: 'WALLET_DEMO', label: 'ServeCircle Wallet', desc: 'Deduct from wallet balance', icon: HiOutlineWallet },
];

const SubscriptionCheckout = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialPlan = (searchParams.get('plan') || 'PRO').toUpperCase();
  const initialCycle = ['MONTHLY', 'HALF_YEARLY', 'YEARLY'].includes((searchParams.get('cycle') || '').toUpperCase())
    ? searchParams.get('cycle').toUpperCase()
    : 'HALF_YEARLY';
  const initialOffer = (searchParams.get('offer') || '').toUpperCase();

  const [plans, setPlans] = useState([]);
  const [walletBalance, setWalletBalance] = useState(0);
  const [publicOffers, setPublicOffers] = useState([]);
  const [activeSub, setActiveSub] = useState(null);
  const [loading, setLoading] = useState(true);

  const [selectedPlanCode, setSelectedPlanCode] = useState(initialPlan === 'FREE' ? 'PLUS' : initialPlan);
  const [billingCycle, setBillingCycle] = useState(initialCycle);
  const [method, setMethod] = useState('UPI_DEMO');

  const [offerInput, setOfferInput] = useState(initialOffer);
  const [appliedOffer, setAppliedOffer] = useState(null);
  const [offerError, setOfferError] = useState('');
  const [validatingOffer, setValidatingOffer] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const data = await fetchMySubscription();
        setPlans((data.plans || []).filter((p) => p.code !== 'FREE'));
        setWalletBalance(Number(data.walletBalanceInr || 0));
        setPublicOffers(data.publicOffers || []);
        setActiveSub(data.subscription || null);
      } catch (err) {
        setError(err.message || 'Could not load subscription checkout details.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const selectedPlan = plans.find((p) => p.code === selectedPlanCode) || plans[0] || null;
  const cycleInfo = selectedPlan?.cyclePricing?.[billingCycle] || {
    amountInr: selectedPlan?.monthlyPriceInr || 0,
    monthlyEquivalentInr: selectedPlan?.monthlyPriceInr || 0,
    compareAtInr: selectedPlan?.monthlyPriceInr || 0,
    savingsInr: 0,
    savingsPct: 0,
    label: '1 Month',
    maxCouponPct: 25,
  };

  // Clear applied offer if plan/cycle changes so numbers always stay accurate
  useEffect(() => {
    setAppliedOffer(null);
    setOfferError('');
  }, [selectedPlanCode, billingCycle]);

  const handleApplyOffer = async (codeOverride) => {
    const code = (codeOverride ?? offerInput).trim().toUpperCase();
    if (!code || !selectedPlan) return;
    setValidatingOffer(true);
    setOfferError('');
    try {
      const res = await validateSubscriptionOffer({
        code,
        planCode: selectedPlan.code,
        billingCycle,
      });
      setOfferInput(code);
      setAppliedOffer(res);
    } catch (err) {
      setAppliedOffer(null);
      setOfferError(err.message || 'Invalid offer code');
    } finally {
      setValidatingOffer(false);
    }
  };

  // Auto-apply offer if passed in query string
  useEffect(() => {
    if (!loading && selectedPlan && initialOffer && !appliedOffer && !offerError) {
      handleApplyOffer(initialOffer);
    }
  }, [loading, selectedPlan?.code]);

  const offerDiscount = appliedOffer ? Number(appliedOffer.discountAmount || 0) : 0;
  const finalPayable = Math.max(1, Number(cycleInfo.amountInr || 0) - offerDiscount);
  const insufficientWallet = method === 'WALLET_DEMO' && walletBalance < finalPayable;
  const isRenewal = activeSub?.plan?.code === selectedPlan?.code && activeSub?.status === 'ACTIVE';

  const handlePay = async (simulateOutcome = 'SUCCESS') => {
    if (!selectedPlan) return;
    setProcessing(true);
    setError('');
    try {
      const res = await checkoutSubscription({
        planCode: selectedPlan.code,
        billingCycle,
        method,
        simulateOutcome,
        couponCode: appliedOffer?.couponCode || undefined,
      });
      setReceipt(res);
      if (res.success) {
        invalidateClientAdCaches();
        window.dispatchEvent(
          new CustomEvent('servecircle:subscription-updated', {
            detail: { activePlan: res.activePlan },
          })
        );
      }
    } catch (err) {
      setError(err.message || 'Payment could not be processed.');
    } finally {
      setProcessing(false);
    }
  };

  if (loading) {
    return (
      <div className="page-content">
        <div className="gl gl-static" style={{ borderRadius: '20px', padding: '28px', textAlign: 'center' }}>
          Loading subscription checkout...
        </div>
      </div>
    );
  }

  return (
    <div className="page-content" style={{ paddingBottom: '90px' }}>
      <div style={{ marginBottom: '14px' }}>
        <Link to="/customer/subscriptions" className="sb gl sm sz-s" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <HiOutlineArrowLeft /> Back to Subscriptions
        </Link>
      </div>

      <div className="page-header">
        <h1 className="page-title">Subscription Checkout (Demo Payment)</h1>
        <p className="page-subtitle">
          Complete your membership with real calendar-month validity. No real money is charged in Demo Mode.
        </p>
      </div>

      {error && <AlertBanner tone="er" message={error} style={{ marginBottom: '16px' }} />}

      {/* Receipt / Outcome Card */}
      {receipt ? (
        <div className="gl gl-static" style={{ borderRadius: '24px', padding: '28px', maxWidth: '620px', margin: '0 auto', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
            {receipt.success ? (
              <HiOutlineCheckCircle style={{ fontSize: '3.2rem', color: '#16a34a' }} />
            ) : (
              <HiOutlineExclamationCircle style={{ fontSize: '3.2rem', color: '#dc2626' }} />
            )}
          </div>
          <h2 style={{ fontWeight: 900, marginBottom: '6px' }}>
            {receipt.success ? 'Subscription Activated!' : 'Demo Payment Failed'}
          </h2>
          <p style={{ fontSize: '0.9rem', color: 'var(--ink-2)', marginBottom: '18px' }}>
            {receipt.message}
          </p>

          {receipt.payment && (
            <div style={{ background: 'rgba(15, 23, 42, 0.04)', borderRadius: '14px', padding: '14px 18px', textAlign: 'left', fontSize: '0.84rem', display: 'grid', gap: '8px', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Transaction Ref</span>
                <strong style={{ fontFamily: 'monospace' }}>{receipt.payment.transactionRef}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Plan & Cycle</span>
                <strong>{receipt.payment.plan?.name} · {String(receipt.payment.billingCycle).replace('_', ' ')}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Amount</span>
                <strong>₹{receipt.payment.paidAmountInr}</strong>
              </div>
              {receipt.payment.couponCode && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                  <span>Offer Applied</span>
                  <strong>{receipt.payment.couponCode} (-₹{receipt.payment.discountAmountInr})</strong>
                </div>
              )}
              {receipt.success && receipt.subscription?.expiresAt && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Valid Until</span>
                  <strong>
                    {new Date(receipt.subscription.expiresAt).toLocaleString('en-IN')} ({receipt.daysRemaining} days left)
                  </strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Status</span>
                <StatusPill tone={receipt.success ? 'ok' : 'er'} label={receipt.payment.status} />
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            {!receipt.success && (
              <button type="button" className="pb" onClick={() => setReceipt(null)}>
                Try Again
              </button>
            )}
            <button type="button" className={receipt.success ? 'pb' : 'sb gl sm'} onClick={() => navigate('/customer/subscriptions')}>
              Go to My Subscriptions
            </button>
            {receipt.success && (
              <button type="button" className="sb gl sm" onClick={() => navigate('/customer/browse')}>
                Browse Services
              </button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px', alignItems: 'start' }}>
          {/* Left Column: Plan, Duration, Offer, Method */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Plan Selector */}
            <div className="gl gl-static" style={{ borderRadius: '20px', padding: '18px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '12px' }}>1. Selected Plan</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {plans.map((p) => {
                  const active = p.code === selectedPlan?.code;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanCode(p.code)}
                      style={{
                        borderRadius: '12px',
                        padding: '10px 8px',
                        border: active ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                        background: active ? 'rgba(37, 99, 235, 0.08)' : '#fff',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontWeight: 900, fontSize: '0.88rem', color: 'var(--navy)' }}>{p.name}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--ink-3)' }}>
                        ₹{p.cyclePricing?.[billingCycle]?.amountInr?.toLocaleString('en-IN')}
                      </div>
                    </button>
                  );
                })}
              </div>
              {isRenewal && (
                <div style={{ marginTop: '10px', fontSize: '0.76rem', color: '#15803d', fontWeight: 700 }}>
                  ✓ Renewing same active plan — your remaining days will be preserved and extended!
                </div>
              )}
            </div>

            {/* Duration Selector */}
            <div className="gl gl-static" style={{ borderRadius: '20px', padding: '18px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '12px' }}>2. Choose Duration</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {CYCLES.map((c) => {
                  const info = selectedPlan?.cyclePricing?.[c.key];
                  const active = billingCycle === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setBillingCycle(c.key)}
                      style={{
                        borderRadius: '12px',
                        padding: '10px 8px',
                        border: active ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                        background: active ? 'rgba(37, 99, 235, 0.08)' : '#fff',
                        cursor: 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontWeight: 800, fontSize: '0.84rem' }}>{c.label}</div>
                      <div style={{ fontWeight: 900, color: 'var(--blue)', fontSize: '0.9rem' }}>
                        ₹{info?.amountInr?.toLocaleString('en-IN') ?? 0}
                      </div>
                      {info?.savingsInr > 0 && (
                        <div style={{ fontSize: '0.66rem', color: '#15803d', fontWeight: 800 }}>
                          Save ₹{info.savingsInr}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Offer / Promo Code */}
            <div className="gl gl-static" style={{ borderRadius: '20px', padding: '18px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineTag /> 3. Have a Subscription Offer Code?
              </h3>
              <p style={{ fontSize: '0.73rem', color: 'var(--ink-3)', marginBottom: '10px' }}>
                Max extra offer cap on {cycleInfo.label}: up to <strong>{cycleInfo.maxCouponPct}%</strong> (protects multi-month pricing).
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  className="input-field"
                  placeholder="Enter offer code (e.g. PROSAVE10)"
                  value={offerInput}
                  onChange={(e) => setOfferInput(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="pb sz-s"
                  disabled={validatingOffer || !offerInput.trim()}
                  onClick={() => handleApplyOffer()}
                >
                  {validatingOffer ? 'Checking...' : 'Apply'}
                </button>
              </div>
              {offerError && (
                <div style={{ marginTop: '8px', fontSize: '0.76rem', color: '#dc2626', fontWeight: 700 }}>
                  {offerError}
                </div>
              )}
              {appliedOffer && (
                <div style={{ marginTop: '8px', fontSize: '0.78rem', color: '#15803d', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    ✓ {appliedOffer.couponCode} applied (-₹{appliedOffer.discountAmount})
                    {appliedOffer.capApplied ? ` · capped at ${appliedOffer.maxCouponPctForCycle}%` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => { setAppliedOffer(null); setOfferInput(''); }}
                    style={{ border: 'none', background: 'none', color: '#dc2626', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700 }}
                  >
                    Remove
                  </button>
                </div>
              )}
              {publicOffers.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
                  {publicOffers.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className="sb gl sm sz-s"
                      onClick={() => handleApplyOffer(o.code)}
                      style={{ fontSize: '0.72rem' }}
                    >
                      {o.code} ({o.discountType === 'PERCENTAGE' ? `${o.discountValue}%` : `₹${o.discountValue}`})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Payment Method */}
            <div className="gl gl-static" style={{ borderRadius: '20px', padding: '18px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 800, marginBottom: '12px' }}>4. Payment Method (Demo)</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {PAYMENT_METHODS.map((m) => {
                  const Icon = m.icon;
                  const active = method === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setMethod(m.key)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        border: active ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                        background: active ? 'rgba(37, 99, 235, 0.06)' : '#fff',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Icon style={{ fontSize: '1.25rem', color: 'var(--blue)' }} />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.86rem' }}>{m.label}</div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--ink-3)' }}>
                            {m.key === 'WALLET_DEMO' ? `Available Balance: ₹${walletBalance}` : m.desc}
                          </div>
                        </div>
                      </div>
                      {active && <StatusPill tone="inf" label="Selected" />}
                    </button>
                  );
                })}
              </div>
              {insufficientWallet && (
                <div style={{ marginTop: '8px', fontSize: '0.76rem', color: '#dc2626', fontWeight: 700 }}>
                  Wallet balance (₹{walletBalance}) is less than ₹{finalPayable}. Please choose UPI/Card or <Link to="/customer/wallet">top up wallet</Link>.
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Order Summary & Demo Pay Buttons */}
          <div className="gl gl-static" style={{ borderRadius: '20px', padding: '20px', position: 'sticky', top: '86px' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 900, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <HiOutlineShieldCheck style={{ color: 'var(--blue)' }} /> Order Summary
            </h3>

            <div style={{ display: 'grid', gap: '10px', fontSize: '0.86rem', borderBottom: '1px solid var(--glass-edge)', paddingBottom: '12px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Plan</span>
                <strong>{selectedPlan?.name} ({cycleInfo.label})</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Standard Value</span>
                <span style={{ textDecoration: cycleInfo.savingsInr > 0 ? 'line-through' : 'none', color: 'var(--ink-3)' }}>
                  ₹{cycleInfo.compareAtInr?.toLocaleString('en-IN')}
                </span>
              </div>
              {cycleInfo.savingsInr > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                  <span>Multi-Month Savings</span>
                  <strong>-₹{cycleInfo.savingsInr.toLocaleString('en-IN')}</strong>
                </div>
              )}
              {offerDiscount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                  <span>Offer ({appliedOffer?.couponCode})</span>
                  <strong>-₹{offerDiscount.toLocaleString('en-IN')}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--ink-3)' }}>
                <span>Taxes (GST)</span>
                <span>Included</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '18px' }}>
              <strong style={{ fontSize: '1rem' }}>Total Payable</strong>
              <strong style={{ fontSize: '1.5rem', color: 'var(--navy)' }}>
                ₹{finalPayable.toLocaleString('en-IN')}
              </strong>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                className="pb"
                disabled={processing || insufficientWallet || !selectedPlan}
                onClick={() => handlePay('SUCCESS')}
                style={{ width: '100%' }}
              >
                {processing ? 'Processing Demo Payment...' : `Pay ₹${finalPayable.toLocaleString('en-IN')} (Demo Success)`}
              </button>
              <button
                type="button"
                className="sb gl sm"
                disabled={processing || !selectedPlan}
                onClick={() => handlePay('FAIL')}
                style={{ width: '100%', color: '#dc2626' }}
              >
                Simulate Payment Failure
              </button>
            </div>

            <div style={{ marginTop: '12px', fontSize: '0.73rem', color: 'var(--ink-3)', textAlign: 'center' }}>
              Demo payment mode — simulates both successful activation and failure recovery without charging real money.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubscriptionCheckout;
