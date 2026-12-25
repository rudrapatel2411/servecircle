import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import LanguageToggle from './LanguageToggle';
import ServeCircleLogo from './ServeCircleLogo';
import './Navbar.css';

const Navbar = () => {
  const { t } = useTranslation();
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 15);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isLanding = location.pathname === '/';

  return (
    <nav className={`navbar ${scrolled ? 'navbar-scrolled' : ''} ${isLanding ? 'navbar-landing' : ''}`}>
      <div className="navbar-inner container">
        <Link to="/" className="navbar-logo" aria-label="ServeCircle Home" style={{ textDecoration: 'none' }}>
          <ServeCircleLogo size={36} showText={true} />
        </Link>

        <div className="navbar-actions">
          <LanguageToggle />
          <Link to="/register" className="sb gl sm sz-s navbar-create-btn">
            <span className="sc-hide-phone">{t('navExtra.createAccount', 'Create Account')}</span>
            <span className="sc-show-phone">{t('navExtra.signUp', 'Sign Up')}</span>
          </Link>
          <Link to="/login" className="pb sz-s navbar-login-btn">
            {t('nav.login', 'Login')}
          </Link>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
