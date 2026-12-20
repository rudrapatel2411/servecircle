import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HiOutlineXMark } from 'react-icons/hi2';
import { getSession } from '../../utils/authSession';
import {
  fetchPlatformSpotlight,
  getMediaBasePath,
  optimizeAdImageUrl,
  trackAdInteraction,
} from '../../utils/adApi';
import './PlatformAdSpotlight.css';

const ROTATE_INTERVAL_MS = 10_000;

/**
 * Pure photo-only website Display Ad Banner for Customer & Worker Dashboards.
 * - Server-enforced AD-FREE for PRO & ULTRA customers ({ adFree: true } -> renders null).
 * - Shows 1 district ad photo at a time (no extra card UI), rotates every 10s.
 * - Clicking X hides it temporarily and brings the next ad back after 10s.
 * - Clicking the photo opens /<role>/media?ad=<id> with that post highlighted.
 */
export default function PlatformAdSpotlight({ city = '', variant = 'banner' }) {
  const navigate = useNavigate();
  const session = getSession();
  const role = session?.user?.role || 'customer';
  const resolvedCity = city || session?.user?.city || 'Bhavnagar';

  const [ads, setAds] = useState([]);
  const [adFree, setAdFree] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [hidden, setHidden] = useState(false);
  const viewedIdsRef = useRef(new Set());

  useEffect(() => {
    let mounted = true;
    fetchPlatformSpotlight(resolvedCity)
      .then((res) => {
        if (!mounted) return;
        if (res?.adFree) {
          setAdFree(true);
          setAds([]);
          return;
        }
        setAdFree(false);
        setActiveIdx(0);
        setAds(Array.isArray(res?.ads) ? res.ads : []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [resolvedCity]);

  // If closed via X, reappear after 10s with the next district ad
  useEffect(() => {
    if (!hidden) return undefined;
    const timer = setTimeout(() => {
      setActiveIdx((prev) => (ads.length > 0 ? (prev + 1) % ads.length : 0));
      setHidden(false);
    }, ROTATE_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [hidden, ads.length]);

  // Rotate to next district ad every 10s while visible
  useEffect(() => {
    if (hidden || ads.length <= 1) return undefined;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % ads.length);
    }, ROTATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hidden, ads.length]);

  const currentAd = ads[activeIdx] || null;

  useEffect(() => {
    if (!currentAd?.id || adFree || hidden) return;
    if (viewedIdsRef.current.has(currentAd.id)) return;
    viewedIdsRef.current.add(currentAd.id);
    trackAdInteraction(currentAd.id, 'VIEW');
  }, [currentAd?.id, adFree, hidden]);

  if (adFree || hidden || !currentAd) return null;

  const bannerImg = optimizeAdImageUrl(currentAd.images?.[0], 'feed');
  if (!bannerImg) return null;

  const mediaPath = getMediaBasePath(role);

  const handleOpen = () => {
    trackAdInteraction(currentAd.id, 'CLICK');
    navigate(`${mediaPath}?ad=${encodeURIComponent(currentAd.id)}`);
  };

  const handleClose = (e) => {
    e.stopPropagation();
    setHidden(true);
  };

  if (variant === 'tile') {
    return (
      <div
        key={currentAd.id}
        className="sc-ad-spot sc-ad-spot--tile"
        role="button"
        tabIndex={0}
        onClick={handleOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpen();
          }
        }}
        aria-label={`Sponsored ad: ${currentAd.title}`}
      >
        <img
          className="sc-ad-spot-tile-img"
          src={bannerImg}
          alt={currentAd.title}
          loading="lazy"
          decoding="async"
        />
        <span className="sc-ad-micro-tag">Ad</span>
        <button
          type="button"
          className="sc-ad-spot-dismiss"
          onClick={handleClose}
          title="Close ad"
          aria-label="Close ad"
        >
          <HiOutlineXMark size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="sc-ad-unit-wrap">
      <div
        key={currentAd.id}
        className="sc-ad-spot"
        role="button"
        tabIndex={0}
        onClick={handleOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpen();
          }
        }}
        aria-label={`Sponsored ad: ${currentAd.title}`}
      >
        <img
          className="sc-ad-spot-img"
          src={bannerImg}
          alt={currentAd.title}
          loading="lazy"
          decoding="async"
        />
        <span className="sc-ad-micro-tag">Ad</span>
        <button
          type="button"
          className="sc-ad-spot-dismiss"
          onClick={handleClose}
          title="Close ad"
          aria-label="Close ad"
        >
          <HiOutlineXMark size={14} />
        </button>
      </div>
    </div>
  );
}
