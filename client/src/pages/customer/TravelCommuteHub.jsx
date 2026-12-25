import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getLocalizedCatalogName } from '../../utils/i18nHelpers';
import {
  HiOutlineArrowLeft,
  HiOutlineArrowRight,
  HiOutlineDocumentText,
  HiOutlineExclamationTriangle,
  HiOutlineMapPin,
  HiOutlinePaperAirplane,
  HiOutlinePhone,
  HiOutlineShieldCheck,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { fetchCustomerBookings, triggerRideSos } from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';
import './VisualServiceHub.css';

const TRAVEL_SERVICES = [
  {
    slug: 'airport-transfer',
    title: 'Airport / Station Transfer',
    subtitle: 'Pickup & drop with flight/train waiting support',
    badge: 'Fixed Quote',
    accent: '#0f766e',
    estLabel: 'From ₹799',
    image: '/images/services/travel-airport.jpg',
  },
  {
    slug: 'outstation-chauffeur',
    title: 'Outstation Trip',
    subtitle: 'One-way, round-trip or multi-city highway rides',
    badge: 'Multi-Day',
    accent: '#0369a1',
    estLabel: 'From ₹999',
    image: '/images/services/travel-outstation.jpg',
  },
  {
    slug: 'weekend-getaway-driver',
    title: 'Weekend Family Driver',
    subtitle: '2–4 day pilgrimage & hill-station safe driver pack',
    badge: 'Family Safe',
    accent: '#4338ca',
    estLabel: 'From ₹1,999',
    image: '/images/services/travel-weekend.jpg',
  },
  {
    slug: 'luxury-cab',
    title: 'Luxury Car with Driver',
    subtitle: 'Wedding, VIP & corporate chauffeur-driven cars',
    badge: 'Chauffeur',
    accent: '#7c2d12',
    estLabel: 'From ₹2,499',
    image: '/images/services/travel-luxury.jpg',
  },
];

const TravelCommuteHub = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [selectedSlug, setSelectedSlug] = useState(null); // Modal opens ONLY on click!
  const [recentOrders, setRecentOrders] = useState([]);

  // 1. Airport / Station
  const [hubType, setHubType] = useState('Airport');
  const [pickupPoint, setPickupPoint] = useState('');
  const [dropPoint, setDropPoint] = useState('');
  const [refNo, setRefNo] = useState('');
  const [trvPax, setTrvPax] = useState(2);
  const [trvLuggage, setTrvLuggage] = useState('2 Trolley Bags');
  const [trvVehicle, setTrvVehicle] = useState('Sedan (Dzire / Etios)');
  const [trvNight, setTrvNight] = useState(false);

  // 2. Outstation
  const [outPickup, setOutPickup] = useState('');
  const [outDrop, setOutDrop] = useState('');
  const [outTripType, setOutTripType] = useState('Round-Trip');
  const [outDays, setOutDays] = useState(2);
  const [outMode, setOutMode] = useState('With Car & Driver');
  const [outVehicle, setOutVehicle] = useState('SUV (Ertiga / Innova)');
  const [outStops, setOutStops] = useState('');
  const [outPax, setOutPax] = useState(4);

  // 3. Weekend Pack
  const [wkFrom, setWkFrom] = useState('');
  const [wkTo, setWkTo] = useState('');
  const [wkDays, setWkDays] = useState(2);
  const [wkSafetyNote, setWkSafetyNote] = useState('Elderly / kids traveling — calm driving requested');

  // 4. Luxury Cab
  const [luxOccasion, setLuxOccasion] = useState('Wedding / Barat / VIP');
  const [luxCarClass, setLuxCarClass] = useState('Innova Crysta / Fortuner / BMW');
  const [luxHours, setLuxHours] = useState('8 Hours / 80 KM');
  const [luxRoute, setLuxRoute] = useState('');
  const [luxDecor, setLuxDecor] = useState(false);

  // Real SOS Modal
  const [showSosModal, setShowSosModal] = useState(false);
  const [sosState, setSosState] = useState({ locating: false, dispatched: false, code: '', error: '', coords: null });

  useEffect(() => {
    fetchCustomerBookings()
      .then((list) => {
        setRecentOrders((list || []).filter((b) => b.category?.slug === 'travel-commute').slice(0, 5));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedSlug && !showSosModal) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSelectedSlug(null);
        setShowSosModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedSlug, showSosModal]);

  const handleTriggerSos = async () => {
    setShowSosModal(true);
    setSosState({ locating: true, dispatched: false, code: '', error: '', coords: null });

    const dispatch = async (coords) => {
      try {
        const res = await triggerRideSos({
          latitude: coords?.lat ?? null,
          longitude: coords?.lng ?? null,
          accuracyMeters: coords?.accuracy ?? undefined,
          rideType: 'Travel & Commute Ride SOS',
          details: 'Customer triggered SOS from Travel & Commute Safety Shield.',
        });
        setSosState({
          locating: false,
          dispatched: true,
          code: res?.incident?.complaintCode || 'SOS-LOGGED',
          error: '',
          coords,
        });
      } catch (err) {
        setSosState({
          locating: false,
          dispatched: false,
          code: '',
          error: err.message || 'Could not reach server. Please dial 112 directly!',
          coords,
        });
      }
    };

    if (navigator?.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          dispatch({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 20),
          }),
        () => dispatch(null),
        { enableHighAccuracy: true, timeout: 7000 }
      );
    } else {
      dispatch(null);
    }
  };

  const goToQuoteBooking = (slug, summary, reqObj) => {
    const qs = new URLSearchParams({
      serviceId: slug,
      category: 'travel-commute',
      problem: summary,
      requirements: JSON.stringify(reqObj),
    });
    setSelectedSlug(null);
    navigate(`/customer/book?${qs.toString()}`);
  };

  const handleBookActive = (e) => {
    e.preventDefault();
    if (selectedSlug === 'airport-transfer') {
      goToQuoteBooking(
        'airport-transfer',
        `${hubType} Transfer · From: ${pickupPoint || 'Pickup TBD'} → To: ${dropPoint || 'Drop TBD'} · ${trvVehicle} · ${trvPax} pax · ${trvLuggage}${refNo ? ` · Ref: ${refNo}` : ''}${trvNight ? ' · Night pickup' : ''}`,
        { hubType, pickupPoint, dropPoint, refNo, passengers: trvPax, luggage: trvLuggage, vehicle: trvVehicle, nightPickup: trvNight }
      );
      return;
    }
    if (selectedSlug === 'outstation-chauffeur') {
      goToQuoteBooking(
        'outstation-chauffeur',
        `Outstation (${outTripType}, ${outDays}d) · ${outPickup || 'Pickup TBD'} → ${outDrop || 'Drop TBD'} · ${outMode} · ${outVehicle} · ${outPax} pax${outStops ? ` · Stops: ${outStops}` : ''}`,
        { tripType: outTripType, days: outDays, pickupCity: outPickup, dropCity: outDrop, mode: outMode, vehicle: outVehicle, passengers: outPax, stops: outStops }
      );
      return;
    }
    if (selectedSlug === 'weekend-getaway-driver') {
      goToQuoteBooking(
        'weekend-getaway-driver',
        `Weekend Driver Pack (${wkDays}d) · ${wkFrom || 'Pickup TBD'} → ${wkTo || 'Destination TBD'} · Note: ${wkSafetyNote}`,
        { days: wkDays, pickupCity: wkFrom, destination: wkTo, safetyNote: wkSafetyNote }
      );
      return;
    }
    goToQuoteBooking(
      'luxury-cab',
      `Luxury Car (${luxOccasion}) · ${luxCarClass} · ${luxHours} · Route: ${luxRoute || 'TBD'}${luxDecor ? ' · Ribbon/Floral decor requested' : ''}`,
      { occasion: luxOccasion, carClass: luxCarClass, durationPack: luxHours, route: luxRoute, decorRequested: luxDecor }
    );
  };

  const activeMeta = selectedSlug ? TRAVEL_SERVICES.find((s) => s.slug === selectedSlug) : null;

  return (
    <div className="page-content vh-page">
      <div className="vh-topbar">
        <div>
          <Link to="/customer/general-services" className="sb gl sm sz-s" style={{ textDecoration: 'none', display: 'inline-flex', marginBottom: '6px' }}>
            <HiOutlineArrowLeft /> {t('nav.services', 'Services')}
          </Link>
          <h1 className="vh-heading">{t('categories.travelCommute', 'Travel & Commute')}</h1>
          <p className="vh-sub">Tap any ride photo to view process, share trip details &amp; get a free quote.</p>
          <div className="vh-trust-row">
            <span className="vh-trust-chip"><HiOutlineShieldCheck color="#0f766e" /> Verified Driver &amp; RC</span>
            <span className="vh-trust-chip"><HiOutlinePhone color="#1d4ed8" /> Direct Driver Call</span>
            <span className="vh-trust-chip"><HiOutlineDocumentText color="#b45309" /> Editable Toll / KM Quote</span>
          </div>
        </div>
      </div>

      {recentOrders.length > 0 && (
        <div className="vh-orders-strip">
          <span className="vh-orders-label">My Trips:</span>
          {recentOrders.map((b) => {
            const hasPendingQ = (b.quotations || []).some((q) => q.status === 'PENDING');
            return (
              <Link key={b.id} to={`/customer/live-tracking/${b.id}`} className={`vh-order-pill${hasPendingQ ? ' has-quote' : ''}`}>
                <span>{b.service?.name}</span>
                <span style={{ opacity: 0.7 }}>· ₹{b.totalAmount}</span>
                {hasPendingQ && <span>(Quote!)</span>}
              </Link>
            );
          })}
        </div>
      )}

      {/* Clean Image-First Card Grid */}
      <div className="vh-grid">
        {TRAVEL_SERVICES.map((svc) => (
          <button
            key={svc.slug}
            type="button"
            className="vh-card"
            onClick={() => setSelectedSlug(svc.slug)}
          >
            <div className="vh-card-media">
              <img src={svc.image} alt={svc.title} loading="lazy" />
              <span className="vh-card-badge" style={{ color: svc.accent }}>{svc.badge}</span>
            </div>
            <div className="vh-card-body">
              <h3 className="vh-card-title">{getLocalizedCatalogName(t, svc.slug, svc.title)}</h3>
              <div className="vh-card-footer">
                <span className="vh-card-price">{svc.estLabel}</span>
                <span className="vh-card-cta" style={{ background: svc.accent }}>
                  {t('common.bookNow', 'Book')} <HiOutlineArrowRight />
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Compact Safety Shield Bar */}
      <div className="vh-sos-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <HiOutlineShieldCheck size={24} color="#dc2626" />
          <div>
            <strong style={{ fontSize: '0.94rem', color: '#0f172a', display: 'block' }}>24/7 Safety Shield</strong>
            <span style={{ fontSize: '0.78rem', color: '#64748b' }}>One-tap SOS alerts Admin, Manager &amp; lets you dial 112.</span>
          </div>
        </div>
        <button type="button" onClick={handleTriggerSos} className="pb sos sz-s">
          SOS Alert
        </button>
      </div>

      {/* Details & Process Modal — Opens ONLY on card click */}
      {activeMeta && (
        <div className="vh-backdrop" onClick={(e) => e.target === e.currentTarget && setSelectedSlug(null)}>
          <form className="vh-modal" onSubmit={handleBookActive}>
            <div className="vh-modal-hero">
              <img src={activeMeta.image} alt={activeMeta.title} />
              <button type="button" className="vh-modal-close" onClick={() => setSelectedSlug(null)} aria-label="Close">
                <HiOutlineXMark size={20} />
              </button>
              <div className="vh-modal-hero-overlay">
                <span style={{ fontSize: '0.72rem', fontWeight: 800, opacity: 0.9, textTransform: 'uppercase' }}>
                  {activeMeta.badge} · {activeMeta.estLabel}
                </span>
                <h2 style={{ margin: '2px 0 0', fontSize: '1.35rem', fontWeight: 900 }}>{activeMeta.title}</h2>
                <span style={{ fontSize: '0.82rem', opacity: 0.92 }}>{activeMeta.subtitle}</span>
              </div>
            </div>

            <div className="vh-modal-scroll">
              <div className="vh-steps">
                <div className="vh-step"><strong>1. Trip Details</strong><span>No GPS forced</span></div>
                <div className="vh-step"><strong>2. Driver Call</strong><span>Confirm route</span></div>
                <div className="vh-step"><strong>3. Quote &amp; Advance</strong><span>Locks trip</span></div>
                <div className="vh-step"><strong>4. Extra KM/Toll</strong><span>Editable till end</span></div>
              </div>

              {selectedSlug === 'airport-transfer' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Pickup Type</label>
                    <select className="input-field" value={hubType} onChange={(e) => setHubType(e.target.value)}>
                      <option>Airport</option>
                      <option>Railway Station</option>
                      <option>Bus Stand</option>
                      <option>Home / Office / Hotel</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Pickup Location *</label>
                    <input type="text" className="input-field" placeholder="e.g., Ahmedabad Airport T1" value={pickupPoint} onChange={(e) => setPickupPoint(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Drop Destination *</label>
                    <input type="text" className="input-field" placeholder="e.g., Prahlad Nagar / GIFT City" value={dropPoint} onChange={(e) => setDropPoint(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Vehicle</label>
                    <select className="input-field" value={trvVehicle} onChange={(e) => setTrvVehicle(e.target.value)}>
                      <option>Hatchback (WagonR / Swift)</option>
                      <option>Sedan (Dzire / Etios)</option>
                      <option>SUV (Ertiga / Innova)</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Passengers</label>
                    <input type="number" min="1" max="8" className="input-field" value={trvPax} onChange={(e) => setTrvPax(Number(e.target.value) || 1)} />
                  </div>
                  <div>
                    <label className="lb">Luggage</label>
                    <input type="text" className="input-field" value={trvLuggage} onChange={(e) => setTrvLuggage(e.target.value)} />
                  </div>
                  <div>
                    <label className="lb">Flight / Train No. (Optional)</label>
                    <input type="text" className="input-field" placeholder="e.g., 6E-204 / 12934" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, paddingTop: '20px' }}>
                    <input type="checkbox" checked={trvNight} onChange={(e) => setTrvNight(e.target.checked)} />
                    Night Pickup (11 PM – 5 AM)
                  </label>
                </div>
              )}

              {selectedSlug === 'outstation-chauffeur' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Pickup City *</label>
                    <input type="text" className="input-field" placeholder="e.g., Ahmedabad" value={outPickup} onChange={(e) => setOutPickup(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Destination City *</label>
                    <input type="text" className="input-field" placeholder="e.g., Udaipur / Dwarka" value={outDrop} onChange={(e) => setOutDrop(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Trip Type</label>
                    <select className="input-field" value={outTripType} onChange={(e) => setOutTripType(e.target.value)}>
                      <option>Round-Trip</option>
                      <option>One-Way Drop</option>
                      <option>Multi-City Tour</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Days</label>
                    <input type="number" min="1" max="30" className="input-field" value={outDays} onChange={(e) => setOutDays(Number(e.target.value) || 1)} />
                  </div>
                  <div>
                    <label className="lb">Option</label>
                    <select className="input-field" value={outMode} onChange={(e) => setOutMode(e.target.value)}>
                      <option>With Car &amp; Driver</option>
                      <option>Driver Only (My Car)</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Car Type</label>
                    <select className="input-field" value={outVehicle} onChange={(e) => setOutVehicle(e.target.value)}>
                      <option>Sedan (Dzire / Aura)</option>
                      <option>SUV (Ertiga / Innova)</option>
                      <option>Tempo Traveller (12+)</option>
                      <option>Customer&apos;s Own Car</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Passengers</label>
                    <input type="number" min="1" max="20" className="input-field" value={outPax} onChange={(e) => setOutPax(Number(e.target.value) || 1)} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Stops / Halts / Note</label>
                    <input type="text" className="input-field" placeholder="e.g., Shamlaji halt, toll & night bhatta on quote" value={outStops} onChange={(e) => setOutStops(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'weekend-getaway-driver' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Pickup City *</label>
                    <input type="text" className="input-field" placeholder="e.g., Vadodara / Ahmedabad" value={wkFrom} onChange={(e) => setWkFrom(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Destination *</label>
                    <input type="text" className="input-field" placeholder="e.g., Mount Abu / Somnath" value={wkTo} onChange={(e) => setWkTo(e.target.value)} required />
                  </div>
                  <div>
                    <label className="lb">Duration (Days)</label>
                    <input type="number" min="2" max="7" className="input-field" value={wkDays} onChange={(e) => setWkDays(Number(e.target.value) || 2)} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Family / Safety Note</label>
                    <input type="text" className="input-field" value={wkSafetyNote} onChange={(e) => setWkSafetyNote(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'luxury-cab' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Occasion</label>
                    <select className="input-field" value={luxOccasion} onChange={(e) => setLuxOccasion(e.target.value)}>
                      <option>Wedding / Barat / VIP</option>
                      <option>Corporate Guest Pickup</option>
                      <option>Anniversary / Special Dinner</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Car Class</label>
                    <select className="input-field" value={luxCarClass} onChange={(e) => setLuxCarClass(e.target.value)}>
                      <option>Innova Crysta / Fortuner / BMW</option>
                      <option>Mercedes / Audi Sedan</option>
                      <option>Vintage / Convertible Wedding Car</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Package / Hours</label>
                    <select className="input-field" value={luxHours} onChange={(e) => setLuxHours(e.target.value)}>
                      <option>4 Hours / 40 KM</option>
                      <option>8 Hours / 80 KM</option>
                      <option>Full Day (12 Hours / 120 KM)</option>
                      <option>Multi-Day Event</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Route / Venue *</label>
                    <input type="text" className="input-field" placeholder="e.g., Hotel to Party Plot" value={luxRoute} onChange={(e) => setLuxRoute(e.target.value)} required />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, gridColumn: '1 / -1' }}>
                    <input type="checkbox" checked={luxDecor} onChange={(e) => setLuxDecor(e.target.checked)} />
                    Request flower / ribbon car decor
                  </label>
                </div>
              )}
            </div>

            <div className="vh-modal-footer">
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                Pay <strong>₹0 now</strong> · Trip starts only after advance
              </span>
              <button type="submit" className="btn btn-primary" style={{ background: activeMeta.accent, borderColor: activeMeta.accent }}>
                Request Free Trip Quote <HiOutlineArrowRight />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Real SOS Modal */}
      {showSosModal && (
        <div className="vh-backdrop" onClick={(e) => e.target === e.currentTarget && setShowSosModal(false)}>
          <div className="vh-modal" style={{ maxWidth: '440px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 22px', borderBottom: '1px solid #fecaca', background: '#fef2f2' }}>
              <strong style={{ color: '#dc2626', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineExclamationTriangle /> Emergency SOS Desk
              </strong>
              <button type="button" onClick={() => setShowSosModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <HiOutlineXMark size={22} />
              </button>
            </div>
            <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ padding: '12px', borderRadius: '12px', background: sosState.dispatched ? '#ecfdf5' : sosState.error ? '#fef2f2' : '#fffbeb', fontSize: '0.84rem' }}>
                {sosState.locating
                  ? 'Reading live GPS & alerting Admin + Manager...'
                  : sosState.dispatched
                  ? `SOS logged (${sosState.code}) — Admin & Manager alerted immediately!`
                  : sosState.error}
                {sosState.coords && (
                  <div style={{ marginTop: '4px', fontSize: '0.76rem', color: '#0f172a' }}>
                    <HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {sosState.coords.lat.toFixed(5)}, {sosState.coords.lng.toFixed(5)} (±{sosState.coords.accuracy}m)
                  </div>
                )}
              </div>
              <a href="tel:112" className="pb sos" style={{ textDecoration: 'none', justifyContent: 'center' }}>
                <HiOutlinePhone /> Dial 112 (Police / Emergency)
              </a>
              <button
                type="button"
                className="pb gn"
                onClick={() => {
                  const locText = sosState.coords
                    ? `https://maps.google.com/?q=${sosState.coords.lat},${sosState.coords.lng}`
                    : 'GPS unavailable';
                  window.open(`https://wa.me/?text=${encodeURIComponent(`SOS ALERT from ServeCircle Travel!\nLocation: ${locText}`)}`, '_blank', 'noopener,noreferrer');
                }}
              >
                <HiOutlinePaperAirplane /> Share Live Location on WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TravelCommuteHub;
