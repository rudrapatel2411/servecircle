import { useState } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineShieldCheck,
} from 'react-icons/hi2';
import QuoteFirstPanel from '../../components/QuoteFirstPanel';
import { useWorkerAuth } from './useWorkerAuth';
import { useSpecializedJobs } from './useSpecializedJobs';
import '../Dashboard.css';
import './WorkerPages.css';

const EVENT_SAFETY_CHECKS = [
  ['venuePowerChecked', 'Power load, extension boards & backup generator checked'],
  ['setupSecured', 'Decor / lighting / stage stands taped & child-safe'],
  ['soundChecked', 'Audio / mic / DJ levels tested within society time rules'],
  ['vendorRunOfShow', 'Run-of-show timing confirmed with host over call'],
  ['teardownClean', 'Post-event teardown & hall/lawn handover completed'],
];

const FILTER_TABS = [
  { id: 'all', label: 'All Event Orders' },
  { id: 'pending', label: 'Pending Quote' },
  { id: 'in-progress', label: 'Active Events' },
  { id: 'completed', label: 'Completed' },
];

export default function WorkerEvents() {
  const { token } = useWorkerAuth();
  const [selectedTab, setSelectedTab] = useState('all');

  const {
    jobs,
    selectedJobId,
    setSelectedJobId,
    loading,
    busyJobId,
    refreshJobs,
    mutateJob,
    handleJobAction,
    toastMsg,
    showToast,
  } = useSpecializedJobs({
    category: 'Events Hub',
    categoryAliases: ['events-hub', 'events'],
    liveOnly: true,
    normalizeIncomingBooking: (b) => ({
      title: `${b.service || 'Event Service'}`,
      customer: b.customer?.name || 'Host',
      phone: b.customer?.phone || null,
      venue: b.address || 'Event Venue',
      timeSlot: b.scheduledTime || 'Scheduled',
      notes: b.problemDescription || b.description || '',
      avHardwareChecks: b.workflowState?.specializedState?.avHardwareChecks || {
        venuePowerChecked: false,
        setupSecured: false,
        soundChecked: false,
        vendorRunOfShow: false,
        teardownClean: false,
      },
    }),
  });

  const filteredJobs = jobs.filter((j) => {
    if (selectedTab === 'all') return true;
    if (selectedTab === 'pending') return j.isPendingRequest || j.backendStatus === 'PENDING_WORKER_ACCEPTANCE' || j.backendStatus === 'AWAITING_PAYMENT';
    if (selectedTab === 'in-progress') return ['CONFIRMED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'OTP_VERIFIED'].includes(j.backendStatus);
    if (selectedTab === 'completed') return ['COMPLETED', 'CLOSED'].includes(j.backendStatus);
    return true;
  });

  const activeJob = filteredJobs.find((j) => j.id === selectedJobId) || filteredJobs[0] || null;
  const rawBooking = activeJob?.rawBooking || null;
  const checks = activeJob?.avHardwareChecks || {};
  const reqEntries = Object.entries(rawBooking?.serviceRequirements || {}).filter(([, v]) => v !== '' && v != null);

  return (
    <div className="page-content" style={{ maxWidth: '1180px', margin: '0 auto', paddingBottom: '80px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Event Management Operations (Live DB)</h1>
          <p className="page-subtitle">
            Real event bookings only · Direct call with host · Send custom package quote + advance % · Edit scope/overtime/guests anytime until wrap-up.
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={refreshJobs} disabled={loading}>
          <HiOutlineArrowPath /> Refresh
        </button>
      </div>

      {toastMsg && (
        <div className="card" style={{ padding: '10px 14px', marginBottom: '14px', background: '#eef2ff', borderColor: '#a5b4fc', color: '#3730a3', fontWeight: 700 }}>
          {toastMsg}
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        {FILTER_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSelectedTab(t.id)}
            className={`chip gl sm ${selectedTab === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="card" style={{ padding: '32px', textAlign: 'center' }}>Loading live Event orders...</div>
      ) : filteredJobs.length === 0 ? (
        <div className="card" style={{ padding: '36px', textAlign: 'center' }}>
          <h3 style={{ marginTop: 0 }}>No Live Event Bookings Yet</h3>
          <p style={{ color: '#64748b', marginBottom: '12px' }}>
            Demo event jobs have been removed. When a customer requests decor, DJ, photography, anchor, catering, lighting, or a full package, it appears here live.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={refreshJobs}>
            Check Again
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: '18px', alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '380px', width: '100%' }}>
            {filteredJobs.map((j) => {
              const selected = activeJob?.id === j.id;
              return (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => setSelectedJobId(j.id)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    padding: '14px',
                    cursor: 'pointer',
                    border: selected ? '2px solid #4f46e5' : '1px solid #e2e8f0',
                    background: selected ? '#eef2ff' : '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '0.72rem', fontWeight: 800, color: '#4338ca' }}>
                    <span>{j.bookingCode || j.id.slice(0, 8)}</span>
                    <span>{j.isPendingRequest ? 'NEW REQUEST' : j.backendStatus}</span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.92rem', marginTop: '4px', color: '#0f172a' }}>{j.title}</div>
                  <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '2px' }}>
                    {j.customer} {j.phone ? `· ${j.phone}` : ''}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '4px' }}>
                    Total: ₹{Number(j.totalAmount || j.amount || 0).toLocaleString('en-IN')} · Advance Paid: ₹{Number(j.depositPaid || 0).toLocaleString('en-IN')}
                  </div>
                </button>
              );
            })}
          </div>

          {activeJob && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {activeJob.isPendingRequest ? (
                <div className="card" style={{ padding: '20px', border: '2px solid #f59e0b', background: '#fffbeb' }}>
                  <h3 style={{ margin: '0 0 8px' }}>New Event Request: {activeJob.title}</h3>
                  <p style={{ fontSize: '0.86rem', color: '#475569', margin: '0 0 12px' }}>
                    {activeJob.notes || activeJob.rawRequest?.workDescription}
                  </p>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" disabled={busyJobId === activeJob.id} className="btn btn-primary btn-sm" onClick={() => handleJobAction(activeJob.id, 'accepted')}>
                      Accept Event Request &amp; Quote
                    </button>
                    <button type="button" disabled={busyJobId === activeJob.id} className="btn btn-outline btn-sm" onClick={() => handleJobAction(activeJob.id, 'rejected')}>
                      Decline
                    </button>
                  </div>
                </div>
              ) : (
                rawBooking && (
                  <QuoteFirstPanel
                    booking={rawBooking}
                    viewer="worker"
                    workerToken={token}
                    onUpdated={refreshJobs}
                    onNotify={showToast}
                  />
                )
              )}

              <div className="card" style={{ padding: '18px' }}>
                <h4 style={{ margin: '0 0 10px' }}>Host Details &amp; Event Scope</h4>
                <div style={{ fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '6px', color: '#334155' }}>
                  <div><strong><HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> Venue:</strong> {activeJob.venue}</div>
                  <div><strong><HiOutlineClock style={{ verticalAlign: 'middle' }} /> Schedule:</strong> {activeJob.timeSlot}</div>
                  {activeJob.phone && (
                    <div>
                      <strong><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Host Phone:</strong>{' '}
                      <a href={`tel:${activeJob.phone}`} style={{ fontWeight: 800, color: '#1d4ed8' }}>{activeJob.phone}</a>
                    </div>
                  )}
                  {activeJob.notes && <div><strong>Brief:</strong> {activeJob.notes}</div>}
                </div>
                {reqEntries.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', marginTop: '12px' }}>
                    {reqEntries.map(([k, v]) => (
                      <div key={k} style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: '8px', fontSize: '0.78rem', border: '1px solid #e2e8f0' }}>
                        <div style={{ color: '#64748b', textTransform: 'capitalize', fontWeight: 700 }}>{k.replace(/([A-Z])/g, ' $1')}</div>
                        <div style={{ color: '#0f172a', fontWeight: 800 }}>{Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!activeJob.isPendingRequest && (
                <div className="card" style={{ padding: '18px' }}>
                  <h4 style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineShieldCheck style={{ color: '#4f46e5' }} /> Event Setup &amp; Safety Checklist (Saved to DB)
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {EVENT_SAFETY_CHECKS.map(([key, label]) => (
                      <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(checks[key])}
                          onChange={() =>
                            mutateJob(activeJob.id, (j) => ({
                              ...j,
                              avHardwareChecks: { ...(j.avHardwareChecks || {}), [key]: !j.avHardwareChecks?.[key] },
                            }), 'Checklist saved!')
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {activeJob.backendStatus === 'IN_PROGRESS' && (
                    <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                      <button
                        type="button"
                        disabled={busyJobId === activeJob.id}
                        className="btn btn-primary btn-sm"
                        style={{ background: '#059669', borderColor: '#059669' }}
                        onClick={() => handleJobAction(activeJob.id, 'completed')}
                      >
                        <HiOutlineCheckCircle /> Complete Event &amp; Request Final Balance
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
