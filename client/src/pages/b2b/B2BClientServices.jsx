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
import { createB2BWorkOrderApi, fetchB2BClientOverview } from '../../utils/b2bApi';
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
    fetchB2BClientOverview()
      .then((res) => {
        if (cancelled) return;
        const org = res.organization;
        setOrgProfile(org || null);
        setLocations(res.locations || []);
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

  const servicesData = {
    cleaning: [
      { id: 'c1', name: 'Lobby & Staircase High-Pressure Wash', price: 4500, time: '3-4 hrs', defaultCrew: '4 Workers' },
      { id: 'c2', name: 'Basement Parking Machine Scrubbing', price: 6500, time: '4 hrs', defaultCrew: '4 Workers' },
      { id: 'c3', name: 'Overhead & Underground Water Tank Disinfection', price: 8000, time: '1 day', defaultCrew: '5 Workers' },
      { id: 'c4', name: 'Monthly Campus Hygiene AMC (All Towers)', price: 18000, time: 'Monthly AMC', defaultCrew: 'Dedicated Crew' },
      { id: 'c5', name: 'Clubhouse & Multipurpose Hall Deep Clean', price: 5500, time: '5 hrs', defaultCrew: '4 Workers' },
      { id: 'c6', name: 'Society Glass Facade & Window Wash', price: 7000, time: '6 hrs', defaultCrew: '3 Workers' },
    ],
    pest: [
      { id: 'p1', name: 'Basement & Drain Fogging (Mosquito Larvicide)', price: 1800, time: '2 hrs', defaultCrew: '2 Workers' },
      { id: 'p2', name: 'Cockroach & Rodent Control (Pillars & Shafts)', price: 2500, time: '3 hrs', defaultCrew: '3 Workers' },
      { id: 'p3', name: 'Subterranean Termite Barrier Injections', price: 5500, time: '4 hrs', defaultCrew: '3 Workers' },
      { id: 'p4', name: 'Garden Bed Pest & Ant Shield Treatment', price: 1500, time: '1 hr', defaultCrew: '2 Workers' },
      { id: 'p5', name: 'Quarterly Full-Campus Disinfestation AMC', price: 12000, time: 'Annual AMC', defaultCrew: 'Specialist Crew' },
    ],
    maintenance: [
      { id: 'm1', name: 'Plumbing Common Risers & Borewell Pump Check', price: 1200, time: '2 hrs', defaultCrew: '2 Technicians' },
      { id: 'm2', name: 'Main Electrical Panel & Transformer Audit', price: 1800, time: '2 hrs', defaultCrew: '2 Technicians' },
      { id: 'm3', name: 'Diesel Generator (DG Set) Load Test & Service', price: 2800, time: '3 hrs', defaultCrew: '2 Technicians' },
      { id: 'm4', name: 'Fire Hydrant & Sprinkler Pump Pressure Test', price: 3500, time: '3 hrs', defaultCrew: '3 Technicians' },
      { id: 'm5', name: 'Lift Mechanical & Safety Governor Audit', price: 4500, time: '4 hrs', defaultCrew: '2 Engineers' },
    ],
    ac: [
      { id: 'a1', name: 'Clubhouse Central AC Plant Servicing', price: 4500, time: '4 hrs', defaultCrew: '2 HVAC Pros' },
      { id: 'a2', name: 'Cassette & Split AC Preventive Maintenance', price: 1200, time: '1.5 hrs', defaultCrew: '2 Technicians' },
      { id: 'a3', name: 'Air Duct Fogging & Odor Sanitization', price: 3500, time: '3 hrs', defaultCrew: '2 Technicians' },
      { id: 'a4', name: 'Gym & Clubhouse Chiller Annual AMC', price: 45000, time: 'Annual AMC', defaultCrew: 'HVAC Team' },
    ],
    security: [
      { id: 's1', name: 'CCTV Surveillance 32-Ch Wire & DVR Tuneup', price: 2200, time: '3 hrs', defaultCrew: '2 Techs' },
      { id: 's2', name: 'Automatic Boom Barrier & RFID Sensor Repair', price: 1800, time: '2 hrs', defaultCrew: '2 Techs' },
      { id: 's3', name: 'Society Intercom & EPABX Line Diagnosis', price: 1200, time: '2 hrs', defaultCrew: '2 Techs' },
      { id: 's4', name: 'Trained Security Guard Deployment (Day/Night)', price: 18500, time: 'Monthly/Guard', defaultCrew: '1 Security Guard' },
    ],
    garden: [
      { id: 'g1', name: 'Lawn Mowing & Turf De-Weeding (Central Garden)', price: 2500, time: '3 hrs', defaultCrew: '3 Malis' },
      { id: 'g2', name: 'Boundary Tree Trimming & Hazard Branch Cut', price: 3500, time: '4 hrs', defaultCrew: '3 Workers' },
      { id: 'g3', name: 'Drip Irrigation & Automated Sprinkler Setup', price: 4000, time: '5 hrs', defaultCrew: '2 Techs' },
      { id: 'g4', name: 'Seasonal Flowering Bed Plantation & Manure', price: 4500, time: 'Full Day', defaultCrew: '4 Malis' },
    ],
    common: [
      { id: 'ca1', name: 'Swimming Pool Vacuuming & Chemical Balancing', price: 3500, time: '3 hrs', defaultCrew: '2 Workers' },
      { id: 'ca2', name: 'Rooftop Solar Panel Dust Wash & Output Check', price: 2500, time: '2.5 hrs', defaultCrew: '2 Workers' },
      { id: 'ca3', name: 'Children Play Area Swing & Turf Safety Audit', price: 1500, time: '2 hrs', defaultCrew: '2 Techs' },
      { id: 'ca4', name: 'Rainwater Harvesting Pit Desilting & Filter Wash', price: 5500, time: '4 hrs', defaultCrew: '3 Workers' },
    ],
    waste: [
      { id: 'w1', name: 'Garbage Chute Steam Scrub & Enzyme Deodorizer', price: 4500, time: '3 hrs', defaultCrew: '3 Cleaners' },
      { id: 'w2', name: 'Organic Waste Composter Bacterial Culture Refresh', price: 2800, time: '2 hrs', defaultCrew: '2 Workers' },
      { id: 'w3', name: 'Bulk Society E-Waste & Scrap Disposal Haul', price: 1500, time: '2 hrs', defaultCrew: 'Truck + 2 Lifters' },
    ],
  };

  const openModalForService = (svc) => {
    const parsedWorkers = parseInt(String(svc.defaultCrew || '').match(/\d+/)?.[0] || '2', 10);
    const isAmc = /AMC|Monthly/i.test(svc.time || svc.name);
    setFormError('');
    setForm((prev) => ({
      ...prev,
      workersRequired: Math.max(1, Math.min(25, parsedWorkers)),
      engagementType: isAmc ? 'MONTHLY_AMC' : 'ONE_TIME',
      locationLabel: prev.locationLabel || locations[0]?.name || 'All Towers & Common Campus',
    }));
    setBookingModal(svc);
  };

  const computeSubtotal = () => {
    if (!bookingModal) return 0;
    const base = bookingModal.price || 2500;
    const defaultNum = parseInt(String(bookingModal.defaultCrew || '').match(/\d+/)?.[0] || '2', 10) || 2;
    const workers = Math.max(1, Number(form.workersRequired) || defaultNum);
    return Math.round(base * (workers / defaultNum));
  };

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
      const basePriceInr = computeSubtotal();
      const matchedLoc = locations.find((l) => l.name === form.locationLabel);

      const res = await createB2BWorkOrderApi({
        locationId: matchedLoc?.id || null,
        serviceName: bookingModal.name,
        categoryId: activeCategory || 'general',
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
        workersRequired: Number(form.workersRequired) || 2,
        basePriceInr,
        accessInstructions: form.notes.trim() || null,
      });

      setConfirmedModal(res.workOrder);
      setBookingModal(null);
    } catch (err) {
      setFormError(err.message || 'Could not dispatch work order. Please check details and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const subtotal = computeSubtotal();
  const gstAmount = Math.round(subtotal * 0.18);
  const grandTotal = subtotal + gstAmount;

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('b2bClient.services.title', 'Society Work Orders & Services')}</h1>
          <p className="page-subtitle">{t('b2bClient.services.subtitle', 'Book campus-wide maintenance, facility operations & verified technician teams.')}</p>
        </div>
      </div>

      {!activeCategory ? (
        <div className="sc-auto-grid" style={{ marginTop: '16px' }}>
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="b2b-card sc-smooth-zoom"
              style={{
                cursor: 'pointer',
                textAlign: 'center',
                borderTop: `4px solid ${cat.color}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '26px 22px',
              }}
              onClick={() => setActiveCategory(cat.id)}
            >
              <div>
                <cat.icon style={{ fontSize: '2.8rem', color: cat.color, margin: '0 auto 14px' }} />
                <h3 style={{ fontSize: '1.12rem', color: '#0f172a', marginBottom: '8px' }}>{cat.title}</h3>
                <p style={{ fontSize: '0.85rem', color: '#64748b', lineHeight: '1.5', margin: 0 }}>{cat.desc}</p>
              </div>
              <div style={{ marginTop: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', color: cat.color, fontWeight: 700, fontSize: '0.85rem' }}>
                <span>View Rate Card & Book</span>
                <HiOutlineArrowRight />
              </div>
            </div>
          ))}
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
            {servicesData[activeCategory]?.map((svc) => (
              <div key={svc.id} className="b2b-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ fontSize: '1.08rem', color: '#0f172a', marginBottom: '10px', lineHeight: 1.4 }}>{svc.name}</h3>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '12px' }}>
                    <span className="sc-tnum" style={{ fontSize: '1.45rem', fontWeight: 800, color: '#1e40af' }}>
                      {svc.price > 0 ? `₹${svc.price.toLocaleString('en-IN')}` : 'Custom Quote'}
                    </span>
                    <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>+ 18% GST</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '18px', fontSize: '0.78rem', color: '#475569' }}>
                    <span style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <HiOutlineClock /> {svc.time}
                    </span>
                    <span style={{ background: '#f1f5f9', padding: '4px 10px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <HiOutlineUserGroup /> {svc.defaultCrew}
                    </span>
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
              <div style={{ minWidth: 0 }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  B2B Work Order Dispatch
                </span>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: '4px 0 0', lineHeight: 1.25 }}>
                  {bookingModal.name}
                </h2>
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
                    <option value="MONTHLY_AMC">Monthly AMC Request</option>
                    <option value="QUARTERLY_AMC">Quarterly AMC Request</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Required Workers (Headcount) *</label>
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
                    <option value="Full Day (09:00 AM - 06:00 PM)">Full Day (09:00 AM - 06:00 PM)</option>
                    <option value="Night Shift (10:00 PM - 05:00 AM)">Night Shift (10:00 PM - 05:00 AM)</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Priority / Urgency *</label>
                  <select
                    value={form.urgency}
                    onChange={(e) => setForm({ ...form, urgency: e.target.value })}
                  >
                    <option value="ROUTINE">Scheduled Routine</option>
                    <option value="HIGH_PRIORITY">High Priority (Within 4 hrs)</option>
                    <option value="EMERGENCY">Emergency Breakdown</option>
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

                <div
                  style={{
                    gridColumn: '1 / -1',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '12px 14px',
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 600 }}>
                      Base: ₹{subtotal.toLocaleString('en-IN')} + 18% GST: ₹{gstAmount.toLocaleString('en-IN')}
                    </div>
                    <div className="sc-tnum" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#1e40af' }}>
                      Total Payable: ₹{grandTotal.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, background: '#dcfce7', color: '#15803d', padding: '5px 10px', borderRadius: '999px' }}>
                    Sent Directly to Admin Dispatch
                  </span>
                </div>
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
              <div
                style={{
                  width: '62px',
                  height: '62px',
                  borderRadius: '50%',
                  background: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '2.2rem',
                  margin: '0 auto 14px',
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
