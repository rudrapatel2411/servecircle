import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineCheckCircle,
  HiOutlineCog6Tooth,
  HiOutlineMapPin,
  HiOutlinePause,
  HiOutlinePlay,
  HiOutlineXCircle,
} from 'react-icons/hi2';
import { getSession } from '../../utils/authSession';
import {
  DEFAULT_AD_PRICING,
  fetchAdPricing,
  fetchAdminAdsQueue,
  optimizeAdImageUrl,
  reviewAdAction,
  updateAdminAdPricing,
} from '../../utils/adApi';
import '../../components/ads/PlatformAdSpotlight.css';
import '../Dashboard.css';
import './AdminPages.css';

const REJECT_REASONS = [
  'Low quality or blurry photo',
  'Invalid contact details / link',
  'Violates platform policy',
  'Misleading offer details',
];

export default function AdminAds({ isManagerMode = false }) {
  const { t } = useTranslation();
  const session = getSession();
  const isAdmin = !isManagerMode && String(session?.user?.role || '').toLowerCase() === 'admin';

  const [tab, setTab] = useState('PENDING_APPROVAL');
  const [ads, setAds] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [pricing, setPricing] = useState(DEFAULT_AD_PRICING);
  const [savingPricing, setSavingPricing] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const loadQueue = useCallback(async () => {
    if (tab === 'PRICING') return;
    setLoading(true);
    try {
      const res = await fetchAdminAdsQueue({ status: tab });
      setAds(Array.isArray(res?.ads) ? res.ads : []);
      setCounts(res?.counts || {});
    } catch {
      setAds([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    if (tab === 'PRICING') {
      fetchAdPricing().then(setPricing).catch(() => {});
    } else {
      loadQueue();
    }
  }, [tab, loadQueue]);

  const handleAction = async (adId, action, reason = '') => {
    setBusyId(adId);
    try {
      await reviewAdAction(adId, action, reason);
      showToast(`Advertisement ${action.toLowerCase()}d successfully.`);
      setRejectingId('');
      setRejectReason('');
      loadQueue();
    } catch (err) {
      showToast(err.message || 'Action failed');
    } finally {
      setBusyId('');
    }
  };

  const handleSavePricing = async (e) => {
    e.preventDefault();
    setSavingPricing(true);
    try {
      const updated = await updateAdminAdPricing({
        mediaPricePerDay: Number(pricing.mediaPricePerDay),
        platformPricePerDay: Number(pricing.platformPricePerDay),
        allCitiesExtraPct: Number(pricing.allCitiesExtraPct || 0),
      });
      setPricing(updated);
      showToast('Ad pricing updated!');
    } catch (err) {
      showToast(err.message || 'Failed to update pricing');
    } finally {
      setSavingPricing(false);
    }
  };

  const tabs = [
    { id: 'PENDING_APPROVAL', label: `${t('status.PENDING_APPROVAL', 'Pending')} (${counts.PENDING_APPROVAL || 0})` },
    { id: 'APPROVED', label: `${t('status.APPROVED', 'Live')} (${counts.APPROVED || 0})` },
    { id: 'REJECTED', label: `${t('status.REJECTED', 'Rejected')} (${counts.REJECTED || 0})` },
    { id: 'PAUSED', label: `${t('status.PAUSED', 'Paused')} (${counts.PAUSED || 0})` },
    { id: 'EXPIRED', label: `${t('status.EXPIRED', 'Expired')} (${counts.EXPIRED || 0})` },
    ...(isAdmin ? [{ id: 'PRICING', label: t('nav.pricing', 'Pricing') }] : []),
  ];

  return (
    <div className="page-content" style={{ paddingBottom: '90px' }}>
      {toast && (
        <div className="tc">
          <div className="gl ts show" role="status">
            <span className="dt ok" />
            <span>{toast}</span>
          </div>
        </div>
      )}

      <div className="page-header">
        <div>
          <h1 className="page-title">{isManagerMode ? t('manager.ads', 'Ad Approvals') : t('adminExtra.adsTitle', 'Advertisement Control Tower')}</h1>
          <p className="page-subtitle">{t('adminExtra.adsSub', 'Review Media & Platform Spotlight submissions (phone & PC friendly)')}</p>
        </div>
      </div>

      <div className="tabs-bar" style={{ flexWrap: 'wrap', marginBottom: '16px' }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.id === 'PRICING' && <HiOutlineCog6Tooth />} {t.label}
          </button>
        ))}
      </div>

      {tab === 'PRICING' ? (
        <form
          onSubmit={handleSavePricing}
          className="card"
          style={{ padding: '20px', maxWidth: '520px', display: 'grid', gap: '14px' }}
        >
          <h3 style={{ margin: 0 }}>Daily Advertisement Pricing</h3>
          <div className="input-group" style={{ marginBottom: 0 }}>
            <label>Media Page Only (₹ / day)</label>
            <input
              type="number"
              min={1}
              className="input-field"
              value={pricing.mediaPricePerDay}
              onChange={(e) => setPricing((p) => ({ ...p, mediaPricePerDay: e.target.value }))}
            />
          </div>
          <div className="input-group" style={{ marginBottom: 0 }}>
            <label>Platform + Media Spotlight (₹ / day)</label>
            <input
              type="number"
              min={1}
              className="input-field"
              value={pricing.platformPricePerDay}
              onChange={(e) => setPricing((p) => ({ ...p, platformPricePerDay: e.target.value }))}
            />
          </div>
          <div className="input-group" style={{ marginBottom: 0 }}>
            <label>All-Cities Targeting Extra (%)</label>
            <input
              type="number"
              min={0}
              max={200}
              className="input-field"
              value={pricing.allCitiesExtraPct || 0}
              onChange={(e) => setPricing((p) => ({ ...p, allCitiesExtraPct: e.target.value }))}
            />
          </div>
          <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748b' }}>
            Max duration is fixed at <strong>30 days</strong>. <strong>PRO &amp; ULTRA</strong> customers remain ad-free on the Dashboard automatically.
          </p>
          <button type="submit" className="btn btn-primary" disabled={savingPricing}>
            {savingPricing ? 'Saving...' : 'Save Pricing Config'}
          </button>
        </form>
      ) : loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '16px' }} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card" style={{ padding: '16px', display: 'grid', gap: '10px' }}>
              <div className="skeleton skeleton-dark" style={{ height: '16px', width: '55%' }} />
              <div className="skeleton skeleton-dark" style={{ height: '72px', borderRadius: '10px' }} />
              <div className="skeleton skeleton-dark" style={{ height: '14px', width: '80%' }} />
              <div className="skeleton skeleton-dark" style={{ height: '32px', width: '48%', borderRadius: '999px' }} />
            </div>
          ))}
        </div>
      ) : ads.length === 0 ? (
        <div className="card" style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>
          No advertisements in <strong>{tab.replace('_', ' ')}</strong>.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: '16px' }}>
          {ads.map((ad) => (
            <div key={ad.id} className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '0.88rem', color: '#0b1e4f' }}>{ad.adCode}</strong>
                  <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                    {ad.creator?.fullName} ({ad.creatorRole}) · {ad.creator?.phone}
                  </div>
                </div>
                <span className="sc-ad-badge">
                  {ad.placement === 'PLATFORM_AND_MEDIA' ? 'Platform + Media' : 'Media Only'}
                </span>
              </div>

              {/* Mini Photo Strip */}
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
                {(ad.images || []).map((img, i) => (
                  <a key={i} href={img} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
                    <img
                      src={optimizeAdImageUrl(img, 'thumb')}
                      alt={`Ad ${i + 1}`}
                      style={{ width: '92px', height: '72px', borderRadius: '10px', objectFit: 'cover', border: '1px solid #cbd5e1' }}
                    />
                  </a>
                ))}
              </div>

              <div>
                <h4 style={{ margin: '0 0 4px', fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>{ad.title}</h4>
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#475569', lineHeight: 1.45 }}>{ad.description}</p>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '0.76rem', color: '#334155', background: '#f8fafc', padding: '8px 10px', borderRadius: '10px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                  <HiOutlineMapPin size={13} /> {ad.targetAllCities ? 'All Cities' : ad.city}
                </span>
                <span>📅 {ad.durationDays} days</span>
                <span>💰 ₹{ad.totalAmountInr}</span>
                <span>👁 {ad.viewsCount || 0} · 🖱 {ad.clicksCount || 0} · 🔖 {ad.savesCount || 0}</span>
              </div>

              {ad.rejectionReason && (
                <div
                  style={{
                    fontSize: '0.76rem',
                    color: ad.status === 'REJECTED' ? '#b91c1c' : '#1d4ed8',
                    background: ad.status === 'REJECTED' ? '#fef2f2' : '#eff6ff',
                    padding: '8px 10px',
                    borderRadius: '10px',
                  }}
                >
                  {ad.status === 'REJECTED' ? 'Rejection: ' : 'AI Triage: '}
                  {ad.rejectionReason}
                </div>
              )}

              {rejectingId === ad.id && (
                <div style={{ display: 'grid', gap: '8px', padding: '10px', borderRadius: '12px', background: '#fff1f2', border: '1px solid #fecdd3' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {REJECT_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRejectReason(r)}
                        style={{ padding: '4px 8px', borderRadius: '999px', border: '1px solid #fda4af', background: '#fff', fontSize: '0.7rem', cursor: 'pointer' }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input-field"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Reason for rejection..."
                  />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" className="btn btn-sm" style={{ background: '#dc2626', color: '#fff' }} disabled={busyId === ad.id} onClick={() => handleAction(ad.id, 'REJECT', rejectReason)}>
                      Confirm Reject
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setRejectingId('')}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto' }}>
                {ad.status === 'PENDING_APPROVAL' && (
                  <>
                    <button type="button" className="btn btn-primary btn-sm" disabled={busyId === ad.id} onClick={() => handleAction(ad.id, 'APPROVE')}>
                      <HiOutlineCheckCircle /> Approve &amp; Publish
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" style={{ color: '#b91c1c', borderColor: '#fecaca' }} onClick={() => setRejectingId(ad.id)}>
                      <HiOutlineXCircle /> Reject
                    </button>
                  </>
                )}
                {ad.status === 'APPROVED' && (
                  <button type="button" className="btn btn-outline btn-sm" disabled={busyId === ad.id} onClick={() => handleAction(ad.id, 'PAUSE')}>
                    <HiOutlinePause /> Pause
                  </button>
                )}
                {ad.status === 'PAUSED' && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={busyId === ad.id} onClick={() => handleAction(ad.id, 'RESUME')}>
                    <HiOutlinePlay /> Resume
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
