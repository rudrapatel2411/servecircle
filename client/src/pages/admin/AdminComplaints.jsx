import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineExclamationTriangle,
  HiOutlineCheckCircle,
  HiOutlineArrowUpCircle,
  HiOutlineChatBubbleLeftRight,
} from 'react-icons/hi2';
import {
  fetchAdminComplaints,
  fetchManagerComplaints,
  updateAdminComplaint,
  updateManagerComplaint,
} from '../../utils/bookingApi';
import Pagination from '../../components/Pagination';
import '../Dashboard.css';
import './AdminPages.css';

const priorityConfig = {
  LOW: { color: '#6b7280', bg: '#f3f4f6' },
  MEDIUM: { color: '#f59e0b', bg: '#fef3c7' },
  HIGH: { color: '#ef4444', bg: '#fee2e2' },
  CRITICAL: { color: '#991b1b', bg: '#fecaca' },
};

const statusConfig = {
  OPEN: { label: 'Open', color: 'warning' },
  IN_PROGRESS: { label: 'In Progress', color: 'primary' },
  ESCALATED: { label: 'Escalated', color: 'danger' },
  RESOLVED: { label: 'Resolved', color: 'success' },
  CLOSED: { label: 'Closed', color: 'default' },
};

const AdminComplaints = ({ mode = 'admin' }) => {
  const { t } = useTranslation();
  const [complaints, setComplaints] = useState([]);
  const [filter, setFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const [expandedId, setExpandedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState({});

  const loadComplaints = () => {
    setLoading(true);
    const fetcher = mode === 'manager' ? fetchManagerComplaints : fetchAdminComplaints;
    fetcher()
      .then((list) => setComplaints(list))
      .catch(() => setComplaints([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadComplaints();
  }, []);

  const filtered = filter === 'all' ? complaints : complaints.filter((c) => c.status === filter);

  const handleStatusUpdate = async (id, status) => {
    setBusyId(id);
    try {
      const updater = mode === 'manager' ? updateManagerComplaint : updateAdminComplaint;
      await updater(id, {
        status,
        ...(resolutionNotes[id] ? { resolutionNote: resolutionNotes[id] } : {}),
      });
      await loadComplaints();
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('admin.complaints')}</h1>
          <p className="page-subtitle">
            {complaints.filter((c) => ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(c.status)).length} active complaints
          </p>
        </div>
      </div>

      <div className="tabs-bar" style={{ flexWrap: 'wrap', gap: '6px' }}>
        {[
          { key: 'all', label: 'All' },
          { key: 'OPEN', label: 'Open' },
          { key: 'IN_PROGRESS', label: 'In Progress' },
          { key: 'ESCALATED', label: 'Escalated' },
          { key: 'RESOLVED', label: 'Resolved' },
        ].map((tab) => (
          <button
            key={tab.key}
            className={`tab-btn ${filter === tab.key ? 'active' : ''}`}
            onClick={() => {
              setFilter(tab.key);
              setCurrentPage(1);
              setExpandedId(null);
            }}
          >
            {tab.label}
            <span className="tab-count">
              {tab.key === 'all' ? complaints.length : complaints.filter((c) => c.status === tab.key).length}
            </span>
          </button>
        ))}
      </div>

      {loading && <div className="empty-state"><p>Loading support complaints...</p></div>}

      <div className="complaints-list">
        {!loading &&
          filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((c) => {
            const pCfg = priorityConfig[c.priority] || priorityConfig.MEDIUM;
            const sCfg = statusConfig[c.status] || { label: c.status, color: 'warning' };
            const isExpanded = expandedId === c.id;
            return (
              <div key={c.id} className="complaint-card" onClick={() => setExpandedId(isExpanded ? null : c.id)}>
                <div className="complaint-header">
                  <div className="complaint-left">
                    <div className="complaint-id-row">
                      <span className="complaint-id">{c.ticketCode}</span>
                      <span className="priority-badge" style={{ color: pCfg.color, background: pCfg.bg }}>
                        {c.priority}
                      </span>
                      <span className={`badge badge-${sCfg.color}`}>{sCfg.label}</span>
                    </div>
                    <h4 className="complaint-subject">{c.subject}</h4>
                    <div className="complaint-meta">
                      <span>Reporter: <strong>{c.reporter?.fullName || 'User'}</strong></span>
                      {c.booking?.bookingCode && <span>Booking: <strong>{c.booking.bookingCode}</strong></span>}
                      <span>{new Date(c.createdAt).toLocaleDateString('en-IN')}</span>
                    </div>
                  </div>
                </div>
                {isExpanded && (
                  <div className="complaint-body animate-fade-in-up" onClick={(e) => e.stopPropagation()}>
                    <p className="complaint-desc">{c.description}</p>
                    {c.resolutionNote && (
                      <div className="complaint-resolution">
                        <HiOutlineCheckCircle /> <span>{c.resolutionNote}</span>
                      </div>
                    )}
                    {!['RESOLVED', 'CLOSED'].includes(c.status) && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
                        <input
                          className="input-field"
                          placeholder="Resolution / action notes..."
                          value={resolutionNotes[c.id] || ''}
                          onChange={(e) => setResolutionNotes((r) => ({ ...r, [c.id]: e.target.value }))}
                        />
                        <div className="complaint-actions">
                          {c.status === 'OPEN' && (
                            <button
                              className="btn btn-sm btn-primary"
                              disabled={busyId === c.id}
                              onClick={() => handleStatusUpdate(c.id, 'IN_PROGRESS')}
                            >
                              <HiOutlineChatBubbleLeftRight /> Start Investigation
                            </button>
                          )}
                          <button
                            className="btn btn-sm btn-primary"
                            disabled={busyId === c.id}
                            onClick={() => handleStatusUpdate(c.id, 'RESOLVED')}
                          >
                            <HiOutlineCheckCircle /> Mark Resolved
                          </button>
                          {c.status !== 'ESCALATED' && (
                            <button
                              className="btn btn-sm btn-outline"
                              style={{ color: 'var(--danger)', borderColor: '#fecaca' }}
                              disabled={busyId === c.id}
                              onClick={() => handleStatusUpdate(c.id, 'ESCALATED')}
                            >
                              <HiOutlineArrowUpCircle /> Escalate
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

        {!loading && filtered.length === 0 && (
          <div className="empty-state">
            <HiOutlineExclamationTriangle size={28} />
            <p>No {filter === 'all' ? '' : filter} complaints recorded yet.</p>
          </div>
        )}
      </div>

      {filtered.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalItems={filtered.length}
          pageSize={pageSize}
          pageSizeOptions={[6, 12, 24]}
          onPageChange={(page) => {
            setCurrentPage(page);
            setExpandedId(null);
          }}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          itemName="complaints"
        />
      )}
    </div>
  );
};

export default AdminComplaints;
