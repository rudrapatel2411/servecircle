import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import i18next from 'i18next';
import { getSession } from './utils/authSession';

// Global override for Number formatting to support localized digits
const originalToLocaleString = Number.prototype.toLocaleString;
Number.prototype.toLocaleString = function (locales, options) {
  const lang = i18next.language || 'en';
  const numSystem = lang === 'hi' ? 'deva' : lang === 'gu' ? 'gujr' : 'latn';
  const resolvedLocales = locales || (lang === 'hi' ? 'hi-IN' : lang === 'gu' ? 'gu-IN' : 'en-IN');
  const resolvedOptions = { ...options, numberingSystem: numSystem };
  return originalToLocaleString.call(this, resolvedLocales, resolvedOptions);
};

/* Layouts */
import Navbar from './components/Navbar';
import DashboardLayout from './components/DashboardLayout';
import ScrollToTop from './components/ScrollToTop';
import ErrorBoundary from './components/ErrorBoundary';
import LoadingScreen from './components/LoadingScreen';

/* Public */
const LandingPage = lazy(() => import('./pages/LandingPage'));
import LoginPage from './pages/auth/LoginPage';
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const WorkerRegister = lazy(() => import('./pages/auth/WorkerRegister'));
const ImpactDetail = lazy(() => import('./pages/ImpactDetail'));
const PoliciesPage = lazy(() => import('./pages/PoliciesPage'));

/* Customer (eager-load core high-traffic routes; keep niche hubs/demos lazy) */
import CustomerDashboard from './pages/customer/CustomerDashboard';
import BrowseServices from './pages/customer/BrowseServices';
import ServiceBookingPage from './pages/customer/ServiceBookingPage';
const PaymentCheckout = lazy(() => import('./pages/customer/PaymentCheckout'));
const GeneralServicesPage = lazy(() => import('./pages/customer/GeneralServicesPage'));
const CategoryHub = lazy(() => import('./pages/customer/CategoryHub'));
import ServiceDetail from './pages/customer/ServiceDetail';
const EmergencyHub = lazy(() => import('./pages/customer/EmergencyHub'));
const EventsHub = lazy(() => import('./pages/customer/EventsHub'));
const MyHomeDashboard = lazy(() => import('./pages/customer/MyHomeDashboard'));
const TrustSafety = lazy(() => import('./pages/customer/TrustSafety'));
const SecureWorkerVerification = lazy(() => import('./pages/customer/SecureWorkerVerification'));
import BookingHistory from './pages/customer/BookingHistory';
import LiveTracking from './pages/customer/LiveTracking';
const PostServiceReview = lazy(() => import('./pages/customer/PostServiceReview'));
import CustomerWallet from './pages/customer/CustomerWallet';
import CustomerSubscriptions from './pages/customer/CustomerSubscriptions';
const SubscriptionCheckout = lazy(() => import('./pages/customer/SubscriptionCheckout'));
const CustomerReviews = lazy(() => import('./pages/customer/CustomerReviews'));
const HomeFixrWarranty = lazy(() => import('./pages/customer/HomeFixrWarranty'));
const VideoConsultation = lazy(() => import('./pages/customer/VideoConsultation'));
const GroupBooking = lazy(() => import('./pages/customer/GroupBooking'));
const RelocationHub = lazy(() => import('./pages/customer/RelocationHub'));
const HealthWellnessHub = lazy(() => import('./pages/customer/HealthWellnessHub'));
const PetHub = lazy(() => import('./pages/customer/PetHub'));
const FoodKitchenHub = lazy(() => import('./pages/customer/FoodKitchenHub'));
const TravelCommuteHub = lazy(() => import('./pages/customer/TravelCommuteHub'));
const SocietyManagementHub = lazy(() => import('./pages/customer/SocietyManagementHub'));
const HomeRepairsHub = lazy(() => import('./pages/customer/HomeRepairsHub'));
const VehicleServicesHub = lazy(() => import('./pages/customer/VehicleServicesHub'));
const CleaningHygieneHub = lazy(() => import('./pages/customer/CleaningHygieneHub'));
const FurnitureDecorHub = lazy(() => import('./pages/customer/FurnitureDecorHub'));
const GardenOutdoorHub = lazy(() => import('./pages/customer/GardenOutdoorHub'));
const PackersDemo = lazy(() => import('./pages/customer/PackersDemo'));
const PetRelocationDemo = lazy(() => import('./pages/customer/PetRelocationDemo'));
const VehicleRelocationDemo = lazy(() => import('./pages/customer/VehicleRelocationDemo'));
const HealthWellnessDemo = lazy(() => import('./pages/customer/HealthWellnessDemo'));
const PetPremiumFlow = lazy(() => import('./pages/customer/PetPremiumFlow'));
const FoodPremiumFlow = lazy(() => import('./pages/customer/FoodPremiumFlow'));
const TravelPremiumFlow = lazy(() => import('./pages/customer/TravelPremiumFlow'));
const SocietyPremiumFlow = lazy(() => import('./pages/customer/SocietyPremiumFlow'));
const RelocationPremiumFlow = lazy(() => import('./pages/customer/RelocationPremiumFlow'));

/* Worker (eager-load core screens) */
import WorkerDashboard from './pages/worker/WorkerDashboard';
import WorkerJobs from './pages/worker/WorkerJobs';
import WorkerSchedule from './pages/worker/WorkerSchedule';
import WorkerEarnings from './pages/worker/WorkerEarnings';
const WorkerTraining = lazy(() => import('./pages/worker/WorkerTraining'));
const WorkerProfile = lazy(() => import('./pages/worker/WorkerProfile'));
const BecomeAProHub = lazy(() => import('./pages/worker/BecomeAProHub'));
const WorkerEmergency = lazy(() => import('./pages/worker/WorkerEmergency'));
const WorkerRelocation = lazy(() => import('./pages/worker/WorkerRelocation'));
const WorkerTravel = lazy(() => import('./pages/worker/WorkerTravel'));
const WorkerFood = lazy(() => import('./pages/worker/WorkerFood'));
const WorkerPetServices = lazy(() => import('./pages/worker/WorkerPetServices'));
const WorkerHealthWellness = lazy(() => import('./pages/worker/WorkerHealthWellness'));
const WorkerSocietyManagement = lazy(() => import('./pages/worker/WorkerSocietyManagement'));
const WorkerEvents = lazy(() => import('./pages/worker/WorkerEvents'));

/* Admin (eager-load core screens) */
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminBookings from './pages/admin/AdminBookings';
const AdminServices = lazy(() => import('./pages/admin/AdminServices'));
const AdminManagers = lazy(() => import('./pages/admin/AdminManagers'));
const AdminAnalytics = lazy(() => import('./pages/admin/AdminAnalytics'));
const AdminCoupons = lazy(() => import('./pages/admin/AdminCoupons'));
const AdminComplaints = lazy(() => import('./pages/admin/AdminComplaints'));
const AdminPartners = lazy(() => import('./pages/admin/AdminPartners'));
const AdminNotifications = lazy(() => import('./pages/admin/AdminNotifications'));

/* Manager */
const ManagerDashboard = lazy(() => import('./pages/manager/ManagerDashboard'));
const ManagerAssessments = lazy(() => import('./pages/manager/ManagerAssessments'));
const ManagerTraining = lazy(() => import('./pages/manager/ManagerTraining'));
const ManagerB2BHub = lazy(() => import('./pages/manager/ManagerB2BHub'));
const ManagerEmergency = lazy(() => import('./pages/manager/ManagerEmergency'));
const ManagerNotifications = lazy(() => import('./pages/manager/ManagerNotifications'));
const ManagerActivity = lazy(() => import('./pages/manager/ManagerActivity'));
const ManagerPayouts = lazy(() => import('./pages/manager/ManagerPayouts'));

/* B2B (Admin - Multi-Client View) */
const B2BDashboard = lazy(() => import('./pages/b2b/B2BDashboard'));
const B2BBooking = lazy(() => import('./pages/b2b/B2BBooking'));
const B2BContracts = lazy(() => import('./pages/b2b/B2BContracts'));
const B2BLocations = lazy(() => import('./pages/b2b/B2BLocations'));
const B2BTeam = lazy(() => import('./pages/b2b/B2BTeam'));
const B2BInvoices = lazy(() => import('./pages/b2b/B2BInvoices'));

/* B2B Client Portal (Single Society/Building View) */
const B2BClientDashboard = lazy(() => import('./pages/b2b/B2BClientDashboard'));
const B2BClientServices = lazy(() => import('./pages/b2b/B2BClientServices'));
const B2BRateCard = lazy(() => import('./pages/b2b/B2BRateCard'));
const B2BClientContracts = lazy(() => import('./pages/b2b/B2BClientContracts'));
const B2BClientLocations = lazy(() => import('./pages/b2b/B2BClientLocations'));
const B2BClientInvoices = lazy(() => import('./pages/b2b/B2BClientInvoices'));
const B2BClientHistory = lazy(() => import('./pages/b2b/B2BClientHistory'));
const B2BClientSupport = lazy(() => import('./pages/b2b/B2BClientSupport'));

/* Shared Advertisement & Media Feed Module */
const MediaFeedPage = lazy(() => import('./pages/shared/MediaFeedPage'));
const AdminAds = lazy(() => import('./pages/admin/AdminAds'));

function MediaSmartRedirect() {
  const location = useLocation();
  const role = String(getSession()?.user?.role || '').toLowerCase();
  const target =
    role === 'worker'
      ? '/worker/media'
      : role === 'admin'
      ? '/admin/ads'
      : role === 'manager'
      ? '/manager/ads'
      : '/customer/media';
  return <Navigate to={`${target}${location.search || ''}`} replace />;
}

/* Shared Stylesheets — loaded statically BEFORE responsive.css so cascade order
   stays deterministic across React.lazy() JS chunks in both dev & production
   (eliminates raw unstyled HTML flashes and missing cross-file styles). */
import './pages/LandingPage.css';
import './pages/auth/AuthPages.css';
import './pages/Dashboard.css';
import './pages/customer/CustomerPages.css';
import './pages/customer/PaymentCheckout.css';
import './components/InvoiceReceipt.css';
import './pages/worker/WorkerPages.css';
import './styles/TrainingAcademy.css';
import './pages/admin/AdminPages.css';
import './pages/b2b/B2BPages.css';
import './components/ads/PlatformAdSpotlight.css';
import './styles/responsive.css';

function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ScrollToTop />
      <ErrorBoundary>
        <Suspense fallback={<LoadingScreen />}>
        <Routes>
        <Route path="/" element={<><Navbar /><LandingPage /></>} />
        <Route path="/about/:id" element={<><Navbar /><ImpactDetail /></>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/worker-register" element={<WorkerRegister />} />

        <Route path="/customer" element={<DashboardLayout panel="customer" />}>
          <Route index element={<CustomerDashboard />} />

          {/* Primary top-nav destinations */}
          <Route path="services" element={<BrowseServices />} />
          <Route path="events" element={<EventsHub />} />
          <Route path="emergency" element={<EmergencyHub />} />

          {/* General Services hub + sub-category pages */}
          <Route path="general-services" element={<GeneralServicesPage />} />
          <Route path="general-services/repair-services" element={<HomeRepairsHub />} />
          <Route path="general-services/cleaning-services" element={<CleaningHygieneHub />} />

          {/* General Services category pages (existing routes preserved) */}
          <Route path="travel-commute" element={<TravelCommuteHub />} />
          <Route path="food-kitchen" element={<FoodKitchenHub />} />
          <Route path="pet-services" element={<PetHub />} />
          <Route path="pet-care" element={<PetHub />} />
          <Route path="health-wellness" element={<HealthWellnessHub />} />
          <Route path="society-management" element={<SocietyManagementHub />} />
          <Route path="society-life" element={<SocietyManagementHub />} />
          <Route path="relocation" element={<RelocationHub />} />
          <Route path="relocation-hub" element={<RelocationHub />} />
          <Route path="help" element={<TrustSafety />} />

          {/* Legacy category routes under services */}
          <Route path="services/home-repairs" element={<HomeRepairsHub />} />
          <Route path="services/vehicle-services" element={<VehicleServicesHub />} />
          <Route path="services/cleaning" element={<CleaningHygieneHub />} />
          <Route path="services/furniture-decor" element={<FurnitureDecorHub />} />
          <Route path="services/garden-outdoor" element={<GardenOutdoorHub />} />
          <Route path="services/:category" element={<CategoryHub />} />
          <Route path="services/:category/:serviceId" element={<ServiceDetail />} />

          {/* Account & tools */}
          <Route path="book" element={<ServiceBookingPage />} />
          <Route path="pay/:bookingId" element={<PaymentCheckout />} />
          <Route path="live-tracking" element={<LiveTracking />} />
          <Route path="live-tracking/:bookingId" element={<LiveTracking />} />
          <Route path="review/:bookingId" element={<PostServiceReview />} />
          <Route path="my-home" element={<MyHomeDashboard />} />
          <Route path="trust-safety" element={<TrustSafety />} />
          <Route path="bookings" element={<BookingHistory />} />
          <Route path="wallet" element={<CustomerWallet />} />
          <Route path="subscriptions" element={<CustomerSubscriptions />} />
          <Route path="subscriptions/checkout" element={<SubscriptionCheckout />} />
          <Route path="reviews" element={<CustomerReviews />} />
          <Route path="media" element={<MediaFeedPage />} />
          <Route path="homefixr" element={<HomeFixrWarranty />} />
          <Route path="video-consultation" element={<VideoConsultation />} />
          <Route path="group-booking" element={<GroupBooking />} />
          <Route path="verify-worker" element={<SecureWorkerVerification />} />
          <Route path="policies" element={<PoliciesPage />} />
          <Route path="privacy-policy" element={<PoliciesPage />} />

          {/* Demo & premium flows */}
          <Route path="packers-demo" element={<PackersDemo />} />
          <Route path="pet-demo" element={<PetRelocationDemo />} />
          <Route path="vehicle-demo" element={<VehicleRelocationDemo />} />
          <Route path="health-demo" element={<HealthWellnessDemo />} />
          <Route path="health-flow" element={<HealthWellnessDemo />} />
          <Route path="pet-flow" element={<PetPremiumFlow />} />
          <Route path="food-flow" element={<FoodPremiumFlow />} />
          <Route path="travel-flow" element={<TravelPremiumFlow />} />
          <Route path="society-flow" element={<SocietyPremiumFlow />} />
          <Route path="relocation-flow" element={<RelocationPremiumFlow />} />
        </Route>

        <Route path="/worker" element={<DashboardLayout panel="worker" />}>
          <Route index element={<WorkerDashboard />} />
          <Route path="jobs" element={<WorkerJobs />} />
          <Route path="emergency" element={<WorkerEmergency />} />
          <Route path="travel-commute" element={<WorkerTravel />} />
          <Route path="travel" element={<WorkerTravel />} />
          <Route path="food-kitchen" element={<WorkerFood />} />
          <Route path="food" element={<WorkerFood />} />
          <Route path="pet-services" element={<WorkerPetServices />} />
          <Route path="health-wellness" element={<WorkerHealthWellness />} />
          <Route path="society-management" element={<WorkerSocietyManagement />} />
          <Route path="relocation" element={<WorkerRelocation />} />
          <Route path="events" element={<WorkerEvents />} />
          <Route path="schedule" element={<WorkerSchedule />} />
          <Route path="earnings" element={<WorkerEarnings />} />
          <Route path="training" element={<WorkerTraining />} />
          <Route path="media" element={<MediaFeedPage />} />
          <Route path="profile" element={<WorkerProfile />} />
          <Route path="become-a-pro" element={<BecomeAProHub />} />
        </Route>

        <Route path="/admin" element={<DashboardLayout panel="admin" />}>
          <Route index element={<AdminDashboard />} />
          <Route path="bookings" element={<AdminBookings />} />
          <Route path="services" element={<AdminServices />} />
          <Route path="activity" element={<ManagerActivity mode="admin" />} />
          <Route path="emergency" element={<ManagerEmergency mode="admin" />} />
          <Route path="ads" element={<AdminAds />} />
          <Route path="managers" element={<AdminManagers />} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="coupons" element={<AdminCoupons />} />
          <Route path="complaints" element={<AdminComplaints />} />
          <Route path="partners" element={<AdminPartners />} />
          <Route path="notifications" element={<AdminNotifications />} />
        </Route>

        {/* Manager Portal (City-Scoped Assessments, Training, Complaints, Coupons & B2B) */}
        <Route path="/manager" element={<DashboardLayout panel="manager" />}>
          <Route index element={<ManagerDashboard />} />
          <Route path="bookings" element={<AdminBookings mode="manager" />} />
          <Route path="workers" element={<ManagerAssessments />} />
          <Route path="training" element={<ManagerTraining />} />
          <Route path="emergency" element={<ManagerEmergency />} />
          <Route path="ads" element={<AdminAds isManagerMode />} />
          <Route path="complaints" element={<AdminComplaints mode="manager" />} />
          <Route path="coupons" element={<AdminCoupons mode="manager" />} />
          <Route path="notifications" element={<ManagerNotifications />} />
          <Route path="activity" element={<ManagerActivity />} />
          <Route path="payouts" element={<ManagerPayouts />} />
          <Route path="b2b" element={<ManagerB2BHub />} />
          <Route path="b2b/contracts" element={<ManagerB2BHub initialTab="contracts" />} />
          <Route path="b2b/locations" element={<ManagerB2BHub initialTab="locations" />} />
          <Route path="b2b/invoices" element={<ManagerB2BHub initialTab="invoices" />} />
        </Route>

        <Route path="/b2b" element={<DashboardLayout panel="b2b" />}>
          <Route index element={<B2BClientDashboard />} />
          <Route path="services" element={<B2BClientServices />} />
          <Route path="rate-card" element={<B2BRateCard />} />
          <Route path="booking" element={<B2BBooking />} />
          <Route path="contracts" element={<B2BClientContracts />} />
          <Route path="locations" element={<B2BClientLocations />} />
          <Route path="team" element={<B2BTeam />} />
          <Route path="invoices" element={<B2BClientInvoices />} />
          <Route path="history" element={<B2BClientHistory />} />
          <Route path="support" element={<B2BClientSupport />} />
        </Route>

        {/* Shared Media Deep-Link Redirect */}
        <Route path="/media" element={<MediaSmartRedirect />} />

        {/* Public QR Code Verification & Platform Policies Routes */}
        <Route path="/verify-worker" element={<SecureWorkerVerification />} />
        <Route path="/verify/worker/:workerIdCode" element={<SecureWorkerVerification />} />
        <Route path="/policies" element={<PoliciesPage />} />
        <Route path="/privacy-policy" element={<PoliciesPage />} />
      </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}

export default App;
