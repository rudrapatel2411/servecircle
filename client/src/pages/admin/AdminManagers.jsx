import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineUserPlus,
  HiOutlineMapPin,
  HiOutlineCheckCircle,
  HiOutlineNoSymbol,
  HiOutlineArrowPath,
  HiOutlinePencilSquare,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession.js';
import '../admin/AdminPages.css';

const CITY_OPTIONS = [
  'Bhavnagar',
  'Ahmedabad',
  'Surat',
  'Vadodara',
  'Rajkot',
  'Mumbai',
  'Pune',
  'Delhi',
  'Bengaluru',
  'Hyderabad',
  'Jaipur',
  'Chennai',
  'Kolkata',
];

export default function AdminManagers() {
  const { t } = useTranslation();
  const [managers, setManagers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [cityChoice, setCityChoice] = useState('Bhavnagar');
  const [customCity, setCustomCity] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [editCity, setEditCity] = useState('');

  const loadManagers = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await requestApi('/api/admin/managers');
      setManagers(data.managers || []);
    } catch (err) {
      setError(err.message || 'Failed to load managers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadManagers();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const resolvedCity = (cityChoice === '__custom__' ? customCity : cityChoice).trim();
    if (!resolvedCity) {
      setError('Please select or enter a city for the manager.');
      return;
    }
    setSaving(true);
    try {
      await requestApi('/api/admin/managers', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          city: resolvedCity,
        },
      });
      setSuccess(`Manager created for ${resolvedCity}.`);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setCustomCity('');
      await loadManagers();
    } catch (err) {
      setError(err.message || 'Failed to create manager');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (mgr) => {
    setError('');
    setSuccess('');
    const nextStatus = mgr.accountStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await requestApi(`/api/admin/managers/${mgr.id}`, {
        method: 'PATCH',
        body: { accountStatus: nextStatus },
      });
      setSuccess(`${mgr.fullName} is now ${nextStatus}.`);
      await loadManagers();
    } catch (err) {
      setError(err.message || 'Failed to update manager status');
    }
  };

  const handleSaveCity = async (mgrId) => {
    const trimmed = editCity.trim();
    if (!trimmed) {
      setError('City cannot be empty.');
      return;
    }
    setError('');
    setSuccess('');
    try {
      await requestApi(`/api/admin/managers/${mgrId}`, {
        method: 'PATCH',
        body: { city: trimmed },
      });
      setEditingId(null);
      setEditCity('');
      setSuccess(`Updated manager city to ${trimmed}.`);
      await loadManagers();
    } catch (err) {
      setError(err.message || 'Failed to update city');
    }
  };

  return (
    <div className="admin-page">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2>{t('adminExtra.managersTitle', 'City Managers')}</h2>
          <p>Create city-scoped managers who handle worker skill tests, assessments, and rookie training.</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={loadManagers} disabled={loading}>
          <HiOutlineArrowPath /> Refresh
        </button>
      </div>

      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b', fontWeight: 600 }}>
          {error}
        </div>
      )}
      {success && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#bbf7d0', background: '#f0fdf4', color: '#166534', fontWeight: 600 }}>
          {success}
        </div>
      )}

      <div className="card" style={{ padding: '20px', marginBottom: '20px' }}>
        <h3 style={{ margin: '0 0 14px', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <HiOutlineUserPlus /> Create New Manager
        </h3>
        <form onSubmit={handleCreate} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Full Name *</label>
            <input
              className="input-field"
              type="text"
              required
              placeholder="e.g. Rohan Patel"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Email *</label>
            <input
              className="input-field"
              type="email"
              required
              placeholder="manager@servecircle.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Phone *</label>
            <input
              className="input-field"
              type="tel"
              required
              placeholder="9876543210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Password *</label>
            <input
              className="input-field"
              type="password"
              required
              minLength={6}
              placeholder="Min 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Assigned City *</label>
            <select
              className="input-field"
              value={cityChoice}
              onChange={(e) => setCityChoice(e.target.value)}
            >
              {CITY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="__custom__">Other City...</option>
            </select>
          </div>
          {cityChoice === '__custom__' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px' }}>Custom City Name *</label>
              <input
                className="input-field"
                type="text"
                required
                placeholder="Enter city name"
                value={customCity}
                onChange={(e) => setCustomCity(e.target.value)}
              />
            </div>
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={saving} style={{ width: '100%' }}>
              {saving ? 'Creating...' : 'Create Manager'}
            </button>
          </div>
        </form>
      </div>

      <div className="card" style={{ padding: '20px' }}>
        <h3 style={{ margin: '0 0 14px', fontSize: '1.05rem' }}>
          Active &amp; Suspended Managers ({managers.length})
        </h3>
        {loading ? (
          <p style={{ color: 'var(--sub)' }}>Loading managers...</p>
        ) : managers.length === 0 ? (
          <p style={{ color: 'var(--sub)' }}>No managers created yet. Use the form above to add a city manager.</p>
        ) : (
          <div className="sc-table-scroll">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Assigned City</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {managers.map((m) => (
                  <tr key={m.id}>
                    <td data-label="Name"><strong>{m.fullName}</strong></td>
                    <td data-label="Email">{m.email}</td>
                    <td data-label="Phone">{m.phone}</td>
                    <td data-label="Assigned City">
                      {editingId === m.id ? (
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <input
                            className="input-field"
                            style={{ padding: '4px 8px', minHeight: '32px', width: '130px' }}
                            value={editCity}
                            onChange={(e) => setEditCity(e.target.value)}
                          />
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSaveCity(m.id)}>Save</button>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                        </div>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                          <HiOutlineMapPin style={{ color: 'var(--sc-primary-accent, #2563eb)' }} />
                          {m.city || 'Unassigned'}
                        </span>
                      )}
                    </td>
                    <td data-label="Status">
                      <span className={`badge ${m.accountStatus === 'ACTIVE' ? 'badge-success' : 'badge-warning'}`}>
                        {m.accountStatus}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditCity(m.city || '');
                          }}
                        >
                          <HiOutlinePencilSquare /> Change City
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => handleToggleStatus(m)}
                        >
                          {m.accountStatus === 'ACTIVE' ? (
                            <><HiOutlineNoSymbol /> Suspend</>
                          ) : (
                            <><HiOutlineCheckCircle /> Activate</>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
