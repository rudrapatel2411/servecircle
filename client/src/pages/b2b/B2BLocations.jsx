import { useState, useEffect } from 'react';
import { HiOutlineMapPin, HiOutlinePhone } from 'react-icons/hi2';
import { fetchAdminB2BOverview } from '../../utils/b2bApi';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BLocations = () => {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAdminB2BOverview()
      .then((res) => setLocations(res.locations || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Admin B2B Registered Sites & Towers</h1>
          <p className="page-subtitle">All campus wings, towers, and site supervisor contacts across B2B partners.</p>
        </div>
      </div>

      {loading ? (
        <SkeletonCardGrid count={4} />
      ) : locations.length === 0 ? (
        <div className="empty-state">No B2B sites registered yet.</div>
      ) : (
        <div className="sc-auto-grid">
          {locations.map((loc) => (
            <div key={loc.id} className="b2b-card">
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#2563eb', marginBottom: '4px' }}>
                {loc.organization?.name}
              </div>
              <h3 style={{ margin: '0 0 8px', fontSize: '1.05rem' }}>
                <HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {loc.name}
              </h3>
              <div style={{ fontSize: '0.84rem', color: '#475569', display: 'grid', gap: '4px' }}>
                <div><strong>Type:</strong> {loc.blockType} · {loc.unitsCount} Units</div>
                {loc.supervisorName && (
                  <div>
                    <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> {loc.supervisorName} —{' '}
                    <a href={`tel:${loc.supervisorPhone}`} style={{ color: '#1d4ed8', fontWeight: 700 }}>{loc.supervisorPhone}</a>
                  </div>
                )}
                {loc.address && <div>{loc.address}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default B2BLocations;
