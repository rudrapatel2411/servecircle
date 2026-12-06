import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { HiOutlineChatBubbleLeftRight, HiOutlinePlus, HiOutlineXMark } from 'react-icons/hi2';
import { createB2BSupportTicketApi, fetchB2BClientOverview } from '../../utils/b2bApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import { SkeletonList } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BClientSupport = () => {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    subject: '',
    category: 'Operations',
    priority: 'NORMAL',
    contactName: '',
    contactPhone: '',
    description: '',
  });

  const loadTickets = useCallback(async () => {
    try {
      const data = await fetchB2BClientOverview();
      setTickets(data.supportTickets || []);
      if (data.organization) {
        setForm((prev) => ({
          ...prev,
          contactName: prev.contactName || data.organization.contactName || '',
          contactPhone: prev.contactPhone || data.organization.contactPhone || '',
        }));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
    return subscribeRealtimeEvent('b2b:support_updated', loadTickets);
  }, [loadTickets]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await createB2BSupportTicketApi(form);
      setShowModal(false);
      setForm((prev) => ({ ...prev, subject: '', description: '' }));
      await loadTickets();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Dedicated B2B Account Support</h1>
          <p className="page-subtitle">Direct escalation channel to ServeCircle Operations Desk.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <HiOutlinePlus /> Raise Support Ticket
        </button>
      </div>

      {loading ? (
        <SkeletonList rows={3} />
      ) : tickets.length === 0 ? (
        <div className="empty-state">
          <HiOutlineChatBubbleLeftRight style={{ fontSize: '2rem', color: '#94a3b8', marginBottom: '8px' }} />
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>No active support tickets.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>Raise Ticket</button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {tickets.map((tk) => (
            <div key={tk.id} className="b2b-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                <strong style={{ color: '#2563eb', fontSize: '0.82rem' }}>{tk.ticketCode} · {tk.category}</strong>
                <span className={`badge ${tk.status === 'RESOLVED' ? 'badge-success' : 'badge-warning'}`}>{tk.status}</span>
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>{tk.subject}</h3>
              <p style={{ margin: '0 0 8px', fontSize: '0.86rem', color: '#475569' }}>{tk.description}</p>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>POC: {tk.contactName} ({tk.contactPhone})</div>
              {tk.adminReply && (
                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '10px', background: '#eff6ff', color: '#1e3a8a', fontSize: '0.84rem' }}>
                  <strong>Admin Response:</strong> {tk.adminReply}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showModal && createPortal(
        <div className="b2b-modal-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="b2b-modal-content">
            <div className="b2b-modal-header">
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase' }}>Priority Helpdesk</span>
                <h2 style={{ margin: '4px 0 0', fontSize: '1.2rem', fontWeight: 800 }}>New B2B Support Ticket</h2>
              </div>
              <button type="button" className="b2b-modal-close" onClick={() => setShowModal(false)}><HiOutlineXMark /></button>
            </div>
            <form id="b2b-support-form" onSubmit={handleSubmit} className="b2b-modal-body">
              <div className="b2b-form-grid">
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Subject *</label>
                  <input type="text" required placeholder="Brief issue summary" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Category</label>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    <option value="Operations">Operations & Dispatch</option>
                    <option value="Billing">GST Invoice & Billing</option>
                    <option value="AMC">AMC Contract Change</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Priority</label>
                  <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                    <option value="NORMAL">Normal</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent Escalation</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Contact Name *</label>
                  <input type="text" required value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Callback Phone (+91) *</label>
                  <input type="tel" required value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
                </div>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Issue Details *</label>
                  <textarea rows="3" required placeholder="Describe the issue..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
              </div>
            </form>
            <div className="b2b-modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
              <button type="submit" form="b2b-support-form" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Sending...' : 'Submit Ticket to Admin'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default B2BClientSupport;
