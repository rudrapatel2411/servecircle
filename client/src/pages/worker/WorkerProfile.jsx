import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { HiOutlineCheckBadge, HiOutlineUserCircle } from 'react-icons/hi2';
import { useWorkerAuth } from './useWorkerAuth';
import { fetchWorkerProfile, updateWorkerProfile } from './workerApi';
import '../Dashboard.css';
import './WorkerPages.css';

const WorkerProfile = () => {
  const { token, refreshProfile } = useWorkerAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    city: '',
    address: '',
    bio: '',
    experienceBand: 'fresher',
    yearsOfExperience: 0,
  });

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetchWorkerProfile(token)
      .then((p) => {
        setProfile(p);
        setForm({
          fullName: p.fullName || '',
          phone: p.phone || '',
          city: p.city || '',
          address: p.address || '',
          bio: p.bio || '',
          experienceBand: p.experienceBand || 'fresher',
          yearsOfExperience: p.yearsOfExperience || 0,
        });
      })
      .catch((err) => setError(err.message || 'Could not load profile'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const updated = await updateWorkerProfile(token, {
        ...form,
        yearsOfExperience: Number(form.yearsOfExperience) || 0,
      });
      setProfile((prev) => ({ ...prev, ...updated }));
      await refreshProfile().catch(() => {});
      setSuccess('Profile updated in PostgreSQL.');
    } catch (err) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="page-content">
        <div className="card" style={{ padding: '24px' }}>Loading profile...</div>
      </div>
    );
  }

  return (
    <div className="page-content">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Worker Profile</h1>
          <p className="page-subtitle">Worker Code: <strong>{profile?.workerCode}</strong></p>
        </div>
        <Link to="/worker" className="btn btn-outline btn-sm">← Back to Onboarding Dashboard</Link>
      </div>

      {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px' }}>{error}</div>}
      {success && <div style={{ background: '#f0fdf4', color: '#166534', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px' }}>{success}</div>}

      <div className="card" style={{ padding: '24px', maxWidth: '720px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <HiOutlineUserCircle size={40} style={{ color: '#1E40AF' }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{profile?.fullName}</div>
            <div style={{ fontSize: '0.84rem', color: '#64748b' }}>
              {profile?.email} · {profile?.isApprovedWorker ? (
                <span style={{ color: '#16a34a', fontWeight: 700 }}><HiOutlineCheckBadge style={{ verticalAlign: 'middle' }} /> Verified Worker</span>
              ) : (
                <span>Onboarding Applicant</span>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
          <div>
            <label className="form-label">Full Name</label>
            <input className="form-input" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
          <div>
            <label className="form-label">Mobile Number</label>
            <input className="form-input" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="form-label">City</label>
            <input className="form-input" required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div>
            <label className="form-label">Address</label>
            <input className="form-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div>
            <label className="form-label">Experience Band</label>
            <select className="form-input" value={form.experienceBand} onChange={(e) => setForm({ ...form, experienceBand: e.target.value })}>
              <option value="fresher">Fresher</option>
              <option value="1_2_years">1–2 Years</option>
              <option value="3_5_years">3–5 Years</option>
              <option value="5_plus">5+ Years</option>
            </select>
          </div>
          <div>
            <label className="form-label">Years of Experience</label>
            <input type="number" min={0} max={50} className="form-input" value={form.yearsOfExperience} onChange={(e) => setForm({ ...form, yearsOfExperience: e.target.value })} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="form-label">Professional Bio</label>
            <textarea className="form-input" rows={3} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Describe your practical skills and tools..." />
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default WorkerProfile;
