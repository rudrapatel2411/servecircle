import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineArrowRight,
  HiOutlineCheckCircle,
  HiOutlineMapPin,
  HiOutlinePhoto,
  HiOutlineSparkles,
  HiOutlineTrash,
  HiOutlineXMark,
} from 'react-icons/hi2';
import { getSession } from '../../utils/authSession';
import { compressImageFile } from '../../utils/imageCompressor';
import {
  AD_CATEGORIES,
  AD_QUICK_CITIES,
  DEFAULT_AD_PRICING,
  computeClientAdQuote,
  fetchAdPricing,
  submitAdvertisement,
} from '../../utils/adApi';
import AdMediaCarousel from './AdMediaCarousel';
import './PlatformAdSpotlight.css';

const QUICK_DAYS = [3, 7, 14, 30];

export default function AdApplyModal({ isOpen, onClose, onCreated }) {
  const session = getSession();
  const defaultCity = session?.user?.city || 'Bhavnagar';

  const [step, setStep] = useState(1);
  const [pricing, setPricing] = useState(DEFAULT_AD_PRICING);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Home Services');
  const [city, setCity] = useState(defaultCity);
  const [targetAllCities, setTargetAllCities] = useState(false);
  const [ctaLabel, setCtaLabel] = useState('Call Now');
  const [ctaUrl, setCtaUrl] = useState('');
  const [images, setImages] = useState([]);
  const [placement, setPlacement] = useState('PLATFORM_AND_MEDIA');
  const [durationDays, setDurationDays] = useState(7);
  const [previewMode, setPreviewMode] = useState('media');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    fetchAdPricing().then(setPricing).catch(() => {});
  }, [isOpen]);

  const quote = useMemo(
    () =>
      computeClientAdQuote({
        placement,
        durationDays,
        targetAllCities,
        pricing,
      }),
    [placement, durationDays, targetAllCities, pricing]
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const handlePhotoPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const maxAllowed = pricing.maxPhotos || 5;
    const room = maxAllowed - images.length;
    if (room <= 0) {
      setError(`Maximum ${maxAllowed} photos allowed per advertisement.`);
      return;
    }

    setCompressing(true);
    setError('');
    try {
      const nextUrls = [];
      for (const file of files.slice(0, room)) {
        const compressed = await compressImageFile(file, 'proof');
        if (compressed?.dataUrl) {
          nextUrls.push(compressed.dataUrl);
        }
      }
      setImages((prev) => [...prev, ...nextUrls]);
    } catch (err) {
      setError(err.message || 'Could not process image. Try JPG, PNG or WebP.');
    } finally {
      setCompressing(false);
    }
  };

  const removePhoto = (idx) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const validateStep1 = () => {
    if (images.length < 1) {
      setError('Upload at least 1 photo for your advertisement.');
      return false;
    }
    if (title.trim().length < 3) {
      setError('Enter a crisp title (min 3 characters).');
      return false;
    }
    if (description.trim().length < 10) {
      setError('Add a helpful description (min 10 characters).');
      return false;
    }
    if (city.trim().length < 2) {
      setError('Please enter or select your target city (e.g., Bhavnagar).');
      return false;
    }
    setError('');
    return true;
  };

  const handleSubmit = async () => {
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const created = await submitAdvertisement({
        title: title.trim(),
        description: description.trim(),
        category,
        city: city.trim(),
        targetAllCities,
        images,
        ctaLabel: ctaUrl.trim() ? ctaLabel : '',
        ctaUrl: ctaUrl.trim() || undefined,
        placement,
        durationDays: Number(durationDays),
      });
      setStep(1);
      setTitle('');
      setDescription('');
      setImages([]);
      setCtaUrl('');
      onCreated?.(created);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not submit advertisement.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Apply for Advertisement"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(11, 30, 79, 0.55)',
        backdropFilter: 'blur(8px)',
        zIndex: 2500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '92dvh',
          background: '#fff',
          borderRadius: '24px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px -18px rgba(11, 30, 79, 0.45)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0b1e4f', fontFamily: 'Outfit, sans-serif' }}>
              Post an Advertisement
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748b' }}>
              Step {step} of 3 · {step === 1 ? 'Photos & Details' : step === 2 ? 'Placement & Duration' : 'Preview & Submit'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '50%',
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: '#334155',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <HiOutlineXMark size={18} />
          </button>
        </div>

        {/* Stepper Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', padding: '10px 20px 0' }}>
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              style={{
                height: '4px',
                borderRadius: '999px',
                background: s <= step ? 'linear-gradient(90deg, #1646d6, #3b82f6)' : '#e2e8f0',
                transition: 'background 0.25s ease',
              }}
            />
          ))}
        </div>

        {/* Scrollable Body */}
        <div style={{ padding: '16px 20px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {step === 1 && (
            <>
              {/* Photos */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a' }}>
                    Photos ({images.length}/{pricing.maxPhotos || 5}) *
                  </label>
                  <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Stored on Cloudinary CDN</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: '8px' }}>
                  {images.map((url, idx) => (
                    <div key={idx} style={{ position: 'relative', aspectRatio: '1/1', borderRadius: '12px', overflow: 'hidden', border: idx === 0 ? '2px solid #2563eb' : '1px solid #cbd5e1' }}>
                      <img src={url} alt={`Upload ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      {idx === 0 && (
                        <span style={{ position: 'absolute', bottom: '4px', left: '4px', fontSize: '0.6rem', fontWeight: 800, background: 'rgba(22,70,214,0.88)', color: '#fff', padding: '1px 5px', borderRadius: '4px' }}>
                          Cover
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removePhoto(idx)}
                        style={{
                          position: 'absolute',
                          top: '4px',
                          right: '4px',
                          width: '22px',
                          height: '22px',
                          borderRadius: '50%',
                          border: 'none',
                          background: 'rgba(15,23,42,0.72)',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineTrash size={12} />
                      </button>
                    </div>
                  ))}
                  {images.length < (pricing.maxPhotos || 5) && (
                    <label
                      style={{
                        aspectRatio: '1/1',
                        borderRadius: '12px',
                        border: '2px dashed #93c5fd',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <HiOutlinePhoto size={22} />
                      <span>{compressing ? 'Adding...' : 'Add Photo'}</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handlePhotoPick} style={{ display: 'none' }} />
                    </label>
                  )}
                </div>
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label>Ad Title * ({title.length}/90)</label>
                <input
                  className="input-field"
                  maxLength={90}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Summer AC Service 25% Off in Bhavnagar"
                />
              </div>

              <div className="input-group" style={{ marginBottom: 0 }}>
                <label>Description * ({description.length}/800)</label>
                <textarea
                  className="input-field"
                  rows={3}
                  maxLength={800}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Share offer details, validity, area coverage, and why people should check it out..."
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>Category</label>
                  <select className="input-field" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {AD_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>City / Location *</label>
                  <input
                    className="input-field"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g., Bhavnagar"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {AD_QUICK_CITIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCity(c)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '999px',
                      border: city.toLowerCase() === c.toLowerCase() ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                      background: city.toLowerCase() === c.toLowerCase() ? '#eff6ff' : '#fff',
                      color: city.toLowerCase() === c.toLowerCase() ? '#1d4ed8' : '#475569',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#334155', cursor: 'pointer' }}>
                <input type="checkbox" checked={targetAllCities} onChange={(e) => setTargetAllCities(e.target.checked)} />
                Show in <strong>All Cities</strong> (not just {city || 'selected city'})
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 150px) 1fr', gap: '10px' }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>Button Label</label>
                  <select className="input-field" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)}>
                    <option value="Call Now">Call Now</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Visit Offer">Visit Offer</option>
                    <option value="Book Service">Book Service</option>
                  </select>
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label>Phone / Link (Optional)</label>
                  <input
                    className="input-field"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="e.g., tel:9876543210 or https://..."
                  />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                {/* Option 1: Media Only */}
                <button
                  type="button"
                  onClick={() => setPlacement('MEDIA_ONLY')}
                  style={{
                    textAlign: 'left',
                    padding: '16px',
                    borderRadius: '18px',
                    border: placement === 'MEDIA_ONLY' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    background: placement === 'MEDIA_ONLY' ? '#eff6ff' : '#fff',
                    cursor: 'pointer',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ color: '#0f172a', fontSize: '0.94rem' }}>Media Page Only</strong>
                    {placement === 'MEDIA_ONLY' && <HiOutlineCheckCircle size={20} color="#2563eb" />}
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#1d4ed8' }}>
                    ₹{pricing.mediaPricePerDay}<span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b' }}>/day</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                    Insta/FB style post inside ServeCircle Media feed + Save &amp; Share. Budget friendly.
                  </div>
                </button>

                {/* Option 2: Platform + Media */}
                <button
                  type="button"
                  onClick={() => setPlacement('PLATFORM_AND_MEDIA')}
                  style={{
                    textAlign: 'left',
                    padding: '16px',
                    borderRadius: '18px',
                    border: placement === 'PLATFORM_AND_MEDIA' ? '2px solid #d97706' : '1px solid #cbd5e1',
                    background: placement === 'PLATFORM_AND_MEDIA' ? 'linear-gradient(135deg, #fffbeb, #fef3c7)' : '#fff',
                    cursor: 'pointer',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <strong style={{ color: '#0f172a', fontSize: '0.94rem' }}>Platform + Media</strong>
                    <span className="sc-ad-badge">Best Reach</span>
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#b45309' }}>
                    ₹{pricing.platformPricePerDay}<span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b' }}>/day</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                    Featured on Dashboard Spotlight (FREE/PLUS &amp; Workers) + Media Page with click-to-post redirect.
                  </div>
                </button>
              </div>

              <div style={{ padding: '14px 16px', borderRadius: '16px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>Duration (Max 30 Days)</strong>
                  <span style={{ fontSize: '1rem', fontWeight: 800, color: '#1646d6' }}>{durationDays} {durationDays === 1 ? 'Day' : 'Days'}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  value={durationDays}
                  onChange={(e) => setDurationDays(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#1646d6' }}
                />
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                  {QUICK_DAYS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDurationDays(d)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '999px',
                        border: durationDays === d ? '1.5px solid #1646d6' : '1px solid #cbd5e1',
                        background: durationDays === d ? '#1646d6' : '#fff',
                        color: durationDays === d ? '#fff' : '#334155',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {d} Days {d >= 30 ? '(-20%)' : d >= 15 ? '(-15%)' : d >= 7 ? '(-10%)' : ''}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Breakdown */}
              <div style={{ padding: '14px 16px', borderRadius: '16px', border: '1px solid #cbd5e1', background: '#fff', display: 'grid', gap: '6px', fontSize: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#475569' }}>Rate ({quote.durationDays} × ₹{quote.pricePerDayInr}/day)</span>
                  <strong>₹{quote.subtotalInr.toLocaleString('en-IN')}</strong>
                </div>
                {quote.discountInr > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                    <span>Duration Discount ({quote.discountPct}%)</span>
                    <strong>- ₹{quote.discountInr.toLocaleString('en-IN')}</strong>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #cbd5e1', paddingTop: '8px', marginTop: '4px', fontSize: '1.05rem', color: '#0b1e4f' }}>
                  <strong>Total Payable (Demo)</strong>
                  <strong>₹{quote.totalAmountInr.toLocaleString('en-IN')}</strong>
                </div>
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                Note: <strong>PRO &amp; ULTRA</strong> subscribers get an ad-free dashboard; your ad will still be visible to them on the Media Page!
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setPreviewMode('media')}
                  className={previewMode === 'media' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                >
                  Media Post Preview
                </button>
                {placement === 'PLATFORM_AND_MEDIA' && (
                  <button
                    type="button"
                    onClick={() => setPreviewMode('banner')}
                    className={previewMode === 'banner' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                  >
                    Dashboard AD Preview
                  </button>
                )}
              </div>

              {previewMode === 'banner' && placement === 'PLATFORM_AND_MEDIA' ? (
                <div className="sc-ad-spot" style={{ cursor: 'default' }}>
                  {images[0] && <img className="sc-ad-spot-img" src={images[0]} alt={title} />}
                  <span className="sc-ad-micro-tag">Ad</span>
                  <span className="sc-ad-spot-dismiss" aria-hidden="true" style={{ cursor: 'default' }}>
                    <HiOutlineXMark size={14} />
                  </span>
                </div>
              ) : (
                <div className="sc-media-card" style={{ border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#eff6ff', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                        {(session?.user?.name || 'U').slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>{session?.user?.name || 'You'}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>📍 {targetAllCities ? 'All Cities' : city} · {durationDays}d</div>
                      </div>
                    </div>
                    <span className="sc-ad-badge">AD</span>
                  </div>
                  <AdMediaCarousel images={images} title={title} eagerFirst />
                  <div>
                    <h4 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: '#0b1e4f' }}>{title}</h4>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#475569', whiteSpace: 'pre-line' }}>{description}</p>
                  </div>
                </div>
              )}

              <div style={{ padding: '12px 14px', borderRadius: '14px', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '0.8rem', color: '#166534' }}>
                <HiOutlineSparkles style={{ verticalAlign: 'middle', marginRight: '6px' }} />
                Total: <strong>₹{quote.totalAmountInr.toLocaleString('en-IN')}</strong> ({placement === 'PLATFORM_AND_MEDIA' ? 'Platform + Media' : 'Media Only'} · {durationDays} days). After Admin approval, your ad goes live immediately!
              </div>
            </>
          )}
        </div>

        {/* Sticky Error Bar (Always visible above Next / Submit buttons on Phone & PC) */}
        {error && (
          <div
            role="alert"
            style={{
              padding: '10px 20px',
              background: '#fef2f2',
              borderTop: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: '0.82rem',
              fontWeight: 700,
            }}
          >
            {error}
          </div>
        )}

        {/* Footer Actions */}
        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            background: '#f8fafc',
          }}
        >
          {step > 1 ? (
            <button type="button" className="btn btn-outline" onClick={() => setStep((s) => s - 1)}>
              <HiOutlineArrowLeft /> Back
            </button>
          ) : (
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (step === 1 && !validateStep1()) return;
                setStep((s) => s + 1);
              }}
            >
              Next <HiOutlineArrowRight />
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
              {submitting ? 'Uploading & Submitting...' : `Pay ₹${quote.totalAmountInr} (Demo) & Submit`}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
