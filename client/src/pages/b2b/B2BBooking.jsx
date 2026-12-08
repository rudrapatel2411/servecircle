import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HiOutlineCheckCircle } from 'react-icons/hi2';
import { createB2BWorkOrderApi, fetchB2BClientOverview } from '../../utils/b2bApi';
import {
  B2B_CATEGORIES,
  B2B_SERVICES,
  calculateB2BPriceQuote,
  formatRateUnitSuffix,
} from '../../utils/b2bPricing';
import { getB2BServiceImage, B2B_IMAGE_FALLBACK } from '../../utils/serviceImages';
import '../Dashboard.css';
import './B2BPages.css';

const B2BBooking = () => {
  const navigate = useNavigate();
  const { state: routePrefill } = useLocation();
  const [locations, setLocations] = useState([]);
  const [hasActiveAmc, setHasActiveAmc] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState(null);

  const prefilledService =
    (routePrefill?.serviceId && B2B_SERVICES.find((s) => s.id === routePrefill.serviceId)) ||
    B2B_SERVICES[0];
  const defaultCategory =
    B2B_CATEGORIES.find((c) => c.id === prefilledService.categoryId) || B2B_CATEGORIES[0];

  const [form, setForm] = useState({
    orgName: 'Green Valley Cooperative Housing Society',
    gstin: '',
    contactName: '',
    contactPhone: '',
    alternatePhone: '',
    selectedServiceId: prefilledService.id,
    customServiceName: '',
    categoryId: defaultCategory.id,
    categoryName: defaultCategory.title,
    engagementType: routePrefill?.engagementType || (prefilledService.rateUnit === 'MONTHLY' ? 'MONTHLY_AMC' : 'ONE_TIME'),
    locationLabel: 'All Towers & Common Campus',
    fullSiteAddress: '',
    pincode: '',
    executionDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    timeSlot: routePrefill?.timeSlot || 'Morning (08:00 AM - 12:00 PM)',
    urgency: routePrefill?.urgency || 'ROUTINE',
    workersRequired: routePrefill?.workersRequired || prefilledService.includedWorkers,
    customBaseRateInr: 4500,
    notes: '',
  });

  useEffect(() => {
    fetchB2BClientOverview()
      .then((res) => {
        setLocations(res.locations || []);
        setHasActiveAmc((res.contracts || []).some((c) => c.status === 'ACTIVE'));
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

  const isCustomScope = form.selectedServiceId === '__CUSTOM__';
  const selectedSvc = !isCustomScope
    ? B2B_SERVICES.find((s) => s.id === form.selectedServiceId) || prefilledService
    : null;

  const quote = calculateB2BPriceQuote({
    serviceId: selectedSvc?.id || null,
    serviceName: selectedSvc ? selectedSvc.name : form.customServiceName || 'Custom Facility Work Order',
    workersRequired: form.workersRequired,
    engagementType: form.engagementType,
    urgency: form.urgency,
    timeSlot: form.timeSlot,
    hasActiveAmc,
    customBaseRateInr: isCustomScope ? form.customBaseRateInr : 0,
  });

  const handleSelectService = (val) => {
    if (val === '__CUSTOM__') {
      setForm((prev) => ({
        ...prev,
        selectedServiceId: '__CUSTOM__',
      }));
      return;
    }
    const svc = B2B_SERVICES.find((s) => s.id === val);
    if (!svc) return;
    const cat = B2B_CATEGORIES.find((c) => c.id === svc.categoryId);
    setForm((prev) => ({
      ...prev,
      selectedServiceId: svc.id,
      categoryId: svc.categoryId,
      categoryName: cat?.title || prev.categoryName,
      workersRequired: svc.includedWorkers,
      engagementType: svc.rateUnit === 'MONTHLY' ? 'MONTHLY_AMC' : prev.engagementType,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const digits = String(form.contactPhone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter a valid 10-digit Contact Mobile Number.');
      return;
    }
    if (isCustomScope && !form.customServiceName.trim()) {
      setError('Please describe the Custom Facility Service Name.');
      return;
    }
    setSubmitting(true);
    try {
      const cat = B2B_CATEGORIES.find((c) => c.id === form.categoryId);
      const res = await createB2BWorkOrderApi({
        serviceId: selectedSvc?.id || null,
        serviceName: selectedSvc ? selectedSvc.name : form.customServiceName.trim(),
        categoryId: form.categoryId || 'general',
        categoryName: cat?.title || form.categoryName,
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
        basePriceInr: isCustomScope ? Math.max(1200, Number(form.customBaseRateInr) || 1200) : undefined,
        accessInstructions: form.notes || null,
      });
      setCreatedOrder(res.workOrder);
    } catch (err) {
      setError(err.message || 'Could not submit B2B work order.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewPhoto = getB2BServiceImage(selectedSvc || form.categoryId, form.categoryId);

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Bulk / Commercial Work Order Booking</h1>
          <p className="page-subtitle">Select a standardized rate-card SKU or custom facility scope with transparent GST pricing.</p>
        </div>
      </div>

      {createdOrder ? (
        <div className="b2b-card" style={{ maxWidth: '580px', textAlign: 'center', padding: '28px' }}>
          <HiOutlineCheckCircle style={{ fontSize: '3rem', color: '#16a34a', marginBottom: '10px' }} />
          <h2 style={{ margin: '0 0 8px' }}>Work Order {createdOrder.orderCode} Created!</h2>
          <p style={{ color: '#475569', marginBottom: '12px' }}>
            Admin Dispatch has received <strong>{createdOrder.serviceName}</strong> with POC {createdOrder.contactName} ({createdOrder.contactPhone}).
          </p>
          <div style={{ background: '#f8fafc', borderRadius: '12px', padding: '12px 16px', marginBottom: '18px', fontSize: '0.9rem' }}>
            Total Payable (incl. 18% GST):{' '}
            <strong className="sc-tnum" style={{ color: '#16a34a' }}>
              ₹{(createdOrder.totalAmountInr || 0).toLocaleString('en-IN')}
            </strong>
          </div>
          <div className="sc-actions-wrap" style={{ justifyContent: 'center' }}>
            <button className="btn btn-primary" onClick={() => setCreatedOrder(null)}>Create Another</button>
            <button className="btn btn-outline" onClick={() => navigate('/b2b/history')}>Track in History</button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="b2b-card" style={{ maxWidth: '880px' }}>
          {error && (
            <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '14px', fontWeight: 600 }}>
              {error}
            </div>
          )}
          <div className="b2b-form-grid">
            <div className="b2b-booking-preview">
              <img
                src={previewPhoto}
                alt={selectedSvc?.name || 'B2B Service'}
                onError={(e) => { e.currentTarget.src = B2B_IMAGE_FALLBACK; }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase' }}>
                  {B2B_CATEGORIES.find((c) => c.id === form.categoryId)?.title || form.categoryName}
                </div>
                <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '1rem', marginTop: '2px' }}>
                  {selectedSvc ? selectedSvc.name : (form.customServiceName || 'Custom Facility Work Order')}
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                  {selectedSvc
                    ? `Base ₹${selectedSvc.baseRateInr.toLocaleString('en-IN')}${formatRateUnitSuffix(selectedSvc.rateUnit)} · Includes ${selectedSvc.includedWorkers} crew (+₹${selectedSvc.perExtraWorkerInr.toLocaleString('en-IN')}/extra)`
                    : 'Custom commercial scope (min ₹1,200 taxable base)'}
                </div>
              </div>
            </div>

            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Catalog Service Package *</label>
              <select value={form.selectedServiceId} onChange={(e) => handleSelectService(e.target.value)}>
                {B2B_CATEGORIES.map((cat) => (
                  <optgroup key={cat.id} label={cat.title}>
                    {B2B_SERVICES.filter((s) => s.categoryId === cat.id).map((svc) => (
                      <option key={svc.id} value={svc.id}>
                        {svc.name} — ₹{svc.baseRateInr.toLocaleString('en-IN')}{formatRateUnitSuffix(svc.rateUnit)} ({svc.includedWorkers} crew)
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="__CUSTOM__">+ Custom Facility Scope (Specify Details)</option>
              </select>
            </div>

            {isCustomScope && (
              <>
                <div className="input-group">
                  <label>Custom Service Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. STP Motor Rewinding & Panel Upgrade"
                    value={form.customServiceName}
                    onChange={(e) => setForm({ ...form, customServiceName: e.target.value })}
                  />
                </div>
                <div className="input-group">
                  <label>Custom Base Scope Estimate (₹ min 1,200)</label>
                  <input
                    type="number"
                    min={1200}
                    value={form.customBaseRateInr}
                    onChange={(e) => setForm({ ...form, customBaseRateInr: Math.max(1200, Number(e.target.value) || 1200) })}
                  />
                </div>
              </>
            )}

            <div className="input-group">
              <label>Organization / Society Name *</label>
              <input type="text" required value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} />
            </div>
            <div className="input-group">
              <label>GSTIN (Optional)</label>
              <input type="text" maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} />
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
              <label>Tower / Campus Wing *</label>
              <select value={form.locationLabel} onChange={(e) => setForm({ ...form, locationLabel: e.target.value })}>
                {locations.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                <option value="All Towers & Common Campus">All Towers & Common Campus</option>
              </select>
            </div>
            <div className="input-group">
              <label>Engagement Cycle *</label>
              <select value={form.engagementType} onChange={(e) => setForm({ ...form, engagementType: e.target.value })}>
                <option value="ONE_TIME">One-Time Work Order</option>
                <option value="MONTHLY_AMC">Monthly AMC (15% bundle savings)</option>
                <option value="QUARTERLY_AMC">Quarterly AMC (20% bundle savings)</option>
              </select>
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Full Site Address *</label>
              <input type="text" required value={form.fullSiteAddress} onChange={(e) => setForm({ ...form, fullSiteAddress: e.target.value })} />
            </div>
            <div className="input-group">
              <label>Workers Required</label>
              <input
                type="number"
                min={1}
                max={50}
                value={form.workersRequired}
                onChange={(e) => setForm({ ...form, workersRequired: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
              />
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
                <option value="Evening (05:00 PM - 08:00 PM)">Evening (05:00 PM - 08:00 PM)</option>
                <option value="Full Day (09:00 AM - 06:00 PM)">Full Day (09:00 AM - 06:00 PM) +20%</option>
                <option value="Night Shift (10:00 PM - 05:00 AM)">Night Shift (10:00 PM - 05:00 AM) +15%</option>
              </select>
            </div>
            <div className="input-group">
              <label>Priority / Urgency</label>
              <select value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value })}>
                <option value="ROUTINE">Scheduled Routine</option>
                <option value="HIGH_PRIORITY">High Priority (+15%)</option>
                <option value="EMERGENCY">Emergency Breakdown (+25%)</option>
              </select>
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Gate Entry & Safety Instructions</label>
              <textarea rows="2" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>

            <div className="b2b-price-breakdown">
              <div className="b2b-price-row">
                <span>Base Package ({quote.includedWorkers} crew included)</span>
                <span className="sc-tnum">₹{quote.basePackageInr.toLocaleString('en-IN')}</span>
              </div>
              {quote.extraCrewInr > 0 && (
                <div className="b2b-price-row">
                  <span>Extra Crew (+{quote.extraWorkersCount} × ₹{quote.perExtraWorkerInr.toLocaleString('en-IN')})</span>
                  <span className="sc-tnum">+₹{quote.extraCrewInr.toLocaleString('en-IN')}</span>
                </div>
              )}
              {quote.engagementMultiplier !== 1 && (
                <div className="b2b-price-row discount">
                  <span>{quote.engagementNote}</span>
                  <span className="sc-tnum">
                    {quote.tenureDiscountInr > 0 ? `Saved ₹${quote.tenureDiscountInr.toLocaleString('en-IN')}` : `${quote.engagementMultiplier}x`}
                  </span>
                </div>
              )}
              {quote.urgencySurchargeInr > 0 && (
                <div className="b2b-price-row surcharge">
                  <span>Priority / Emergency Dispatch (+{quote.urgencySurchargePct}%)</span>
                  <span className="sc-tnum">+₹{quote.urgencySurchargeInr.toLocaleString('en-IN')}</span>
                </div>
              )}
              {quote.shiftSurchargeInr > 0 && (
                <div className="b2b-price-row surcharge">
                  <span>Extended / Night Shift (+{quote.shiftSurchargePct}%)</span>
                  <span className="sc-tnum">+₹{quote.shiftSurchargeInr.toLocaleString('en-IN')}</span>
                </div>
              )}
              {quote.amcMemberDiscountInr > 0 && (
                <div className="b2b-price-row discount">
                  <span>Active AMC Member Benefit (-{quote.amcMemberDiscountPct}%)</span>
                  <span className="sc-tnum">-₹{quote.amcMemberDiscountInr.toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="b2b-price-row" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px' }}>
                <span>Taxable Subtotal + {quote.gstPct}% GST</span>
                <span className="sc-tnum">₹{quote.taxableSubtotalInr.toLocaleString('en-IN')} + ₹{quote.gstAmountInr.toLocaleString('en-IN')}</span>
              </div>
              <div className="b2b-price-total">
                <span>Total Payable (Authoritative Quote)</span>
                <span className="sc-tnum">₹{quote.totalAmountInr.toLocaleString('en-IN')}</span>
              </div>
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
