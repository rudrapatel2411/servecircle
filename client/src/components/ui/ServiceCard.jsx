import { Link } from 'react-router-dom';
import { HiOutlineClock, HiOutlineStar } from 'react-icons/hi2';
import ServiceImage from '../ServiceImage';

export function ServiceCard({
  to,
  serviceId,
  imageUrl = '',
  title,
  description,
  rating,
  jobsDone,
  price,
  ctaLabel = 'Book Now',
  badge = null,
  footerLeft = null,
  style = {},
}) {
  return (
    <Link
      to={to}
      className="glass is-clickable sc-service-card"
      style={style}
    >
      <div className="sc-service-card-media">
        {imageUrl ? (
          <img src={imageUrl} alt={title} loading="lazy" />
        ) : (
          <ServiceImage serviceId={serviceId} alt={title} />
        )}
        {rating !== undefined && rating !== null && (
          <span
            className="pill s-info"
            style={{
              position: 'absolute',
              top: '10px',
              right: '10px',
              backdropFilter: 'blur(12px)',
              fontSize: '0.72rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '3px 8px',
            }}
          >
            <HiOutlineStar size={12} /> {rating}
          </span>
        )}
        {badge}
      </div>

      <div className="sc-service-card-body">
        <div className="sc-min-w-0">
          <h4 className="sc-service-card-title">{title}</h4>
          {description && <p className="sc-service-card-desc">{description}</p>}
          {jobsDone !== undefined && jobsDone !== null && (
            <div className="sc-service-card-meta">
              <span
                className="pill s-teal"
                style={{
                  fontSize: '0.7rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                }}
              >
                <HiOutlineClock size={11} /> {jobsDone}+ jobs done
              </span>
            </div>
          )}
        </div>

        <div className="sc-service-card-footer">
          {footerLeft !== null ? (
            footerLeft
          ) : (
            <span className="sc-service-card-price">₹{price}</span>
          )}
          <span className="btn-primary sc-service-card-cta">{ctaLabel}</span>
        </div>
      </div>
    </Link>
  );
}
