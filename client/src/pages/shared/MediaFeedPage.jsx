import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiBookmark,
  HiOutlineArrowTopRightOnSquare,
  HiOutlineBookmark,
  HiOutlineClock,
  HiOutlineEye,
  HiOutlineMapPin,
  HiOutlinePlus,
  HiOutlineShare,
  HiOutlineSparkles,
} from 'react-icons/hi2';
import { getSession } from '../../utils/authSession';
import {
  AD_CATEGORIES,
  AD_QUICK_CITIES,
  fetchMediaFeed,
  fetchMyAds,
  fetchSavedAds,
  fetchSingleAd,
  optimizeAdImageUrl,
  toggleAdBookmark,
  trackAdInteraction,
} from '../../utils/adApi';
import AdMediaCarousel from '../../components/ads/AdMediaCarousel';
import AdApplyModal from '../../components/ads/AdApplyModal';
import '../Dashboard.css';
import '../../components/ads/PlatformAdSpotlight.css';

function normalizeCtaHref(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(javascript|data|vbscript):/i.test(s)) return '';
  if (/^(tel:|mailto:|https?:\/\/|\/)/i.test(s)) return s;
  if (/^[+\d][\d\s-]{7,}$/.test(s)) return `tel:${s.replace(/\s+/g, '')}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return `https://${s}`;
  return '';
}

function AdPostCard({ ad, isHighlighted, onToggleSave, onTrackClick, onShare, eagerFirst }) {
  const [expanded, setExpanded] = useState(false);
  const longDesc = (ad.description || '').length > 150;
  const ctaHref = normalizeCtaHref(ad.ctaUrl);

  return (
    <article
      id={`ad-post-${ad.id}`}
      className={`sc-media-card${isHighlighted ? ' sc-media-card--highlight' : ''}`}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          {ad.creator?.avatarUrl ? (
            <img
              src={ad.creator.avatarUrl}
              alt={ad.creator.fullName || 'Poster'}
              style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '1px solid #e2e8f0' }}
            />
          ) : (
            <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'linear-gradient(135deg, #dbeafe, #eff6ff)', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, flexShrink: 0 }}>
              {(ad.creator?.fullName || 'S').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.9rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ad.creator?.fullName || 'ServeCircle Member'}
              </strong>
              <span style={{ fontSize: '0.65rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: '#f1f5f9', color: '#475569', textTransform: 'uppercase' }}>
                {ad.creatorRole === 'WORKER' ? 'Pro' : ad.creatorRole === 'B2B' ? 'Partner' : 'Member'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.73rem', color: '#64748b', marginTop: '1px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                <HiOutlineMapPin size={12} /> {ad.targetAllCities ? 'All Cities' : ad.city}
              </span>
              {ad.daysLeft > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: ad.daysLeft <= 3 ? '#d97706' : '#64748b' }}>
                  <HiOutlineClock size={12} /> {ad.daysLeft}d left
                </span>
              )}
            </div>
          </div>
        </div>
        <span className="sc-ad-badge">AD</span>
      </div>

      {/* Swipeable Carousel */}
      <AdMediaCarousel images={ad.images} title={ad.title} eagerFirst={eagerFirst} />

      {/* Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => onToggleSave(ad)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 12px',
              borderRadius: '999px',
              border: ad.isSaved ? '1px solid #2563eb' : '1px solid #e2e8f0',
              background: ad.isSaved ? '#eff6ff' : '#fff',
              color: ad.isSaved ? '#1d4ed8' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {ad.isSaved ? <HiBookmark size={16} /> : <HiOutlineBookmark size={16} />}
            <span>{ad.isSaved ? 'Saved' : 'Save'}</span>
          </button>

          <button
            type="button"
            onClick={() => onShare(ad)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '7px 11px',
              borderRadius: '999px',
              border: '1px solid #e2e8f0',
              background: '#fff',
              color: '#334155',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <HiOutlineShare size={15} />
            <span>Share</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.74rem', color: '#64748b' }}>
            <HiOutlineEye size={14} /> {ad.viewsCount || 0}
          </span>
          {ctaHref && (
            <a
              href={ctaHref}
              target={ctaHref.startsWith('http') ? '_blank' : undefined}
              rel={ctaHref.startsWith('http') ? 'noreferrer' : undefined}
              onClick={() => onTrackClick(ad.id)}
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none', borderRadius: '999px' }}
            >
              {ad.ctaLabel || 'Open'} <HiOutlineArrowTopRightOnSquare size={14} />
            </a>
          )}
        </div>
      </div>

      {/* Text Content */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', padding: '2px 8px', borderRadius: '999px' }}>
            {ad.category}
          </span>
        </div>
        <h3 style={{ margin: '0 0 4px', fontSize: '1.02rem', fontWeight: 800, color: '#0b1e4f', fontFamily: 'Outfit, sans-serif' }}>
          {ad.title}
        </h3>
        <p style={{ margin: 0, fontSize: '0.86rem', color: '#334155', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
          {longDesc && !expanded ? `${ad.description.slice(0, 150)}...` : ad.description}
        </p>
        {longDesc && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            style={{ background: 'none', border: 'none', padding: '4px 0 0', color: '#1d4ed8', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
          >
            {expanded ? 'Show less' : 'Read more'}
          </button>
        )}
      </div>
    </article>
  );
}

export default function MediaFeedPage() {
  const { t } = useTranslation();
  const session = getSession();
  const userCity = session?.user?.city || 'Bhavnagar';
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightId = searchParams.get('ad') || '';

  const [activeTab, setActiveTab] = useState('explore');
  const [cityFilter, setCityFilter] = useState(userCity);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [feedAds, setFeedAds] = useState([]);
  const [savedAds, setSavedAds] = useState([]);
  const [myAds, setMyAds] = useState([]);
  const [pendingMyCount, setPendingMyCount] = useState(0);
  const [availableCities, setAvailableCities] = useState(AD_QUICK_CITIES);
  const [usedFallback, setUsedFallback] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showApply, setShowApply] = useState(false);
  const [toast, setToast] = useState('');

  const sentinelRef = useRef(null);
  const viewedRef = useRef(new Set());
  const highlightIdRef = useRef(highlightId);
  highlightIdRef.current = highlightId;

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const loadFeed = useCallback(
    async ({ reset = true, cursor = '' } = {}) => {
      if (reset) setLoading(true);
      else setLoadingMore(true);
      try {
        const res = await fetchMediaFeed({
          city: cityFilter,
          category: categoryFilter,
          cursor: reset ? '' : cursor,
          limit: 6,
        });
        let incoming = Array.isArray(res?.ads) ? res.ads : [];
        const currentHighlightId = highlightIdRef.current;

        // If deep-linked from Platform Dashboard (?ad=<id>), pin & highlight that exact post on top!
        if (reset && currentHighlightId) {
          const exists = incoming.find((a) => a.id === currentHighlightId);
          if (exists) {
            incoming = [exists, ...incoming.filter((a) => a.id !== currentHighlightId)];
          } else {
            const pinned = await fetchSingleAd(currentHighlightId).catch(() => null);
            if (pinned) incoming = [pinned, ...incoming];
          }
        }

        setFeedAds((prev) => {
          if (reset) return incoming;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...incoming.filter((p) => !seen.has(p.id))];
        });
        setNextCursor(res?.nextCursor || null);
        setHasMore(Boolean(res?.hasMore));
        setUsedFallback(Boolean(res?.usedCityFallback));
        if (Array.isArray(res?.availableCities) && res.availableCities.length > 0) {
          setAvailableCities(Array.from(new Set([userCity, ...res.availableCities, ...AD_QUICK_CITIES])));
        }
      } catch {
        if (reset) setFeedAds([]);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [cityFilter, categoryFilter, userCity]
  );

  useEffect(() => {
    if (activeTab === 'explore') loadFeed({ reset: true });
    if (activeTab === 'saved') {
      setLoading(true);
      fetchSavedAds().then(setSavedAds).catch(() => setSavedAds([])).finally(() => setLoading(false));
    }
    if (activeTab === 'my') {
      setLoading(true);
      fetchMyAds()
        .then((list) => {
          setMyAds(list);
          setPendingMyCount(list.filter((a) => a.status === 'PENDING_APPROVAL').length);
        })
        .catch(() => setMyAds([]))
        .finally(() => setLoading(false));
    }
  }, [activeTab, loadFeed]);

  // Smooth scroll to highlighted deep-link ad
  useEffect(() => {
    if (!highlightId || loading || activeTab !== 'explore') return;
    const t = setTimeout(() => {
      const el = document.getElementById(`ad-post-${highlightId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
    return () => clearTimeout(t);
  }, [highlightId, loading, activeTab, feedAds.length]);

  // Infinite scroll via IntersectionObserver (low load!)
  useEffect(() => {
    if (activeTab !== 'explore' || !hasMore || loadingMore || !sentinelRef.current) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && nextCursor) {
          loadFeed({ reset: false, cursor: nextCursor });
        }
      },
      { rootMargin: '280px' }
    );
    obs.observe(sentinelRef.current);
    return () => obs.disconnect();
  }, [activeTab, hasMore, loadingMore, nextCursor, loadFeed]);

  // Track single view per ad per session
  useEffect(() => {
    if (activeTab !== 'explore') return;
    feedAds.forEach((ad) => {
      if (!viewedRef.current.has(ad.id)) {
        viewedRef.current.add(ad.id);
        trackAdInteraction(ad.id, 'VIEW');
      }
    });
  }, [feedAds, activeTab]);

  const handleToggleSave = async (ad) => {
    try {
      const res = await toggleAdBookmark(ad.id);
      const saved = Boolean(res?.saved);
      setFeedAds((prev) =>
        prev.map((p) => (p.id === ad.id ? { ...p, isSaved: saved, savesCount: Math.max(0, (p.savesCount || 0) + (saved ? 1 : -1)) } : p))
      );
      if (activeTab === 'saved' && !saved) {
        setSavedAds((prev) => prev.filter((p) => p.id !== ad.id));
      }
      showToast(saved ? 'Saved! Available until ad expires.' : 'Removed from saved.');
    } catch (err) {
      showToast(err.message || 'Could not update bookmark.');
    }
  };

  const handleShare = (ad) => {
    const url = `${window.location.origin}/media?ad=${encodeURIComponent(ad.id)}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => showToast('Ad link copied!')).catch(() => {});
    } else {
      showToast('Share link ready');
    }
  };

  const listToRender = activeTab === 'saved' ? savedAds : feedAds;

  return (
    <div className="page-content">
      {toast && (
        <div className="tc">
          <div className="gl ts show" role="status">
            <span className="dt ok" />
            <span>{toast}</span>
          </div>
        </div>
      )}

      <div className="sc-media-shell">
        {/* Main Feed Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
          {/* Compact Top Header + Tabs */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: '22px',
              background: 'rgba(255, 255, 255, 0.85)',
              border: '1px solid rgba(255,255,255,0.95)',
              backdropFilter: 'blur(16px)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <div>
                <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0b1e4f', fontFamily: 'Outfit, sans-serif' }}>
                  {t('navExtra.media', 'ServeCircle Media')}
                </h1>
                <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  Local offers &amp; approved community ads
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm sc-media-header-post-btn"
                onClick={() => setShowApply(true)}
                style={{ borderRadius: '999px', whiteSpace: 'nowrap' }}
              >
                <HiOutlinePlus size={16} /> Post Ad
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
              {[
                { id: 'explore', label: 'Explore' },
                { id: 'saved', label: 'Saved' },
                { id: 'my', label: pendingMyCount > 0 ? `My Ads (${pendingMyCount})` : 'My Ads' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (highlightId && tab.id !== 'explore') {
                      searchParams.delete('ad');
                      setSearchParams(searchParams, { replace: true });
                    }
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '12px',
                    border: activeTab === tab.id ? '1.5px solid #1646d6' : '1px solid #e2e8f0',
                    background: activeTab === tab.id ? '#1646d6' : '#f8fafc',
                    color: activeTab === tab.id ? '#fff' : '#334155',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'explore' && (
              <div className="sc-media-filters">
                <select
                  className="filter-select"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  aria-label="Filter by city"
                >
                  <option value={userCity}>📍 {userCity}</option>
                  <option value="ALL">🌐 All Cities</option>
                  {availableCities
                    .filter((c) => c.toLowerCase() !== userCity.toLowerCase())
                    .map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                </select>
                <select
                  className="filter-select"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter by category"
                >
                  <option value="ALL">{t('managerExtra.allCategories', 'All Categories')}</option>
                  {AD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {usedFallback && activeTab === 'explore' && feedAds.length > 0 && (
            <div style={{ padding: '10px 14px', borderRadius: '14px', background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.78rem', color: '#92400e' }}>
              No local ads in <strong>{cityFilter}</strong> right now — showing active ads from all cities.
            </div>
          )}

          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }} aria-busy="true" aria-label="Loading media feed">
              {[0, 1].map((i) => (
                <div key={i} className="sc-media-card" style={{ gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div className="skeleton skeleton-dark" style={{ width: '40px', height: '40px', borderRadius: '50%' }} />
                    <div style={{ flex: 1, display: 'grid', gap: '6px' }}>
                      <div className="skeleton skeleton-dark" style={{ height: '14px', width: '42%' }} />
                      <div className="skeleton skeleton-dark" style={{ height: '11px', width: '28%' }} />
                    </div>
                  </div>
                  <div className="skeleton skeleton-dark" style={{ width: '100%', height: '240px', borderRadius: '16px' }} />
                  <div className="skeleton skeleton-dark" style={{ height: '16px', width: '68%' }} />
                  <div className="skeleton skeleton-dark" style={{ height: '12px', width: '90%' }} />
                </div>
              ))}
            </div>
          ) : activeTab === 'my' ? (
            myAds.length === 0 ? (
              <div className="sc-media-card" style={{ padding: '36px 20px', textAlign: 'center' }}>
                <HiOutlineSparkles size={32} color="#2563eb" style={{ margin: '0 auto 8px' }} />
                <strong style={{ color: '#0b1e4f' }}>You haven’t posted any ads yet</strong>
                <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '4px 0 14px' }}>
                  Promote your business or service to {userCity} customers for up to 30 days.
                </p>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowApply(true)}>
                  <HiOutlinePlus /> Create Your First Ad
                </button>
              </div>
            ) : (
              myAds.map((ad) => (
                <div key={ad.id} className="sc-media-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: '0.96rem', color: '#0b1e4f' }}>{ad.title}</strong>
                      <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                        {ad.adCode} · {ad.placement === 'PLATFORM_AND_MEDIA' ? 'Platform + Media' : 'Media Only'} · {ad.durationDays}d · ₹{ad.totalAmountInr}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: '999px',
                        background:
                          ad.status === 'APPROVED' ? '#dcfce7' : ad.status === 'REJECTED' ? '#fee2e2' : '#fef3c7',
                        color:
                          ad.status === 'APPROVED' ? '#166534' : ad.status === 'REJECTED' ? '#b91c1c' : '#92400e',
                      }}
                    >
                      {ad.status.replace('_', ' ')}
                    </span>
                  </div>
                  {ad.images?.[0] && (
                    <img
                      src={optimizeAdImageUrl(ad.images[0], 'feed')}
                      alt={ad.title}
                      loading="lazy"
                      decoding="async"
                      style={{ width: '100%', height: '170px', objectFit: 'cover', borderRadius: '12px' }}
                    />
                  )}
                  <div style={{ display: 'flex', gap: '14px', fontSize: '0.78rem', color: '#475569', flexWrap: 'wrap' }}>
                    <span>👁 {ad.viewsCount || 0} views</span>
                    <span>🖱 {ad.clicksCount || 0} clicks</span>
                    <span>🔖 {ad.savesCount || 0} saves</span>
                    {ad.expiresAt && <span>Ends: {new Date(ad.expiresAt).toLocaleDateString('en-IN')}</span>}
                  </div>
                  {ad.rejectionReason && (
                    <div style={{ fontSize: '0.78rem', color: '#b91c1c', background: '#fef2f2', padding: '8px 10px', borderRadius: '10px' }}>
                      Reason: {ad.rejectionReason}
                    </div>
                  )}
                </div>
              ))
            )
          ) : listToRender.length === 0 ? (
            <div className="sc-media-card" style={{ padding: '38px 20px', textAlign: 'center' }}>
              <HiOutlineSparkles size={32} color="#2563eb" style={{ margin: '0 auto 8px' }} />
              <strong style={{ color: '#0b1e4f' }}>
                {activeTab === 'saved' ? 'No active saved ads' : 'No live approved ads yet'}
              </strong>
              <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '4px 0 14px' }}>
                {activeTab === 'saved'
                  ? 'Saved posts automatically disappear once their duration expires.'
                  : pendingMyCount > 0
                  ? `You have ${pendingMyCount} submitted ad(s) waiting for Admin/Manager approval. Once approved, they appear here & on the Dashboard!`
                  : 'Be the first to feature your offer in Bhavnagar & across ServeCircle!'}
              </p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowApply(true)}>
                <HiOutlinePlus /> Post an Ad
              </button>
            </div>
          ) : (
            <>
              {listToRender.map((ad, idx) => (
                <AdPostCard
                  key={ad.id}
                  ad={ad}
                  eagerFirst={idx < 2}
                  isHighlighted={highlightId === ad.id}
                  onToggleSave={handleToggleSave}
                  onTrackClick={(id) => trackAdInteraction(id, 'CLICK')}
                  onShare={handleShare}
                />
              ))}
              {activeTab === 'explore' && hasMore && (
                <div ref={sentinelRef} style={{ textAlign: 'center', padding: '14px', fontSize: '0.8rem', color: '#64748b' }}>
                  {loadingMore ? 'Loading more ads...' : 'Scroll for more'}
                </div>
              )}
            </>
          )}
        </div>

        {/* Desktop Right Sticky Sidebar */}
        <aside className="sc-media-side sc-media-side-desktop-only">
          <div className="sc-media-card">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0b1e4f', fontFamily: 'Outfit, sans-serif' }}>
              Grow With ServeCircle Ads
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#475569', lineHeight: 1.5 }}>
              Showcase your business or service to verified local customers for up to <strong>30 days</strong>.
            </p>
            <div style={{ display: 'grid', gap: '6px', fontSize: '0.78rem', color: '#334155', background: '#f8fafc', padding: '10px 12px', borderRadius: '12px' }}>
              <div>• <strong>Media Only:</strong> ₹49/day (budget)</div>
              <div>• <strong>Platform + Media:</strong> ₹129/day (dashboard spotlight + feed)</div>
              <div>• <strong>Max 30 days</strong> · Up to 20% off</div>
              <div>• <strong>PRO &amp; ULTRA:</strong> Ad-free dashboard (Media feed only)</div>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => setShowApply(true)} style={{ width: '100%' }}>
              <HiOutlinePlus /> Apply for Advertisement
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Floating Post Ad Button */}
      <button type="button" className="sc-media-fab" onClick={() => setShowApply(true)}>
        <HiOutlinePlus size={18} /> Post Ad
      </button>

      <AdApplyModal
        isOpen={showApply}
        onClose={() => setShowApply(false)}
        onCreated={(createdAd) => {
          if (createdAd?.status === 'APPROVED') {
            showToast('Ad AI Auto-Approved & Live Now!');
            setActiveTab('feed');
            void loadFeed(true);
          } else if (createdAd?.status === 'REJECTED') {
            showToast(createdAd.rejectionReason || 'Ad declined by AI safety check.');
            setActiveTab('my');
          } else {
            showToast('Ad submitted! Queued for Admin review.');
            setActiveTab('my');
          }
          fetchMyAds().then(setMyAds).catch(() => {});
        }}
      />
    </div>
  );
}
