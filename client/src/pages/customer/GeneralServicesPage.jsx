import { useState } from 'react';
import { Link } from 'react-router-dom';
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
  return (
    <div className="page-content gs-page" style={{ minHeight: '92vh', maxWidth: '1240px', margin: '0 auto', width: '100%', padding: '8px 4px 32px' }}>
      {/* ===== CATEGORY GRID ===== */}
      <div style={{ marginBottom: '40px' }}>
        <div style={{ marginBottom: '24px' }}>
          <h2 style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: 0 }}>
            Browse Categories
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--ink2)', margin: '4px 0 0 0' }}>
            Select a category to explore available services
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
                  <img src={cat.image} alt={cat.label} loading="lazy" />
                  <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                    <StatusPill status="pending">Coming Soon</StatusPill>
                  </div>
                </div>
                <div className="sc-service-card-body">
                  <div className="sc-min-w-0">
                    <h3 className="sc-service-card-title">{cat.label}</h3>
                    <p className="sc-service-card-desc">{cat.description}</p>
                    <div className="sc-chip-scroll" style={{ marginBottom: '10px' }}>
                      {cat.services.map((s, i) => (
                        <span key={i} className="pill s-slate" style={{ fontSize: '0.7rem', padding: '3px 8px' }}>{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="sc-service-card-footer">
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink3)' }}>Stay tuned</span>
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
                  <img src={cat.image} alt={cat.label} loading="lazy" />
                  <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                    <StatusPill status="confirmed">Live</StatusPill>
                  </div>
                </div>
                <div className="sc-service-card-body">
                  <div className="sc-min-w-0">
                    <h3 className="sc-service-card-title">{cat.label}</h3>
                    <p className="sc-service-card-desc">{cat.description}</p>
                    <div className="sc-chip-scroll" style={{ marginBottom: '10px' }}>
                      {cat.services.map((s, i) => (
                        <span key={i} className="pill s-slate" style={{ fontSize: '0.7rem', padding: '3px 8px' }}>{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="sc-service-card-footer">
                    <span style={{ color: 'var(--blue)', fontWeight: 700, fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      Explore <HiOutlineArrowRight size={14} />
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
          <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--ink)', fontFamily: 'Outfit, sans-serif', margin: '0 0 6px 0' }}>
            Can't find what you need?
          </h3>
          <p style={{ fontSize: '0.88rem', color: 'var(--ink2)', margin: 0 }}>
            Search across all categories or describe your repair need in plain English, Hindi, or Gujarati.
          </p>
        </div>
        <Link to="/customer/services" className="btn-primary" style={{ textDecoration: 'none', padding: '12px 26px', fontSize: '0.92rem' }}>
          Search All Services
        </Link>
      </GlassCard>
    </div>
  );
};

export default GeneralServicesPage;
