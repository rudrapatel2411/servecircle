import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineArrowPath,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineShieldCheck,
  HiOutlineTruck,
  HiOutlineWrenchScrewdriver,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import { playAlertSound, subscribeRealtimeEvent, triggerAlertVibration } from '../../utils/realtimeClient';
import { getSmartBrowserLocation } from '../../utils/geolocationHelper';
import {
  collectCodPayment,
  updateWorkerJobStatus,
  uploadBookingProof,
  verifyWorkerOtp,
} from './workerApi';
import { useWorkerAuth } from './useWorkerAuth';
import '../Dashboard.css';
import './WorkerPages.css';

const ACTIVE_STATUSES = ['ACCEPTED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'];

export default function WorkerEmergency() {
  const { token } = useWorkerAuth();
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [otpInputs, setOtpInputs] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadEmergencyJobs = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await requestApi('/api/worker/emergency-jobs');
      setJobs(data.jobs || []);
    } catch (err) {
      setError(err.message || 'Failed to load emergency jobs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEmergencyJobs();
    const unsubs = [
      subscribeRealtimeEvent('booking:emergency_assigned', (p) => {
        playAlertSound('URGENT');
        triggerAlertVibration('URGENT');
        setNotice(`🚨 New Emergency Dispatch: ${p?.serviceName || p?.bookingCode || ''}`);
        loadEmergencyJobs();
      }),
      subscribeRealtimeEvent('booking:status_updated', () => loadEmergencyJobs()),
      subscribeRealtimeEvent('booking:payment_updated', () => loadEmergencyJobs()),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const runStageAction = async (job, stage, extra = {}) => {
    if (!token) return;
    setBusyId(job.id);
    setError('');
    setNotice('');
    try {
      let body = { ...extra };
      if (stage === 'EN_ROUTE' || stage === 'ARRIVED') {
        const gps = await getSmartBrowserLocation().catch(() => null);
        if (gps?.latitude != null && gps?.longitude != null) {
          body = { ...body, latitude: gps.latitude, longitude: gps.longitude, accuracyMeters: gps.accuracyMeters };
        }
      }
      await updateWorkerJobStatus(token, job.id, stage, body);
      setNotice(`Updated ${job.bookingCode} to ${stage}.`);
      await loadEmergencyJobs();
    } catch (err) {
      setError(err.message || `Failed to update ${stage}`);
    } finally {
      setBusyId('');
    }
  };

  const handleVerifyOtp = async (job) => {
    if (!token) return;
    const otp = (otpInputs[job.id] || '').trim();
    if (!otp) {
      setError('Enter the 4-digit Start OTP shared by the customer.');
      return;
    }
    setBusyId(job.id);
    setError('');
    setNotice('');
    try {
      await verifyWorkerOtp(token, job.id, otp, true);
      setNotice(`OTP verified — work started for ${job.bookingCode}.`);
      await loadEmergencyJobs();
    } catch (err) {
      setError(err.message || 'OTP verification failed');
    } finally {
      setBusyId('');
    }
  };

  const handleUploadAfterProof = async (job, file) => {
    if (!token || !file) return;
    setBusyId(job.id);
    setError('');
    setNotice('');
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read photo'));
        reader.readAsDataURL(file);
      });
      await uploadBookingProof(token, job.id, {
        stage: 'AFTER_SERVICE',
        imageUrl: dataUrl,
        caption: 'After completion photo',
      });
      setNotice(`After-service photo uploaded for ${job.bookingCode}. You can now click Complete Job.`);
      await loadEmergencyJobs();
    } catch (err) {
      setError(err.message || 'Photo upload failed');
    } finally {
      setBusyId('');
    }
  };

  const handleCollectCash = async (job) => {
    if (!token) return;
    setBusyId(job.id);
    setError('');
    try {
      await collectCodPayment(token, job.id);
      setNotice(`Cash collected & settled for ${job.bookingCode}.`);
      await loadEmergencyJobs();
    } catch (err) {
      setError(err.message || 'Cash collection failed');
    } finally {
      setBusyId('');
    }
  };

  const activeJobs = jobs.filter((j) => ACTIVE_STATUSES.includes(j.status) || (j.status === 'COMPLETED' && j.paymentStatus !== 'PAID'));
  const pastJobs = jobs.filter((j) => !activeJobs.some((a) => a.id === j.id));

  return (
    <div className="page-content">
      <div className="dash-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HiOutlineExclamationTriangle /> Emergency Operations
          </h2>
          <p>
            Operate emergency jobs directly dispatched to you by Admin or Manager, then follow the normal service steps.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <Link to="/worker/jobs" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
            All Active Jobs
          </Link>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadEmergencyJobs} disabled={loading}>
            <HiOutlineArrowPath /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#bbf7d0', background: '#f0fdf4', color: '#166534', fontWeight: 700 }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="card" style={{ padding: '24px' }}>Loading emergency jobs...</div>
      ) : activeJobs.length === 0 ? (
        <div className="card" style={{ padding: '32px', textAlign: 'center', marginBottom: '20px' }}>
          <HiOutlineExclamationTriangle size={34} style={{ color: '#dc2626', marginBottom: '8px' }} />
          <h3 style={{ margin: '0 0 6px' }}>No Active Emergency Dispatches</h3>
          <p style={{ color: 'var(--sub)', margin: 0 }}>
            When Admin or Manager dispatches an emergency job to you, it will appear here immediately.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '24px' }}>
          {activeJobs.map((job) => {
            const isBusy = busyId === job.id;
            const customerPhone = job.customer?.phone;
            return (
              <div
                key={job.id}
                className="card"
                style={{ padding: '20px', border: '2px solid #fca5a5', background: '#fff5f5' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
                  <div>
                    <span className="badge badge-danger" style={{ marginBottom: '6px', display: 'inline-block' }}>
                      🚨 EMERGENCY DISPATCH · {job.bookingCode}
                    </span>
                    <h3 style={{ margin: '4px 0' }}>{job.emergencyScenario || job.service?.name}</h3>
                    <div style={{ fontSize: '0.86rem', color: 'var(--ink)' }}>
                      Customer: <strong>{job.customer?.fullName || 'Customer'}</strong>
                      {customerPhone && (
                        <>
                          {' · '}
                          <a href={`tel:${customerPhone}`} style={{ color: '#2563eb', fontWeight: 700 }}>
                            <HiOutlinePhone style={{ verticalAlign: 'middle' }} /> {customerPhone}
                          </a>
                        </>
                      )}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--sub)', marginTop: '4px' }}>
                      <HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> {job.address} ({job.city})
                    </div>
                    {job.problemDescription && (
                      <div style={{ fontSize: '0.83rem', color: 'var(--ink)', marginTop: '6px' }}>
                        <strong>Issue:</strong> {job.problemDescription}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="badge badge-info">{job.status}</span>
                    <div style={{ fontWeight: 800, fontSize: '1.05rem', marginTop: '6px' }}>
                      ₹{Number(job.finalAmount || job.estimatedTotal || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid #fecaca' }}>
                  {(job.status === 'ACCEPTED' || job.status === 'CONFIRMED') && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => runStageAction(job, 'EN_ROUTE')}
                    >
                      <HiOutlineTruck /> {isBusy ? 'Updating...' : 'Start Journey (En Route)'}
                    </button>
                  )}

                  {job.status === 'EN_ROUTE' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => runStageAction(job, 'ARRIVED')}
                    >
                      <HiOutlineMapPin /> {isBusy ? 'Updating...' : 'Mark Arrived (Send OTP)'}
                    </button>
                  )}

                  {job.status === 'ARRIVED' && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        className="input-field"
                        style={{ width: '130px', minHeight: '34px', padding: '4px 10px' }}
                        type="text"
                        maxLength={6}
                        placeholder="Enter 4-digit OTP"
                        value={otpInputs[job.id] || ''}
                        onChange={(e) => setOtpInputs((prev) => ({ ...prev, [job.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() => handleVerifyOtp(job)}
                      >
                        <HiOutlineShieldCheck /> {isBusy ? 'Verifying...' : 'Verify OTP & Start'}
                      </button>
                    </div>
                  )}

                  {(job.status === 'OTP_VERIFIED' || job.status === 'IN_PROGRESS') && (
                    <>
                      <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                        📷 {job.proofs?.some((p) => p.stage === 'AFTER_SERVICE') ? 'After Photo Uploaded ✓' : 'Upload After Photo'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          style={{ display: 'none' }}
                          disabled={isBusy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadAfterProof(job, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() => runStageAction(job, 'COMPLETED')}
                      >
                        <HiOutlineWrenchScrewdriver /> {isBusy ? 'Completing...' : 'Complete Job'}
                      </button>
                    </>
                  )}

                  {job.status === 'COMPLETED' && job.paymentStatus !== 'PAID' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => handleCollectCash(job)}
                    >
                      <HiOutlineCheckCircle /> {isBusy ? 'Recording...' : 'Confirm Cash Collected'}
                    </button>
                  )}

                  <Link to="/worker/jobs" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
                    Open Photos &amp; Quote Workspace →
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pastJobs.length > 0 && (
        <div className="card" style={{ padding: '18px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '1rem' }}>Completed / Past Emergency Jobs ({pastJobs.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {pastJobs.map((j) => (
              <div key={j.id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div>
                  <strong>{j.bookingCode}</strong> · {j.emergencyScenario || j.service?.name}
                  <div style={{ fontSize: '0.8rem', color: 'var(--sub)' }}>{j.customer?.fullName} — {j.address}</div>
                </div>
                <span className="badge badge-success">{j.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
