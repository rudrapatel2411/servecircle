import { Link } from 'react-router-dom';
import { HiOutlineLockClosed } from 'react-icons/hi2';
import { useWorkerAuth } from './useWorkerAuth';

const WorkerAccessGuard = ({ capability, title, children }) => {
  const { isAuthenticated, workerAccess } = useWorkerAuth();

  if (!isAuthenticated) {
    return (
      <div className="page-content">
        <div className="card" style={{ padding: '32px', textAlign: 'center', maxWidth: '520px', margin: '40px auto' }}>
          <HiOutlineLockClosed size={40} style={{ color: '#64748b', marginBottom: '12px' }} />
          <h2 style={{ fontWeight: 800, marginBottom: '8px' }}>Sign In Required</h2>
          <p style={{ color: '#64748b', marginBottom: '20px' }}>Please sign in with your worker account to continue.</p>
          <Link to="/login" className="btn btn-primary">Go to Sign In</Link>
        </div>
      </div>
    );
  }

  if (capability && !workerAccess?.[capability]) {
    return (
      <div className="page-content">
        <div className="card" style={{ padding: '36px', textAlign: 'center', maxWidth: '560px', margin: '40px auto' }}>
          <HiOutlineLockClosed size={44} style={{ color: '#d97706', marginBottom: '12px' }} />
          <h2 style={{ fontWeight: 800, marginBottom: '8px' }}>{title || 'Feature Locked'}</h2>
          <p style={{ color: '#475569', lineHeight: 1.6, marginBottom: '20px' }}>
            {workerAccess?.lockReason || 'This operational menu unlocks only after you pass your practical skill assessment and receive approval.'}
          </p>
          <Link to="/worker" className="btn btn-primary">Back to Onboarding Dashboard</Link>
        </div>
      </div>
    );
  }

  return children;
};

export default WorkerAccessGuard;
