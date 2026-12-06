import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowRight,
  HiOutlineCalendarDays,
  HiOutlineClipboardDocumentCheck,
  HiOutlineHome,
  HiOutlineSparkles,
  HiOutlineSquares2X2,
  HiOutlineWallet,
  HiOutlineWrench,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { getSession } from '../../utils/authSession';
import {
  fetchCatalogServices,
  fetchCustomerBookings,
  fetchMySubscription,
} from '../../utils/bookingApi';
import { getLocalizedServiceName } from '../../utils/serviceSearch';
import { getServiceImage } from '../../utils/serviceImages';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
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

const DEFAULT_CAT_IMAGE =
  'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=360&q=75';
const CATEGORIES_PER_PAGE = 12;

const CustomerDashboard = () => {
  const { t } = useTranslation();
  const [realBookings, setRealBookings] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [catalogServices, setCatalogServices] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [selectedCategorySlug, setSelectedCategorySlug] = useState(null);
  const [catPage, setCatPage] = useState(1);
  const servicesDrawerRef = useRef(null);

  const loadDashboardData = () => {
    fetchCustomerBookings().then(setRealBookings).catch(() => {});
    fetchMySubscription().then((d) => setActivePlan(d.activePlan || null)).catch(() => {});
  };

  useEffect(() => {
    loadDashboardData();
    fetchCatalogServices()
      .then((list) => setCatalogServices(Array.isArray(list) ? list : []))
      .catch(() => setCatalogServices([]))
      .finally(() => setLoadingCatalog(false));

    const unsub = subscribeRealtimeEvent('booking:status_updated', loadDashboardData);
    return () => unsub();
  }, []);

  const getGreeting = () => {
    const hr = new Date().getHours();
    if (hr < 12) return t('common.goodMorning', 'Good Morning');
    if (hr < 17) return t('common.goodAfternoon', 'Good Afternoon');
    return t('common.goodEvening', 'Good Evening');
  };

  const activeStatuses = [
    'SEARCHING',
    'PENDING_WORKER_ACCEPTANCE',
    'AWAITING_PAYMENT',
    'CONFIRMED',
    'ASSIGNED',
    'ACCEPTED',
    'EN_ROUTE',
    'ARRIVED',
    'OTP_VERIFIED',
    'IN_PROGRESS',
  ];
  const activeBookings = realBookings.filter((b) => activeStatuses.includes(b.status));
  const completedCount = realBookings.filter((b) => ['COMPLETED', 'CLOSED'].includes(b.status)).length;

  const stats = [
    {
      iconComponent: HiOutlineCalendarDays,
      value: String(activeBookings.length),
      label: 'Active',
      tone: 'teal',
    },
    {
      iconComponent: HiOutlineClipboardDocumentCheck,
      value: String(completedCount),
      label: 'Completed',
      tone: 'ok',
    },
    {
      iconComponent: HiOutlineWallet,
      value: activePlan ? activePlan.name : 'Free',
      label: 'Plan',
      tone: 'info',
    },
  ];

  // Group live catalog services into clean categories
  const categories = useMemo(() => {
    const map = new Map();
    for (const svc of catalogServices) {
      const cat = svc.category;
      if (!cat?.slug) continue;
      if (!map.has(cat.slug)) {
        map.set(cat.slug, {
          slug: cat.slug,
          name: cat.name,
          sortOrder: cat.sortOrder ?? 99,
          img: CATEGORY_IMAGES[cat.slug] || DEFAULT_CAT_IMAGE,
          services: [],
          minPrice: svc.basePrice ?? 299,
        });
      }
      const entry = map.get(cat.slug);
      entry.services.push(svc);
      if (typeof svc.basePrice === 'number' && svc.basePrice < entry.minPrice) {
        entry.minPrice = svc.basePrice;
      }
    }
    return Array.from(map.values()).sort((a, b) => a.sortOrder - b.sortOrder);
  }, [catalogServices]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === selectedCategorySlug) || null,
    [categories, selectedCategorySlug]
  );

  const totalCatPages = Math.max(1, Math.ceil(categories.length / CATEGORIES_PER_PAGE));
  const safeCatPage = Math.min(catPage, totalCatPages);
  const pagedCategories = useMemo(() => {
    const start = (safeCatPage - 1) * CATEGORIES_PER_PAGE;
    return categories.slice(start, start + CATEGORIES_PER_PAGE);
  }, [categories, safeCatPage]);

  const handleSelectCategory = (slug) => {
    setSelectedCategorySlug((prev) => {
      const next = prev === slug ? null : slug;
      if (next) {
        requestAnimationFrame(() => {
          servicesDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return next;
    });
  };

  const session = getSession();
  const userName = session?.user?.name || 'Customer';

  return (
    <div
      className="page-content customer-dashboard-page"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1240px',
        margin: '0 auto',
        width: '100%',
        padding: '4px 4px 28px',
      }}
    >
      {/* Compact Welcome Header */}
      <div
        className="dash-welcome-header"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <h1
          className="page-title"
          style={{
            fontSize: '1.35rem',
            fontWeight: 800,
            color: 'var(--ink)',
            margin: 0,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontFamily: 'Outfit, sans-serif',
          }}
        >
          {getGreeting()}, {userName}!
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '28px',
              height: '28px',
              borderRadius: '9px',
              background: 'rgba(22, 70, 214, 0.08)',
              color: 'var(--blue)',
            }}
          >
            <HiOutlineSparkles style={{ width: '16px', height: '16px' }} />
          </span>
        </h1>

        <Link
          to="/customer/my-home"
          className="btn btn-outline btn-sm"
          style={{
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.78rem',
            padding: '6px 12px',
          }}
        >
          <HiOutlineHome size={14} /> My Home Vault
        </Link>
      </div>

      {/* Side-by-Side Row: Service Overview + Upcoming Bookings */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))',
          gap: '14px',
          alignItems: 'stretch',
        }}
      >
        {/* Left: Here's what's happening with your services */}
        <GlassCard
          className="sc-smooth-zoom"
          style={{
            padding: '18px 20px',
            borderRadius: '24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '14px',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <h3
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  fontSize: '0.98rem',
                  fontWeight: 800,
                  color: 'var(--ink)',
                  margin: 0,
                }}
              >
                Service Overview
              </h3>
              <p style={{ fontSize: '0.78rem', color: 'var(--ink2)', margin: '2px 0 0 0' }}>
                Here&apos;s what&apos;s happening with your services.
              </p>
            </div>
            <Link
              to="/customer/wallet"
              style={{
                fontSize: '0.76rem',
                fontWeight: 700,
                color: 'var(--blue)',
                textDecoration: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              Wallet &amp; Points →
            </Link>
          </div>

          <div className="sc-overview-mini-stats">
            {stats.map((stat, i) => (
              <div
                key={i}
                className="sc-smooth-zoom"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '11px 12px',
                  borderRadius: '16px',
                  background: 'rgba(255, 255, 255, 0.78)',
                  border: '1px solid rgba(255, 255, 255, 0.95)',
                  boxShadow: '0 4px 12px -4px rgba(15, 23, 42, 0.05)',
                  minWidth: 0,
                }}
              >
                <IconTile
                  icon={stat.iconComponent}
                  tone={stat.tone}
                  style={{ width: '32px', height: '32px', fontSize: '15px', borderRadius: '10px', flexShrink: 0 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '1.05rem',
                      fontWeight: 800,
                      color: 'var(--ink)',
                      lineHeight: 1.1,
                      fontFamily: 'Outfit, sans-serif',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {stat.value}
                  </div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--ink2)', marginTop: '2px' }}>
                    {stat.label}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Right: Upcoming Bookings */}
        <GlassCard
          className="sc-smooth-zoom"
          style={{
            padding: '18px 20px',
            borderRadius: '24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '12px',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <h3
              style={{
                fontFamily: 'Outfit, sans-serif',
                fontSize: '0.98rem',
                fontWeight: 800,
                color: 'var(--ink)',
                margin: 0,
              }}
            >
              Upcoming Bookings
            </h3>
            <Link
              to="/customer/bookings"
              style={{
                color: 'var(--blue)',
                fontSize: '0.78rem',
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                whiteSpace: 'nowrap',
              }}
            >
              View All <HiOutlineArrowRight size={13} />
            </Link>
          </div>

          {activeBookings.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {activeBookings.slice(0, 2).map((b) => (
                <div
                  key={b.id}
                  className="sc-smooth-zoom"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '16px',
                    background: 'rgba(255, 255, 255, 0.78)',
                    border: '1px solid rgba(255, 255, 255, 0.95)',
                    boxShadow: '0 4px 12px -4px rgba(15, 23, 42, 0.05)',
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                    <IconTile
                      icon={HiOutlineWrench}
                      tone="info"
                      style={{ width: '32px', height: '32px', fontSize: '15px', borderRadius: '10px', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '0.86rem',
                          color: 'var(--ink)',
                          fontWeight: 700,
                          fontFamily: 'Outfit, sans-serif',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {b.service?.name || 'Service'} ({b.bookingMode})
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--ink2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {b.bookingCode} · {b.assignedWorker?.user?.fullName || 'Matching Nearby Pro'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <StatusPill status="confirmed" style={{ fontSize: '0.68rem', padding: '2px 8px' }}>
                      {b.status}
                    </StatusPill>
                    <Link
                      to={`/customer/live-tracking/${b.id}`}
                      title="Open Live Tracking"
                      className="glass-sm"
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textDecoration: 'none',
                      }}
                    >
                      <HiOutlineArrowRight size={13} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              className="sc-smooth-zoom"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 14px',
                borderRadius: '16px',
                background: 'rgba(255, 255, 255, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.95)',
                boxShadow: '0 4px 12px -4px rgba(15, 23, 42, 0.05)',
              }}
            >
              <IconTile
                icon={HiOutlineCalendarDays}
                tone="info"
                style={{ width: '34px', height: '34px', fontSize: '16px', flexShrink: 0 }}
              />
              <div style={{ fontSize: '0.8rem', color: 'var(--ink2)' }}>
                <strong style={{ color: 'var(--ink)', display: 'block', fontSize: '0.84rem' }}>
                  No upcoming bookings
                </strong>
                Pick any category below to book a verified specialist.
              </div>
            </div>
          )}
        </GlassCard>
      </div>

      {/* Selected Category Services Panel (appears cleanly when a category card is clicked) */}
      {selectedCategory && (
        <div ref={servicesDrawerRef}>
          <GlassCard
            style={{
              padding: '16px 18px',
              border: '1.5px solid rgba(22, 70, 214, 0.25)',
              background: 'rgba(255, 255, 255, 0.92)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                marginBottom: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '1.05rem',
                    fontWeight: 800,
                    color: 'var(--ink)',
                    fontFamily: 'Outfit, sans-serif',
                  }}
                >
                  {selectedCategory.name} ({selectedCategory.services.length} Services)
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--ink2)' }}>
                  Select any service below to view details and book.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedCategorySlug(null)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', fontSize: '0.76rem' }}
              >
                <HiOutlineXMark size={15} /> Close
              </button>
            </div>

            <div className="sc-cat-grid">
              {selectedCategory.services.map((svc) => {
                const svcName = getLocalizedServiceName(svc, t);
                const svcImg = getServiceImage(svc, selectedCategory.img);
                return (
                  <Link
                    key={svc.id}
                    to={`/customer/services/${selectedCategory.slug}/${svc.slug}`}
                    className="express-card glass is-clickable"
                    style={{
                      textDecoration: 'none',
                      borderRadius: '18px',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      minWidth: 0,
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                    }}
                  >
                    <div className="sc-cat-card-img">
                      <img
                        src={svcImg}
                        alt={svcName}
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
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: '0.9rem',
                          color: 'var(--ink)',
                          fontFamily: 'Outfit, sans-serif',
                          lineHeight: 1.25,
                        }}
                      >
                        {svcName}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.84rem', color: 'var(--blue)', fontWeight: 800 }}>
                          ₹{svc.basePrice}
                        </span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink2)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          Book <HiOutlineArrowRight size={12} />
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </GlassCard>
        </div>
      )}

      {/* Service Categories Grid (Express Booking Card Size) */}
      <div className="dash-section" style={{ margin: 0 }}>
        <div
          className="dash-section-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div>
            <h3
              className="dash-section-title"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontFamily: 'Outfit, sans-serif',
                fontSize: '1.08rem',
                fontWeight: 800,
                color: 'var(--ink)',
                margin: 0,
              }}
            >
              <HiOutlineSquares2X2 style={{ color: 'var(--blue)' }} /> Service Categories
            </h3>
            <p style={{ margin: '2px 0 0 0', color: 'var(--ink2)', fontSize: '0.8rem' }}>
              Click any category to explore its services.
            </p>
          </div>
          <Link
            to="/customer/services"
            style={{
              color: 'var(--blue)',
              fontSize: '0.78rem',
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            All Services <HiOutlineArrowRight size={13} />
          </Link>
        </div>

        {loadingCatalog ? (
          <SkeletonCardGrid count={6} className="sc-cat-grid" />
        ) : (
          <>
            <div className="sc-cat-grid">
              {pagedCategories.map((cat) => {
                const isSelected = selectedCategorySlug === cat.slug;
                return (
                  <button
                    type="button"
                    key={cat.slug}
                    onClick={() => handleSelectCategory(cat.slug)}
                    className="express-card glass is-clickable"
                    style={{
                      textAlign: 'left',
                      padding: 0,
                      border: isSelected ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden',
                      borderRadius: '22px',
                      cursor: 'pointer',
                      minWidth: 0,
                      background: isSelected ? 'rgba(239, 246, 255, 0.92)' : undefined,
                    }}
                  >
                    <div className="sc-cat-card-img">
                      <img
                        src={cat.img}
                        alt={cat.name}
                        loading="eager"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    </div>
                    <div
                      style={{
                        padding: '14px 16px',
                        display: 'flex',
                        flexDirection: 'column',
                        flex: 1,
                        justifyContent: 'space-between',
                        width: '100%',
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '8px',
                          minWidth: 0,
                        }}
                      >
                        <h4
                          style={{
                            fontFamily: 'Outfit, sans-serif',
                            color: 'var(--ink)',
                            fontSize: '0.96rem',
                            fontWeight: 700,
                            margin: 0,
                            lineHeight: 1.25,
                            minWidth: 0,
                          }}
                        >
                          {cat.name}
                        </h4>
                        <span
                          className="pill s-teal"
                          style={{
                            fontSize: '0.66rem',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            padding: '2px 8px',
                          }}
                        >
                          {cat.services.length} Services
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: '12px',
                          gap: '6px',
                        }}
                      >
                        <span style={{ color: 'var(--ink2)', fontSize: '0.78rem' }}>
                          From <strong style={{ color: 'var(--blue)', fontSize: '0.98rem', fontWeight: 800 }}>₹{cat.minPrice}</strong>
                        </span>
                        <span
                          className="glass-sm"
                          style={{
                            width: '30px',
                            height: '30px',
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            color: isSelected ? 'var(--blue)' : 'var(--ink)',
                          }}
                        >
                          <HiOutlineArrowRight size={14} />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {totalCatPages > 1 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  marginTop: '16px',
                }}
              >
                <span style={{ fontSize: '0.8rem', color: 'var(--ink2)', fontWeight: 600 }}>
                  Showing {(safeCatPage - 1) * CATEGORIES_PER_PAGE + 1}–
                  {Math.min(safeCatPage * CATEGORIES_PER_PAGE, categories.length)} of {categories.length} categories
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={safeCatPage <= 1}
                    onClick={() => setCatPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </button>
                  {Array.from({ length: totalCatPages }, (_, idx) => idx + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      className={`btn btn-sm ${pageNum === safeCatPage ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setCatPage(pageNum)}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={safeCatPage >= totalCatPages}
                    onClick={() => setCatPage((p) => Math.min(totalCatPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default CustomerDashboard;
