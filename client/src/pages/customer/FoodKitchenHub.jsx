import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getLocalizedCatalogName } from '../../utils/i18nHelpers';
import {
  HiOutlineArrowLeft,
  HiOutlineArrowRight,
  HiOutlineDocumentText,
  HiOutlinePhone,
  HiOutlineShieldCheck,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { fetchCustomerBookings } from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';
import './VisualServiceHub.css';

const FOOD_SERVICES = [
  {
    slug: 'home-chef',
    title: 'Home Chef',
    subtitle: 'Party & family meals cooked at home',
    badge: 'Popular',
    accent: '#ea580c',
    estLabel: 'From ₹599',
    image: '/images/services/food-home-chef.jpg',
  },
  {
    slug: 'banquet-catering',
    title: 'Event Catering & Buffet',
    subtitle: 'Flexible menu for home, terrace or hall',
    badge: 'Editable Menu',
    accent: '#b45309',
    estLabel: 'From ₹2,999',
    image: '/images/services/food-catering.jpg',
  },
  {
    slug: 'tiffin-subscription',
    title: 'Daily Tiffin / Dabba',
    subtitle: 'Fresh home-style weekly & monthly plans',
    badge: 'Home-Style',
    accent: '#059669',
    estLabel: 'From ₹2,499',
    image: '/images/services/food-tiffin.jpg',
  },
  {
    slug: 'custom-cake',
    title: 'Custom Party Cake',
    subtitle: 'Eggless, theme, photo & multi-tier cakes',
    badge: 'Eggless',
    accent: '#db2777',
    estLabel: 'From ₹799',
    image: '/images/services/food-cake.jpg',
  },
  {
    slug: 'dietician-plan',
    title: 'Diet & Healthy Meals',
    subtitle: 'Low-GI, high-protein & elderly care plans',
    badge: 'Nutrition',
    accent: '#0284c7',
    estLabel: 'From ₹399',
    image: '/images/services/food-diet-plan.jpg',
  },
];

const FoodKitchenHub = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [selectedSlug, setSelectedSlug] = useState(null); // Modal opens ONLY on click!
  const [recentOrders, setRecentOrders] = useState([]);

  // 1. Home Chef
  const [chefDiet, setChefDiet] = useState('Pure Veg');
  const [chefGuests, setChefGuests] = useState(6);
  const [chefCuisine, setChefCuisine] = useState('North Indian / Punjabi');
  const [chefSpice, setChefSpice] = useState('Medium (Family Safe)');
  const [chefIngredients, setChefIngredients] = useState('Customer provides groceries');
  const [chefDishes, setChefDishes] = useState('');
  const [chefAllergies, setChefAllergies] = useState('');
  const [chefKitchenNote, setChefKitchenNote] = useState('Gas stove & basic utensils available');

  // 2. Catering
  const [catDiet, setCatDiet] = useState('Pure Veg');
  const [catGuests, setCatGuests] = useState(40);
  const [catServiceStyle, setCatServiceStyle] = useState('Buffet + Warmers (Chafing Dishes)');
  const [catVenueType, setCatVenueType] = useState('Home / Terrace');
  const [catStaffNeeded, setCatStaffNeeded] = useState(true);
  const [catMenuItems, setCatMenuItems] = useState('');
  const [catAllergies, setCatAllergies] = useState('');

  // 3. Tiffin
  const [tifDiet, setTifDiet] = useState('Pure Veg');
  const [tifDuration, setTifDuration] = useState('Monthly (24-26 Days)');
  const [tifSlots, setTifSlots] = useState({ lunch: true, dinner: true, breakfast: false });
  const [tifDays, setTifDays] = useState({ mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: false });
  const [tifPref, setTifPref] = useState('Less oil & mild spice, home-style roti/sabzi/dal/rice');

  // 4. Custom Cake
  const [cakeEggless, setCakeEggless] = useState('100% Eggless');
  const [cakeWeight, setCakeWeight] = useState('1 kg');
  const [cakeFlavor, setCakeFlavor] = useState('Belgian Chocolate');
  const [cakeStyle, setCakeStyle] = useState('Minimalist Cream');
  const [cakeMessage, setCakeMessage] = useState('Happy Birthday!');
  const [cakeDeliveryNote, setCakeDeliveryNote] = useState('');

  // 5. Diet Plan
  const [dietGoal, setDietGoal] = useState('Balanced Home Weight Management');
  const [dietType, setDietType] = useState('Pure Veg');
  const [dietMedical, setDietMedical] = useState('');
  const [dietDuration, setDietDuration] = useState('30 Days');

  useEffect(() => {
    fetchCustomerBookings()
      .then((list) => {
        setRecentOrders((list || []).filter((b) => b.category?.slug === 'food-kitchen').slice(0, 5));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedSlug) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setSelectedSlug(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedSlug]);

  const goToQuoteBooking = (slug, summary, reqObj) => {
    const qs = new URLSearchParams({
      serviceId: slug,
      category: 'food-kitchen',
      problem: summary,
      requirements: JSON.stringify(reqObj),
    });
    setSelectedSlug(null);
    navigate(`/customer/book?${qs.toString()}`);
  };

  const handleBookActive = (e) => {
    e.preventDefault();
    if (selectedSlug === 'home-chef') {
      goToQuoteBooking(
        'home-chef',
        `Home Chef · ${chefDiet} · ${chefGuests} guests · ${chefCuisine} · Spice: ${chefSpice} · ${chefIngredients}${chefDishes ? ` · Menu: ${chefDishes}` : ''}${chefAllergies ? ` · Notes: ${chefAllergies}` : ''}`,
        { diet: chefDiet, guests: chefGuests, cuisine: chefCuisine, spiceLevel: chefSpice, ingredientsBy: chefIngredients, dishes: chefDishes, allergies: chefAllergies, kitchenSetup: chefKitchenNote }
      );
      return;
    }
    if (selectedSlug === 'banquet-catering') {
      goToQuoteBooking(
        'banquet-catering',
        `Event Catering · ${catDiet} · ${catGuests} guests · ${catServiceStyle} · Venue: ${catVenueType} · Serving Staff: ${catStaffNeeded ? 'Yes' : 'No'}${catMenuItems ? ` · Dishes: ${catMenuItems}` : ''}${catAllergies ? ` · Jain/Allergy: ${catAllergies}` : ''}`,
        { diet: catDiet, guests: catGuests, serviceStyle: catServiceStyle, venueType: catVenueType, servingStaffNeeded: catStaffNeeded, menuIdea: catMenuItems, allergies: catAllergies }
      );
      return;
    }
    if (selectedSlug === 'tiffin-subscription') {
      const mealList = Object.entries(tifSlots).filter(([, v]) => v).map(([k]) => k).join(', ') || 'lunch';
      const dayList = Object.entries(tifDays).filter(([, v]) => v).map(([k]) => k.toUpperCase()).join(', ') || 'MON-FRI';
      goToQuoteBooking(
        'tiffin-subscription',
        `Daily Tiffin · ${tifDiet} · ${tifDuration} · Meals: ${mealList} · Days: ${dayList} · Pref: ${tifPref}`,
        { diet: tifDiet, duration: tifDuration, mealSlots: mealList, deliveryDays: dayList, preference: tifPref }
      );
      return;
    }
    if (selectedSlug === 'custom-cake') {
      goToQuoteBooking(
        'custom-cake',
        `Custom Cake · ${cakeEggless} · ${cakeWeight} · ${cakeFlavor} (${cakeStyle}) · Message: "${cakeMessage}"${cakeDeliveryNote ? ` · ${cakeDeliveryNote}` : ''}`,
        { eggless: cakeEggless, weight: cakeWeight, flavor: cakeFlavor, style: cakeStyle, message: cakeMessage, deliveryNote: cakeDeliveryNote }
      );
      return;
    }
    goToQuoteBooking(
      'dietician-plan',
      `Diet Meal Plan · ${dietGoal} · ${dietType} · ${dietDuration}${dietMedical ? ` · Notes: ${dietMedical}` : ''}`,
      { goal: dietGoal, diet: dietType, duration: dietDuration, medicalNotes: dietMedical }
    );
  };

  const activeMeta = selectedSlug ? FOOD_SERVICES.find((s) => s.slug === selectedSlug) : null;

  return (
    <div className="page-content vh-page">
      <div className="vh-topbar">
        <div>
          <Link to="/customer/general-services" className="sb gl sm sz-s" style={{ textDecoration: 'none', display: 'inline-flex', marginBottom: '6px' }}>
            <HiOutlineArrowLeft /> {t('nav.services', 'Services')}
          </Link>
          <h1 className="vh-heading">{t('categories.foodKitchen', 'Food & Kitchen')}</h1>
          <p className="vh-sub">Tap any service photo to view process &amp; request a free quotation.</p>
          <div className="vh-trust-row">
            <span className="vh-trust-chip"><HiOutlineShieldCheck color="#059669" /> FSSAI &amp; Hygiene</span>
            <span className="vh-trust-chip"><HiOutlinePhone color="#1d4ed8" /> Direct Chef Call</span>
            <span className="vh-trust-chip"><HiOutlineDocumentText color="#b45309" /> Editable Quote</span>
          </div>
        </div>
      </div>

      {recentOrders.length > 0 && (
        <div className="vh-orders-strip">
          <span className="vh-orders-label">My Orders:</span>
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

      {/* Clean Image-First Card Grid (Zero wall of text!) */}
      <div className="vh-grid">
        {FOOD_SERVICES.map((svc) => (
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
                  Book <HiOutlineArrowRight />
                </span>
              </div>
            </div>
          </button>
        ))}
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
              {/* Compact 4-Step Process */}
              <div className="vh-steps">
                <div className="vh-step"><strong>1. Send Needs</strong><span>₹0 right now</span></div>
                <div className="vh-step"><strong>2. Direct Call</strong><span>Confirm menu</span></div>
                <div className="vh-step"><strong>3. Quote &amp; Advance</strong><span>Approve to start</span></div>
                <div className="vh-step"><strong>4. Flexible Edit</strong><span>Revise till end</span></div>
              </div>

              {selectedSlug === 'home-chef' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Food Preference</label>
                    <select className="input-field" value={chefDiet} onChange={(e) => setChefDiet(e.target.value)}>
                      <option>Pure Veg</option>
                      <option>Jain (No Onion/Garlic)</option>
                      <option>Swaminarayan</option>
                      <option>Eggitarian</option>
                      <option>Veg + Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Guests / Members</label>
                    <input type="number" min="1" max="100" className="input-field" value={chefGuests} onChange={(e) => setChefGuests(Number(e.target.value) || 1)} />
                  </div>
                  <div>
                    <label className="lb">Cuisine</label>
                    <select className="input-field" value={chefCuisine} onChange={(e) => setChefCuisine(e.target.value)}>
                      <option>North Indian / Punjabi</option>
                      <option>Gujarati / Kathiyawadi</option>
                      <option>South Indian</option>
                      <option>Mughlai / Biryani</option>
                      <option>Indo-Chinese / Continental</option>
                      <option>Mixed Feast</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Spice Level</label>
                    <select className="input-field" value={chefSpice} onChange={(e) => setChefSpice(e.target.value)}>
                      <option>Mild (Kids / Elderly)</option>
                      <option>Medium (Family Safe)</option>
                      <option>Spicy</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Groceries</label>
                    <select className="input-field" value={chefIngredients} onChange={(e) => setChefIngredients(e.target.value)}>
                      <option>Customer provides groceries</option>
                      <option>Chef brings groceries (in quote)</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Kitchen Setup</label>
                    <input type="text" className="input-field" value={chefKitchenNote} onChange={(e) => setChefKitchenNote(e.target.value)} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Dishes / Menu Idea (Optional)</label>
                    <textarea rows={2} className="input-field" placeholder="e.g., Paneer Butter Masala, Dal Makhani, Roti, Sweet..." value={chefDishes} onChange={(e) => setChefDishes(e.target.value)} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Allergies / Special Note</label>
                    <input type="text" className="input-field" placeholder="e.g., Peanut allergy, separate Jain portion" value={chefAllergies} onChange={(e) => setChefAllergies(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'banquet-catering' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Diet Type</label>
                    <select className="input-field" value={catDiet} onChange={(e) => setCatDiet(e.target.value)}>
                      <option>Pure Veg</option>
                      <option>Pure Veg + Separate Jain Counter</option>
                      <option>Swaminarayan Pure Veg</option>
                      <option>Veg + Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Approx Guests</label>
                    <input type="number" min="10" max="1000" className="input-field" value={catGuests} onChange={(e) => setCatGuests(Number(e.target.value) || 10)} />
                  </div>
                  <div>
                    <label className="lb">Service Style</label>
                    <select className="input-field" value={catServiceStyle} onChange={(e) => setCatServiceStyle(e.target.value)}>
                      <option>Buffet + Warmers (Chafing Dishes)</option>
                      <option>Live Counters (Chaat / Dosa / Pasta)</option>
                      <option>Bulk Container Drop-off</option>
                      <option>Sit-Down Thali Service</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Venue</label>
                    <select className="input-field" value={catVenueType} onChange={(e) => setCatVenueType(e.target.value)}>
                      <option>Home / Terrace</option>
                      <option>Society Clubhouse</option>
                      <option>Banquet Hall</option>
                      <option>Open Lawn / Farm</option>
                    </select>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, gridColumn: '1 / -1' }}>
                    <input type="checkbox" checked={catStaffNeeded} onChange={(e) => setCatStaffNeeded(e.target.checked)} />
                    Include serving staff &amp; biodegradable plates
                  </label>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Draft Menu / Counters (Editable till end)</label>
                    <textarea rows={2} className="input-field" placeholder="e.g., Welcome drink, 2 starters, 2 sabzi, dal, pulao, sweet..." value={catMenuItems} onChange={(e) => setCatMenuItems(e.target.value)} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Jain / Allergy Notes</label>
                    <input type="text" className="input-field" placeholder="Optional dietary instructions" value={catAllergies} onChange={(e) => setCatAllergies(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'tiffin-subscription' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Diet Preference</label>
                    <select className="input-field" value={tifDiet} onChange={(e) => setTifDiet(e.target.value)}>
                      <option>Pure Veg</option>
                      <option>Jain (No Onion/Garlic)</option>
                      <option>Swaminarayan</option>
                      <option>High-Protein Veg</option>
                      <option>Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Duration</label>
                    <select className="input-field" value={tifDuration} onChange={(e) => setTifDuration(e.target.value)}>
                      <option>Trial (3 Days)</option>
                      <option>Weekly (5-6 Days)</option>
                      <option>Monthly (24-26 Days)</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Meal Timings</label>
                    <div style={{ display: 'flex', gap: '12px', paddingTop: '8px', fontSize: '0.84rem', fontWeight: 700 }}>
                      {['breakfast', 'lunch', 'dinner'].map((slot) => (
                        <label key={slot} style={{ display: 'flex', alignItems: 'center', gap: '4px', textTransform: 'capitalize' }}>
                          <input type="checkbox" checked={tifSlots[slot]} onChange={() => setTifSlots((p) => ({ ...p, [slot]: !p[slot] }))} />
                          {slot}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="lb">Delivery Days</label>
                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', paddingTop: '6px' }}>
                      {Object.keys(tifDays).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setTifDays((p) => ({ ...p, [d]: !p[d] }))}
                          className={`chip gl sm ${tifDays[d] ? 'active' : ''}`}
                          style={{ textTransform: 'uppercase', padding: '5px 8px', fontSize: '0.7rem' }}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Taste / Oil / Roti Preference</label>
                    <input type="text" className="input-field" value={tifPref} onChange={(e) => setTifPref(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'custom-cake' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Egg / Eggless</label>
                    <select className="input-field" value={cakeEggless} onChange={(e) => setCakeEggless(e.target.value)}>
                      <option>100% Eggless</option>
                      <option>Regular (With Egg)</option>
                      <option>Sugar-Free / Vegan Eggless</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Weight</label>
                    <select className="input-field" value={cakeWeight} onChange={(e) => setCakeWeight(e.target.value)}>
                      <option>0.5 kg</option>
                      <option>1 kg</option>
                      <option>1.5 kg</option>
                      <option>2 kg</option>
                      <option>3 kg (2-Tier)</option>
                      <option>5 kg (Grand Tier)</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Flavor</label>
                    <select className="input-field" value={cakeFlavor} onChange={(e) => setCakeFlavor(e.target.value)}>
                      <option>Belgian Chocolate</option>
                      <option>Red Velvet Cream Cheese</option>
                      <option>Rasmalai Fusion</option>
                      <option>Fresh Fruit Vanilla</option>
                      <option>Butterscotch Crunch</option>
                      <option>Pineapple</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Design Style</label>
                    <select className="input-field" value={cakeStyle} onChange={(e) => setCakeStyle(e.target.value)}>
                      <option>Minimalist Cream</option>
                      <option>Photo Print Cake</option>
                      <option>Theme Fondant</option>
                      <option>Fresh Flowers / Floral</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Message on Cake</label>
                    <input type="text" className="input-field" value={cakeMessage} onChange={(e) => setCakeMessage(e.target.value)} />
                  </div>
                  <div>
                    <label className="lb">Delivery Timing Note</label>
                    <input type="text" className="input-field" placeholder="e.g., Surprise at 7 PM" value={cakeDeliveryNote} onChange={(e) => setCakeDeliveryNote(e.target.value)} />
                  </div>
                </div>
              )}

              {selectedSlug === 'dietician-plan' && (
                <div className="vh-form-grid">
                  <div>
                    <label className="lb">Health Goal</label>
                    <select className="input-field" value={dietGoal} onChange={(e) => setDietGoal(e.target.value)}>
                      <option>Balanced Home Weight Management</option>
                      <option>High-Protein / Muscle Gain</option>
                      <option>Diabetic-Friendly Low GI</option>
                      <option>Elderly Soft &amp; Low-Sodium</option>
                      <option>Post-Pregnancy / Recovery</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Diet Type</label>
                    <select className="input-field" value={dietType} onChange={(e) => setDietType(e.target.value)}>
                      <option>Pure Veg</option>
                      <option>Jain</option>
                      <option>Eggitarian</option>
                      <option>Veg + Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="lb">Duration</label>
                    <select className="input-field" value={dietDuration} onChange={(e) => setDietDuration(e.target.value)}>
                      <option>15 Days</option>
                      <option>30 Days</option>
                      <option>60 Days</option>
                    </select>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="lb">Allergies / Medical Notes</label>
                    <input type="text" className="input-field" placeholder="e.g., Lactose intolerant, BP friendly" value={dietMedical} onChange={(e) => setDietMedical(e.target.value)} />
                  </div>
                </div>
              )}
            </div>

            <div className="vh-modal-footer">
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                Pay <strong>₹0 now</strong> · Pay advance only after quote approval
              </span>
              <button type="submit" className="btn btn-primary" style={{ background: activeMeta.accent, borderColor: activeMeta.accent }}>
                Request Free Quotation <HiOutlineArrowRight />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default FoodKitchenHub;
