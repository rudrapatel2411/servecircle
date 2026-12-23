import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
  HiOutlineDocumentText,
  HiOutlinePhone,
  HiOutlineShieldCheck,
} from 'react-icons/hi2';
import { fetchCustomerBookings } from '../../utils/bookingApi';
import '../Dashboard.css';
import './CustomerPages.css';

const FOOD_SERVICES = [
  {
    slug: 'home-chef',
    title: 'Home Chef (Party / Family Meal)',
    badge: 'Most Booked',
    accent: '#ea580c',
    bg: '#fff7ed',
    estLabel: 'Starts ₹599 + groceries/extra',
    summary: 'Verified cook comes to your kitchen for dinners, family poojas, or guest feasts. Pure Veg, Jain & Non-Veg options.',
  },
  {
    slug: 'banquet-catering',
    title: 'Event Catering & Buffet',
    badge: 'Flexible Menu',
    accent: '#b45309',
    bg: '#fffbeb',
    estLabel: 'Starts ₹2,999 (Quote-based)',
    summary: 'House parties, mundan, engagement, or society functions. Dishes & guest count stay editable via quote until event ends.',
  },
  {
    slug: 'tiffin-subscription',
    title: 'Daily Tiffin / Dabba Service',
    badge: 'Fresh Home-Style',
    accent: '#059669',
    bg: '#ecfdf5',
    estLabel: 'Starts ₹2,499 (Weekly / Monthly)',
    summary: 'Daily hygienic home-style dabba tailored to your spice level, Jain/Veg preference & delivery days.',
  },
  {
    slug: 'custom-cake',
    title: 'Custom Birthday & Party Cake',
    badge: 'Eggless Available',
    accent: '#db2777',
    bg: '#fdf2f8',
    estLabel: 'Starts ₹799 (Custom quote)',
    summary: 'Freshly baked minimalist, fruit, photo, or fondant cakes with custom piping message & cold-box handover.',
  },
  {
    slug: 'dietician-plan',
    title: 'Diet & Healthy Meal Plan',
    badge: 'Nutrition Focus',
    accent: '#0284c7',
    bg: '#f0f9ff',
    estLabel: 'Starts ₹399 (Custom plan)',
    summary: 'Diabetic-friendly, high-protein, weight-management or elderly low-sodium meal planning & prep guidance.',
  },
];

const FoodKitchenHub = () => {
  const navigate = useNavigate();
  const [activeCard, setActiveCard] = useState('home-chef');
  const [recentOrders, setRecentOrders] = useState([]);

  // 1. Home Chef state
  const [chefDiet, setChefDiet] = useState('Pure Veg');
  const [chefGuests, setChefGuests] = useState(6);
  const [chefCuisine, setChefCuisine] = useState('North Indian / Punjabi');
  const [chefSpice, setChefSpice] = useState('Medium (Family Safe)');
  const [chefIngredients, setChefIngredients] = useState('Customer provides groceries');
  const [chefDishes, setChefDishes] = useState('');
  const [chefAllergies, setChefAllergies] = useState('');
  const [chefKitchenNote, setChefKitchenNote] = useState('Gas stove & basic utensils available');

  // 2. Catering state
  const [catDiet, setCatDiet] = useState('Pure Veg');
  const [catGuests, setCatGuests] = useState(40);
  const [catServiceStyle, setCatServiceStyle] = useState('Buffet + Warmers (Chafing Dishes)');
  const [catVenueType, setCatVenueType] = useState('Home / Terrace');
  const [catStaffNeeded, setCatStaffNeeded] = useState(true);
  const [catMenuItems, setCatMenuItems] = useState('');
  const [catAllergies, setCatAllergies] = useState('');

  // 3. Tiffin state
  const [tifDiet, setTifDiet] = useState('Pure Veg');
  const [tifDuration, setTifDuration] = useState('Monthly (24-26 Days)');
  const [tifSlots, setTifSlots] = useState({ lunch: true, dinner: true, breakfast: false });
  const [tifDays, setTifDays] = useState({ mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: false });
  const [tifPref, setTifPref] = useState('Less oil & mild spice, home-style roti/sabzi/dal/rice');

  // 4. Custom Cake state
  const [cakeEggless, setCakeEggless] = useState('100% Eggless');
  const [cakeWeight, setCakeWeight] = useState('1 kg');
  const [cakeFlavor, setCakeFlavor] = useState('Belgian Chocolate');
  const [cakeStyle, setCakeStyle] = useState('Minimalist Cream');
  const [cakeMessage, setCakeMessage] = useState('Happy Birthday!');
  const [cakeDeliveryNote, setCakeDeliveryNote] = useState('');

  // 5. Diet Plan state
  const [dietGoal, setDietGoal] = useState('Balanced Home Weight Management');
  const [dietType, setDietType] = useState('Pure Veg');
  const [dietMedical, setDietMedical] = useState('');
  const [dietDuration, setDietDuration] = useState('30 Days');

  useEffect(() => {
    fetchCustomerBookings()
      .then((list) => {
        const foodOrders = (list || []).filter((b) => b.category?.slug === 'food-kitchen');
        setRecentOrders(foodOrders.slice(0, 4));
      })
      .catch(() => {});
  }, []);

  const goToQuoteBooking = (slug, summary, reqObj) => {
    const qs = new URLSearchParams({
      serviceId: slug,
      category: 'food-kitchen',
      problem: summary,
      requirements: JSON.stringify(reqObj),
    });
    navigate(`/customer/book?${qs.toString()}`);
  };

  const handleBookActive = (e) => {
    e.preventDefault();
    if (activeCard === 'home-chef') {
      goToQuoteBooking(
        'home-chef',
        `Home Chef · ${chefDiet} · ${chefGuests} guests · ${chefCuisine} · Spice: ${chefSpice} · ${chefIngredients}${chefDishes ? ` · Menu: ${chefDishes}` : ''}${chefAllergies ? ` · Allergies/Note: ${chefAllergies}` : ''}`,
        { diet: chefDiet, guests: chefGuests, cuisine: chefCuisine, spiceLevel: chefSpice, ingredientsBy: chefIngredients, dishes: chefDishes, allergies: chefAllergies, kitchenSetup: chefKitchenNote }
      );
      return;
    }
    if (activeCard === 'banquet-catering') {
      goToQuoteBooking(
        'banquet-catering',
        `Event Catering · ${catDiet} · ${catGuests} guests · ${catServiceStyle} · Venue: ${catVenueType} · Serving Staff: ${catStaffNeeded ? 'Yes' : 'No'}${catMenuItems ? ` · Dishes: ${catMenuItems}` : ''}${catAllergies ? ` · Jain/Allergy: ${catAllergies}` : ''}`,
        { diet: catDiet, guests: catGuests, serviceStyle: catServiceStyle, venueType: catVenueType, servingStaffNeeded: catStaffNeeded, menuIdea: catMenuItems, allergies: catAllergies }
      );
      return;
    }
    if (activeCard === 'tiffin-subscription') {
      const mealList = Object.entries(tifSlots).filter(([, v]) => v).map(([k]) => k).join(', ') || 'lunch';
      const dayList = Object.entries(tifDays).filter(([, v]) => v).map(([k]) => k.toUpperCase()).join(', ') || 'MON-FRI';
      goToQuoteBooking(
        'tiffin-subscription',
        `Daily Tiffin · ${tifDiet} · ${tifDuration} · Meals: ${mealList} · Days: ${dayList} · Pref: ${tifPref}`,
        { diet: tifDiet, duration: tifDuration, mealSlots: mealList, deliveryDays: dayList, preference: tifPref }
      );
      return;
    }
    if (activeCard === 'custom-cake') {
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

  const selectedMeta = FOOD_SERVICES.find((s) => s.slug === activeCard) || FOOD_SERVICES[0];

  return (
    <div className="page-content" style={{ maxWidth: '1120px', margin: '0 auto', paddingBottom: '80px' }}>
      <Link to="/customer/general-services" className="sb gl sm sz-s" style={{ textDecoration: 'none', marginBottom: '14px', display: 'inline-flex' }}>
        <HiOutlineArrowLeft /> Back to Services
      </Link>

      <div className="gl gl-static" style={{ padding: '20px 22px', borderRadius: '22px', marginBottom: '18px', borderLeft: '4px solid #ea580c' }}>
        <h1 style={{ margin: '0 0 6px', fontSize: '1.5rem', fontWeight: 900, color: '#0f172a' }}>
          Food &amp; Kitchen — Quotation-First Services
        </h1>
        <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
          Har service ka alag card hai — sirf zaroori details bhejo (<strong>₹0 right now</strong>). Verified chef/caterer se direct call karke menu final karo, quotation approve karke <strong>advance payment</strong> karo, tabhi kaam start hoga. Catering/dishes fix na ho toh service end hone tak quotation edit ho sakta hai.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px', fontSize: '0.75rem', fontWeight: 800 }}>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#ecfdf5', color: '#047857' }}>
            <HiOutlineShieldCheck style={{ verticalAlign: 'middle' }} /> FSSAI &amp; Hygiene Checked
          </span>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8' }}>
            <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Customer ↔ Chef Phone Visible
          </span>
          <span style={{ padding: '4px 10px', borderRadius: '999px', background: '#fffbeb', color: '#b45309' }}>
            <HiOutlineDocumentText style={{ verticalAlign: 'middle' }} /> Editable Quotation Until Finish
          </span>
        </div>
      </div>

      {/* Live Active Food Orders */}
      {recentOrders.length > 0 && (
        <div className="gl gl-static" style={{ padding: '14px 18px', borderRadius: '18px', marginBottom: '18px' }}>
          <strong style={{ fontSize: '0.9rem', display: 'block', marginBottom: '8px' }}>
            Your Recent Food &amp; Kitchen Orders ({recentOrders.length})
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
                      ● Quotation waiting for your approval →
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* 5 Separate Clean Service Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        {FOOD_SERVICES.map((svc) => {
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

      {/* Tailored Real-Life Needs Form for Selected Service Card */}
      <form onSubmit={handleBookActive} className="gl gl-static" style={{ padding: '22px', borderRadius: '22px', borderTop: `4px solid ${selectedMeta.accent}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#0f172a' }}>{selectedMeta.title} — Your Needs</h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
              Fill only what applies to you. Exact final price &amp; advance % come in your specialist&apos;s quotation.
            </p>
          </div>
          <span style={{ fontSize: '0.76rem', fontWeight: 800, padding: '4px 10px', borderRadius: '999px', background: selectedMeta.bg, color: selectedMeta.accent }}>
            ₹0 to Request Quote
          </span>
        </div>

        {activeCard === 'home-chef' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Food Preference (Veg / Jain / Non-Veg)</label>
              <select className="input-field" value={chefDiet} onChange={(e) => setChefDiet(e.target.value)}>
                <option>Pure Veg</option>
                <option>Jain (No Onion/Garlic)</option>
                <option>Veg + Non-Veg</option>
                <option>Swaminarayan</option>
                <option>Eggitarian</option>
              </select>
            </div>
            <div>
              <label className="lb">Expected Guests / Family Members</label>
              <input type="number" min="1" max="100" className="input-field" value={chefGuests} onChange={(e) => setChefGuests(Number(e.target.value) || 1)} />
            </div>
            <div>
              <label className="lb">Cuisine Type</label>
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
                <option>Mild (Kids / Elderly Friendly)</option>
                <option>Medium (Family Safe)</option>
                <option>Spicy</option>
              </select>
            </div>
            <div>
              <label className="lb">Groceries / Raw Material</label>
              <select className="input-field" value={chefIngredients} onChange={(e) => setChefIngredients(e.target.value)}>
                <option>Customer provides groceries</option>
                <option>Chef brings groceries (billed in quote)</option>
              </select>
            </div>
            <div>
              <label className="lb">Kitchen Setup Note</label>
              <input type="text" className="input-field" value={chefKitchenNote} onChange={(e) => setChefKitchenNote(e.target.value)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Dishes / Menu Idea (Can be edited later with Chef)</label>
              <textarea rows={2} className="input-field" placeholder="e.g., Paneer Butter Masala, Dal Makhani, Jeera Rice, Butter Roti, Gulab Jamun..." value={chefDishes} onChange={(e) => setChefDishes(e.target.value)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Allergies / Separate Jain / Elderly Notes</label>
              <input type="text" className="input-field" placeholder="e.g., Peanut allergy, 2 plates less salt for grandparents" value={chefAllergies} onChange={(e) => setChefAllergies(e.target.value)} />
            </div>
          </div>
        )}

        {activeCard === 'banquet-catering' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Catering Diet Type</label>
              <select className="input-field" value={catDiet} onChange={(e) => setCatDiet(e.target.value)}>
                <option>Pure Veg</option>
                <option>Pure Veg + Separate Jain Counter</option>
                <option>Veg + Non-Veg</option>
                <option>Swaminarayan Pure Veg</option>
              </select>
            </div>
            <div>
              <label className="lb">Expected Guests (Approx — Editable Later)</label>
              <input type="number" min="10" max="1000" className="input-field" value={catGuests} onChange={(e) => setCatGuests(Number(e.target.value) || 10)} />
            </div>
            <div>
              <label className="lb">Serving Style</label>
              <select className="input-field" value={catServiceStyle} onChange={(e) => setCatServiceStyle(e.target.value)}>
                <option>Buffet + Warmers (Chafing Dishes)</option>
                <option>Live Counters (Chaat / Dosa / Pasta)</option>
                <option>Food Drop-off in Bulk Containers</option>
                <option>Sit-Down Pangat / Thali Service</option>
              </select>
            </div>
            <div>
              <label className="lb">Venue Type</label>
              <select className="input-field" value={catVenueType} onChange={(e) => setCatVenueType(e.target.value)}>
                <option>Home / Terrace</option>
                <option>Society Clubhouse</option>
                <option>Banquet Hall</option>
                <option>Open Lawn / Farm</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, paddingTop: '20px' }}>
              <input type="checkbox" checked={catStaffNeeded} onChange={(e) => setCatStaffNeeded(e.target.checked)} />
              Include serving staff &amp; biodegradable plates
            </label>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Draft Dishes / Counters (Not final — can revise anytime until event ends!)</label>
              <textarea rows={2} className="input-field" placeholder="e.g., Welcome drink, 2 starters, 2 paneer/veg sabzi, dal, pulao, naan/roti, sweet..." value={catMenuItems} onChange={(e) => setCatMenuItems(e.target.value)} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Special Dietary / Extra Hygiene Requirements</label>
              <input type="text" className="input-field" placeholder="e.g., Separate Jain vessel, kids mild counter, filtered water dispenser" value={catAllergies} onChange={(e) => setCatAllergies(e.target.value)} />
            </div>
          </div>
        )}

        {activeCard === 'tiffin-subscription' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Diet Preference</label>
              <select className="input-field" value={tifDiet} onChange={(e) => setTifDiet(e.target.value)}>
                <option>Pure Veg</option>
                <option>Jain (No Onion/Garlic)</option>
                <option>Swaminarayan</option>
                <option>High-Protein Veg / Paneer</option>
                <option>Non-Veg</option>
              </select>
            </div>
            <div>
              <label className="lb">Plan Duration</label>
              <select className="input-field" value={tifDuration} onChange={(e) => setTifDuration(e.target.value)}>
                <option>Trial (3 Days)</option>
                <option>Weekly (5-6 Days)</option>
                <option>Monthly (24-26 Days)</option>
              </select>
            </div>
            <div>
              <label className="lb">Meal Timings</label>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '8px', fontSize: '0.84rem', fontWeight: 700 }}>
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
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingTop: '6px' }}>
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

        {activeCard === 'custom-cake' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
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
              <label className="lb">Reference / Delivery Timing Note</label>
              <input type="text" className="input-field" placeholder="e.g., Surprise handover at 7 PM, candles/knife needed" value={cakeDeliveryNote} onChange={(e) => setCakeDeliveryNote(e.target.value)} />
            </div>
          </div>
        )}

        {activeCard === 'dietician-plan' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <div>
              <label className="lb">Health / Meal Goal</label>
              <select className="input-field" value={dietGoal} onChange={(e) => setDietGoal(e.target.value)}>
                <option>Balanced Home Weight Management</option>
                <option>High-Protein / Muscle Gain</option>
                <option>Diabetic-Friendly Low GI</option>
                <option>Elderly Soft &amp; Low-Sodium Meals</option>
                <option>Post-Pregnancy / Recovery Nutrition</option>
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
              <label className="lb">Plan Duration</label>
              <select className="input-field" value={dietDuration} onChange={(e) => setDietDuration(e.target.value)}>
                <option>15 Days</option>
                <option>30 Days</option>
                <option>60 Days</option>
              </select>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className="lb">Allergies / Medical / Food Dislikes</label>
              <input type="text" className="input-field" placeholder="e.g., Lactose intolerant, avoid brinjal, BP friendly" value={dietMedical} onChange={(e) => setDietMedical(e.target.value)} />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '18px', paddingTop: '14px', borderTop: '1px dashed #cbd5e1' }}>
          <div style={{ fontSize: '0.8rem', color: '#475569' }}>
            <HiOutlineCheckCircle style={{ color: '#059669', verticalAlign: 'middle' }} /> Next step: Confirm address &amp; time → Specialist calls → Sends quote → Pay advance only if you approve!
          </div>
          <button type="submit" className="btn btn-primary" style={{ background: selectedMeta.accent, borderColor: selectedMeta.accent }}>
            Request Free Quotation →
          </button>
        </div>
      </form>
    </div>
  );
};

export default FoodKitchenHub;
