import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { servicesRegistry } from '../../data/servicesRegistry';
import { HiOutlineArrowLeft, HiOutlineHomeModern } from 'react-icons/hi2';
import { CardGrid, IconTile, ServiceCard } from '../../components/ui';
import '../Dashboard.css';
import './CustomerPages.css';

const FurnitureDecorHub = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const categoryServices = servicesRegistry.filter((s) => s.category === 'furniture-decor');

  return (
    <div className="page-content" style={{ minHeight: '92dvh' }}>
      <Link to="/customer/services" className="back-btn">
        <HiOutlineArrowLeft /> {t('common.viewAll', 'Back to Directory')}
      </Link>

      <div style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
          <IconTile icon={HiOutlineHomeModern} tone="rose" />
          <div>
            <h2 className="page-title" style={{ fontFamily: 'Outfit, sans-serif', fontSize: '1.6rem', fontWeight: 700, color: 'var(--ink)', margin: 0, letterSpacing: '-0.02em' }}>
              Furniture & Decor
            </h2>
            <p className="page-subtitle" style={{ fontSize: '0.88rem', color: 'var(--ink2)', margin: 0, marginTop: '2px' }}>
              Furniture assembly, polish & repair, custom upholstery & home styling
            </p>
          </div>
        </div>
      </div>

      <CardGrid>
        {categoryServices.map((service) => (
          <ServiceCard
            key={service.id}
            to={`/customer/services/furniture/${service.id}`}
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

export default FurnitureDecorHub;
