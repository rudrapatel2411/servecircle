import { useEffect, useRef, useState } from 'react';
import {
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineMagnifyingGlass,
  HiOutlineMapPin,
  HiOutlineBookmark,
} from 'react-icons/hi2';
import {
  fetchSavedAddresses,
  reverseGeocodeLocation,
  saveCustomerAddress,
  searchLocationAddress,
} from '../utils/bookingApi';
import { getSmartBrowserLocation } from '../utils/geolocationHelper';
import LocationMapPicker from './LocationMapPicker';

export const EMPTY_ADDRESS_STATE = {
  houseNumber: '',
  streetArea: '',
  city: '',
  state: '',
  pinCode: '',
  landmark: '',
  latitude: null,
  longitude: null,
  accuracyM: null,
  source: 'MANUAL',
  confirmed: false,
};

export function formatStructuredAddress(addr) {
  return [addr.houseNumber, addr.streetArea, addr.city, addr.state, addr.pinCode]
    .map((x) => (x || '').trim())
    .filter(Boolean)
    .join(', ');
}

export default function CustomerAddressSelector({ value, onChange }) {
  const [mode, setMode] = useState('gps'); // 'gps' | 'manual'
  const [detecting, setDetecting] = useState(false);
  const [searching, setSearching] = useState(false);
  const [locError, setLocError] = useState('');
  const [locStatus, setLocStatus] = useState('');
  const [accuracyWarning, setAccuracyWarning] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [saveForFuture, setSaveForFuture] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const pinSeqRef = useRef(0);

  useEffect(() => {
    fetchSavedAddresses()
      .then(setSavedAddresses)
      .catch(() => setSavedAddresses([]));
  }, []);

  const updateField = (key, val) => {
    onChange({
      ...value,
      [key]: val,
      confirmed: false,
    });
  };

  const handleUseCurrentLocation = async () => {
    setLocError('');
    setAccuracyWarning('');
    setLocStatus('');
    setDetecting(true);

    try {
      const { latitude: lat, longitude: lng, accuracyMeters: acc, isCoarse } =
        await getSmartBrowserLocation({ onStatus: setLocStatus });

      if (isCoarse) {
        setAccuracyWarning(
          `Laptop/Wi-Fi location accuracy is ~${acc}m. Please verify or drag the blue map pin to your exact doorstep.`
        );
      }

      setLocStatus('Location coordinates captured. Resolving street address...');
      try {
        const resolved = await reverseGeocodeLocation(lat, lng);
        onChange({
          houseNumber: resolved.houseNumber || value.houseNumber || '',
          streetArea: resolved.streetArea || '',
          city: resolved.city || '',
          state: resolved.state || '',
          pinCode: resolved.pinCode || '',
          landmark: resolved.landmark || value.landmark || '',
          latitude: lat,
          longitude: lng,
          accuracyM: acc,
          source: 'GPS',
          confirmed: false,
        });
        setLocStatus('Address detected! Review or adjust fields/pin, then click "Confirm Service Address".');
      } catch (revErr) {
        onChange({
          ...value,
          latitude: lat,
          longitude: lng,
          accuracyM: acc,
          source: 'GPS',
          confirmed: false,
        });
        setLocError(
          revErr.message ||
            'Coordinates captured, but street lookup failed. Please fill in your address fields manually.'
        );
      }
    } catch (geoErr) {
      setLocStatus('');
      setLocError(geoErr.message || 'Could not detect device location. Please enter your address manually.');
      if (geoErr?.permState === 'denied') {
        setMode('manual');
      }
    } finally {
      setDetecting(false);
    }
  };

  const handlePinChange = async ({ latitude, longitude }) => {
    const seq = ++pinSeqRef.current;
    setLocError('');
    setAccuracyWarning('');
    setLocStatus('Updating address for map pin...');
    onChange({
      ...valueRef.current,
      latitude,
      longitude,
      source: 'MAP_PIN',
      confirmed: false,
    });
    try {
      const resolved = await reverseGeocodeLocation(latitude, longitude);
      const latest = valueRef.current;
      if (pinSeqRef.current !== seq || latest.confirmed) return;
      onChange({
        houseNumber: latest.houseNumber || resolved.houseNumber || '',
        streetArea: resolved.streetArea || latest.streetArea || '',
        city: resolved.city || latest.city || '',
        state: resolved.state || latest.state || '',
        pinCode: resolved.pinCode || latest.pinCode || '',
        landmark: latest.landmark || resolved.landmark || '',
        latitude,
        longitude,
        accuracyM: null,
        source: 'MAP_PIN',
        confirmed: false,
      });
      setLocStatus('Map pin updated. Click "Confirm Service Address" to lock this location.');
    } catch {
      if (pinSeqRef.current !== seq) return;
      setLocStatus('Map pin coordinates updated. Ensure your address fields are accurate and confirm.');
    }
  };

  const handleManualSearch = async () => {
    const query = formatStructuredAddress(value);
    if (query.length < 3) {
      setLocError('Enter street/area and city before resolving on map.');
      return;
    }
    setLocError('');
    setSearching(true);
    setSearchResults([]);
    try {
      const list = await searchLocationAddress(query);
      if (list.length === 0) {
        setLocError('No matching map coordinates found for that text. Refine your address or click directly on the map to drop a pin.');
      } else {
        setSearchResults(list);
      }
    } catch (err) {
      setLocError(err.message || 'Address lookup failed. Place a pin directly on the map below.');
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSearchMatch = (match) => {
    onChange({
      houseNumber: value.houseNumber || match.houseNumber || '',
      streetArea: match.streetArea || value.streetArea || '',
      city: match.city || value.city || '',
      state: match.state || value.state || '',
      pinCode: match.pinCode || value.pinCode || '',
      landmark: value.landmark || match.landmark || '',
      latitude: match.latitude,
      longitude: match.longitude,
      accuracyM: null,
      source: 'MANUAL',
      confirmed: false,
    });
    setSearchResults([]);
    setLocStatus('Map coordinates matched! Verify details and click "Confirm Service Address".');
  };

  const handleSelectSaved = (saved) => {
    onChange({
      houseNumber: saved.houseNumber || '',
      streetArea: saved.streetArea || '',
      city: saved.city || '',
      state: saved.state || '',
      pinCode: saved.pinCode || '',
      landmark: saved.landmark || '',
      latitude: saved.latitude,
      longitude: saved.longitude,
      accuracyM: null,
      source: 'SAVED',
      confirmed: false,
    });
    setLocStatus(`Loaded saved "${saved.label}" address. Click "Confirm Service Address" to use it for this booking.`);
  };

  const handleConfirmAddress = async () => {
    setLocError('');
    const street = (value.streetArea || '').trim();
    const city = (value.city || '').trim();
    if (!street || !city) {
      setLocError('Street/Area and City are required to confirm your service address.');
      return;
    }

    let resolvedLat = value.latitude;
    let resolvedLng = value.longitude;
    let nextState = { ...value };

    // Auto-resolve manual address coordinates if user hasn't dropped a map pin yet
    if (typeof resolvedLat !== 'number' || typeof resolvedLng !== 'number') {
      setSearching(true);
      setLocStatus('Resolving map coordinates for your manual address...');
      try {
        const query = formatStructuredAddress(value);
        const matches = await searchLocationAddress(query);
        if (matches.length > 0) {
          resolvedLat = matches[0].latitude;
          resolvedLng = matches[0].longitude;
          nextState = {
            ...nextState,
            latitude: resolvedLat,
            longitude: resolvedLng,
            state: nextState.state || matches[0].state || '',
            pinCode: nextState.pinCode || matches[0].pinCode || '',
            source: 'MANUAL',
          };
        }
      } catch {
        // Fall through to clear map-pin prompt below
      } finally {
        setSearching(false);
      }
    }

    if (typeof resolvedLat !== 'number' || typeof resolvedLng !== 'number') {
      setLocStatus('');
      setLocError(
        'Could not auto-locate this address on the map. Please click once on the map above to drop your exact pin, then click Confirm Service Address.'
      );
      return;
    }

    const formattedAddress = formatStructuredAddress(nextState);
    if (saveForFuture) {
      try {
        const created = await saveCustomerAddress({
          label: 'Saved',
          houseNumber: nextState.houseNumber || undefined,
          streetArea: street,
          city,
          state: nextState.state || undefined,
          pinCode: nextState.pinCode || undefined,
          landmark: nextState.landmark || undefined,
          formattedAddress,
          latitude: resolvedLat,
          longitude: resolvedLng,
        });
        setSavedAddresses((prev) => [created, ...prev]);
        setSaveForFuture(false);
      } catch {
        // Non-blocking
      }
    }

    onChange({
      ...nextState,
      confirmed: true,
    });
    setLocStatus('Service address confirmed for this booking.');
  };

  return (
    <div id="sc-address-box" style={{ padding: '16px', borderRadius: '14px', border: value.confirmed ? '2px solid #16a34a' : '1px solid #cbd5e1', background: '#fff', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <strong style={{ fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <HiOutlineMapPin style={{ color: 'var(--blue)' }} /> Service Address (Required)
        </strong>
        {value.confirmed ? (
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '4px 10px', borderRadius: '999px' }}>
            ✓ Confirmed
          </span>
        ) : (
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#b45309', background: '#fef3c7', padding: '4px 10px', borderRadius: '999px' }}>
            Confirmation Needed
          </span>
        )}
      </div>

      {/* Mode Switch + Option A GPS Button */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={detecting}
          onClick={() => {
            setMode('gps');
            handleUseCurrentLocation();
          }}
        >
          <HiOutlineMapPin /> {detecting ? 'Detecting GPS...' : 'Use Current Location'}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${mode === 'manual' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setMode('manual')}
        >
          Enter Address Manually
        </button>
      </div>

      {/* Optional Saved Addresses (explicitly clicked & confirmed only) */}
      {savedAddresses.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-3)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <HiOutlineBookmark /> Saved:
          </span>
          {savedAddresses.slice(0, 4).map((sa) => (
            <button
              key={sa.id}
              type="button"
              className="btn btn-outline btn-sm"
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
              onClick={() => handleSelectSaved(sa)}
            >
              {sa.label}: {sa.city}
            </button>
          ))}
        </div>
      )}

      {locStatus && !locError && (
        <div style={{ padding: '8px 12px', borderRadius: '8px', background: '#eff6ff', color: '#1e40af', fontSize: '0.8rem' }}>
          {locStatus}
        </div>
      )}

      {accuracyWarning && (
        <div style={{ padding: '8px 12px', borderRadius: '8px', background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: '0.8rem' }}>
          <HiOutlineExclamationTriangle style={{ verticalAlign: 'middle' }} /> {accuracyWarning}
        </div>
      )}

      {locError && (
        <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span>{locError}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={handleUseCurrentLocation}>
            Retry GPS
          </button>
        </div>
      )}

      {/* Structured Editable Address Fields */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px' }}>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            House / Flat / Building
          </label>
          <input
            className="input-field"
            placeholder="e.g., Flat 402, Emerald Tower"
            value={value.houseNumber}
            onChange={(e) => updateField('houseNumber', e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            Street / Area / Locality *
          </label>
          <input
            className="input-field"
            placeholder="e.g., MG Road, Indiranagar"
            value={value.streetArea}
            onChange={(e) => updateField('streetArea', e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            City *
          </label>
          <input
            className="input-field"
            placeholder="Enter city"
            value={value.city}
            onChange={(e) => updateField('city', e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            State
          </label>
          <input
            className="input-field"
            placeholder="State"
            value={value.state}
            onChange={(e) => updateField('state', e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            PIN Code
          </label>
          <input
            className="input-field"
            placeholder="6-digit PIN"
            value={value.pinCode}
            onChange={(e) => updateField('pinCode', e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>
            Landmark / Instructions
          </label>
          <input
            className="input-field"
            placeholder="Near park, gate code, etc."
            value={value.landmark}
            onChange={(e) => updateField('landmark', e.target.value)}
          />
        </div>
      </div>

      {/* Resolve Manual Address via Geocoding */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn-outline btn-sm" disabled={searching} onClick={handleManualSearch}>
          <HiOutlineMagnifyingGlass /> {searching ? 'Resolving...' : 'Find Address on Map'}
        </button>
        {typeof value.latitude === 'number' && typeof value.longitude === 'number' && (
          <span style={{ fontSize: '0.76rem', color: 'var(--ink-3)' }}>
            Pin: {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
            {value.accuracyM ? ` (±${value.accuracyM}m)` : ''}
          </span>
        )}
      </div>

      {searchResults.length > 0 && (
        <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', maxHeight: '150px', overflowY: 'auto' }}>
          {searchResults.map((m, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSelectSearchMatch(m)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '8px 12px',
                background: '#fff',
                border: 'none',
                borderBottom: '1px solid #f1f5f9',
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              {m.formattedAddress}
            </button>
          ))}
        </div>
      )}

      {/* Interactive Map Pin Picker */}
      <div>
        <span style={{ fontSize: '0.75rem', color: 'var(--ink-3)', display: 'block', marginBottom: '4px' }}>
          Click anywhere on the map or drag the blue pin to set your exact doorstep location:
        </span>
        <LocationMapPicker
          latitude={value.latitude}
          longitude={value.longitude}
          onPinChange={handlePinChange}
          height="210px"
        />
      </div>

      {/* Explicit Address Confirmation Action */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={saveForFuture}
            onChange={(e) => setSaveForFuture(e.target.checked)}
          />
          Save address for future (optional)
        </label>
        <button
          type="button"
          className={`btn btn-sm ${value.confirmed ? 'btn-outline' : 'btn-primary'}`}
          disabled={searching}
          onClick={handleConfirmAddress}
        >
          <HiOutlineCheckCircle /> {searching ? 'Locating Address...' : value.confirmed ? 'Address Confirmed' : 'Confirm Service Address'}
        </button>
      </div>
      {locError && (
        <div style={{ fontSize: '0.78rem', color: '#b91c1c', fontWeight: 600 }}>
          {locError}
        </div>
      )}
    </div>
  );
}
