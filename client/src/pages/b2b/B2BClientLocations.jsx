import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  HiOutlineMapPin,
  HiOutlinePlus,
  HiOutlineTrash,
  HiOutlineXMark,
  HiOutlinePhone,
} from 'react-icons/hi2';
import { fetchB2BClientOverview, removeB2BLocation, saveB2BLocation } from '../../utils/b2bApi';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BClientLocations = () => {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    blockType: 'Residential Tower',
    unitsCount: 48,
    floorInfo: '12 Floors',
    supervisorName: '',
    supervisorPhone: '',
    address: '',
  });

  const loadLocations = useCallback(async () => {
    try {
      const data = await fetchB2BClientOverview();
      setLocations(data.locations || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLocations();
  }, [loadLocations]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveB2BLocation(form);
      setShowModal(false);
      setForm({ name: '', blockType: 'Residential Tower', unitsCount: 48, floorInfo: '12 Floors', supervisorName: '', supervisorPhone: '', address: '' });
      await loadLocations();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    await removeB2BLocation(id);
    await loadLocations();
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Towers, Blocks & Campus Sites</h1>
          <p className="page-subtitle">Saved locations appear directly inside your Work Order booking form.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <HiOutlinePlus /> Add Site / Tower
        </button>
      </div>

      {loading ? (
        <SkeletonCardGrid count={4} />
      ) : locations.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>No towers or blocks added yet.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>Add First Tower</button>
        </div>
      ) : (
        <div className="sc-auto-grid">
          {locations.map((loc) => (
            <div key={loc.id} className="b2b-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem', color: '#0f172a' }}>
                    <HiOutlineMapPin style={{ verticalAlign: 'middle', color: '#2563eb' }} /> {loc.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleDelete(loc.id)}
                    aria-label="Remove site"
                    style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer', padding: '4px' }}
                  >
                    <HiOutlineTrash />
                  </button>
                </div>
                <div style={{ fontSize: '0.84rem', color: '#475569', display: 'grid', gap: '4px' }}>
                  <div><strong>Type:</strong> {loc.blockType} · {loc.unitsCount} Units ({loc.floorInfo || 'Multi-floor'})</div>
                  {loc.supervisorName && (
                    <div><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Supervisor: {loc.supervisorName} ({loc.supervisorPhone || '—'})</div>
                  )}
                  {loc.address && <div>{loc.address}</div>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && createPortal(
        <div className="b2b-modal-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="b2b-modal-content">
            <div className="b2b-modal-header">
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase' }}>Campus Registry</span>
                <h2 style={{ margin: '4px 0 0', fontSize: '1.2rem', fontWeight: 800 }}>Add Tower / Block / Wing</h2>
              </div>
              <button type="button" className="b2b-modal-close" onClick={() => setShowModal(false)}><HiOutlineXMark /></button>
            </div>
            <form id="b2b-loc-form" onSubmit={handleSave} className="b2b-modal-body">
              <div className="b2b-form-grid">
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Tower / Block Name *</label>
                  <input type="text" required placeholder="e.g. Tower E - West Wing" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Block Type</label>
                  <select value={form.blockType} onChange={(e) => setForm({ ...form, blockType: e.target.value })}>
                    <option value="Residential Tower">Residential Tower</option>
                    <option value="Commercial Wing">Commercial Wing</option>
                    <option value="Clubhouse & Amenity">Clubhouse & Amenity</option>
                    <option value="Utility & Parking">Utility & Parking</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Total Flats / Units</label>
                  <input type="number" min={1} value={form.unitsCount} onChange={(e) => setForm({ ...form, unitsCount: Number(e.target.value) || 1 })} />
                </div>
                <div className="input-group">
                  <label>Site Supervisor Name</label>
                  <input type="text" placeholder="Supervisor full name" value={form.supervisorName} onChange={(e) => setForm({ ...form, supervisorName: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Supervisor Phone (+91)</label>
                  <input type="tel" placeholder="10-digit mobile" value={form.supervisorPhone} onChange={(e) => setForm({ ...form, supervisorPhone: e.target.value })} />
                </div>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Gate / Wing Address</label>
                  <input type="text" placeholder="e.g. Gate 3, Green Valley Campus" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </div>
              </div>
            </form>
            <div className="b2b-modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
              <button type="submit" form="b2b-loc-form" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Location'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default B2BClientLocations;
