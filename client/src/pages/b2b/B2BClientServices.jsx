import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineSparkles,
  HiOutlineWrenchScrewdriver,
  HiOutlineShieldCheck,
  HiOutlineHomeModern,
  HiOutlineXMark,
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineMapPin,
  HiOutlineUserGroup,
  HiOutlineArrowRight,
  HiOutlinePhone,
} from 'react-icons/hi2';
import { MdOutlinePestControl, MdOutlineAcUnit, MdOutlinePark, MdOutlineRecycling } from 'react-icons/md';
import { createB2BWorkOrderApi, fetchB2BCatalogApi, fetchB2BClientOverview, quoteB2BWorkOrderApi } from '../../utils/b2bApi';
import {
  B2B_SERVICES,
  calculateB2BPriceQuote,
  formatRateUnitSuffix,
} from '../../utils/b2bPricing';
import {
  B2B_IMAGE_FALLBACK,
  getB2BCategoryImage,
  getB2BServiceImage,
} from '../../utils/serviceImages';
import '../Dashboard.css';
import './B2BPages.css';

const B2BClientServices = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [activeCategory, setActiveCategory] = useState(null);
  const [bookingModal, setBookingModal] = useState(null);
  const [confirmedModal, setConfirmedModal] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [locations, setLocations] = useState([]);
  const [orgProfile, setOrgProfile] = useState(null);
  const [catalogServices, setCatalogServices] = useState(B2B_SERVICES);
  const [hasActiveAmc, setHasActiveAmc] = useState(false);
  const [serverQuote, setServerQuote] = useState(null);

  const [form, setForm] = useState({
    orgName: 'Green Valley Cooperative Housing Society',
    gstin: '',
    locationId: '',
    locationLabel: '',
    fullSiteAddress: '',
    pincode: '',
    contactName: '',
    contactPhone: '',
    alternatePhone: '',
    engagementType: 'ONE_TIME',
    date: new Date(Date.now() + 86400000).toISOString().split('T')[0],
    timeSlot: 'Morning (08:00 AM - 12:00 PM)',
    urgency: 'ROUTINE',
    workersRequired: 4,
    notes: '',
  });

  useEffect(() => {
    let cancelled = false;
    fetchB2BCatalogApi()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.services) && res.services.length > 0) {
          setCatalogServices(res.services);
        }
      })
      .catch(() => {});

    fetchB2BClientOverview()
      .then((res) => {
        if (cancelled) return;
        const org = res.organization;
        setOrgProfile(org || null);
        setLocations(res.locations || []);
        setHasActiveAmc((res.contracts || []).some((c) => c.status === 'ACTIVE'));
        if (org) {
          setForm((prev) => ({
            ...prev,
            orgName: org.name || prev.orgName,
            gstin: org.gstin || prev.gstin,
            fullSiteAddress: org.address || prev.fullSiteAddress,
            pincode: org.pincode || prev.pincode,
            contactName: org.contactName || prev.contactName,
            contactPhone: org.contactPhone || prev.contactPhone,
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!bookingModal) {
      setServerQuote(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      quoteB2BWorkOrderApi({
        serviceId: bookingModal.id,
        serviceName: bookingModal.name,
        categoryId: activeCategory || bookingModal.categoryId,
        workersRequired: Number(form.workersRequired) || bookingModal.includedWorkers || 2,
        engagementType: form.engagementType,
        urgency: form.urgency,
        timeSlot: form.timeSlot,
      })
        .then((res) => {
          if (!cancelled && res?.quote) {
            setServerQuote(res.quote);
            if (typeof res.hasActiveAmc === 'boolean') {
              setHasActiveAmc(res.hasActiveAmc);
            }
          }
        })
        .catch(() => {});
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bookingModal, activeCategory, form.workersRequired, form.engagementType, form.urgency, form.timeSlot]);

  const categories = [
    { id: 'cleaning', title: t('b2bClient.services.categories.cleaning', 'Cleaning & Hygiene'), desc: t('b2bClient.services.categories.cleaningDesc', 'Staircase, water tanks, basement parking & deep cleaning.'), icon: HiOutlineSparkles, color: '#3b82f6', mappedCategory: 'cleaning' },
    { id: 'pest', title: t('b2bClient.services.categories.pestControl', 'Pest & Vector Control'), desc: t('b2bClient.services.categories.pestControlDesc', 'Basement fogging, termite barriers & drain treatment.'), icon: MdOutlinePestControl, color: '#ef4444', mappedCategory: 'cleaning' },
    { id: 'maintenance', title: t('b2bClient.services.categories.maintenance', 'Repairs & Maintenance'), desc: t('b2bClient.services.categories.maintenanceDesc', 'Plumbing mainlines, electrical transformers & pumps.'), icon: HiOutlineWrenchScrewdriver, color: '#f59e0b', mappedCategory: 'home-repairs' },
    { id: 'ac', title: t('b2bClient.services.categories.acAppliance', 'AC & Chiller Plants'), desc: t('b2bClient.services.categories.acApplianceDesc', 'Clubhouse central plants, cassette units & duct clean.'), icon: MdOutlineAcUnit, color: '#06b6d4', mappedCategory: 'home-repairs' },
    { id: 'security', title: t('b2bClient.services.categories.security', 'Security & Automation'), desc: t('b2bClient.services.categories.securityDesc', 'CCTV networks, boom barrier RFID & guard shifts.'), icon: HiOutlineShieldCheck, color: '#6366f1', mappedCategory: 'society-management' },
    { id: 'garden', title: t('b2bClient.services.categories.garden', 'Garden & Landscaping'), desc: t('b2bClient.services.categories.gardenDesc', 'Lawn care, tree pruning, arborist & sprinkler systems.'), icon: MdOutlinePark, color: '#10b981', mappedCategory: 'garden-outdoor' },
    { id: 'common', title: t('b2bClient.services.categories.commonArea', 'Common Area Facilities'), desc: t('b2bClient.services.categories.commonAreaDesc', 'Pool chlorination, solar wash, play area safety audit.'), icon: HiOutlineHomeModern, color: '#8b5cf6', mappedCategory: 'society-management' },
    { id: 'waste', title: t('b2bClient.services.categories.waste', 'Waste & E-Waste'), desc: t('b2bClient.services.categories.wasteDesc', 'Garbage chute descaling, compost pit & bulk hauling.'), icon: MdOutlineRecycling, color: '#14b8a6', mappedCategory: 'cleaning' },
  ];

  const servicesByCategory = catalogServices.reduce((acc, svc) => {
    if (!acc[svc.categoryId]) acc[svc.categoryId] = [];
    acc[svc.categoryId].push(svc);
    return acc;
  }, {});

  const openModalForService = (svc) => {
    const isAmc = svc.rateUnit === 'MONTHLY' || svc.rateUnit === 'ANNUAL';
    setFormError('');
    setServerQuote(null);
    setForm((prev) => ({
      ...prev,
      workersRequired: Math.max(1, Math.min(25, svc.includedWorkers || 2)),
      engagementType: isAmc ? 'MONTHLY_AMC' : 'ONE_TIME',
      locationLabel: prev.locationLabel || locations[0]?.name || 'All Towers & Common Campus',
    }));
    setBookingModal(svc);
  };

  const clientQuote = bookingModal
    ? calculateB2BPriceQuote({
        serviceId: bookingModal.id,
        serviceName: bookingModal.name,
        workersRequired: form.workersRequired,
        engagementType: form.engagementType,
        urgency: form.urgency,
        timeSlot: form.timeSlot,
        hasActiveAmc,
      })
    : null;

  const activeQuote =
    serverQuote &&
    serverQuote.serviceId === bookingModal?.id &&
    serverQuote.workersRequested === Number(form.workersRequired) &&
    serverQuote.engagementType === form.engagementType
      ? serverQuote
      : clientQuote;

  const handleBook = async (e) => {
    e.preventDefault();
    setFormError('');
    const digitsPhone = String(form.contactPhone || '').replace(/\D/g, '');
    if (digitsPhone.length < 10) {
      setFormError('Please enter a valid 10-digit Site Contact Phone Number.');
      return;
    }
    if (!form.locationLabel || !form.fullSiteAddress.trim() || !form.contactName.trim() || !form.date || !bookingModal) {
      setFormError('Please fill all required Society, Site Address, Contact Name, and Date fields.');
      return;
    }

    setIsSubmitting(true);
    try {
      const activeCat = categories.find((c) => c.id === activeCategory);
      const matchedLoc = locations.find((l) => l.name === form.locationLabel);

      const res = await createB2BWorkOrderApi({
        locationId: matchedLoc?.id || null,
        serviceId: bookingModal.id,
        serviceName: bookingModal.name,
        categoryId: activeCategory || bookingModal.categoryId || 'general',
        categoryName: activeCat?.title || 'Facility Operations',
        engagementType: form.engagementType,
        locationLabel: form.locationLabel,
        fullSiteAddress: form.fullSiteAddress.trim(),
        pincode: form.pincode.trim() || null,
        orgName: form.orgName.trim() || orgProfile?.name || 'Enterprise Society',
        gstin: form.gstin.trim() || null,
        contactName: form.contactName.trim(),
        contactPhone: digitsPhone.slice(-10),
        alternatePhone: form.alternatePhone.trim() || null,
        executionDate: form.date,
        timeSlot: form.timeSlot,
        urgency: form.urgency,
        workersRequired: Number(form.workersRequired) || bookingModal.includedWorkers || 2,
        accessInstructions: form.notes.trim() || null,
      });

      setConfirmedModal({
        ...res.workOrder,
        serviceId: bookingModal.id,
        priceBreakdown: res.priceBreakdown || activeQuote,
      });
      setBookingModal(null);
    } catch (err) {
      setFormError(err.message || 'Could not dispatch work order. Please check details and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('b2bClient.services.title', 'Society Work Orders & Services')}</h1>
          <p className="page-subtitle">{t('b2bClient.services.subtitle', 'Book campus-wide maintenance, facility operations & verified technician teams.')}</p>
        </div>
        {hasActiveAmc && (
          <span
            style={{
              background: '#dcfce7',
              color: '#166534',
              border: '1px solid #86efac',
              borderRadius: '999px',
              padding: '6px 14px',
              fontSize: '0.78rem',
              fontWeight: 800,
              whiteSpace: 'nowrap',
            }}
          >
            Active AMC Member · 5% Off Work Orders
          </span>
        )}
      </div>

      {!activeCategory ? (
        <div className="sc-auto-grid" style={{ marginTop: '16px' }}>
          {categories.map((cat) => {
            const count = (servicesByCategory[cat.id] || []).length;
            return (
              <div
                key={cat.id}
                className="b2b-card b2b-cat-card sc-smooth-zoom"
                style={{ borderTop: `4px solid ${cat.color}` }}
                onClick={() => setActiveCategory(cat.id)}
              >
                <div className="b2b-cat-media">
                  <img
                    src={getB2BCategoryImage(cat.id)}
                    alt={cat.title}
                    loading="lazy"
                    onError={(e) => { e.currentTarget.src = B2B_IMAGE_FALLBACK; }}
                  />
                  <div className="b2b-media-scrim" />
                  <span className="b2b-media-badge-right">{count} Rate Cards</span>
                  <div className="b2b-cat-icon-float" style={{ color: cat.color }}>
                    <cat.icon />
                  </div>
                </div>
                <div className="b2b-cat-body">
                  <div>
                    <h3 style={{ fontSize: '1.08rem', color: '#0f172a', margin: '0 0 6px' }}>{cat.title}</h3>
                    <p style={{ fontSize: '0.84rem', color: '#64748b', lineHeight: '1.5', margin: 0 }}>{cat.desc}</p>
                  </div>
                  <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: cat.color, fontWeight: 700, fontSize: '0.84rem' }}>
                    <span>View Rate Card & Book</span>
                    <HiOutlineArrowRight />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
            <button className="btn btn-outline" onClick={() => setActiveCategory(null)}>
              ← Back to Service Categories
            </button>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
              {categories.find((c) => c.id === activeCategory)?.title} Rate Card
            </h2>
          </div>

          <div className="sc-auto-grid-wide">
            {(servicesByCategory[activeCategory] || []).map((svc) => (
              <div key={svc.id} className="b2b-card b2b-svc-card">
                <div className="b2b-svc-media">
                  <img
                    src={getB2BServiceImage(svc, activeCategory)}
                    alt={svc.name}
                    loading="lazy"
                    onError={(e) => { e.currentTarget.src = B2B_IMAGE_FALLBACK; }}
                  />
                  <div className="b2b-media-scrim" />
                  <span className="b2b-media-badge">
                    {svc.rateUnit === 'MONTHLY' ? 'Monthly Retainer' : svc.rateUnit === 'ANNUAL' ? 'Annual AMC' : 'Per Visit'}
                  </span>
                  <span className="b2b-media-badge-right">
                    <HiOutlineClock style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                    {svc.durationLabel}
                  </span>
                </div>
                <div className="b2b-svc-body">
                  <div>
                    <h3 style={{ fontSize: '1.04rem', color: '#0f172a', margin: '0 0 8px', lineHeight: 1.38 }}>{svc.name}</h3>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '4px', flexWrap: 'wrap' }}>
                      <span className="sc-tnum" style={{ fontSize: '1.42rem', fontWeight: 800, color: '#1e40af' }}>
                        ₹{svc.baseRateInr.toLocaleString('en-IN')}
                      </span>
                      <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>
                        {formatRateUnitSuffix(svc.rateUnit)}
                      </span>
                      <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 600 }}>+ 18% GST</span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '12px' }}>
                      Includes {svc.includedWorkers} crew · +₹{svc.perExtraWorkerInr.toLocaleString('en-IN')}/extra worker
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px', fontSize: '0.78rem', color: '#475569' }}>
                      <span style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <HiOutlineUserGroup /> {svc.defaultCrewLabel}
                      </span>
                      {hasActiveAmc && (
                        <span style={{ background: '#dcfce7', color: '#166534', padding: '4px 10px', borderRadius: '999px', fontWeight: 700 }}>
                          -5% AMC Rate
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    className="btn btn-primary"
                    style={{ width: '100%', padding: '11px', fontSize: '0.92rem', fontWeight: 700 }}
                    onClick={() => openModalForService(svc)}
                  >
                    Book & Send to Admin Dispatch
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Fixed-Viewport Real-Market B2B Booking Modal (Portaled) ───────────── */}
      {bookingModal && createPortal(
        <div
          className="b2b-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule B2B Work Order"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBookingModal(null);
          }}
        >
          <div className="b2b-modal-content">
            <div className="b2b-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <img
                  src={getB2BServiceImage(bookingModal, activeCategory)}
                  alt={bookingModal.name}
                  onError={(e) => { e.currentTarget.src = B2B_IMAGE_FALLBACK; }}
                  style={{ width: '54px', height: '54px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0, border: '1px solid #e2e8f0' }}
                />
                <div style={{ minWidth: 0 }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    B2B Work Order Dispatch · {bookingModal.durationLabel}
                  </span>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', margin: '3px 0 0', lineHeight: 1.25 }}>
                    {bookingModal.name}
                  </h2>
                </div>
              </div>
              <button type="button" className="b2b-modal-close" onClick={() => setBookingModal(null)} aria-label="Close booking dialog">
                <HiOutlineXMark />
              </button>
            </div>

            <form id="b2b-work-order-form" onSubmit={handleBook} className="b2b-modal-body">
              {formError && (
                <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '10px', padding: '10px 12px', fontSize: '0.84rem', fontWeight: 600, marginBottom: '14px' }}>
                  {formError}
                </div>
              )}

              <div className="b2b-form-grid">
                <div className="b2b-form-section-title">1. Organization & Billing Details</div>

                <div className="input-group">
                  <label>Society / Organization Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Green Valley Co-op Society"
                    value={form.orgName}
                    onChange={(e) => setForm({ ...form, orgName: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>GSTIN (Optional for Tax Invoice)</label>
                  <input
                    type="text"
                    maxLength={15}
                    placeholder="e.g. 24AABCG1234F1Z5"
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                  />
                </div>

                <div className="b2b-form-section-title">2. Site Contact & Verified Phone</div>

                <div className="input-group">
                  <label>Site Contact Person (POC) *</label>
                  <input
                    type="text"
                    required
                    placeholder="Manager / Supervisor Name"
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>Primary Contact Mobile (+91) *</label>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    maxLength={13}
                    placeholder="10-digit mobile number"
                    value={form.contactPhone}
                    onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>Alternate / Security Gate Phone</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={13}
                    placeholder="Optional backup number"
                    value={form.alternatePhone}
                    onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>Tower / Wing / Block *</label>
                  <select
                    required
                    value={form.locationLabel}
                    onChange={(e) => setForm({ ...form, locationLabel: e.target.value })}
                  >
                    <option value="">-- Select Site Wing --</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.name}>{loc.name}</option>
                    ))}
                    <option value="All Towers & Common Campus">All Towers & Common Campus</option>
                    <option value="Clubhouse & Amenity Zone">Clubhouse & Amenity Zone</option>
                    <option value="Basement Parking & Utility Room">Basement Parking & Utility Room</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Full Site Address & Landmark *</label>
                  <input
                    type="text"
                    required
                    placeholder="Road, Area, Landmark, City"
                    value={form.fullSiteAddress}
                    onChange={(e) => setForm({ ...form, fullSiteAddress: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>Area Pincode</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="e.g. 380015"
                    value={form.pincode}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                  />
                </div>

                <div className="b2b-form-section-title">3. Schedule, Crew & Scope</div>

                <div className="input-group">
                  <label>Engagement / Billing Type *</label>
                  <select
                    value={form.engagementType}
                    onChange={(e) => setForm({ ...form, engagementType: e.target.value })}
                  >
                    <option value="ONE_TIME">One-Time Work Order</option>
                    <option value="MONTHLY_AMC">Monthly AMC (Save 15% on visits)</option>
                    <option value="QUARTERLY_AMC">Quarterly AMC (Save 20% on visits)</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Required Workers ({bookingModal.includedWorkers} included) *</label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    required
                    value={form.workersRequired}
                    onChange={(e) => setForm({ ...form, workersRequired: Math.max(1, Math.min(25, Number(e.target.value) || 1)) })}
                  />
                </div>

                <div className="input-group">
                  <label>Execution Date *</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </div>

                <div className="input-group">
                  <label>Preferred Shift / Timing *</label>
                  <select
                    value={form.timeSlot}
                    onChange={(e) => setForm({ ...form, timeSlot: e.target.value })}
                  >
                    <option value="Morning (08:00 AM - 12:00 PM)">Morning (08:00 AM - 12:00 PM)</option>
                    <option value="Afternoon (01:00 PM - 05:00 PM)">Afternoon (01:00 PM - 05:00 PM)</option>
                    <option value="Evening (05:00 PM - 08:00 PM)">Evening (05:00 PM - 08:00 PM)</option>
                    <option value="Full Day (09:00 AM - 06:00 PM)">Full Day (09:00 AM - 06:00 PM) +20%</option>
                    <option value="Night Shift (10:00 PM - 05:00 AM)">Night Shift (10:00 PM - 05:00 AM) +15%</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Priority / Urgency *</label>
                  <select
                    value={form.urgency}
                    onChange={(e) => setForm({ ...form, urgency: e.target.value })}
                  >
                    <option value="ROUTINE">Scheduled Routine</option>
                    <option value="HIGH_PRIORITY">High Priority (Within 4 hrs · +15%)</option>
                    <option value="EMERGENCY">Emergency Breakdown (+25%)</option>
                  </select>
                </div>

                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Gate Entry, Lift Access & PPE / Scope Notes</label>
                  <textarea
                    rows="2"
                    placeholder="e.g. Report to Gate 2 Security; bring high-pressure jet machine; freight lift available till 5 PM."
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </div>

                {activeQuote && (
                  <div className="b2b-price-breakdown">
                    <div className="b2b-price-row">
                      <span>Base Package ({activeQuote.includedWorkers} crew included)</span>
                      <span className="sc-tnum">₹{activeQuote.basePackageInr.toLocaleString('en-IN')}</span>
                    </div>
                    {activeQuote.extraCrewInr > 0 && (
                      <div className="b2b-price-row">
                        <span>Extra Crew (+{activeQuote.extraWorkersCount} × ₹{activeQuote.perExtraWorkerInr.toLocaleString('en-IN')})</span>
                        <span className="sc-tnum">+₹{activeQuote.extraCrewInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {activeQuote.workersRequested < activeQuote.includedWorkers && (
                      <div className="b2b-price-row">
                        <span>Reduced Crew Floor ({activeQuote.workersRequested}/{activeQuote.includedWorkers} crew · 75% min)</span>
                        <span className="sc-tnum">₹{activeQuote.singleExecutionCostInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {activeQuote.engagementMultiplier !== 1 && (
                      <div className="b2b-price-row discount">
                        <span>{activeQuote.engagementNote}</span>
                        <span className="sc-tnum">
                          {activeQuote.tenureDiscountInr > 0 ? `Saved ₹${activeQuote.tenureDiscountInr.toLocaleString('en-IN')}` : `${activeQuote.engagementMultiplier}x`}
                        </span>
                      </div>
                    )}
                    {activeQuote.urgencySurchargeInr > 0 && (
                      <div className="b2b-price-row surcharge">
                        <span>Urgency Dispatch (+{activeQuote.urgencySurchargePct}%)</span>
                        <span className="sc-tnum">+₹{activeQuote.urgencySurchargeInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {activeQuote.shiftSurchargeInr > 0 && (
                      <div className="b2b-price-row surcharge">
                        <span>Shift Surcharge (+{activeQuote.shiftSurchargePct}%)</span>
                        <span className="sc-tnum">+₹{activeQuote.shiftSurchargeInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {activeQuote.amcMemberDiscountInr > 0 && (
                      <div className="b2b-price-row discount">
                        <span>Active AMC Org Discount (-{activeQuote.amcMemberDiscountPct}%)</span>
                        <span className="sc-tnum">-₹{activeQuote.amcMemberDiscountInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    <div className="b2b-price-row" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px' }}>
                      <span>Taxable Subtotal + {activeQuote.gstPct}% GST</span>
                      <span className="sc-tnum">
                        ₹{activeQuote.taxableSubtotalInr.toLocaleString('en-IN')} + ₹{activeQuote.gstAmountInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="b2b-price-total">
                      <span>Total Payable (Authoritative Quote)</span>
                      <span className="sc-tnum">₹{activeQuote.totalAmountInr.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                )}
              </div>
            </form>

            <div className="b2b-modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setBookingModal(null)}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="b2b-work-order-form"
                className="btn btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Submitting to Admin...' : 'Confirm & Send to Admin'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Confirmation Modal (Portaled) ───────────────────────────────────────── */}
      {confirmedModal && createPortal(
        <div className="b2b-modal-overlay" role="dialog" aria-modal="true" aria-label="Work order confirmation">
          <div className="b2b-modal-content" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <div className="b2b-modal-body" style={{ padding: '26px 22px' }}>
              <img
                src={getB2BServiceImage(confirmedModal.serviceId || confirmedModal.categoryId, confirmedModal.categoryId)}
                alt={confirmedModal.serviceName}
                onError={(e) => { e.currentTarget.src = B2B_IMAGE_FALLBACK; }}
                style={{ width: '100%', height: '132px', objectFit: 'cover', borderRadius: '12px', marginBottom: '14px' }}
              />
              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '50%',
                  background: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '2rem',
                  margin: '0 auto 12px',
                }}
              >
                <HiOutlineCheckCircle />
              </div>

              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                Work Order Sent to Admin!
              </h2>
              <p style={{ color: '#64748b', fontSize: '0.86rem', marginBottom: '16px' }}>
                Admin Operations has received your request for <strong>{confirmedModal.orgNameSnapshot}</strong> and will assign verified specialists shortly.
              </p>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '14px', textAlign: 'left', marginBottom: '18px', fontSize: '0.84rem', display: 'grid', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: '#64748b' }}>Work Order Code:</span>
                  <strong>{confirmedModal.orderCode}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: '#64748b' }}>Service:</span>
                  <strong style={{ color: '#1e40af', textAlign: 'right' }}>{confirmedModal.serviceName}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: '#64748b' }}><HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> Site / Wing:</span>
                  <span style={{ textAlign: 'right' }}>{confirmedModal.locationLabel}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: '#64748b' }}><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Site POC:</span>
                  <span>{confirmedModal.contactName} ({confirmedModal.contactPhone})</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: '#64748b' }}>Subtotal + 18% GST:</span>
                  <span className="sc-tnum">
                    ₹{(confirmedModal.basePriceInr || 0).toLocaleString('en-IN')} + ₹{(confirmedModal.gstAmountInr || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', paddingTop: '8px', borderTop: '1px dashed #cbd5e1' }}>
                  <span style={{ color: '#64748b' }}>Total (incl. 18% GST):</span>
                  <strong className="sc-tnum" style={{ color: '#16a34a' }}>₹{(confirmedModal.totalAmountInr || 0).toLocaleString('en-IN')}</strong>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setConfirmedModal(null);
                    navigate('/b2b/history');
                  }}
                >
                  Track Live in Service History
                </button>
                <button
                  className="btn btn-outline"
                  style={{ width: '100%' }}
                  onClick={() => setConfirmedModal(null)}
                >
                  Book Another Service
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default B2BClientServices;
