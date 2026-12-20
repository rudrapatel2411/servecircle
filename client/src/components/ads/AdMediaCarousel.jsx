import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HiOutlineChevronLeft, HiOutlineChevronRight, HiOutlineXMark } from 'react-icons/hi2';
import { optimizeAdImageUrl } from '../../utils/adApi';
import './PlatformAdSpotlight.css';

/**
 * Instagram-style multi-photo swipeable carousel built on pure CSS scroll-snap.
 * Zero extra slider bundle weight, silky 60fps mobile swipe, desktop arrows + lightbox.
 */
export default function AdMediaCarousel({ images = [], title = 'Advertisement', eagerFirst = false }) {
  const trackRef = useRef(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState('');

  const validImages = Array.isArray(images) ? images.filter(Boolean) : [];
  if (validImages.length === 0) return null;

  const scrollToSlide = (idx) => {
    const clamped = Math.max(0, Math.min(validImages.length - 1, idx));
    setActiveIdx(clamped);
    const el = trackRef.current;
    if (el) {
      el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
    }
  };

  const handleScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== activeIdx) setActiveIdx(Math.max(0, Math.min(validImages.length - 1, idx)));
  };

  return (
    <>
      <div className="sc-ad-carousel">
        <div ref={trackRef} className="sc-ad-carousel-track" onScroll={handleScroll}>
          {validImages.map((img, i) => (
            <div
              key={`${img.slice(0, 32)}-${i}`}
              className="sc-ad-carousel-slide"
              onClick={() => setLightboxUrl(optimizeAdImageUrl(img, 'lightbox'))}
            >
              <img
                src={optimizeAdImageUrl(img, 'feed')}
                alt={`${title} - photo ${i + 1}`}
                loading={eagerFirst && i === 0 ? 'eager' : 'lazy'}
                decoding="async"
              />
            </div>
          ))}
        </div>

        {validImages.length > 1 && (
          <>
            <span className="sc-ad-carousel-counter">
              {activeIdx + 1} / {validImages.length}
            </span>
            {activeIdx > 0 && (
              <button
                type="button"
                className="sc-ad-carousel-arrow prev"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollToSlide(activeIdx - 1);
                }}
                aria-label="Previous photo"
              >
                <HiOutlineChevronLeft size={18} />
              </button>
            )}
            {activeIdx < validImages.length - 1 && (
              <button
                type="button"
                className="sc-ad-carousel-arrow next"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollToSlide(activeIdx + 1);
                }}
                aria-label="Next photo"
              >
                <HiOutlineChevronRight size={18} />
              </button>
            )}
            <div className="sc-ad-carousel-dots">
              {validImages.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Slide ${i + 1}`}
                  className={`sc-ad-carousel-dot${i === activeIdx ? ' active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollToSlide(i);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {lightboxUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setLightboxUrl('')}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.92)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl('')}
              aria-label="Close image preview"
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.4)',
                background: 'rgba(255,255,255,0.12)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <HiOutlineXMark size={22} />
            </button>
            <img
              src={lightboxUrl}
              alt={title}
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: '12px', objectFit: 'contain' }}
            />
          </div>,
          document.body
        )}
    </>
  );
}
