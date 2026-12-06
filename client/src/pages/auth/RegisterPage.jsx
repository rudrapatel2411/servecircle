import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HiOutlineArrowRight, HiOutlineUserPlus, HiOutlineShieldCheck, HiOutlineUserGroup, HiOutlineClock } from 'react-icons/hi2';
import { useTranslation } from 'react-i18next';
import { roleHome, requestAuth, saveSession } from '../../utils/authSession.js';
import LanguageToggle from '../../components/LanguageToggle';
import './AuthPages.css';

const RegisterPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    city: '',
    password: '',
    role: 'customer',
  });
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (form.role === 'worker') {
      navigate('/worker-register');
      return;
    }
    if (!form.name || !form.email || !form.phone || !form.password) {
      setError(t('auth.validationError', 'Name, email, phone, and password (min 8 chars) are required'));
      return;
    }
    setError('');
    setIsSubmitting(true);
    try {
      const data = await requestAuth('/api/auth/register', {
        fullName: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        city: form.city.trim() || undefined,
        password: form.password,
        role: form.role === 'b2b' ? 'B2B' : 'CUSTOMER',
      });
      saveSession({ token: data.token, user: data.user });
      navigate(roleHome[data.user.role] || '/customer', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to register account');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      {/* ── Dedicated Standalone Header (Distinct from Landing Navbar) ── */}
      <header className="auth-top-bar">
        <div className="container auth-top-bar-inner">
          <Link to="/" className="navbar-logo" style={{ textDecoration: 'none' }}>
            <div className="navbar-logo-icon" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'var(--sc-dark-accent, #1E40AF)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v10" />
                <path d="M8 12h8" />
              </svg>
            </div>
            <span className="logo-text" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--sc-dark-accent, #1E40AF)' }}>ServeCircle</span>
          </Link>
          <div className="auth-top-bar-actions" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <LanguageToggle />
            <Link to="/" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 14px', fontWeight: 600, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
              ← <span className="sc-hide-phone">Back to </span>Home
            </Link>
          </div>
        </div>
      </header>

      <div className="container auth-grid">
        <section className="auth-panel">
          <span className="auth-kicker">{t('auth.join', 'Join ServeCircle')}</span>
          <h1 className="auth-title">{t('auth.createAccount', 'Create account')}</h1>
          <p className="auth-subtitle">{t('auth.setupProfile', 'Set up your profile and get into your panel in one step.')}</p>

          <form onSubmit={handleSubmit}>
            <div className="input-group">
              <label htmlFor="register-name">{t('auth.fullName', 'Full name')}</label>
              <input
                id="register-name"
                className="input-field"
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder={t('auth.enterFullName', 'Enter full name')}
              />
            </div>

            <div className="input-group">
              <label htmlFor="register-email">{t('auth.email', 'Email')}</label>
              <input
                id="register-email"
                type="email"
                className="input-field"
                value={form.email}
                onChange={(event) => update('email', event.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="input-group">
              <label htmlFor="register-phone">{t('auth.phone', 'Phone')}</label>
              <input
                id="register-phone"
                className="input-field"
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
                placeholder={t('auth.tenDigitPhone', '10-digit phone')}
              />
            </div>

            <div className="input-group">
              <label htmlFor="register-city">{t('auth.city', 'City')}</label>
              <input
                id="register-city"
                className="input-field"
                value={form.city}
                onChange={(event) => update('city', event.target.value)}
                placeholder="e.g., Ahmedabad, Pune, Mumbai"
              />
            </div>

            <div className="input-group">
              <label htmlFor="register-password">{t('auth.password', 'Password')}</label>
              <input
                id="register-password"
                type="password"
                className="input-field"
                value={form.password}
                onChange={(event) => update('password', event.target.value)}
                placeholder={t('auth.createPassword', 'Create password')}
              />
            </div>

            <div className="input-group">
              <label htmlFor="register-role">{t('auth.accountType', 'Account type')}</label>
              <select
                id="register-role"
                className="input-field"
                value={form.role}
                onChange={(event) => update('role', event.target.value)}
              >
                <option value="customer">{t('auth.customer', 'Customer')}</option>
                <option value="b2b">{t('auth.b2b', 'B2B Partner')}</option>
                <option value="worker">{t('auth.worker', 'Worker (Skill Assessment Onboarding)')}</option>
              </select>
            </div>

            {error && <p className="auth-error">{error}</p>}

            <div className="auth-form-footer">
              <button className="btn btn-primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? t('auth.creatingAccount', 'Creating account...') : t('auth.createAccountBtn', 'Create account')}
                <HiOutlineArrowRight />
              </button>
              <span className="auth-hint">
                {t('auth.alreadyRegistered', 'Already registered? ')} <Link to="/login" className="auth-alt-link">{t('auth.signIn', 'Sign in')}</Link>
              </span>
            </div>
          </form>
        </section>

        <aside className="auth-panel">
          <h2 className="auth-side-title">{t('auth.whatYouGet', 'What you get')}</h2>
          <div className="auth-role-grid">
            <div className="auth-role-card">
              <div className="auth-role-head"><span className="auth-role-name" style={{ color: '#2563eb' }}>{t('auth.benefit1Title', 'Under 30-min Response')}</span><HiOutlineClock style={{ color: '#2563eb' }} /></div>
              <p className="auth-role-text">{t('auth.benefit1Desc', 'Get verified professionals at your doorstep instantly or schedule for later.')}</p>
            </div>
            <div className="auth-role-card">
              <div className="auth-role-head"><span className="auth-role-name" style={{ color: '#3b7dc1' }}>{t('auth.benefit2Title', 'Secure & Verified')}</span><HiOutlineShieldCheck style={{ color: '#3b7dc1' }} /></div>
              <p className="auth-role-text">{t('auth.benefit2Desc', 'Every service provider undergoes a strict police verification and background check.')}</p>
            </div>
            <div className="auth-role-card">
              <div className="auth-role-head"><span className="auth-role-name" style={{ color: '#f59e0b' }}>{t('auth.benefit3Title', 'Community Discounts')}</span><HiOutlineUserGroup style={{ color: '#f59e0b' }} /></div>
              <p className="auth-role-text">{t('auth.benefit3Desc', "Join your society's active bookings and unlock up to 30% group discounts.")}</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default RegisterPage;
