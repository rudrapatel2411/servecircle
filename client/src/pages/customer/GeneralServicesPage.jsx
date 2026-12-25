import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineWrench,
  HiOutlineMap,
  HiOutlineBuildingOffice2,
  HiOutlineSparkles,
  HiOutlineHeart,
  HiOutlineShieldCheck,
  HiOutlineUserGroup,
  HiOutlineArrowRight,
  HiOutlineClock,
  HiOutlineCheckBadge,
} from 'react-icons/hi2';
import {
  CardGrid,
  GlassCard,
  StatusPill,
} from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';
import { generalServicesData as categories } from '../../data/generalServicesData';

const GeneralServicesPage = () => {
  const { t } = useTranslation();
  return (
    <div className="page-content gs-page" style={{ minHeight: '92vh', maxWidth: '1240px', margin: '0 auto', width: '100%', padding: '8px 4px 32px' }}>
      {/* ===== CATEGORY GRID ===== */}
      <div style={{ marginBottom: '40px' }}>
        <div style={{ marginBottom: '24px' }}>
          <h2 style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: 0 }}>
            {t('categoriesPage.title', 'Browse Categories')}
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--ink2)', margin: '4px 0 0 0' }}>
            {t('categoriesPage.subtitle', 'Select a category to explore available services')}
          </p>
        </div>

        <CardGrid className="gs-categories-grid">
          {categories.map((cat) => (
            cat.comingSoon ? (
              <GlassCard
                key={cat.id}
                clickable={false}
                className="sc-service-card gs-category-card"
                style={{
                  opacity: 0.75,
                  padding: 0
                }}
              >
                <div className="sc-service-card-media">
                  <img src={cat.image} alt={cat.label} loading="eager" />
                  <div style={{ position: 'absolute', top: '8px', right: '8px' }}>
                    <span className="pl sl" style={{ background: 'rgba(255,255,255,0.92)', fontSize: '10.5px', padding: '3px 8px' }}>{t('categoriesPage.soon', 'Soon')}</span>
                  </div>
                </div>
                <div className="sc-service-card-body">
                  <div className="sc-min-w-0">
                    <h3 className="sc-service-card-title">{cat.label}</h3>
                    <p className="sc-service-card-desc sc-hide-phone-card-meta">{cat.description}</p>
                    <div className="sc-chip-scroll sc-hide-phone-card-meta" style={{ marginBottom: '10px' }}>
                      {cat.services.map((s, i) => (
                        <span key={i} className="pill s-slate" style={{ fontSize: '0.7rem', padding: '3px 8px' }}>{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="sc-service-card-footer">
                    <span style={{ fontSize: '0.76rem', color: 'var(--ink3)' }}>{t('categoriesPage.comingSoon', 'Coming soon')}</span>
                  </div>
                </div>
              </GlassCard>
            ) : (
              <Link
                key={cat.id}
                to={cat.path}
                className="glass is-clickable sc-service-card gs-category-card"
              >
                <div className="sc-service-card-media">
                  <img src={cat.image} alt={cat.label} loading="eager" />
                  <div style={{ position: 'absolute', top: '8px', right: '8px' }}>
                    <span className="pl ok" style={{ background: 'rgba(255,255,255,0.92)', fontSize: '10.5px', padding: '3px 9px', gap: '4px' }}>
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#2B8663' }} />
                      {t('categoriesPage.live', 'Live')}
                    </span>
                  </div>
                </div>
                <div className="sc-service-card-body">
                  <div className="sc-min-w-0">
                    <h3 className="sc-service-card-title">{cat.label}</h3>
                    <p className="sc-service-card-desc sc-hide-phone-card-meta">{cat.description}</p>
                    <div className="sc-chip-scroll sc-hide-phone-card-meta" style={{ marginBottom: '10px' }}>
                      {cat.services.map((s, i) => (
                        <span key={i} className="pill s-slate" style={{ fontSize: '0.7rem', padding: '3px 8px' }}>{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="sc-service-card-footer" style={{ justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.74rem', color: 'var(--ink3)', fontWeight: 600 }}>{cat.services.length} {t('categoriesPage.servicesCount', 'services')}</span>
                    <span style={{ color: 'var(--blue)', fontWeight: 700, fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      {t('categoriesPage.open', 'Open')} <HiOutlineArrowRight size={13} />
                    </span>
                  </div>
                </div>
              </Link>
            )
          ))}
        </CardGrid>
      </div>

      {/* ===== BOTTOM CTA ===== */}
      <GlassCard style={{
        padding: '28px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '20px',
        borderRadius: '26px'
      }}>
        <div style={{ maxWidth: '600px' }}>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: '0 0 4px 0' }}>
            Looking for a specific repair?
          </h3>
          <p style={{ fontSize: '0.84rem', color: 'var(--ink2)', margin: 0 }}>
            Search across all 110+ services by name or issue.
          </p>
        </div>
        <Link to="/customer/services" className="btn-primary" style={{ textDecoration: 'none', padding: '12px 26px', fontSize: '0.92rem' }}>
          {t('landing.viewAllServices', 'Search All Services')}
        </Link>
      </GlassCard>
    </div>
  );
};

export default GeneralServicesPage;
