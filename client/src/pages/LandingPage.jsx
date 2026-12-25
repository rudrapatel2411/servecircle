import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineArrowRight,
  HiOutlineHome,
  HiOutlineShieldCheck,
  HiOutlineBuildingOffice2,
  HiOutlineWrench,
  HiOutlineTruck,
  HiOutlineSparkles,
  HiOutlineHeart,
  HiOutlineCube,
} from 'react-icons/hi2';
import ServeCircleLogo, { ServeCircleMark } from '../components/ServeCircleLogo';
import './LandingPage.css';

const NODES = {
  homes: {
    title: 'Homes & Families',
    role: 'Explore 110+ verified home & lifestyle services with clear upfront pricing.',
    path: '/customer/services',
    cta: 'Explore Services',
  },
  workers: {
    title: 'Verified Workers',
    role: 'Dedicated partner console for service specialists across 19 categories.',
    path: '/worker',
    cta: 'Partner Portal',
  },
  societies: {
    title: 'Gated Societies',
    role: 'Centralized facility and maintenance portal for residential societies.',
    path: '/b2b',
    cta: 'Society Portal',
  },
};

const HUBS = [
  { label: 'Home Repairs', sub: 'From ₹199', icon: <HiOutlineWrench />, path: '/customer/general-services/repair-services' },
  { label: 'Travel & Cab', sub: 'Airport & School', icon: <HiOutlineTruck />, path: '/customer/travel-commute' },
  { label: 'Food & Chef', sub: 'Party & Tiffin', icon: <HiOutlineSparkles />, path: '/customer/food-kitchen' },
  { label: 'Pet Care', sub: 'Spa & Home Vet', icon: <HiOutlineHeart />, path: '/customer/pet-services' },
  { label: 'Packers & Movers', sub: 'Safe Transit', icon: <HiOutlineCube />, path: '/customer/relocation' },
  { label: 'Society Ops', sub: 'RWA & AMC', icon: <HiOutlineBuildingOffice2 />, path: '/b2b' },
];

const LandingPage = () => {
  const { t } = useTranslation();
  const [activeNode, setActiveNode] = useState('homes');
  const current = NODES[activeNode];

  const localizedNodes = {
    homes: {
      title: t('landing.p1Title', NODES.homes.title),
      role: t('landing.homesRole', NODES.homes.role),
      path: NODES.homes.path,
      cta: t('landing.homesCta', NODES.homes.cta),
    },
    workers: {
      title: t('landing.p2Title', NODES.workers.title),
      role: t('landing.workersRole', NODES.workers.role),
      path: NODES.workers.path,
      cta: t('landing.workersCta', NODES.workers.cta),
    },
    societies: {
      title: t('landing.p3Title', NODES.societies.title),
      role: t('landing.societiesRole', NODES.societies.role),
      path: NODES.societies.path,
      cta: t('landing.societiesCta', NODES.societies.cta),
    },
  };
  const currentDisplay = localizedNodes[activeNode] || current;

  const localizedHubs = [
    { label: t('categories.homeRepairs', 'Home Repairs'), sub: '₹199+', icon: HUBS[0].icon, path: HUBS[0].path },
    { label: t('categories.travelCommute', 'Travel & Commute'), sub: '24/7', icon: HUBS[1].icon, path: HUBS[1].path },
    { label: t('categories.foodKitchen', 'Food & Kitchen'), sub: t('categoriesPage.live', 'Live'), icon: HUBS[2].icon, path: HUBS[2].path },
    { label: t('categories.petServices', 'Pet Services'), sub: t('categoriesPage.live', 'Live'), icon: HUBS[3].icon, path: HUBS[3].path },
    { label: t('categories.relocation', 'Packers & Movers'), sub: t('categoriesPage.live', 'Live'), icon: HUBS[4].icon, path: HUBS[4].path },
    { label: t('categories.societyManagement', 'Society Management'), sub: 'AMC', icon: HUBS[5].icon, path: HUBS[5].path },
  ];

  return (
    <div className="lp-root">
      {/* ===== CLEAN EDITORIAL HERO ===== */}
      <section className="lp-hero">
        <div className="lp-container lp-hero-grid">
          <div className="lp-hero-copy">
            <span className="lp-kicker">{t('landing.kicker', 'ServeCircle Ecosystem')}</span>
            <h1 className="lp-h1">
              {t('landing.h1', 'One circle connecting homes, workers & societies.')}
            </h1>
            <p className="lp-lead">
              {t('landing.lead', 'Book verified doorstep services with upfront pricing, give local pros fair instant payouts, and keep gated communities secure.')}
            </p>
            <div className="lp-actions">
              <Link to="/customer/services" className="lp-btn-primary pb">
                {t('landing.exploreServices', 'Explore Services')} <HiOutlineArrowRight />
              </Link>
              <Link to="/worker" className="lp-btn-ghost sb gl sm">
                {t('landing.joinPartner', 'Join as a Partner')}
              </Link>
            </div>
          </div>

          {/* Light Visual Relationship Graphic */}
          <div className="lp-diagram-wrap">
            <div className="lp-diagram-card">
              <svg className="lp-flow-svg" viewBox="0 0 420 300" fill="none" aria-hidden="true">
                {/* Connection paths from center SC hub (210, 128) to 3 nodes */}
                <path
                  d="M210 128 C145 128, 105 90, 82 58"
                  className={`lp-flow-path ${activeNode === 'homes' ? 'is-active' : ''}`}
                />
                <path
                  d="M210 128 C275 128, 315 90, 338 58"
                  className={`lp-flow-path ${activeNode === 'workers' ? 'is-active' : ''}`}
                />
                <path
                  d="M210 128 L210 228"
                  className={`lp-flow-path ${activeNode === 'societies' ? 'is-active' : ''}`}
                />
                {/* Subtle outer ring connecting all 3 */}
                <circle
                  cx="210"
                  cy="132"
                  r="116"
                  stroke="rgba(22, 70, 214, 0.1)"
                  strokeWidth="1.5"
                  strokeDasharray="6 6"
                />
              </svg>

              {/* Top-Left Node: Homes */}
              <button
                type="button"
                className={`lp-node lp-node-homes ${activeNode === 'homes' ? 'is-active' : ''}`}
                onClick={() => setActiveNode('homes')}
                onMouseEnter={() => setActiveNode('homes')}
              >
                <span className="lp-node-ico ico-blue"><HiOutlineHome /></span>
                <span className="lp-node-text">
                  <strong>{t('landing.homes', 'Homes')}</strong>
                  <small>{t('landing.homesSub', '110+ Services')}</small>
                </span>
              </button>

              {/* Top-Right Node: Workers */}
              <button
                type="button"
                className={`lp-node lp-node-workers ${activeNode === 'workers' ? 'is-active' : ''}`}
                onClick={() => setActiveNode('workers')}
                onMouseEnter={() => setActiveNode('workers')}
              >
                <span className="lp-node-ico ico-green"><HiOutlineShieldCheck /></span>
                <span className="lp-node-text">
                  <strong>{t('landing.workers', 'Workers')}</strong>
                  <small>{t('landing.workersSub', 'Pro Portal')}</small>
                </span>
              </button>

              {/* Center Hub: SC */}
              <div className="lp-center-sc" title="ServeCircle Platform">
                <ServeCircleMark size={48} />
              </div>

              {/* Bottom Node: Societies */}
              <button
                type="button"
                className={`lp-node lp-node-societies ${activeNode === 'societies' ? 'is-active' : ''}`}
                onClick={() => setActiveNode('societies')}
                onMouseEnter={() => setActiveNode('societies')}
              >
                <span className="lp-node-ico ico-amber"><HiOutlineBuildingOffice2 /></span>
                <span className="lp-node-text">
                  <strong>{t('landing.societies', 'Societies')}</strong>
                  <small>{t('landing.societiesSub', 'Facility & AMC')}</small>
                </span>
              </button>

              {/* Active Relationship Caption */}
              <div className="lp-diagram-caption">
                <div>
                  <strong>{currentDisplay.title}</strong>
                  <p>{currentDisplay.role}</p>
                </div>
                <Link to={currentDisplay.path} className="lp-caption-link">
                  {currentDisplay.cta} <HiOutlineArrowRight />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== PLATFORM PILLARS ===== */}
      <section className="lp-section">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2>{t('landing.pillarsTitle', 'One platform, built for everyone')}</h2>
            <p>{t('landing.pillarsSub', 'Dedicated interfaces for homes, service professionals, and residential societies.')}</p>
          </div>
          <div className="lp-flow-strip">
            <div className="lp-flow-step">
              <span className="lp-step-num">01</span>
              <h3>{t('landing.p1Title', 'Homes & Families')}</h3>
              <p>{t('landing.p1Desc', 'Browse 110+ everyday home, repair, and lifestyle services with transparent pricing.')}</p>
            </div>
            <div className="lp-flow-arrow" aria-hidden="true"><HiOutlineArrowRight /></div>
            <div className="lp-flow-step">
              <span className="lp-step-num">02</span>
              <h3>{t('landing.p2Title', 'Service Professionals')}</h3>
              <p>{t('landing.p2Desc', 'Dedicated partner portal across 19 specialized service categories.')}</p>
            </div>
            <div className="lp-flow-arrow" aria-hidden="true"><HiOutlineArrowRight /></div>
            <div className="lp-flow-step">
              <span className="lp-step-num">03</span>
              <h3>{t('landing.p3Title', 'Residential Societies')}</h3>
              <p>{t('landing.p3Desc', 'Unified society management, contracts, locations, and billing portal.')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== CORE SERVICE HUBS ===== */}
      <section className="lp-section" id="services">
        <div className="lp-container">
          <div className="lp-section-head lp-head-row">
            <div>
              <h2>{t('landing.hubsTitle', 'Popular service hubs')}</h2>
              <p>{t('landing.hubsSub', '110+ services across 19 everyday categories.')}</p>
            </div>
            <Link to="/customer/services" className="lp-text-link">
              {t('landing.viewAllServices', 'View all services')} <HiOutlineArrowRight />
            </Link>
          </div>
          <div className="lp-hubs-grid">
            {localizedHubs.map((hub) => (
              <Link key={hub.path + hub.label} to={hub.path} className="lp-hub-tile">
                <span className="lp-hub-ico">{hub.icon}</span>
                <div>
                  <strong>{hub.label}</strong>
                  <span>{hub.sub}</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ===== LIGHT MINIMAL FOOTER ===== */}
      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <ServeCircleLogo size={32} showText={true} light={false} />
          <div className="lp-footer-links">
            <Link to="/customer/services">{t('nav.services', 'Services')}</Link>
            <Link to="/worker">{t('landing.forWorkers', 'For Workers')}</Link>
            <Link to="/b2b">{t('landing.forSocieties', 'For Societies')}</Link>
            <Link to="/about">{t('nav.about', 'About')}</Link>
            <Link to="/customer/trust-safety">{t('navExtra.trustSafety', 'Trust & Safety')}</Link>
          </div>
          <span className="lp-footer-copy">© 2026 ServeCircle</span>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
