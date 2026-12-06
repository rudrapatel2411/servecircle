import { useEffect, useState } from 'react';
import { HiOutlineAcademicCap, HiOutlineCheckCircle } from 'react-icons/hi2';
import WorkerAccessGuard from './WorkerAccessGuard';
import { useWorkerAuth } from './useWorkerAuth';
import { completeWorkerTraining, fetchWorkerTraining } from './workerApi';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './WorkerPages.css';

const WorkerTrainingInner = () => {
  const { token } = useWorkerAuth();
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [completing, setCompleting] = useState('');
  const [error, setError] = useState('');

  const loadTraining = async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchWorkerTraining(token);
      setModules(res.modules || []);
    } catch (err) {
      setError(err.message || 'Could not load training modules');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTraining();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleComplete = async (moduleCode) => {
    setCompleting(moduleCode);
    setError('');
    try {
      await completeWorkerTraining(token, moduleCode);
      await loadTraining();
    } catch (err) {
      setError(err.message || 'Failed to complete module');
    } finally {
      setCompleting('');
    }
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <h1 className="page-title">Assigned Training Modules</h1>
        <p className="page-subtitle">Complete your required safety and skill modules assigned by ServeCircle Admin.</p>
      </div>

      {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px' }}>{error}</div>}

      {loading ? (
        <SkeletonCardGrid count={4} />
      ) : modules.length === 0 ? (
        <div className="card" style={{ padding: '24px', color: '#64748b' }}>
          No training modules currently assigned.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
          {modules.map((mod) => {
            const done = mod.status === 'COMPLETED';
            return (
              <div key={mod.id} className="card" style={{ padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <HiOutlineAcademicCap size={24} style={{ color: done ? '#16a34a' : '#2563eb' }} />
                  <span className={`pill ${done ? 's-ok' : 's-warn'}`}>{mod.status}</span>
                </div>
                <h3 style={{ fontWeight: 800, fontSize: '1rem', marginTop: '10px' }}>{mod.moduleTitle}</h3>
                {mod.skill && <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>Skill: {mod.skill.name}</div>}
                {done ? (
                  <div style={{ marginTop: '12px', fontSize: '0.82rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineCheckCircle size={18} /> Completed · Certificate: <strong>{mod.certificateCode}</strong>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={completing === mod.moduleCode}
                    onClick={() => handleComplete(mod.moduleCode)}
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: '14px' }}
                  >
                    {completing === mod.moduleCode ? 'Recording...' : 'Mark Module Completed'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const WorkerTraining = () => (
  <WorkerAccessGuard capability="canAccessTraining" title="Training Access Locked">
    <WorkerTrainingInner />
  </WorkerAccessGuard>
);

export default WorkerTraining;
