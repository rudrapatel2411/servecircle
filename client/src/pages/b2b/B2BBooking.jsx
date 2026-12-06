import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { HiOutlineCheckCircle } from 'react-icons/hi2';
import { createB2BWorkOrderApi, fetchB2BClientOverview } from '../../utils/b2bApi';
import '../Dashboard.css';
import './B2BPages.css';

const B2BBooking = () => {
  const navigate = useNavigate();
  const [locations, setLocations] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState(null);
  const [form, setForm] = useState({
    orgName: 'Green Valley Cooperative Housing Society',
    gstin: '',
    contactName: '',
    contactPhone: '',
    alternatePhone: '',
    serviceName: 'Campus Deep Cleaning & Hygiene Crew',
    categoryName: 'Cleaning & Hygiene',
    engagementType: 'ONE_TIME',
    locationLabel: 'All Towers & Common Campus',
    fullSiteAddress: '',
    pincode: '',
    executionDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    timeSlot: 'Morning (08:00 AM - 12:00 PM)',
    urgency: 'ROUTINE',
    workersRequired: 4,
    basePriceInr: 4500,
    notes: '',
  });

  useEffect(() => {
    fetchB2BClientOverview()
      .then((res) => {
        setLocations(res.locations || []);
        if (res.organization) {
          setForm((prev) => ({
            ...prev,
            orgName: res.organization.name || prev.orgName,
            gstin: res.organization.gstin || '',
            contactName: res.organization.contactName || '',
            contactPhone: res.organization.contactPhone || '',
            fullSiteAddress: res.organization.address || '',
            pincode: res.organization.pincode || '',
          }));
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const digits = String(form.contactPhone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter a valid 10-digit Contact Mobile Number.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await createB2BWorkOrderApi({
        serviceName: form.serviceName,
        categoryId: 'general',
        categoryName: form.categoryName,
        engagementType: form.engagementType,
        locationLabel: form.locationLabel,
        fullSiteAddress: form.fullSiteAddress,
        pincode: form.pincode || null,
        orgName: form.orgName,
        gstin: form.gstin || null,
        contactName: form.contactName,
        contactPhone: digits.slice(-10),
        alternatePhone: form.alternatePhone || null,
        executionDate: form.executionDate,
        timeSlot: form.timeSlot,
        urgency: form.urgency,
        workersRequired: Number(form.workersRequired) || 2,
        basePriceInr: Number(form.basePriceInr) || 4500,
        accessInstructions: form.notes || null,
      });
      setCreatedOrder(res.workOrder);
    } catch (err) {
      setError(err.message || 'Could not submit B2B work order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Bulk / Commercial Work Order Booking</h1>
          <p className="page-subtitle">Submit full site details, contact phone, and crew requirements directly to Admin Dispatch.</p>
        </div>
      </div>

      {createdOrder ? (
        <div className="b2b-card" style={{ maxWidth: '580px', textAlign: 'center', padding: '28px' }}>
          <HiOutlineCheckCircle style={{ fontSize: '3rem', color: '#16a34a', marginBottom: '10px' }} />
          <h2 style={{ margin: '0 0 8px' }}>Work Order {createdOrder.orderCode} Created!</h2>
          <p style={{ color: '#475569', marginBottom: '18px' }}>
            Admin Dispatch has received this request with POC {createdOrder.contactName} ({createdOrder.contactPhone}).
          </p>
          <div className="sc-actions-wrap" style={{ justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => setCreatedOrder(null)}>Create Another</button>
            <button className="btn btn-outline" onClick={() => navigate(-1)}>Back</button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="b2b-card" style={{ maxWidth: '860px' }}>
          {error && (
            <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '14px', fontWeight: 600 }}>
              {error}
            </div>
          )}
          <div className="b2b-form-grid">
            <div className="input-group">
              <label>Organization / Society Name *</label>
              <input type="text" required value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} />
            </div>
            <div className="input-group">
              <label>GSTIN (Optional)</label>
              <input type="text" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} />
            </div>
            <div className="input-group">
              <label>Site Contact Person *</label>
              <input type="text" required value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Primary Phone (+91) *</label>
              <input type="tel" required value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Service Needed *</label>
              <input type="text" required value={form.serviceName} onChange={(e) => setForm({ ...form, serviceName: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Tower / Campus Wing *</label>
              <select value={form.locationLabel} onChange={(e) => setForm({ ...form, locationLabel: e.target.value })}>
                {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                <option value="All Towers & Common Campus">All Towers & Common Campus</option>
              </select>
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Full Site Address *</label>
              <input type="text" required value={form.fullSiteAddress} onChange={(e) => setForm({ ...form, fullSiteAddress: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Workers Required</label>
              <input type="number" min={1} max={50} value={form.workersRequired} onChange={(e) => setForm({ ...form, workersRequired: Number(e.target.value) || 1 })} />
            </div>
            <div className="input-group">
              <label>Estimated Base Fee (₹)</label>
              <input type="number" min={0} value={form.basePriceInr} onChange={(e) => setForm({ ...form, basePriceInr: Number(e.target.value) || 0 })} />
            </div>
            <div className="input-group">
              <label>Execution Date *</label>
              <input type="date" required value={form.executionDate} onChange={(e) => setForm({ ...form, executionDate: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Shift Timing</label>
              <select value={form.timeSlot} onChange={(e) => setForm({ ...form, timeSlot: e.target.value })}>
                <option value="Morning (08:00 AM - 12:00 PM)">Morning (08:00 AM - 12:00 PM)</option>
                <option value="Afternoon (01:00 PM - 05:00 PM)">Afternoon (01:00 PM - 05:00 PM)</option>
                <option value="Full Day (09:00 AM - 06:00 PM)">Full Day (09:00 AM - 06:00 PM)</option>
              </select>
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Gate Entry & Safety Instructions</label>
              <textarea rows="2" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Work Order to Admin'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default B2BBooking;
