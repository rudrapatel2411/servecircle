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

const SAFETY_CHECKS = [
  ['rcPucInsurance', 'RC, PUC, Insurance & Commercial/Driver License valid'],
  ['tyresBrakesFuel', 'Tyres, brakes, headlights & fuel/AC checked'],
  ['firstAidSeatbelts', 'Seatbelts & first-aid kit available'],
  ['routeTollDiscussed', 'Route, halts, toll & night bhatta confirmed with customer'],
  ['safeHandover', 'Luggage unloaded & safe drop confirmed with customer'],
];

const FILTER_TABS = [
  { id: 'all', label: 'All Trips' },
  { id: 'pending', label: 'Pending Quote' },
  { id: 'in-progress', label: 'Active Trips' },
  { id: 'completed', label: 'Completed' },
];

export default function WorkerTravel() {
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
    category: 'Travel & Commute',
    categoryAliases: ['travel-commute', 'travel', 'commute'],
    liveOnly: true,
    normalizeIncomingBooking: (b) => ({
      title: `${b.service || 'Travel & Commute Trip'}`,
      customer: b.customer?.name || 'Customer',
      phone: b.customer?.phone || null,
      pickupAddress: b.address || 'Pickup address',
      timeSlot: b.scheduledTime || 'Scheduled',
      notes: b.problemDescription || b.description || '',
      vehicleAudit: b.workflowState?.specializedState?.vehicleAudit || {
        rcPucInsurance: false,
        tyresBrakesFuel: false,
        firstAidSeatbelts: false,
        routeTollDiscussed: false,
        safeHandover: false,
      },
      itinerary: b.workflowState?.specializedState?.itinerary || {
        vehicleNumber: '',
        driverLicenseNo: '',
        startOdometer: '',
        endOdometer: '',
        haltsNotes: '',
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
  const checks = activeJob?.vehicleAudit || {};
  const itinerary = activeJob?.itinerary || {};
  const reqEntries = Object.entries(rawBooking?.serviceRequirements || {}).filter(([, v]) => v !== '' && v != null);

  const updateItineraryField = (key, val) => {
    if (!activeJob) return;
    mutateJob(activeJob.id, (j) => ({
      ...j,
      itinerary: { ...(j.itinerary || {}), [key]: val },
    }));
  };

  return (
    <div className="page-content" style={{ maxWidth: '1180px', margin: '0 auto', paddingBottom: '80px' }}>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">Travel &amp; Commute Operations (Live DB)</h1>
          <p className="page-subtitle">
            Real trip requests only · Quotation-First (no forced GPS tracking) · Start trip ONLY after advance paid · Add extra km / toll / parking / night halt anytime before finish.
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={refreshJobs} disabled={loading}>
          <HiOutlineArrowPath /> Refresh
        </button>
      </div>

      {toastMsg && (
        <div className="card" style={{ padding: '10px 14px', marginBottom: '14px', background: '#f0fdfa', borderColor: '#5eead4', color: '#115e59', fontWeight: 700 }}>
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
        <div className="card" style={{ padding: '32px', textAlign: 'center' }}>Loading live Travel &amp; Commute bookings...</div>
      ) : filteredJobs.length === 0 ? (
        <div className="card" style={{ padding: '36px', textAlign: 'center' }}>
          <h3 style={{ marginTop: 0 }}>No Live Travel Trips Yet</h3>
          <p style={{ color: '#64748b', marginBottom: '12px' }}>
            Demo trips have been removed. New Airport/Station, Outstation, Weekend Pack, or Luxury Car requests will appear here live.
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
                    border: selected ? '2px solid #0f766e' : '1px solid #e2e8f0',
                    background: selected ? '#f0fdfa' : '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '0.72rem', fontWeight: 800, color: '#0f766e' }}>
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
                  <h3 style={{ margin: '0 0 8px' }}>New Trip Quote Request: {activeJob.title}</h3>
                  <p style={{ fontSize: '0.86rem', color: '#475569', margin: '0 0 12px' }}>
                    {activeJob.notes || activeJob.rawRequest?.workDescription}
                  </p>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" disabled={busyJobId === activeJob.id} className="btn btn-primary btn-sm" onClick={() => handleJobAction(activeJob.id, 'accepted')}>
                      Accept Trip Request &amp; Quote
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
                <h4 style={{ margin: '0 0 10px' }}>Passenger Details &amp; Route Brief</h4>
                <div style={{ fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '6px', color: '#334155' }}>
                  <div><strong><HiOutlineMapPin style={{ verticalAlign: 'middle' }} /> Pickup:</strong> {activeJob.pickupAddress}</div>
                  <div><strong><HiOutlineClock style={{ verticalAlign: 'middle' }} /> Date/Time:</strong> {activeJob.timeSlot}</div>
                  {activeJob.phone && (
                    <div>
                      <strong><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> Customer Phone:</strong>{' '}
                      <a href={`tel:${activeJob.phone}`} style={{ fontWeight: 800, color: '#1d4ed8' }}>{activeJob.phone}</a>
                    </div>
                  )}
                  {activeJob.notes && <div><strong>Trip Note:</strong> {activeJob.notes}</div>}
                </div>
                {reqEntries.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', marginTop: '12px' }}>
                    {reqEntries.map(([k, v]) => (
                      <div key={k} style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: '8px', fontSize: '0.78rem', border: '1px solid #e2e8f0' }}>
                        <div style={{ color: '#64748b', textTransform: 'capitalize', fontWeight: 700 }}>{k.replace(/([A-Z])/g, ' $1')}</div>
                        <div style={{ color: '#0f172a', fontWeight: 800 }}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!activeJob.isPendingRequest && (
                <div className="card" style={{ padding: '18px' }}>
                  <h4 style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineShieldCheck style={{ color: '#0f766e' }} /> Vehicle Info, Odometer &amp; Safety Log (Saved to DB)
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', marginBottom: '12px' }}>
                    <input type="text" className="form-input" placeholder="Vehicle Plate No. (e.g., GJ-01-XX-1234)" value={itinerary.vehicleNumber || ''} onChange={(e) => updateItineraryField('vehicleNumber', e.target.value)} />
                    <input type="text" className="form-input" placeholder="Driver License No." value={itinerary.driverLicenseNo || ''} onChange={(e) => updateItineraryField('driverLicenseNo', e.target.value)} />
                    <input type="text" className="form-input" placeholder="Start Odometer (km)" value={itinerary.startOdometer || ''} onChange={(e) => updateItineraryField('startOdometer', e.target.value)} />
                    <input type="text" className="form-input" placeholder="End Odometer (km)" value={itinerary.endOdometer || ''} onChange={(e) => updateItineraryField('endOdometer', e.target.value)} />
                  </div>
                  <input type="text" className="form-input" style={{ marginBottom: '12px' }} placeholder="Halts, Toll / FASTag & Parking notes" value={itinerary.haltsNotes || ''} onChange={(e) => updateItineraryField('haltsNotes', e.target.value)} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {SAFETY_CHECKS.map(([key, label]) => (
                      <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(checks[key])}
                          onChange={() =>
                            mutateJob(activeJob.id, (j) => ({
                              ...j,
                              vehicleAudit: { ...(j.vehicleAudit || {}), [key]: !j.vehicleAudit?.[key] },
                            }), 'Safety checklist saved!')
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
                        <HiOutlineCheckCircle /> Complete Trip &amp; Request Final Balance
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
