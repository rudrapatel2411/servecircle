import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  HiOutlineDocumentText,
  HiOutlinePlus,
  HiOutlineXMark,
  HiOutlinePhone,
  HiOutlineUserGroup,
} from 'react-icons/hi2';
import { createB2BContractApi, fetchB2BClientOverview } from '../../utils/b2bApi';
import { calculateB2BContractQuote } from '../../utils/b2bPricing';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import { SkeletonCardGrid } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const STATUS_BADGE = {
  ACTIVE: { bg: '#dcfce7', color: '#166534', label: 'Active' },
  PENDING_APPROVAL: { bg: '#fef3c7', color: '#92400e', label: 'Pending Admin Approval' },
  PAUSED: { bg: '#f1f5f9', color: '#475569', label: 'Paused' },
  CANCELLED: { bg: '#fee2e2', color: '#991b1b', label: 'Cancelled' },
};

const B2BClientContracts = () => {
  const [contracts, setContracts] = useState([]);
  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [contractError, setContractError] = useState('');
  const [customBudget, setCustomBudget] = useState(false);
  const [form, setForm] = useState({
    title: '',
    categoryName: 'Cleaning & Hygiene',
    engagementType: 'MONTHLY_AMC',
    frequency: 'Daily / Monthly',
    workersAllocated: 4,
    monthlyValueInr: 27500,
    startDate: new Date().toISOString().split('T')[0],
    contactName: '',
    contactPhone: '',
    locationSummary: 'All Towers & Common Campus',
    slaTerms: '4-hour response SLA, daily attendance log',
  });

  const contractQuote = calculateB2BContractQuote({
    categoryName: form.categoryName,
    workersAllocated: form.workersAllocated,
    frequency: form.frequency,
    engagementType: form.engagementType,
    customMonthlyValueInr: customBudget ? form.monthlyValueInr : 0,
  });

  const updateContractScope = (patch) => {
    setForm((prev) => {
      const next = { ...prev, ...patch };
      if (!customBudget) {
        const q = calculateB2BContractQuote({
          categoryName: next.categoryName,
          workersAllocated: next.workersAllocated,
          frequency: next.frequency,
          engagementType: next.engagementType,
        });
        next.monthlyValueInr = q.netMonthlyInr;
      }
      return next;
    });
  };

  const loadContracts = useCallback(async () => {
    try {
      const data = await fetchB2BClientOverview();
      setContracts(data.contracts || []);
      setOrg(data.organization || null);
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
    loadContracts();
    return subscribeRealtimeEvent('b2b:contract_updated', loadContracts);
  }, [loadContracts]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setContractError('');
    setSubmitting(true);
    try {
      await createB2BContractApi({
        ...form,
        monthlyValueInr: contractQuote.netMonthlyInr,
      });
      setShowModal(false);
      setCustomBudget(false);
      setForm((prev) => ({ ...prev, title: '' }));
      await loadContracts();
    } catch (err) {
      setContractError(err.message || 'Could not submit contract proposal.');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = contracts.filter((c) => filter === 'ALL' || c.status === filter);

  return (
    <div className="page-content">
      <div className="page-header">
        <div>
          <h1 className="page-title">Contracts & Annual Maintenance (AMCs)</h1>
          <p className="page-subtitle">Manage active society contracts and submit new AMC requests for Admin approval.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <HiOutlinePlus /> Request New AMC
        </button>
      </div>

      <div className="tabs-bar" style={{ marginBottom: '20px' }}>
        {['ALL', 'ACTIVE', 'PENDING_APPROVAL', 'PAUSED'].map((tab) => (
          <button
            key={tab}
            type="button"
            className={`tab-btn ${filter === tab ? 'active' : ''}`}
            onClick={() => setFilter(tab)}
          >
            {tab === 'ALL'
              ? 'All'
              : tab === 'PENDING_APPROVAL'
              ? 'Pending'
              : tab.charAt(0) + tab.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonCardGrid count={3} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>No AMC contracts in this view yet.</p>
          <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>
            Request First AMC Contract
          </button>
        </div>
      ) : (
        <div className="sc-auto-grid-wide">
          {filtered.map((c) => {
            const st = STATUS_BADGE[c.status] || STATUS_BADGE.PENDING_APPROVAL;
            return (
              <div key={c.id} className="b2b-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#2563eb' }}>{c.contractCode}</span>
                  <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, background: st.bg, color: st.color }}>
                    {st.label}
                  </span>
                </div>
                <h3 style={{ margin: '0 0 8px', fontSize: '1.06rem', color: '#0f172a' }}>{c.title}</h3>
                <div style={{ fontSize: '0.84rem', color: '#475569', display: 'grid', gap: '5px', marginBottom: '14px' }}>
                  <div><HiOutlineDocumentText style={{ verticalAlign: 'middle' }} /> {c.categoryName} · {c.frequency}</div>
                  <div><HiOutlineUserGroup style={{ verticalAlign: 'middle' }} /> Dedicated Crew: {c.workersAllocated} workers</div>
                  <div><strong>Scope:</strong> {c.locationSummary}</div>
                  <div><HiOutlinePhone style={{ verticalAlign: 'middle' }} /> POC: {c.contactName} ({c.contactPhone})</div>
                </div>
                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.78rem', color: '#64748b' }}>Monthly Value</span>
                  <strong className="sc-tnum" style={{ fontSize: '1.15rem', color: '#1e40af' }}>
                    ₹{(c.monthlyValueInr || 0).toLocaleString('en-IN')}/mo
                  </strong>
                </div>
                {c.adminNote && (
                  <div style={{ marginTop: '10px', fontSize: '0.78rem', background: '#f8fafc', padding: '8px 10px', borderRadius: '10px', color: '#334155' }}>
                    <strong>Admin Note:</strong> {c.adminNote}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showModal && createPortal(
        <div className="b2b-modal-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="b2b-modal-content">
            <div className="b2b-modal-header">
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase' }}>AMC Proposal</span>
                <h2 style={{ margin: '4px 0 0', fontSize: '1.2rem', fontWeight: 800 }}>Request Society / Corporate AMC</h2>
              </div>
              <button type="button" className="b2b-modal-close" onClick={() => setShowModal(false)}><HiOutlineXMark /></button>
            </div>
            <form id="b2b-contract-form" onSubmit={handleCreate} className="b2b-modal-body">
              {contractError && (
                <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '10px', padding: '10px 12px', fontSize: '0.84rem', fontWeight: 600, marginBottom: '12px' }}>
                  {contractError}
                </div>
              )}
              <div className="b2b-form-grid">
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Contract Title *</label>
                  <input type="text" required placeholder="e.g. Monthly Campus Housekeeping & Garden AMC" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Category *</label>
                  <select value={form.categoryName} onChange={(e) => updateContractScope({ categoryName: e.target.value })}>
                    <option value="Cleaning & Hygiene">Cleaning & Hygiene</option>
                    <option value="Pest & Vector Control">Pest & Vector Control</option>
                    <option value="Repairs & Maintenance">Repairs & Maintenance</option>
                    <option value="AC & Chiller Plants">AC & Chiller Plants</option>
                    <option value="Garden & Landscaping">Garden & Landscaping</option>
                    <option value="Security & Automation">Security & Automation</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Contract Cycle</label>
                  <select value={form.engagementType} onChange={(e) => updateContractScope({ engagementType: e.target.value })}>
                    <option value="MONTHLY_AMC">Monthly AMC (Standard)</option>
                    <option value="QUARTERLY_AMC">Quarterly AMC (6% Off)</option>
                    <option value="ANNUAL_AMC">Annual AMC (12% Off)</option>
                  </select>
                </div>
                <div className="input-group">
                  <label>Workers Required</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.workersAllocated}
                    onChange={(e) => updateContractScope({ workersAllocated: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
                  />
                </div>
                <div className="input-group">
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Monthly Retainer (₹ excl. GST)</span>
                    {customBudget && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomBudget(false);
                          updateContractScope({});
                        }}
                        style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer', padding: 0 }}
                      >
                        Reset to Benchmark
                      </button>
                    )}
                  </label>
                  <input
                    type="number"
                    min={3500}
                    value={customBudget ? form.monthlyValueInr : contractQuote.netMonthlyInr}
                    onChange={(e) => {
                      setCustomBudget(true);
                      setForm({ ...form, monthlyValueInr: Math.max(0, Number(e.target.value) || 0) });
                    }}
                  />
                </div>
                <div className="input-group">
                  <label>Contact Person *</label>
                  <input type="text" required value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
                </div>
                <div className="input-group">
                  <label>Contact Phone (+91) *</label>
                  <input type="tel" required value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
                </div>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Towers / Coverage Scope *</label>
                  <input type="text" required value={form.locationSummary} onChange={(e) => setForm({ ...form, locationSummary: e.target.value })} />
                </div>
                <div className="b2b-price-breakdown">
                  <div className="b2b-price-row">
                    <span>Benchmark ({form.workersAllocated} crew · {form.categoryName})</span>
                    <strong className="sc-tnum">₹{contractQuote.recommendedMonthlyExclGst.toLocaleString('en-IN')}/mo</strong>
                  </div>
                  {contractQuote.termDiscountInr > 0 && (
                    <div className="b2b-price-row discount">
                      <span>Long-Term AMC Rebate (-{contractQuote.termDiscountPct}%)</span>
                      <span className="sc-tnum">-₹{contractQuote.termDiscountInr.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="b2b-price-row">
                    <span>Net Monthly Value + 18% GST</span>
                    <span className="sc-tnum">₹{contractQuote.netMonthlyInr.toLocaleString('en-IN')} + ₹{contractQuote.gstInr.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="b2b-price-total">
                    <span>Est. Monthly Billing (incl. GST)</span>
                    <span className="sc-tnum">₹{contractQuote.totalMonthlyWithGstInr.toLocaleString('en-IN')}/mo</span>
                  </div>
                </div>
              </div>
            </form>
            <div className="b2b-modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Cancel</button>
              <button type="submit" form="b2b-contract-form" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit to Admin'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default B2BClientContracts;
