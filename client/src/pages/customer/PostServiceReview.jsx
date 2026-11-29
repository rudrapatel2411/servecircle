import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
  HiOutlinePrinter,
  HiOutlineStar,
  HiOutlineSparkles,
} from 'react-icons/hi2';
import {
  fetchBookingInvoice,
  fetchCustomerBookingById,
  submitBookingReview,
} from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';

const TIP_OPTIONS = [0, 20, 50, 100];

export default function PostServiceReview() {
  const { bookingId } = useParams();
  const [booking, setBooking] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [tipAmount, setTipAmount] = useState(0);
  const [customTip, setCustomTip] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  const loadData = async () => {
    if (!bookingId) return;
    try {
      const [bk, inv] = await Promise.all([
        fetchCustomerBookingById(bookingId),
        fetchBookingInvoice(bookingId),
      ]);
      setBooking(bk);
      setInvoice(inv);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load booking review & invoice');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [bookingId]);

  const effectiveTip = customTip.trim() !== '' ? Math.max(0, parseInt(customTip, 10) || 0) : tipAmount;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!booking) return;
    setSubmitting(true);
    try {
      await submitBookingReview(booking.id, rating, comment.trim(), effectiveTip);
      setToast('Thank you! Review and tip submitted successfully.');
      await loadData();
    } catch (err) {
      setToast(err.message || 'Could not submit review');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="page-content" style={{ maxWidth: '880px', margin: '0 auto' }}>
        <div className="sc-card" style={{ padding: '28px', textAlign: 'center' }}>Loading review & tax invoice...</div>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="page-content" style={{ maxWidth: '880px', margin: '0 auto' }}>
        <div className="sc-card" style={{ padding: '28px', textAlign: 'center' }}>
          <h3>Unable to load review</h3>
          <p style={{ color: '#64748b' }}>{error || 'Booking not found'}</p>
          <Link to="/customer/bookings" className="btn btn-primary">Back to Bookings</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content" style={{ maxWidth: '900px', margin: '0 auto', paddingBottom: '80px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <Link to="/customer/bookings" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--blue)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <HiOutlineArrowLeft /> Back to My Bookings
          </Link>
          <h1 className="page-title" style={{ marginTop: '4px' }}>Service Review & Tax Invoice</h1>
          <p className="page-subtitle">
            {booking.service?.name} · <strong>{booking.bookingCode}</strong>
          </p>
        </div>
        <button type="button" onClick={() => window.print()} className="btn btn-outline">
          <HiOutlinePrinter /> Print / Save Tax Invoice
        </button>
      </div>

      {toast && (
        <div className="sc-card" style={{ padding: '12px 16px', marginBottom: '16px', background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', fontWeight: 700 }}>
          {toast}
        </div>
      )}

      {/* Customer Review & Tip Card */}
      <div className="sc-card" style={{ padding: '24px', borderRadius: '20px', marginBottom: '20px' }}>
        <h2 style={{ margin: '0 0 12px 0', fontSize: '1.15rem', fontWeight: 800 }}>
          Rate Your Specialist {booking.assignedWorker?.user?.fullName ? `— ${booking.assignedWorker.user.fullName}` : ''}
        </h2>

        {booking.review ? (
          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '16px', color: '#166534' }}>
            <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
              <HiOutlineCheckCircle /> Review Submitted ({booking.review.rating}/5 ★)
              {booking.review.tipAmount > 0 && ` · Tip: ₹${booking.review.tipAmount}`}
            </div>
            <div style={{ fontSize: '0.9rem' }}>{booking.review.comment || 'No written comment.'}</div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label className="form-label">Star Rating</label>
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '10px',
                      border: `1.5px solid ${rating >= star ? '#f59e0b' : '#cbd5e1'}`,
                      background: rating >= star ? '#fef3c7' : '#ffffff',
                      color: rating >= star ? '#b45309' : '#64748b',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <HiOutlineStar /> {star}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="form-label">
                <HiOutlineSparkles style={{ verticalAlign: 'middle' }} /> Optional Tip for Specialist (100% goes to worker)
              </label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px', alignItems: 'center' }}>
                {TIP_OPTIONS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => { setTipAmount(amt); setCustomTip(''); }}
                    className={`btn btn-sm ${customTip === '' && tipAmount === amt ? 'btn-primary' : 'btn-outline'}`}
                  >
                    {amt === 0 ? 'No Tip' : `₹${amt}`}
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  max={10000}
                  className="form-input"
                  style={{ maxWidth: '140px' }}
                  placeholder="Custom ₹"
                  value={customTip}
                  onChange={(e) => setCustomTip(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="form-label">Your Experience</label>
              <textarea
                rows={3}
                className="form-input"
                placeholder="Share punctuality, workmanship, and cleanliness feedback..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>

            <button type="submit" disabled={submitting} className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
              {submitting ? 'Submitting...' : `Submit Review${effectiveTip > 0 ? ` & ₹${effectiveTip} Tip` : ''}`}
            </button>
          </form>
        )}
      </div>

      {/* Printable GST Tax Invoice */}
      {invoice && (
        <div className="sc-card" style={{ padding: '24px', borderRadius: '20px', background: '#ffffff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', borderBottom: '1px solid #e2e8f0', paddingBottom: '14px', marginBottom: '16px' }}>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#1E40AF', textTransform: 'uppercase' }}>ServeCircle Tax Invoice</div>
              <h3 style={{ margin: '4px 0 0 0', fontSize: '1.2rem', fontWeight: 900 }}>{invoice.invoiceNumber}</h3>
              <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                Issued: {new Date(invoice.issuedAt).toLocaleString('en-IN')}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '0.84rem' }}>
              <div><strong>Customer:</strong> {invoice.customer?.fullName}</div>
              <div><strong>Address:</strong> {invoice.address}</div>
              {invoice.worker && (
                <div><strong>Specialist:</strong> {invoice.worker.fullName} ({invoice.worker.workerCode})</div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{invoice.serviceName} ({invoice.serviceTier})</span>
              <strong>₹{invoice.lineItems.baseAmount}</strong>
            </div>
            {invoice.lineItems.requirementsDelta > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Additional Requirements</span>
                <strong>₹{invoice.lineItems.requirementsDelta}</strong>
              </div>
            )}
            {invoice.lineItems.extraWorkAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Approved Extra-Work Quotation</span>
                <strong>₹{invoice.lineItems.extraWorkAmount}</strong>
              </div>
            )}
            {invoice.lineItems.visitingFeeAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
                <span>Platform Visiting Fee</span>
                <strong>₹{invoice.lineItems.visitingFeeAmount}</strong>
              </div>
            )}
            {invoice.lineItems.discountAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                <span>Plan Discount</span>
                <strong>-₹{invoice.lineItems.discountAmount}</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Platform Convenience & GST (incl. ₹{invoice.lineItems.gstIncludedInFee} GST)</span>
              <strong>₹{invoice.lineItems.platformFee}</strong>
            </div>
            {invoice.lineItems.tipAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1E40AF' }}>
                <span>Specialist Tip</span>
                <strong>₹{invoice.lineItems.tipAmount}</strong>
              </div>
            )}
            <div style={{ borderTop: '2px solid #0f172a', marginTop: '8px', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', fontSize: '1.15rem', fontWeight: 900 }}>
              <span>Grand Total ({invoice.paymentStatus})</span>
              <span>₹{invoice.lineItems.grandTotal}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
