import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlinePlusCircle,
  HiOutlinePhone,
  HiOutlineEnvelope,
  HiOutlineMapPin,
  HiOutlineTrash,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import '../Dashboard.css';
import './AdminPages.css';
import Pagination from '../../components/Pagination';

const typeColors = { government: '#3b82f6', ngo: '#3b7dc1', corporate: '#8b5cf6', society: '#f59e0b', other: '#6b7280' };

const AdminPartners = () => {
  const { t } = useTranslation();
  const [showForm, setShowForm] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const [form, setForm] = useState({ name: '', type: 'ngo', contact: '', email: '', phone: '', desc: '', partnership: 'service_provider', city: '' });
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const update = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const loadPartners = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await requestApi('/api/admin/partners');
      setPartners(Array.isArray(res?.partners) ? res.partners : []);
    } catch (err) {
      setError(err.message || 'Unable to load partners');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPartners();
  }, []);

  const handleCreate = async () => {
    if (!form.name.trim()) {
      setError('Organization name is required');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await requestApi('/api/admin/partners', { method: 'POST', body: form });
      setPartners(Array.isArray(res?.partners) ? res.partners : []);
      setShowForm(false);
      setForm({ name: '', type: 'ngo', contact: '', email: '', phone: '', desc: '', partnership: 'service_provider', city: '' });
      setCurrentPage(1);
    } catch (err) {
      setError(err.message || 'Failed to save partner');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      const res = await requestApi(`/api/admin/partners/${id}`, { method: 'DELETE' });
      setPartners(Array.isArray(res?.partners) ? res.partners : []);
    } catch (err) {
      setError(err.message || 'Failed to remove partner');
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('admin.partners')}</h1>
          <p className="page-subtitle">{partners.length} partners & NGOs (DB synced)</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm(!showForm)}><HiOutlinePlusCircle /> Add Partner</button>
      </div>

      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', color: '#b91c1c', background: '#fef2f2', borderColor: '#fecaca' }}>
          {error}
        </div>
      )}

      {showForm && (
        <div className="admin-form-card animate-fade-in-up">
          <h3>Add New Partner</h3>
          <div className="form-grid">
            <div className="input-group"><label>Organization Name</label><input className="input-field" value={form.name} onChange={(e) => update('name', e.target.value)} /></div>
            <div className="input-group"><label>Type</label><select className="input-field" value={form.type} onChange={(e) => update('type', e.target.value)}><option value="ngo">NGO</option><option value="government">Government</option><option value="corporate">Corporate</option><option value="society">Society</option><option value="other">Other</option></select></div>
            <div className="input-group"><label>Contact Person</label><input className="input-field" value={form.contact} onChange={(e) => update('contact', e.target.value)} /></div>
            <div className="input-group"><label>Email</label><input className="input-field" type="email" value={form.email} onChange={(e) => update('email', e.target.value)} /></div>
            <div className="input-group"><label>Phone</label><input className="input-field" value={form.phone} onChange={(e) => update('phone', e.target.value)} /></div>
            <div className="input-group"><label>City</label><input className="input-field" value={form.city} onChange={(e) => update('city', e.target.value)} /></div>
            <div className="input-group" style={{ gridColumn: 'span 2' }}><label>Description</label><textarea className="input-field" rows={2} value={form.desc} onChange={(e) => update('desc', e.target.value)} /></div>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" onClick={handleCreate} disabled={saving}>{saving ? 'Saving...' : 'Add Partner'}</button>
            <button className="btn btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <p style={{ padding: '24px', color: '#64748b' }}>Loading partners...</p>
      ) : (
        <div className="partners-grid">
          {partners
            .slice((currentPage - 1) * pageSize, currentPage * pageSize)
            .map((p) => (
            <div key={p.id} className="partner-card">
              <div className="partner-header">
                <div className="partner-type-badge" style={{ background: `${typeColors[p.type] || typeColors.other}15`, color: typeColors[p.type] || typeColors.other }}>{p.type}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className={`badge badge-${p.status === 'active' ? 'success' : 'warning'}`}>{p.status}</span>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => handleDelete(p.id)}
                    title="Remove partner"
                    style={{ padding: '4px 8px' }}
                  >
                    <HiOutlineTrash />
                  </button>
                </div>
              </div>
              <h4 className="partner-name">{p.name}</h4>
              <p className="partner-desc">{p.desc}</p>
              <div className="partner-details">
                {p.phone && <span><HiOutlinePhone /> {p.phone}</span>}
                {p.email && <span><HiOutlineEnvelope /> {p.email}</span>}
                {p.city && <span><HiOutlineMapPin /> {p.city}</span>}
                {p.since && <span>Since {p.since}</span>}
              </div>
              <div className="partner-contact">Contact: <strong>{p.contact || '—'}</strong></div>
            </div>
          ))}
        </div>
      )}

      {partners.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalItems={partners.length}
          pageSize={pageSize}
          pageSizeOptions={[6, 12, 24]}
          onPageChange={(page) => setCurrentPage(page)}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          itemName="partners"
        />
      )}
    </div>
  );
};

export default AdminPartners;
