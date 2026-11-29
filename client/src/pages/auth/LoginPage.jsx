import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  HiOutlineArrowRight,
  HiOutlineUser,
  HiOutlineBriefcase,
  HiOutlineShieldCheck,
  HiOutlineBuildingOffice2,
  HiOutlineEnvelope,
  HiOutlineLockClosed,
  HiOutlineEye,
  HiOutlineEyeSlash,
} from 'react-icons/hi2';
import { useTranslation } from 'react-i18next';
import { requestAuth, roleHome, saveSession } from '../../utils/authSession.js';
import { setWorkerSession } from '../worker/workerApi.js';
import LanguageToggle from '../../components/LanguageToggle';
import './AuthPages.css';

const ROLE_CARDS = {
  customer: {
    title: 'Customer Portal',
    desc: 'Browse 110+ home & lifestyle services across 19 categories.',
    points: [
      'Explore all services with transparent pricing',
      'Track bookings and verified professionals',
      'Access your customer dashboard',
    ],
    demoEmail: 'customer@servecircle.in',
    demoPass: 'Customer@123',
  },
  worker: {
    title: 'Worker Portal',
    desc: 'Skill application, practical assessment tracking, training & work console.',
    points: [
      'Track your skill applications and assessment dates',
      'View practical test results & assigned worker level',
      'Access training and operational menus as unlocked',
    ],
    demoEmail: 'karan.worker@servecircle.in',
    demoPass: 'Worker@123',
  },
  admin: {
    title: 'Administrator Portal',
    desc: 'Worker verification, practical assessment scheduling & platform governance.',
    points: [
      'Review worker skill applications & request info',
      'Schedule practical assessments with conflict checks',
      'Record results, assign levels & approve skills',
    ],
    demoEmail: 'admin@servecircle.in',
    demoPass: 'Admin@123',
  },
  b2b: {
    title: 'B2B & Society Portal',
    desc: 'Dedicated portal for residential societies and enterprises.',
    points: [
      'Browse society services and contracts',
      'Manage locations, team accounts, and invoices',
      'View service history and support',
    ],
    demoEmail: 'b2b@servecircle.in',
    demoPass: 'B2b@123',
  },
};

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();

  const [roleTab, setRoleTab] = useState('worker');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await requestAuth('/api/auth/login', {
        email: email.trim(),
        password,
      });

      const sessionData = {
        token: data.token,
        user: data.user,
      };
      saveSession(sessionData);
      if (data.user?.role === 'worker') {
        setWorkerSession(sessionData);
      }

      const target = location.state?.from && location.state.from.startsWith(`/${data.user.role}`)
        ? location.state.from
        : roleHome[data.user.role] || '/';
      navigate(target, { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemoCredentials = (selectedRole) => {
    setRoleTab(selectedRole);
    const card = ROLE_CARDS[selectedRole];
    if (card) {
      setEmail(card.demoEmail);
      setPassword(card.demoPass);
      setError('');
    }
  };

  const activeInfo = ROLE_CARDS[roleTab];

  return (
    <div className="auth-page">
      <header className="auth-top-bar">
        <div className="container auth-top-bar-inner">
          <Link to="/" className="navbar-logo" style={{ textDecoration: 'none' }}>
            <div
              className="navbar-logo-icon"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                background: 'var(--sc-dark-accent, #1E40AF)',
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v10" />
                <path d="M8 12h8" />
              </svg>
            </div>
            <span className="logo-text" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--sc-dark-accent, #1E40AF)' }}>
              ServeCircle
            </span>
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <LanguageToggle />
            <Link to="/" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 16px', fontWeight: 600, fontSize: '0.82rem' }}>
              ← Back to Home
            </Link>
          </div>
        </div>
      </header>

      <div className="container auth-grid">
        <section className="auth-panel">
          <span className="auth-kicker">{t('login.kicker', 'ServeCircle Access')}</span>
          <h1 className="auth-title">{t('login.title', 'Sign In')}</h1>
          <p className="auth-subtitle">Sign in with your ServeCircle account credentials.</p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '6px',
              background: 'var(--sc-surface-secondary, #E2E8F0)',
              padding: '5px',
              borderRadius: '16px',
              marginTop: '20px',
              marginBottom: '20px',
            }}
          >
            {[
              { id: 'customer', label: 'Customer', icon: HiOutlineUser },
              { id: 'worker', label: 'Worker', icon: HiOutlineBriefcase },
              { id: 'admin', label: 'Admin', icon: HiOutlineShieldCheck },
              { id: 'b2b', label: 'B2B', icon: HiOutlineBuildingOffice2 },
            ].map((item) => {
              const Icon = item.icon;
              const active = roleTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoleTab(item.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    padding: '10px 4px',
                    borderRadius: '12px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: active ? 700 : 600,
                    background: active ? 'var(--sc-dark-accent, #1E40AF)' : 'transparent',
                    color: active ? '#FFFFFF' : 'var(--sc-text-secondary, #6B665C)',
                    boxShadow: active ? '0 2px 8px rgba(15, 23, 42, 0.16)' : 'none',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {error && (
            <div style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              padding: '10px 14px',
              borderRadius: '10px',
              fontSize: '0.86rem',
              marginBottom: '16px',
              fontWeight: 500,
            }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, marginBottom: '6px', color: 'var(--navy-800)' }}>
                Email Address
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                padding: '0 12px',
                background: '#ffffff',
              }}>
                <HiOutlineEnvelope size={18} style={{ color: '#64748b', flexShrink: 0 }} />
                <input
                  type="email"
                  required
                  className="sc-clean-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '11px 0',
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    fontSize: '0.94rem',
                    boxShadow: 'none',
                  }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, marginBottom: '6px', color: 'var(--navy-800)' }}>
                Password
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                padding: '0 12px',
                background: '#ffffff',
              }}>
                <HiOutlineLockClosed size={18} style={{ color: '#64748b', flexShrink: 0 }} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="sc-clean-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '11px 0',
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    fontSize: '0.94rem',
                    boxShadow: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label="Toggle password visibility"
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#64748b',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {showPassword ? <HiOutlineEyeSlash size={18} /> : <HiOutlineEye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{
                width: '100%',
                padding: '13px',
                borderRadius: '12px',
                fontSize: '0.98rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
              <HiOutlineArrowRight size={18} />
            </button>
          </form>

          <div style={{ marginTop: '16px', padding: '12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 700, color: '#334155', marginBottom: '6px' }}>Quick-Fill Seeded Test Accounts:</div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => fillDemoCredentials('worker')}>
                Applicant Worker
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setRoleTab('worker');
                  setEmail('ramesh.worker@servecircle.in');
                  setPassword('Worker@123');
                  setError('');
                }}
              >
                Senior Worker
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => fillDemoCredentials('admin')}>
                Admin
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => fillDemoCredentials('customer')}>
                Customer
              </button>
            </div>
          </div>

          <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.85rem' }}>
            <span>
              Want to join as a pro?{' '}
              <Link to="/worker-register" style={{ fontWeight: 700, color: 'var(--sc-dark-accent, #1E40AF)' }}>
                Worker Registration →
              </Link>
            </span>
            <Link to="/register" style={{ color: '#64748b' }}>
              Customer Sign Up
            </Link>
          </div>
        </section>

        <aside className="auth-side">
          <span className="auth-kicker">{activeInfo.title}</span>
          <h2 className="auth-side-title">{activeInfo.desc}</h2>
          <ul className="auth-points" style={{ marginTop: '20px' }}>
            {activeInfo.points.map((pt) => (
              <li key={pt}>{pt}</li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
};

export default LoginPage;
