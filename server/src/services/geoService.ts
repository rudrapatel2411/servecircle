import { AppError } from '../lib/errors.js';
import { TtlCache } from '../lib/ttlCache.js';

const EARTH_RADIUS_KM = 6371;
const NOMINATIM_TIMEOUT_MS = 3500;
const FALLBACK_GEOCODE_TIMEOUT_MS = 5000;
const GEOCODE_CACHE_TTL_MS = 10 * 60_000;
const reverseGeocodeCache = new TtlCache<GeocodedAddressResult>(400);
const forwardGeocodeCache = new TtlCache<GeocodedAddressResult[]>(300);
const GEO_HEADERS = {
  'User-Agent': 'ServeCircle-Marketplace/1.0 (https://servecircle.in)',
  'Accept-Language': 'en-IN,en;q=0.9',
};

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two WGS-84 points.
 */
export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(3));
}

/**
 * Computes an indexed bounding box around a coordinate for fast PostgreSQL B-tree pre-filtering.
 */
export function computeBoundingBox(lat: number, lng: number, radiusKm: number) {
  const latDelta = radiusKm / 111.045;
  const cosLat = Math.max(0.1, Math.cos(toRadians(lat)));
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

/**
 * Honest arrival distance summary without fabricating road-routing minutes when no routing engine is configured.
 */
export function buildArrivalDistanceNote(distanceKm: number | null | undefined): string {
  if (distanceKm === null || distanceKm === undefined || Number.isNaN(distanceKm)) {
    return 'Live routing unavailable; worker assigned in your service zone';
  }
  return `Approx. ${distanceKm.toFixed(1)} km aerial distance (live road traffic routing not configured)`;
}

/**
 * Masks exact street address for pre-acceptance worker popups, exposing only city/area hint.
 */
export function maskCustomerArea(city: string, address: string, landmark?: string | null): string {
  if (landmark && landmark.trim()) {
    return `Near ${landmark.trim()}, ${city}`;
  }
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]}, ${city}`;
  }
  return `${city} service zone (exact address unlocks on acceptance)`;
}

export interface GeocodedAddressResult {
  formattedAddress: string;
  houseNumber: string;
  streetArea: string;
  city: string;
  state: string;
  pinCode: string;
  landmark: string;
  latitude: number;
  longitude: number;
}

function mapNominatimAddress(item: any, fallbackLat?: number, fallbackLng?: number): GeocodedAddressResult {
  const addr = item?.address || {};
  const houseNumber = addr.house_number || addr.building || '';
  const city = addr.city || addr.town || addr.municipality || addr.state_district || addr.county || '';
  const streetParts = [
    addr.road || addr.pedestrian || addr.residential || addr.locality || addr.hamlet,
    addr.neighbourhood || addr.suburb || addr.quarter || addr.city_district || addr.village,
  ].filter(Boolean);
  const streetArea = streetParts.join(', ') || item?.name || city;
  const state = addr.state || '';
  const pinCode = addr.postcode || '';
  const landmark = addr.amenity || addr.shop || addr.public_building || '';
  const lat = Number(item?.lat ?? fallbackLat);
  const lng = Number(item?.lon ?? fallbackLng);

  return {
    formattedAddress: item?.display_name || [houseNumber, streetArea, city, state, pinCode].filter(Boolean).join(', '),
    houseNumber,
    streetArea,
    city,
    state,
    pinCode,
    landmark,
    latitude: lat,
    longitude: lng,
  };
}

function mapPhotonFeature(feature: any, fallbackLat?: number, fallbackLng?: number): GeocodedAddressResult | null {
  const props = feature?.properties || {};
  const coords = Array.isArray(feature?.geometry?.coordinates) ? feature.geometry.coordinates : [];
  const lat = Number(coords[1] ?? fallbackLat);
  const lng = Number(coords[0] ?? fallbackLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const houseNumber = props.housenumber || '';
  const city = props.city || props.town || props.county || props.state || '';
  const streetParts = [
    props.street || (props.type === 'street' || props.type === 'house' ? props.name : ''),
    props.locality || props.district || (props.type !== 'city' && props.type !== 'state' && props.type !== 'country' ? props.name : ''),
  ]
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  const uniqueStreet = Array.from(new Set(streetParts)).join(', ');
  const streetArea = uniqueStreet || city;
  const state = props.state || '';
  const pinCode = props.postcode || '';
  const landmark = props.osm_key === 'amenity' || props.osm_key === 'shop' ? props.name || '' : '';
  const formattedAddress =
    [houseNumber, streetArea, city !== streetArea ? city : '', state, pinCode].filter(Boolean).join(', ') ||
    props.name ||
    `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

  return {
    formattedAddress,
    houseNumber,
    streetArea,
    city,
    state,
    pinCode,
    landmark,
    latitude: lat,
    longitude: lng,
  };
}

/**
 * Reverse-geocodes WGS-84 coordinates via OpenStreetMap Nominatim with automatic Photon &
 * BigDataCloud fallbacks (since Nominatim blocks shared cloud IPs with HTTP 429/629).
 * Never invents or falls back to a hardcoded city if all providers fail.
 */
export async function reverseGeocodeCoords(lat: number, lng: number): Promise<GeocodedAddressResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new AppError(400, 'Invalid GPS coordinates provided', 'INVALID_COORDINATES');
  }

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) {
    return { ...cached, latitude: lat, longitude: lng };
  }

  // 1. Primary: OpenStreetMap Nominatim
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`;
    const res = await fetch(url, {
      headers: GEO_HEADERS,
      signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data && !data.error && data.display_name) {
        const result = mapNominatimAddress(data, lat, lng);
        reverseGeocodeCache.set(cacheKey, result, GEOCODE_CACHE_TTL_MS);
        return result;
      }
    }
  } catch {
    // Fall through to Photon
  }

  // 2. Fallback 1: Komoot Photon (OpenStreetMap data, cloud-IP friendly)
  try {
    const photonUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&lang=en`;
    const res = await fetch(photonUrl, {
      headers: GEO_HEADERS,
      signal: AbortSignal.timeout(FALLBACK_GEOCODE_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      const first = Array.isArray(data?.features) ? data.features[0] : null;
      const mapped = first ? mapPhotonFeature(first, lat, lng) : null;
      if (mapped && (mapped.city || mapped.streetArea)) {
        reverseGeocodeCache.set(cacheKey, mapped, GEOCODE_CACHE_TTL_MS);
        return mapped;
      }
    }
  } catch {
    // Fall through to BigDataCloud
  }

  // 3. Fallback 2: BigDataCloud client-free reverse geocode
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
    const res = await fetch(bdcUrl, {
      signal: AbortSignal.timeout(FALLBACK_GEOCODE_TIMEOUT_MS),
    });
    if (res.ok) {
      const bdc = (await res.json()) as any;
      const city = String(bdc?.city || bdc?.locality || '').trim();
      const streetArea = String(bdc?.locality || city || '').trim();
      const state = String(bdc?.principalSubdivision || '').trim();
      const pinCode = String(bdc?.postcode || '').trim();
      if (city || streetArea) {
        const result: GeocodedAddressResult = {
          formattedAddress: [streetArea, city !== streetArea ? city : '', state, pinCode].filter(Boolean).join(', '),
          houseNumber: '',
          streetArea,
          city: city || streetArea,
          state,
          pinCode,
          landmark: '',
          latitude: lat,
          longitude: lng,
        };
        reverseGeocodeCache.set(cacheKey, result, GEOCODE_CACHE_TTL_MS);
        return result;
      }
    }
  } catch {
    // Fall through to clean error
  }

  throw new AppError(502, 'Geocoding service unavailable right now. Please enter your street/city manually.', 'GEOCODE_UNAVAILABLE');
}

/**
 * Forward-geocodes a human-entered address string via Nominatim with Photon fallback.
 * Returns matching candidates or empty array (never fabricates coordinates).
 */
export async function forwardGeocodeAddress(query: string, limit = 5): Promise<GeocodedAddressResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const cappedLimit = Math.min(10, Math.max(1, limit));
  const cacheKey = `${cappedLimit}:${trimmed.toLowerCase()}`;
  const cached = forwardGeocodeCache.get(cacheKey);
  if (cached) return cached;

  // 1. Primary: Nominatim
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(trimmed)}&addressdetails=1&limit=${cappedLimit}`;
    const res = await fetch(url, {
      headers: GEO_HEADERS,
      signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
    });
    if (res.ok) {
      const items = (await res.json()) as any[];
      if (Array.isArray(items)) {
        const results = items
          .map((item) => mapNominatimAddress(item))
          .filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude));
        if (results.length > 0) {
          forwardGeocodeCache.set(cacheKey, results, GEOCODE_CACHE_TTL_MS);
        }
        return results;
      }
    }
  } catch {
    // Fall through to Photon
  }

  // 2. Fallback: Komoot Photon Search
  try {
    const photonUrl = `https://photon.komoot.io/api?q=${encodeURIComponent(trimmed)}&limit=${cappedLimit}&lang=en`;
    const res = await fetch(photonUrl, {
      headers: GEO_HEADERS,
      signal: AbortSignal.timeout(FALLBACK_GEOCODE_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      const features = Array.isArray(data?.features) ? data.features : [];
      const results = features
        .map((f: any) => mapPhotonFeature(f))
        .filter((r: GeocodedAddressResult | null): r is GeocodedAddressResult => Boolean(r));
      if (results.length > 0) {
        forwardGeocodeCache.set(cacheKey, results, GEOCODE_CACHE_TTL_MS);
      }
      return results;
    }
  } catch {
    // Fall through to error
  }

  throw new AppError(502, 'Address lookup service unavailable right now. You can place the pin on the map instead.', 'GEOCODE_UNAVAILABLE');
}
