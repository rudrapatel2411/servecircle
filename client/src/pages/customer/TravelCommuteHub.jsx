import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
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

const TRAVEL_SERVICES = [
  {
    slug: 'airport-transfer',
    title: 'Airport / Railway / Bus Pickup & Drop',
    badge: 'No Surprise Surge',
    accent: '#0f766e',
    bg: '#f0fdfa',
    estLabel: 'Starts ₹799 (Quote-based)',
    summary: 'Reliable pickup & drop for Airport, Railway Station, Bus Stand or city points with flight/train waiting coordination.',
  },
  {
    slug: 'outstation-chauffeur',
    title: 'Outstation Trip (One-Way / Round-Trip)',
    badge: 'Multi-Day Flexible',
    accent: '#0369a1',
    bg: '#f0f9ff',
    estLabel: 'Starts ₹999 (Quote-based)',
    summary: 'Hire a verified driver (with car or your own car) for highway trips. Extra km, toll & night halt stay editable via quote.',
  },
  {
    slug: 'weekend-getaway-driver',
    title: 'Weekend Family Driver Pack',
    badge: 'Elderly & Family Safe',
    accent: '#4338ca',
    bg: '#eef2ff',
    estLabel: 'Starts ₹1,999 (Quote-based)',
    summary: '2–4 day temple/pilgrimage or hill-station family getaway with dedicated verified chauffeur & safety contacts.',
  },
  {
    slug: 'luxury-cab',
    title: 'Luxury Car with Driver (Wedding / VIP)',
    badge: 'Chauffeur Driven',
    accent: '#7c2d12',
    bg: '#fff7ed',
    estLabel: 'Starts ₹2,499 (Quote-based)',
    summary: 'Premium sedans, SUVs or wedding/corporate VIP cars with dressed chauffeurs & optional ribbon decor.',
  },
];

const TravelCommuteHub = () => {
  const navigate = useNavigate();
  const [activeCard, setActiveCard] = useState('airport-transfer');
  const [recentOrders, setRecentOrders] = useState([]);

  // 1. Airport / Station transfer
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

  // Real SOS Modal (NO hardcoded Ahmedabad coordinates, NO dead /api/users/customer/sos!)
  const [showSosModal, setShowSosModal] = useState(false);
  const [sosState, setSosState] = useState({ locating: false, dispatched: false, code: '', error: '', coords: null });

  useEffect(() => {
    fetchCustomerBookings()
      .then((list) => {
        setRecentOrders((list || []).filter((b) => b.category?.slug === 'travel-commute').slice(0, 4));
      })
      .catch(() => {});
  }, []);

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
    navigate(`/customer/book?${qs.toString()}`);
  };

  const handleBookActive = (e) => {
    e.preventDefault();
    if (activeCard === 'airport-transfer') {
      goToQuoteBooking(
        'airport-transfer',
        `${hubType} Transfer · From: ${pickupPoint || 'Pickup TBD'} → To: ${dropPoint || 'Drop TBD'} · ${trvVehicle} · ${trvPax} pax · ${trvLuggage}${refNo ? ` · Ref: ${refNo}` : ''}${trvNight ? ' · Night pickup' : ''}`,
        { hubType, pickupPoint, dropPoint, refNo, passengers: trvPax, luggage: trvLuggage, vehicle: trvVehicle, nightPickup: trvNight }
      );
      return;
    }
    if (activeCard === 'outstation-chauffeur') {
      goToQuoteBooking(
        'outstation-chauffeur',
        `Outstation (${outTripType}, ${outDays}d) · ${outPickup || 'Pickup TBD'} → ${outDrop || 'Drop TBD'} · ${outMode} · ${outVehicle} · ${outPax} pax${outStops ? ` · Stops: ${outStops}` : ''}`,
        { tripType: outTripType, days: outDays, pickupCity: outPickup, dropCity: outDrop, mode: outMode, vehicle: outVehicle, passengers: outPax, stops: outStops }
      );
      return;
    }
    if (activeCard === 'weekend-getaway-driver') {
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

  const selectedMeta = TRAVEL_SERVICES.find((s) => s.slug === activeCard) || TRAVEL_SERVICES[0];

  return (
    <div className="page-content" style={{ maxWidth: '1120px', margin: '0 auto', paddingBottom: '80px' }}>
      <Link to="/customer/general-services" className="sb gl sm sz-s" style={{ textDecoration: 'none', marginBottom: '14px', display: 'inline-flex' }}>
        <HiOutlineArrowLeft /> Back to Services
      </Link>

      <div className="gl gl-static" style={{ padding: '20px 22px', borderRadius: '22px', marginBottom: '18px', borderLeft: '4px solid #0f766e' }}>
        <h1 style={{ margin: '0 0 6px', fontSize: '1.5rem', fontWeight: 900, color: '#0f172a' }}>
          Travel &amp; Commute — Quotation-First Trips
        </h1>
        <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
          Har baar highway/rural trip pe GPS track hona possible nahi hota — isliye trip <strong>Quotation-First + Advance Payment</strong> se chalti hai. Request bhejo (<strong>₹0 now</strong>), driver se call pe route/toll/night halt confirm karo, quotation approve karke advance pay karo, tabhi trip start hogi. Extra km, toll, parking ya waiting end tak quote me revise ho sakta hai.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px', fontSize: '0.75rem', fontWeight: 800 }}>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#f0fdfa', color: '#0f766e' }}>
            <HiOutlineShieldCheck style={{ verticalAlign: 'middle' }} /> Verified Driver &amp; Vehicle No.
          </span>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8' }}>
            <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Direct Customer ↔ Driver Call
          </span>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fffbeb', color: '#b45309' }}>
            <HiOutlineDocumentText style={{ verticalAlign: 'middle' }} /> Editable Extra KM / Toll Quote
          </span>
        </div>
      </div>

      {/* Live Active Travel Orders */}
      {recentOrders.length > 0 && (
        <div className="gl gl-static" style={{ padding: '14px 18px', borderRadius: '18px', marginBottom: '18px' }}>
          <strong style={{ fontSize: '0.9rem', display: 'block', marginBottom: '8px' }}>
            Your Recent Travel Bookings ({recentOrders.length})
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
            {recentOrders.map((b) => {
              const hasPendingQ = (b.quotations || []).some((q) => q.status === 'PENDING');
              return (
                <Link
                  key={b.id}
                  to={`/customer/live-tracking/${b.id}`}
                  className="sk"
                  style={{ padding: '10px 12px', borderRadius: '12px', textDecoration: 'none', color: 'inherit', border: hasPendingQ ? '1.5px solid #f59e0b' : '1px solid #e2e8f0' }}
                >
                  <div style={{ fontWeight: 800, fontSize: '0.84rem' }}>{b.service?.name}</div>
                  <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                    {b.bookingCode} · {b.status} · ₹{b.totalAmount}
                  </div>
                  {hasPendingQ && (
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#b45309', marginTop: '2px' }}>
                      ● Quotation waiting for approval →
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* 4 Separate Clean Travel Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        {TRAVEL_SERVICES.map((svc) => {
          const selected = activeCard === svc.slug;
          return (
            <button
              key={svc.slug}
              type="button"
              onClick={() => setActiveCard(svc.slug)}
              className="gl gl-static"
              style={{
                textAlign: 'left',
                padding: '16px',
                borderRadius: '18px',
                cursor: 'pointer',
                background: selected ? svc.bg : 'rgba(255,255,255,0.88)',
                border: selected ? `2px solid ${svc.accent}` : '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: svc.accent, textTransform: 'uppercase' }}>
                {svc.badge}
              </span>
              <strong style={{ fontSize: '0.94rem', color: '#0f172a' }}>{svc.title}</strong>
              <span style={{ fontSize: '0.76rem', color: '#475569', lineHeight: 1.4 }}>{svc.summary}</span>
              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: svc.accent, marginTop: 'auto' }}>
                {svc.estLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tailored Real-Life Needs Form */}
      <form onSubmit={handleBookActive} className="gl gl-static" style={{ padding: '22px', borderRadius: '22px', borderTop: `4px solid ${selectedMeta.accent}`, marginBottom: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#0f172a' }}>{selectedMeta.title} — Trip Details</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
              No forced GPS tracking required — driver confirms route, fare &amp; advance on call before trip begins.
            </p>
          </div>
          <span style={{ fontSize: '0.76rem', fontWeight: 800, padding: '4px 10px', borderRadius: '999px', background: selectedMeta.bg, color: selectedMeta.accent }}>
            ₹0 to Request Quote
          </span>
        </div>

        {activeCard === 'airport-transfer' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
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
              <input type="text" className="input-field" placeholder="e.g., Ahmedabad Airport T1 or Home" value={pickupPoint} onChange={(e) => setPickupPoint(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Drop Destination *</label>
              <input type="text" className="input-field" placeholder="e.g., Prahlad Nagar / GIFT City" value={dropPoint} onChange={(e) => setDropPoint(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Vehicle Preference</label>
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
              <label className="lb">Luggage Info</label>
              <input type="text" className="input-field" placeholder="e.g., 2 trolley bags + 1 backpack" value={trvLuggage} onChange={(e) => setTrvLuggage(e.target.value)} />
            </div>
            <div>
              <label className="lb">Flight / Train / Bus No. (Optional)</label>
              <input type="text" className="input-field" placeholder="e.g., 6E-204 / 12934" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, paddingTop: '20px' }}>
              <input type="checkbox" checked={trvNight} onChange={(e) => setTrvNight(e.target.checked)} />
              Late Night / Early Morning (11 PM – 5 AM)
            </label>
          </div>
        )}

        {activeCard === 'outstation-chauffeur' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Pickup City / Area *</label>
              <input type="text" className="input-field" placeholder="e.g., Ahmedabad / Surat" value={outPickup} onChange={(e) => setOutPickup(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Destination City *</label>
              <input type="text" className="input-field" placeholder="e.g., Udaipur / Dwarka / Mumbai" value={outDrop} onChange={(e) => setOutDrop(e.target.value)} required />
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
              <label className="lb">Estimated Days</label>
              <input type="number" min="1" max="30" className="input-field" value={outDays} onChange={(e) => setOutDays(Number(e.target.value) || 1)} />
            </div>
            <div>
              <label className="lb">Booking Option</label>
              <select className="input-field" value={outMode} onChange={(e) => setOutMode(e.target.value)}>
                <option>With Car &amp; Driver</option>
                <option>Driver Only (My Own Car)</option>
              </select>
            </div>
            <div>
              <label className="lb">Car Type</label>
              <select className="input-field" value={outVehicle} onChange={(e) => setOutVehicle(e.target.value)}>
                <option>Sedan (Dzire / Aura)</option>
                <option>SUV (Ertiga / Innova)</option>
                <option>Tempo Traveller (12+ seats)</option>
                <option>Customer&apos;s Own Car</option>
              </select>
            </div>
            <div>
              <label className="lb">Passengers</label>
              <input type="number" min="1" max="20" className="input-field" value={outPax} onChange={(e) => setOutPax(Number(e.target.value) || 1)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Intermediate Stops / Temple Halts / Note</label>
              <input type="text" className="input-field" placeholder="e.g., Shamlaji halt, toll & driver night bhatta discussed on quote" value={outStops} onChange={(e) => setOutStops(e.target.value)} />
            </div>
          </div>
        )}

        {activeCard === 'weekend-getaway-driver' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Pickup City / Area *</label>
              <input type="text" className="input-field" placeholder="e.g., Vadodara / Rajkot / Ahmedabad" value={wkFrom} onChange={(e) => setWkFrom(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Getaway Destination *</label>
              <input type="text" className="input-field" placeholder="e.g., Mount Abu / Somnath / Saputara" value={wkTo} onChange={(e) => setWkTo(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Duration (Days)</label>
              <input type="number" min="2" max="7" className="input-field" value={wkDays} onChange={(e) => setWkDays(Number(e.target.value) || 2)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Family / Elderly / Safety Preferences</label>
              <input type="text" className="input-field" value={wkSafetyNote} onChange={(e) => setWkSafetyNote(e.target.value)} />
            </div>
          </div>
        )}

        {activeCard === 'luxury-cab' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Occasion</label>
              <select className="input-field" value={luxOccasion} onChange={(e) => setLuxOccasion(e.target.value)}>
                <option>Wedding / Barat / VIP</option>
                <option>Corporate Guest Pickup</option>
                <option>Anniversary / Special Dinner</option>
              </select>
            </div>
            <div>
              <label className="lb">Preferred Luxury Class</label>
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
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, paddingTop: '8px' }}>
              <input type="checkbox" checked={luxDecor} onChange={(e) => setLuxDecor(e.target.checked)} />
              Request fresh flower / ribbon car decor (quoted separately)
            </label>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '18px', paddingTop: '14px', borderTop: '1px dashed #cbd5e1' }}>
          <div style={{ fontSize: '0.8rem', color: '#475569' }}>
            <HiOutlineCheckCircle style={{ color: '#059669', verticalAlign: 'middle' }} /> Driver calls you with vehicle no. &amp; itemized quote → Trip starts ONLY after advance payment!
          </div>
          <button type="submit" className="btn btn-primary" style={{ background: selectedMeta.accent, borderColor: selectedMeta.accent }}>
            Request Free Trip Quotation →
          </button>
        </div>
      </form>

      {/* Safety Shield & Real SOS */}
      <div className="gl gl-static" style={{ padding: '22px', borderRadius: '22px', borderLeft: '4px solid #dc2626' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#0f172a' }}>
              <HiOutlineShieldCheck style={{ color: '#1d4ed8' }} /> ServeCircle Travel Safety Shield
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#475569' }}>
              One-tap emergency alert sent directly to ServeCircle Admin &amp; City Manager with live GPS (if permitted), plus instant 112 police dial.
            </p>
          </div>
          <button type="button" onClick={handleTriggerSos} className="pb sos">
            SOS Alert
          </button>
        </div>
      </div>

      {showSosModal && (
        <div className="ov" style={{ zIndex: 9999, padding: '16px' }}>
          <div className="gl gl-modal" style={{ maxWidth: '460px', width: '100%', padding: '24px', borderRadius: '24px', borderTop: '4px solid #dc2626' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <strong style={{ color: '#dc2626', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <HiOutlineExclamationTriangle /> Emergency SOS Desk
              </strong>
              <button type="button" onClick={() => setShowSosModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <HiOutlineXMark size={22} />
              </button>
            </div>
            <div style={{ padding: '12px', borderRadius: '12px', background: sosState.dispatched ? '#ecfdf5' : sosState.error ? '#fef2f2' : '#fffbeb', marginBottom: '14px', fontSize: '0.84rem' }}>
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
