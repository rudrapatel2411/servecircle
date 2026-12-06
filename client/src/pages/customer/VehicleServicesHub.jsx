import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { servicesRegistry } from '../../data/servicesRegistry';
import { HiOutlineArrowLeft, HiOutlineTruck } from 'react-icons/hi2';
import { CardGrid, IconTile, ServiceCard } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

const VehicleServicesHub = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const categoryServices = servicesRegistry.filter((s) => s.category === 'vehicle-services');

  return (
    <div className="page-content" style={{ minHeight: '92dvh' }}>
      <Link to="/customer/services" className="back-btn">
        <HiOutlineArrowLeft /> {t('vehicleHub.backToDirectory', 'Back to Directory')}
      </Link>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
          <IconTile icon={HiOutlineTruck} tone="violet" />
          <div>
            <h2 className="page-title" style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.6rem', fontWeight: 700, color: 'var(--ink)', margin: 0, letterSpacing: '-0.02em' }}>
              Vehicle Care &amp; Services
            </h2>
            <p className="page-subtitle" style={{ fontSize: '0.88rem', color: 'var(--ink2)', margin: 0, marginTop: '2px' }}>
              Doorstep car wash, bike service, battery jumpstart &amp; detailing
            </p>
          </div>
        </div>
      </div>

      <CardGrid>
        {categoryServices.map((service) => (
          <ServiceCard
            key={service.id}
            to={`/customer/services/vehicle-services/${service.id}`}
            serviceId={service.id}
            title={t(service.nameKey)}
            description={t(service.descKey)}
            rating={service.rating}
            jobsDone={service.jobsDone}
            price={service.basePrice}
          />
        ))}
      </CardGrid>
    </div>
  );
};

export default VehicleServicesHub;
