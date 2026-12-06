import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { HiOutlinePlus, HiOutlineTrash, HiOutlineXMark, HiOutlinePhone } from 'react-icons/hi2';
import { fetchB2BClientOverview, removeB2BTeamMember, saveB2BTeamMember } from '../../utils/b2bApi';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BTeam = () => {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', role: 'Supervisor', phone: '', email: '', assignedArea: 'All Towers' });

  const loadTeam = useCallback(async () => {
    try {
      const res = await fetchB2BClientOverview();
      setMembers(res.teamMembers || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveB2BTeamMember(form);
      setShowModal(false);
      setForm({ name: '', role: 'Supervisor', phone: '', email: '', assignedArea: 'All Towers' });
      await loadTeam();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Facility Team & Site Supervisors</h1>
          <p className="page-subtitle">Manage authorized society managers, supervisors, and security leads.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <HiOutlinePlus /> Add Team Member
        </button>
      </div>

      {loading ? (
        <SkeletonCardGrid count={3} />
      ) : members.length === 0 ? (
        <div className="empty-state">No team members added yet.</div>
      ) : (
        <div className="sc-auto-grid">
          {members.map((m) => (
            <div key={m.id} className="b2b-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <span className="badge badge-primary" style={{ marginBottom: '6px' }}>{m.role}</span>
                  <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>{m.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={async () => { await removeB2BTeamMember(m.id); await loadTeam(); }}
                  style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer' }}
                >
                  <HiOutlineTrash />
                </button>
              </div>
              <div style={{ fontSize: '0.84rem', color: '#475569', display: 'grid', gap: '4px' }}>
                <div><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> {m.phone}</div>
                {m.email && <div>{m.email}</div>}
                <div><strong>Area:</strong> {m.assignedArea || 'All Towers'}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && createPortal(
        <div className="b2b-modal-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="b2b-modal-content">
            <div className="b2b-modal-header">
              <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>Add Site Team Member</h2>
              <button type="button" className="b2b-modal-close" onClick={() => setShowModal(false)}><HiOutlineXMark /></button>
            </div>
            <form id="b2b-team-form" onSubmit={handleSave} className="b2b-modal-body">
              <div className="b2b-form-grid">
                <div className="input-group">
                  <label>Full Name *</label>
                  <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Role</label>
                  <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                    <option value="Manager">Manager</option>
                    <option value="Supervisor">Supervisor</option>
                    <option value="Security Lead">Security Lead</option>
                    <option value="Viewer">Viewer</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Phone (+91) *</label>
                  <input type="tel" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Assigned Area</label>
                  <input type="text" value={form.assignedArea} onChange={(e) => setForm({ ...form, assignedArea: e.target.value })} />
                </div>
              </div>
            </form>
            <div className="b2b-modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
              <button type="submit" form="b2b-team-form" className="btn btn-primary" disabled={saving}>Save</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default B2BTeam;
