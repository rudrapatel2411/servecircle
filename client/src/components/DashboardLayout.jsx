import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import DashboardNavbar, { CustomerBottomNav, PanelBottomNav } from './DashboardNavbar';
import CallMeBackWidget from './CallMeBackWidget';
import WorkerCallWidget from './WorkerCallWidget';
import WorkerFastPopupOverlay from './WorkerFastPopupOverlay';
import GlobalServiceSearch from './GlobalServiceSearch';
import MobileSearchOverlay from './MobileSearchOverlay';
import ErrorBoundary from './ErrorBoundary';
import { getSession, roleHome } from '../utils/authSession.js';
import './DashboardLayout.css';

/* Routes where the General Services category sidebar should appear on desktop/laptop */
const GENERAL_SERVICES_ROUTES = [
  '/customer/general-services',
  '/customer/travel-commute',
  '/customer/food-kitchen',
  '/customer/pet-services',
  '/customer/health-wellness',
  '/customer/society-management',
  '/customer/relocation',
];

const DashboardLayout = ({ panel }) => {
  const location = useLocation();
  const session = getSession();
  const contentRef = useRef(null);
  const hamburgerBtnRef = useRef(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Reset scroll to top and close overlays/drawers on every route change
  useEffect(() => {
    setIsDrawerOpen(false);
    setIsSearchOpen(false);
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, 0);
    }
  }, [location.pathname]);

  // Lock body scroll while drawer or mobile search overlay is open
  useEffect(() => {
    if (!isDrawerOpen && !isSearchOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isDrawerOpen, isSearchOpen]);

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (session.user.role !== panel) {
    return <Navigate to={roleHome[session.user.role] || '/login'} replace />;
  }

  // Show the inline category sidebar on desktop/laptop + General Services routes
  const isGeneralServicesRoute =
    panel === 'customer' &&
    GENERAL_SERVICES_ROUTES.some((route) => location.pathname.startsWith(route));

  // Non-customer panels always show the standard persistent sidebar on >=1024px (and 76px Rail on tablet 640-1023px)
  const showStandardSidebar = panel !== 'customer';
  // Allow mobile/tablet drawer button on all panels & customer routes (CSS hides hamburger on >=1024px)
  const hasSidebar = true;

  return (
    <div
      className={`dashboard-layout${showStandardSidebar ? ' dashboard-layout--with-sidebar' : ''}${
        panel === 'customer' ? ' dashboard-layout--customer' : ''
      }`}
    >
      {/* Standard sidebar (persistent on >=1024px, Navigation Rail on 640-1023px, drawer on <640px or when expanded) */}
      {showStandardSidebar && (
        <Sidebar
          panel={panel}
          isDrawerOpen={isDrawerOpen}
          onCloseDrawer={() => setIsDrawerOpen(false)}
          returnFocusRef={hamburgerBtnRef}
        />
      )}

      {/* Off-canvas navigation drawer for Customer panel across all customer routes on <1024px */}
      {panel === 'customer' && (
        <Sidebar
          panel="customer"
          drawerOnly={true}
          isDrawerOpen={isDrawerOpen}
          onCloseDrawer={() => setIsDrawerOpen(false)}
          returnFocusRef={hamburgerBtnRef}
        />
      )}

      {/* Main area: navbar + content */}
      <div className={`dashboard-main${showStandardSidebar ? ' dashboard-main--offset' : ''}`}>
        <DashboardNavbar
          panel={panel}
          hasSidebar={hasSidebar}
          isDrawerOpen={isDrawerOpen}
          onToggleDrawer={() => setIsDrawerOpen((prev) => !prev)}
          hamburgerBtnRef={hamburgerBtnRef}
          onOpenSearch={() => setIsSearchOpen(true)}
        />

        {/* Content row: optional desktop category sidebar + page outlet */}
        <div className={`dashboard-content-row${isGeneralServicesRoute ? ' dashboard-content-row--with-category' : ''}`}>
          {isGeneralServicesRoute && <Sidebar panel="customer" inlineDesktop={true} />}

          <main ref={contentRef} className={`dashboard-content${isGeneralServicesRoute ? ' dashboard-content--with-category' : ''}`}>
            {/* Global Search overlays if on General Services pages */}
            {isGeneralServicesRoute && <GlobalServiceSearch />}
            <ErrorBoundary inline>
              <div key={location.pathname} className="page-transition-wrapper">
                <Outlet />
              </div>
            </ErrorBoundary>
          </main>
        </div>
      </div>

      {panel === 'customer' ? (
        <CustomerBottomNav />
      ) : (
        <PanelBottomNav panel={panel} onOpenMenu={() => setIsDrawerOpen((prev) => !prev)} />
      )}
      {panel === 'customer' && (
        <MobileSearchOverlay isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
      )}
      {panel === 'customer' && <CallMeBackWidget />}
      {panel === 'worker' && <WorkerCallWidget />}
      {panel === 'worker' && <WorkerFastPopupOverlay />}
    </div>
  );
};

export default DashboardLayout;
