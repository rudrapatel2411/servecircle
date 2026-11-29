import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { HiOutlineStar, HiOutlineCheckCircle } from 'react-icons/hi2';
import { fetchCustomerBookings } from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';

const StarRating = ({ rating }) => (
  <div className="star-rating">
    {[1, 2, 3, 4, 5].map((s) => (
      <HiOutlineStar
        key={s}
        className={`star ${s <= rating ? 'star-filled' : 'star-empty'}`}
      />
    ))}
  </div>
);

const CustomerReviews = () => {
  const { t } = useTranslation();
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchCustomerBookings()
      .then((list) => {
        const mapped = (list || [])
          .filter((b) => Boolean(b.review))
          .map((b) => ({
            id: b.review.id,
            bookingCode: b.bookingCode,
            service: b.service?.name || 'Service',
            worker: b.assignedWorker?.user?.fullName || 'Verified Specialist',
            workerAvatar: (b.assignedWorker?.user?.fullName || 'SC').slice(0, 2).toUpperCase(),
            rating: b.review.rating,
            comment: b.review.comment || 'Verified visit rating recorded.',
            isModerated: b.review.isModerated,
            date: new Date(b.review.createdAt).toLocaleDateString('en-IN'),
          }));
        setReviews(mapped);
      })
      .catch(() => setReviews([]))
      .finally(() => setLoading(false));
  }, []);

  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)
      : '—';

  return (
    <div className="page-content" style={{ paddingBottom: '90px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">{t('customer.reviews')}</h1>
          <p className="page-subtitle">Your verified ratings and feedback submitted for completed doorstep visits.</p>
        </div>
        <Link to="/customer/bookings" className="btn btn-primary" style={{ fontSize: '0.85rem' }}>
          Rate Recent Bookings
        </Link>
      </div>

      <div className="reviews-stats">
        <div className="review-stat-card">
          <div className="review-stat-big">{avgRating}</div>
          <StarRating rating={Math.round(Number(avgRating) || 0)} />
          <span className="review-stat-label">Your Average Rating Given</span>
        </div>
        <div className="review-stat-card">
          <div className="review-stat-big">{reviews.length}</div>
          <span className="review-stat-label">Total Verified Reviews</span>
        </div>
        <div className="review-stat-card">
          <div className="review-stat-big">{reviews.filter((r) => r.rating === 5).length}</div>
          <span className="review-stat-label">5-Star Praises</span>
        </div>
      </div>

      <div className="dash-section">
        <h3 className="dash-section-title">Your Service Experience History</h3>
        {loading && <div className="chart-placeholder">Loading your verified reviews...</div>}

        {!loading && reviews.length === 0 && (
          <div className="card" style={{ padding: '32px', textAlign: 'center', color: 'var(--ink-3)' }}>
            You haven&apos;t reviewed any completed bookings yet. Open <Link to="/customer/bookings">My Bookings</Link> after a visit is completed to submit a verified rating.
          </div>
        )}

        <div className="reviews-list">
          {reviews.map((review) => (
            <div key={review.id} className="review-card" style={{ borderRadius: '16px', border: '1px solid var(--glass-edge)', padding: '20px' }}>
              <div className="review-card-top">
                <div className="review-worker">
                  <div className="worker-avatar" style={{ background: 'var(--blue)', color: 'white', fontWeight: 800 }}>
                    {review.workerAvatar}
                  </div>
                  <div>
                    <h4 className="review-service-name" style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                      {review.service}
                    </h4>
                    <span className="review-worker-name" style={{ color: 'var(--ink-3)', fontSize: '0.82rem' }}>
                      {review.worker} • <strong>{review.bookingCode}</strong>
                    </span>
                  </div>
                </div>
                <div className="review-meta">
                  <StarRating rating={review.rating} />
                  <span className="review-date" style={{ fontSize: '0.75rem', color: 'var(--ink-3)' }}>{review.date}</span>
                </div>
              </div>
              <p className="review-comment" style={{ fontSize: '0.9rem', color: 'var(--ink)', lineHeight: 1.5, margin: '14px 0 6px 0' }}>
                &ldquo;{review.comment}&rdquo;
              </p>
              <span style={{ fontSize: '0.74rem', color: review.isModerated ? '#b91c1c' : '#15803d', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <HiOutlineCheckCircle /> {review.isModerated ? 'Moderated by Admin' : 'Verified Booking Review'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CustomerReviews;
