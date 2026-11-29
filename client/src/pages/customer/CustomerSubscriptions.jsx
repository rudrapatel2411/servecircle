import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineCheckCircle,
  HiOutlineStar,
  HiOutlineRocketLaunch,
  HiOutlineShieldCheck,
  HiOutlineSparkles,
  HiOutlineXMark,
  HiOutlineBolt,
} from 'react-icons/hi2';
import {
  expireDemoSubscription,
  fetchMySubscription,
  switchMySubscription,
} from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';

const PLAN_VISUAL = {
  FREE: { color: '#475569', icon: <HiOutlineCheckCircle /> },
  PLUS: { color: '#2563eb', icon: <HiOutlineStar /> },
  PRO: { color: '#d97706', icon: <HiOutlineRocketLaunch />, popular: true },
  ULTRA: { color: '#7c3aed', icon: <HiOutlineShieldCheck /> },
};

const CustomerSubscriptions = () => {
  const { t } = useTranslation();
  const [plans, setPlans] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [pendingPlan, setPendingPlan] = useState(null);
  const [toast, setToast] = useState({ type: 'success', text: '' });

  const showToast = (text, type = 'success') => {
    setToast({ type, text });
    setTimeout(() => setToast({ type: 'success', text: '' }), 5000);
  };

  const loadSubscription = async () => {
    setLoading(true);
    try {
      const data = await fetchMySubscription();
      setPlans(data.plans || []);
      setActivePlan(data.activePlan || null);
      setSubscription(data.subscription || null);
      if (data.expiredDuringCheck) {
        showToast('Your previous paid plan expired and reverted to Free tier.', 'warning');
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

  const handleActivatePlan = async (plan) => {
    setSwitching(true);
    try {
      const res = await switchMySubscription(plan.code, 30);
      setActivePlan(res.activePlan || plan);
      setSubscription(res.subscription || null);
      setPendingPlan(null);
      showToast(`${res.message || `Activated ${plan.name} (Demo)`}`);
    } catch (err) {
      showToast(err.message || 'Failed to update subscription', 'error');
    } finally {
      setSwitching(false);
    }
  };

  const handleExpireDemo = async () => {
    setSwitching(true);
    try {
      await expireDemoSubscription();
      await loadSubscription();
      showToast('Simulated subscription expiry: reverted to Free plan.', 'warning');
    } catch (err) {
      showToast(err.message || 'Could not simulate expiry', 'error');
    } finally {
      setSwitching(false);
    }
  };

  const currentCode = activePlan?.code || 'FREE';

  return (
    <div className="page-content" style={{ paddingBottom: '90px' }}>
      {toast.text && (
        <div className={`sc-toast ${toast.type === 'error' ? 'error' : 'success'}`}>
          <HiOutlineCheckCircle style={{ fontSize: '1.3rem', color: 'var(--status-success-text)' }} />
          <span>{toast.text}</span>
        </div>
      )}

      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">{t('customer.subscriptions')}</h1>
          <p className="page-subtitle">
            Your active plan controls service access, FAST/ADVANCE eligibility, platform charges, discounts, and Senior priority.
          </p>
        </div>
        <span
          style={{
            alignSelf: 'flex-start',
            padding: '6px 12px',
            borderRadius: '999px',
            background: '#fef3c7',
            color: '#92400e',
            fontWeight: 700,
            fontSize: '0.76rem',
            border: '1px solid #fde68a',
          }}
        >
          DEMO SUBSCRIPTION CONFIG (PostgreSQL Backed)
        </span>
      </div>

      {/* Current Plan Banner */}
      <div className="current-plan-banner" style={{ borderRadius: '16px', padding: '18px 24px', flexWrap: 'wrap', gap: '12px' }}>
        <div className="current-plan-info">
          <HiOutlineSparkles style={{ fontSize: '1.4rem', color: 'var(--status-warning-text)' }} />
          <div>
            <div>
              Active Plan: <strong>{activePlan?.name || currentCode}</strong> ({currentCode})
            </div>
            {subscription?.expiresAt && currentCode !== 'FREE' && (
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-3)' }}>
                Valid until {new Date(subscription.expiresAt).toLocaleDateString('en-IN')}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span className="current-plan-badge">Active in Backend</span>
          {currentCode !== 'FREE' && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={switching}
              onClick={handleExpireDemo}
              title="Simulate immediate subscription expiry to test mid-flow backend downgrades"
            >
              Simulate Expiry (Demo)
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="empty-state" style={{ padding: '48px 16px' }}>
          <p>Loading subscription plans from PostgreSQL...</p>
        </div>
      ) : (
        <div className="plans-grid">
          {plans.map((plan) => {
            const isCurrent = plan.code === currentCode;
            const visual = PLAN_VISUAL[plan.code] || PLAN_VISUAL.FREE;
            const features = Array.isArray(plan.benefitsJson) ? plan.benefitsJson : [];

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
                <div className="plan-price">
                  <span className="price-amount">
                    {plan.monthlyPriceInr === 0 ? 'FREE' : `₹${plan.monthlyPriceInr}`}
                  </span>
                  {plan.monthlyPriceInr > 0 && <span className="price-period">{t('pricing.month')}</span>}
                </div>
                <p style={{ fontSize: '0.78rem', color: 'var(--ink-3)', marginBottom: '12px' }}>
                  {plan.tagline || 'Configurable demo entitlement tier'}
                </p>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '6px',
                    fontSize: '0.75rem',
                    marginBottom: '12px',
                    background: 'rgba(15, 23, 42, 0.03)',
                    padding: '8px 10px',
                    borderRadius: '10px',
                  }}
                >
                  <span>Discount: <strong>{plan.discountPct}%</strong></span>
                  <span>Platform Fee: <strong>{plan.platformFeePct}%</strong></span>
                  <span>Warranty: <strong>{plan.warrantyDays}d</strong></span>
                  <span>Priority: <strong>Lvl {plan.matchingPriority}</strong></span>
                </div>

                {plan.code === 'ULTRA' && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      color: '#6d28d9',
                      background: '#f5f3ff',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      marginBottom: '10px',
                    }}
                  >
                    <HiOutlineBolt />
                    <span>Unlocks FAST on select ADVANCE services</span>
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
                      <HiOutlineCheckCircle className="feature-icon" /> Senior Specialist preference unlocked
                    </li>
                  )}
                </ul>

                <button
                  type="button"
                  className={`btn ${isCurrent ? 'btn-outline' : 'btn-primary'} plan-btn`}
                  disabled={isCurrent || switching}
                  onClick={() => !isCurrent && setPendingPlan(plan)}
                  style={{ cursor: isCurrent ? 'default' : 'pointer' }}
                >
                  {isCurrent ? t('pricing.currentPlan') : `Switch to ${plan.name} (Demo)`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {pendingPlan && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: '20px',
          }}
        >
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(22, 70, 214, 0.1)',
              borderRadius: '26px',
              boxShadow: 'var(--sh-card)',
              maxWidth: '460px',
              width: '100%',
              padding: '28px',
              textAlign: 'center',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={() => setPendingPlan(null)}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                border: 'none',
                background: 'none',
                fontSize: '1.3rem',
                cursor: 'pointer',
                color: 'var(--ink-3)',
              }}
            >
              <HiOutlineXMark />
            </button>
            <div
              style={{
                width: '60px',
                height: '60px',
                borderRadius: '50%',
                background: 'var(--status-info-tint)',
                color: 'var(--blue)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
                fontSize: '1.8rem',
              }}
            >
              <HiOutlineStar />
            </div>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--ink)', marginBottom: '8px' }}>
              Switch to {pendingPlan.name} Plan (Demo)
            </h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-3)', marginBottom: '18px' }}>
              Activates {pendingPlan.discountPct}% booking discount, {pendingPlan.platformFeePct}% platform fee,{' '}
              {pendingPlan.warrantyDays}-day warranty{pendingPlan.code === 'ULTRA' ? ', and Ultra FAST overrides' : ''}.{' '}
              Existing confirmed bookings retain their original snapshot.
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-outline"
                style={{ flex: 1 }}
                disabled={switching}
                onClick={() => setPendingPlan(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1.5 }}
                disabled={switching}
                onClick={() => handleActivatePlan(pendingPlan)}
              >
                {switching ? 'Activating...' : 'Confirm Demo Switch'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="dash-section" style={{ marginTop: 40 }}>
        <h3 className="dash-section-title">How ServeCircle Subscription Rules Work</h3>
        <div className="faq-list">
          {[
            {
              q: 'How does Ultra FAST differ from default service rules?',
              a: 'Certain heavy or planning-oriented services default to ADVANCE scheduling on Free/Plus/Pro, while Ultra can unlock immediate FAST dispatch for configured services without changing the service’s global default for everyone else.',
            },
            {
              q: 'Does a plan override technician qualification?',
              a: 'Never. Only Seniors verified for the exact approved skill can accept independent jobs, regardless of subscription tier.',
            },
            {
              q: 'What happens if my subscription expires after booking?',
              a: 'Every booking stores an immutable subscription snapshot at creation time, so existing confirmed bookings stay protected while new requests use your current plan.',
            },
          ].map((faq, i) => (
            <details key={i} className="faq-item">
              <summary className="faq-question">{faq.q}</summary>
              <p className="faq-answer">{faq.a}</p>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CustomerSubscriptions;
