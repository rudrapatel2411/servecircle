import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowRight,
  HiOutlineMagnifyingGlass,
  HiOutlineMicrophone,
  HiOutlineShieldCheck,
  HiOutlineUserGroup,
  HiOutlineVideoCamera,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { fetchCatalogServices } from '../../utils/bookingApi';
import {
  getLocalizedServiceName,
  searchServicesSmart,
} from '../../utils/serviceSearch';
import { getServiceImage } from '../../utils/serviceImages';
import { GlassCard, IconTile, SkeletonCardGrid, StatusPill } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

const CATEGORY_IMAGES = {
  'home-repairs': 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=360&q=75',
  'vehicle-services': 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?auto=format&fit=crop&w=360&q=75',
  cleaning: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=360&q=75',
  'home-it': 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=360&q=75',
  'care-family': 'https://images.unsplash.com/photo-1576765608535-5f04d1e3f289?auto=format&fit=crop&w=360&q=75',
  'utility-daily': 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=360&q=75',
  'learning-support': 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=360&q=75',
  'property-services': 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=360&q=75',
  'festive-seasonal': 'https://images.unsplash.com/photo-1513151233558-d860c5398176?auto=format&fit=crop&w=360&q=75',
  'furniture-decor': 'https://images.unsplash.com/photo-1538688525198-9b88f6f53126?auto=format&fit=crop&w=360&q=75',
  'garden-outdoor': 'https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?auto=format&fit=crop&w=360&q=75',
  relocation: 'https://images.unsplash.com/photo-1524413840807-0c3cb6fa808d?auto=format&fit=crop&w=360&q=75',
  'health-wellness': 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?auto=format&fit=crop&w=360&q=75',
  'kids-elderly': 'https://images.unsplash.com/photo-1516627145497-ae6968895b74?auto=format&fit=crop&w=360&q=75',
  'pet-services': 'https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&q=75',
  'food-kitchen': 'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=360&q=75',
  'travel-commute': 'https://images.unsplash.com/photo-1449965408869-eaa3f722e40d?auto=format&fit=crop&w=360&q=75',
  'society-management': 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=360&q=75',
};

const DEFAULT_SVC_IMAGE =
  'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=360&q=75';

const bundlesData = [
  {
    id: 'new-home-setup',
    title: 'New Home Setup Combo',
    description: 'Wi-Fi router setup, video doorbell install, and full home deep cleaning before move-in.',
    price: 3299,
    originalPrice: 3999,
    savings: '17% OFF',
    servicesList: ['Wi-Fi & Router Setup', 'Video Doorbell Installation', 'Full Home Deep Cleaning'],
    badge: 'Popular',
  },
  {
    id: 'monsoon-prep',
    title: 'Monsoon Home Protection Pack',
    description: 'Roof waterproofing, drain & pipe check, and AC service tune-up before heavy rain.',
    price: 2999,
    originalPrice: 3499,
    savings: '14% OFF',
    servicesList: ['Roof Waterproofing', 'Plumber & Leakage Repair', 'AC Repair & Service'],
    badge: 'Seasonal',
  },
  {
    id: 'senior-care-pack',
    title: 'Senior Citizen Care Combo',
    description: 'Weekly senior care attendant visits plus phone & computer help for elders.',
    price: 1199,
    originalPrice: 1398,
    savings: '₹199 Off',
    servicesList: ['Senior Citizen Care Attendant', 'Phone & Computer Help for Seniors'],
    badge: 'Care Pack',
  },
];

const SUGGESTION_CHIPS = [
  'AC not cooling',
  'Bathroom tap leaking',
  'Full home safai',
  'Fan or switch repair',
  'Salon at home',
  'Car wash',
  'Lock & key maker',
];

const BrowseServices = () => {
  const { t, i18n } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [catalogServices, setCatalogServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const recognitionRef = useRef(null);

  useEffect(() => {
    fetchCatalogServices()
      .then((list) => setCatalogServices(Array.isArray(list) ? list : []))
      .catch(() => setCatalogServices([]))
      .finally(() => setLoadingServices(false));
  }, []);

  const handleVoiceSearch = () => {
    if (isListening) {
      if (recognitionRef.current) recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert(
        t(
          'browseServices.voiceSearchUnsupported',
          'Voice search is not supported in this browser. Please try Google Chrome!'
        )
      );
      return;
    }

    const recognition = new SpeechRecognition();
    const currentLang = i18n.language;
    recognition.lang = currentLang === 'hi' ? 'hi-IN' : currentLang === 'gu' ? 'gu-IN' : 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onstart = () => setIsListening(true);
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setSearchQuery(transcript);
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const hasQuery = searchQuery.trim().length > 0;
  const matchedServices = useMemo(
    () => (hasQuery ? searchServicesSmart(catalogServices, searchQuery, t) : []),
    [catalogServices, searchQuery, hasQuery, t]
  );

  return (
    <div
      className="page-content"
      style={{
        minHeight: '92vh',
        maxWidth: '1240px',
        margin: '0 auto',
        width: '100%',
        padding: '8px 4px 32px',
      }}
    >
      {/* ===== NORMAL SMART SERVICE SEARCH BAR ===== */}
      <div style={{ position: 'relative', marginBottom: '26px' }}>
        <div
          className="sunken"
          style={{
            padding: '8px 16px',
            borderRadius: '999px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '1.2rem', color: 'var(--blue)', display: 'flex', alignItems: 'center' }}>
            <HiOutlineMagnifyingGlass />
          </span>
          <input
            type="text"
            placeholder={t(
              'browseServices.searchPlaceholder',
              'Search any service (e.g. AC repair, plumber, safai, pankha, locksmith)...'
            )}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              fontSize: '0.94rem',
              outline: 'none',
              color: 'var(--ink)',
              minWidth: 0,
            }}
          />
          {hasQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="glass-sm"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink2)',
                border: 'none',
                cursor: 'pointer',
              }}
              aria-label="Clear search"
            >
              <HiOutlineXMark size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={handleVoiceSearch}
            className="glass-sm"
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.1rem',
              color: isListening ? '#B64D47' : 'var(--blue)',
              flexShrink: 0,
            }}
            title={t('browseServices.speakToSearchTitle', 'Search by speaking')}
          >
            <HiOutlineMicrophone />
          </button>
        </div>

        {/* Popular Search Suggestions */}
        {isSearchFocused && !hasQuery && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 10px)',
              left: 0,
              right: 0,
              padding: '18px 20px',
              zIndex: 100,
              borderRadius: '20px',
              background: '#FFFFFF',
              border: '1px solid rgba(22, 70, 214, 0.14)',
              boxShadow: '0 18px 42px rgba(11, 30, 79, 0.15)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h4
                style={{
                  margin: 0,
                  fontSize: '0.94rem',
                  color: 'var(--ink)',
                  fontWeight: 700,
                  fontFamily: 'Outfit, sans-serif',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <IconTile icon={HiOutlineMagnifyingGlass} tone="info" style={{ width: '30px', height: '30px', fontSize: '15px' }} />
                Popular Searches
              </h4>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {SUGGESTION_CHIPS.map((text) => (
                <button
                  key={text}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchQuery(text);
                    setIsSearchFocused(false);
                  }}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '999px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: 'rgba(22, 70, 214, 0.06)',
                    border: '1px solid rgba(22, 70, 214, 0.14)',
                    color: 'var(--ink)',
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ===== LIVE SERVICE SEARCH RESULTS (SERVICES ONLY, NO CATEGORIES) ===== */}
      {hasQuery && (
        <div style={{ marginBottom: '32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '1.15rem', color: 'var(--ink)', fontWeight: 800, fontFamily: 'Outfit, sans-serif', margin: 0 }}>
              Matching Services ({matchedServices.length})
            </h3>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setSearchQuery('')}
            >
              Clear Search
            </button>
          </div>

          {loadingServices ? (
            <SkeletonCardGrid count={6} className="sc-cat-grid" />
          ) : matchedServices.length > 0 ? (
            <div className="sc-cat-grid">
              {matchedServices.slice(0, 24).map((svc) => {
                const catSlug = svc.category?.slug || 'home-repairs';
                const localizedName = getLocalizedServiceName(svc, t);
                const imgUrl = getServiceImage(svc, CATEGORY_IMAGES[catSlug] || DEFAULT_SVC_IMAGE);
                return (
                  <Link
                    key={svc.id || svc.slug}
                    to={`/customer/services/${catSlug}/${svc.slug}`}
                    className="express-card glass is-clickable"
                    style={{
                      textDecoration: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      borderRadius: '22px',
                      minWidth: 0,
                    }}
                  >
                    <div className="sc-cat-card-img">
                      <img
                        src={imgUrl}
                        alt={localizedName}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    </div>
                    <div
                      style={{
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        flex: 1,
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <h4
                        style={{
                          margin: 0,
                          fontSize: '0.94rem',
                          fontWeight: 700,
                          color: 'var(--ink)',
                          fontFamily: 'Outfit, sans-serif',
                          lineHeight: 1.25,
                        }}
                      >
                        {localizedName}
                      </h4>
                      <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--blue)' }}>
                        ₹{svc.basePrice}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <GlassCard style={{ padding: '20px' }}>
              <div style={{ fontWeight: 700, color: 'var(--ink)', marginBottom: '6px' }}>
                No exact match for &ldquo;{searchQuery}&rdquo;
              </div>
              <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--ink2)' }}>
                Try simple words like <strong>AC</strong>, <strong>Plumber</strong>, <strong>Electrician</strong>, <strong>Safai</strong>, <strong>Car Wash</strong>, or <strong>Locksmith</strong>.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {SUGGESTION_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setSearchQuery(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* ===== CUSTOM DIAGNOSTIC & SMART FEATURES ===== */}
      <div className="sc-smart-features-section" style={{ marginBottom: '36px' }}>
        <h3
          style={{
            fontSize: '1.2rem',
            color: 'var(--ink)',
            fontWeight: 700,
            fontFamily: 'Outfit, sans-serif',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {t('browseServices.smartFeatures', 'Custom Diagnostic & Smart Features')}
        </h3>
        <div
          className="sc-smart-features-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
            gap: '16px',
          }}
        >
          <Link
            to="/customer/my-home"
            className="glass is-clickable sc-smart-feature-card"
            style={{ padding: '20px', display: 'flex', gap: '14px', alignItems: 'flex-start', textDecoration: 'none', borderRadius: '24px' }}
          >
            <IconTile icon={HiOutlineShieldCheck} tone="teal" />
            <div>
              <h4 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: 0 }}>
                {t('customer.myHome', 'My HomeFixr Cockpit')}
              </h4>
              <p className="sc-smart-feature-desc" style={{ fontSize: '0.8rem', color: 'var(--ink2)', margin: '6px 0 0 0', lineHeight: 1.45 }}>
                {t('browseServices.myHomeDesc', 'Track your Home Health score, maintenance timelines, and register warranties.')}
              </p>
            </div>
          </Link>

          <Link
            to="/customer/video-consultation"
            className="glass is-clickable sc-smart-feature-card"
            style={{ padding: '20px', display: 'flex', gap: '14px', alignItems: 'flex-start', textDecoration: 'none', borderRadius: '24px' }}
          >
            <IconTile icon={HiOutlineVideoCamera} tone="violet" />
            <div>
              <h4 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: 0 }}>
                {t('customer.videoConsultation', 'Video Pre-Inspection')}
              </h4>
              <p className="sc-smart-feature-desc" style={{ fontSize: '0.8rem', color: 'var(--ink2)', margin: '6px 0 0 0', lineHeight: 1.45 }}>
                {t('browseServices.videoConsultationDesc', 'Book ₹149 virtual video calls with expert inspectors to pre-diagnose major work.')}
              </p>
            </div>
          </Link>

          <Link
            to="/customer/group-booking"
            className="glass is-clickable sc-smart-feature-card"
            style={{ padding: '20px', display: 'flex', gap: '14px', alignItems: 'flex-start', textDecoration: 'none', borderRadius: '24px' }}
          >
            <IconTile icon={HiOutlineUserGroup} tone="ok" />
            <div>
              <h4 style={{ fontSize: '0.98rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: 0 }}>
                {t('customer.groupBooking', 'Society Group Savings')}
              </h4>
              <p className="sc-smart-feature-desc" style={{ fontSize: '0.8rem', color: 'var(--ink2)', margin: '6px 0 0 0', lineHeight: 1.45 }}>
                {t('browseServices.groupBookingDesc', 'Coordinate with neighborhood societies to book together and save up to 20%.')}
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* ===== SUPER SAVER COMBO BUNDLES ===== */}
      <div style={{ marginBottom: '36px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ fontSize: '1.2rem', color: 'var(--ink)', fontWeight: 700, fontFamily: 'Outfit, sans-serif', margin: 0 }}>
            Super Saver Combo Bundles
          </h3>
          <span style={{ fontSize: '0.82rem', color: 'var(--blue)', fontWeight: 600 }}>Flat discounts applied</span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
            gap: '16px',
          }}
        >
          {bundlesData.map((b) => (
            <GlassCard
              key={b.id}
              clickable={true}
              style={{
                padding: '22px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderRadius: '24px',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <StatusPill status="in progress">{b.badge}</StatusPill>
                  <StatusPill status="completed">{b.savings}</StatusPill>
                </div>
                <h4 style={{ fontSize: '1.08rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: '4px 0' }}>
                  {b.title}
                </h4>
                <p style={{ fontSize: '0.83rem', color: 'var(--ink2)', margin: '6px 0 0 0', lineHeight: 1.45 }}>
                  {b.description}
                </p>

                <div style={{ marginTop: '14px', borderTop: '1px solid rgba(22, 70, 214, 0.08)', paddingTop: '12px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink3)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Combo Includes:
                  </span>
                  <ul style={{ listStyle: 'none', margin: '8px 0 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {b.servicesList.map((s, i) => (
                      <li key={i} style={{ fontSize: '0.82rem', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: 'var(--blue)' }}>•</span> {s}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '18px', borderTop: '1px solid rgba(22, 70, 214, 0.08)', paddingTop: '14px' }}>
                <div>
                  <span style={{ fontSize: '0.8rem', textDecoration: 'line-through', color: 'var(--ink3)' }}>₹{b.originalPrice}</span>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif' }}>₹{b.price}</div>
                </div>
                <Link
                  to={`/customer/book?service=${encodeURIComponent(b.title)}&category=home-repairs&price=${b.price}`}
                  className="btn-primary"
                  style={{ textDecoration: 'none', padding: '10px 20px', fontSize: '0.86rem' }}
                >
                  Book Combo Bundle
                </Link>
              </div>
            </GlassCard>
          ))}
        </div>
      </div>
    </div>
  );
};

export default BrowseServices;
