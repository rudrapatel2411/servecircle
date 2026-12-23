import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineArrowPath,
  HiOutlinePencilSquare,
  HiOutlinePlusCircle,
  HiOutlineTicket,
  HiOutlineTrash,
} from 'react-icons/hi2';
import { requestApi } from '../../utils/authSession';
import Pagination from '../../components/Pagination';
import { AlertBanner, ConfirmDialog, EmptyState, SkeletonCardGrid, StatusPill, Toggle } from '../../components/ui';
import '../Dashboard.css';
import './AdminPages.css';

const SUB_PLANS = ['PLUS', 'PRO', 'ULTRA'];

const nowLocalInput = (offsetHours = 0) => {
  const dt = new Date(Date.now() + offsetHours * 3600000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};

const toLocalInput = (isoOrDateTime) => {
  if (!isoOrDateTime) return nowLocalInput(0);
  const dt = new Date(isoOrDateTime);
  if (Number.isNaN(dt.getTime())) return nowLocalInput(0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};

const formatDisplayDateTime = (iso) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const emptyForm = () => ({
  code: '',
  description: '',
  targetScope: 'SERVICE',
  applicablePlans: ['PRO', 'ULTRA'],
  isPublicBanner: false,
  discountType: 'PERCENTAGE',
  discountValue: '15',
  maxDiscountInr: '200',
  minOrderInr: '0',
  usageLimit: '100',
  perUserLimit: '1',
  validFrom: nowLocalInput(0),
  validUntil: nowLocalInput(24 * 30),
});

const STATUS_TONE = {
  LIVE: 'ok',
  SCHEDULED: 'inf',
  EXPIRED: 'er',
  PAUSED: 'wn',
  EXHAUSTED: 'wn',
};

const AdminCoupons = ({ mode = 'admin' }) => {
  const { t } = useTranslation();
  const apiBase = mode === 'manager' ? '/api/manager/coupons' : '/api/admin/coupons';
  const [coupons, setCoupons] = useState([]);
  const [scopeFilter, setScopeFilter] = useState('ALL_ITEMS');
  const [loading, setLoading] = useState(true);
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState(null);
  const [deletingCoupon, setDeletingCoupon] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const update = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const togglePlan = (planCode) => {
    setForm((prev) => {
      const list = prev.applicablePlans || [];
      return {
        ...prev,
        applicablePlans: list.includes(planCode)
          ? list.filter((p) => p !== planCode)
          : [...list, planCode],
      };
    });
  };

  const loadCoupons = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await requestApi(apiBase);
      setCoupons(res.coupons || []);
    } catch (err) {
      setError(err.message || 'Could not load offers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCoupons();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setShowForm((prev) => !prev || Boolean(editingId));
  };

  const openEdit = (c) => {
    setEditingId(c.id);
    setForm({
      code: c.code,
      description: c.description,
      targetScope: c.targetScope || 'SERVICE',
      applicablePlans: Array.isArray(c.applicablePlans) ? c.applicablePlans : [],
      isPublicBanner: Boolean(c.isPublicBanner),
      discountType: c.discountType,
      discountValue: String(c.discountValue),
      maxDiscountInr: String(c.maxDiscountInr ?? 0),
      minOrderInr: String(c.minOrderInr ?? 0),
      usageLimit: String(c.usageLimit ?? 100),
      perUserLimit: String(c.perUserLimit ?? 1),
      validFrom: toLocalInput(c.validFrom),
      validUntil: toLocalInput(c.validUntil),
    });
    setShowForm(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        description: form.description,
        targetScope: form.targetScope,
        applicablePlans: form.targetScope === 'SERVICE' ? [] : form.applicablePlans,
        isPublicBanner: form.targetScope === 'SERVICE' ? false : Boolean(form.isPublicBanner),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        maxDiscountInr: Number(form.maxDiscountInr || 0),
        minOrderInr: Number(form.minOrderInr || 0),
        usageLimit: Number(form.usageLimit || 100),
        perUserLimit: Number(form.perUserLimit || 1),
        validFrom: new Date(form.validFrom).toISOString(),
        validUntil: new Date(form.validUntil).toISOString(),
      };
      if (editingId) {
        await requestApi(`${apiBase}/${editingId}`, { method: 'PATCH', body: payload });
        setSuccess(`Updated offer ${form.code}.`);
      } else {
        await requestApi(apiBase, {
          method: 'POST',
          body: { ...payload, code: form.code.trim().toUpperCase() },
        });
        setSuccess(`Created ${form.targetScope.toLowerCase()} offer ${form.code.trim().toUpperCase()}.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm());
      await loadCoupons();
    } catch (err) {
      setError(err.message || 'Could not save offer');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (c) => {
    setError('');
    setSuccess('');
    try {
      await requestApi(`${apiBase}/${c.id}`, {
        method: 'PATCH',
        body: { isActive: !c.isActive },
      });
      setSuccess(`${c.code} is now ${!c.isActive ? 'Active' : 'Paused'}.`);
      await loadCoupons();
    } catch (err) {
      setError(err.message || 'Could not update offer status');
    }
  };

  const deleteCoupon = async (c) => {
    setDeletingCoupon(true);
    setError('');
    setSuccess('');
    try {
      await requestApi(`${apiBase}/${c.id}`, { method: 'DELETE' });
      setSuccess(`Deleted offer ${c.code}.`);
      setConfirmDeleteCoupon(null);
      await loadCoupons();
    } catch (err) {
      setError(err.message || 'Could not delete offer');
    } finally {
      setDeletingCoupon(false);
    }
  };

  const filteredCoupons = coupons.filter((c) => {
    if (scopeFilter === 'ALL_ITEMS') return true;
    return (c.targetScope || 'SERVICE') === scopeFilter;
  });

  const subOfferCount = coupons.filter((c) => c.targetScope === 'SUBSCRIPTION' || c.targetScope === 'ALL').length;
  const serviceOfferCount = coupons.filter((c) => (c.targetScope || 'SERVICE') === 'SERVICE' || c.targetScope === 'ALL').length;

  return (
    <div className="page-content">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">{t('admin.coupons', 'Offers & Promo Coupons')}</h1>
          <p className="page-subtitle">
            {coupons.length} total · {serviceOfferCount} service · {subOfferCount} subscription · {coupons.filter((c) => c.isActive).length} active
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="sb gl sm sz-s" onClick={loadCoupons}>
            <HiOutlineArrowPath /> Refresh
          </button>
          <button type="button" className="pb sz-s" onClick={openCreate}>
            <HiOutlinePlusCircle /> Create Offer
          </button>
        </div>
      </div>

      {error && <AlertBanner tone="er" message={error} style={{ marginBottom: '16px' }} />}
      {success && <AlertBanner tone="ok" message={success} style={{ marginBottom: '16px' }} />}

      {/* Filter Pills */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL_ITEMS', label: `All (${coupons.length})` },
          { key: 'SERVICE', label: 'Service Offers' },
          { key: 'SUBSCRIPTION', label: 'Subscription Offers' },
          { key: 'ALL', label: 'Both / Universal' },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            className={scopeFilter === f.key ? 'pb sz-s' : 'sb gl sm sz-s'}
            onClick={() => { setScopeFilter(f.key); setCurrentPage(1); }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="admin-form-card animate-fade-in-up">
          <h3>{editingId ? `Edit Offer (${form.code})` : 'Create Service or Subscription Offer'}</h3>
          <div className="form-grid">
            <div className="input-group">
              <label>Offer For (Scope) *</label>
              <select
                className="input-field"
                value={form.targetScope}
                onChange={(e) => update('targetScope', e.target.value)}
              >
                <option value="SERVICE">Service Booking Only</option>
                <option value="SUBSCRIPTION">Subscription Plan Only</option>
                <option value="ALL">Both Service & Subscription</option>
              </select>
            </div>
            <div className="input-group">
              <label>Offer Code *</label>
              <input
                required
                disabled={Boolean(editingId)}
                className="input-field"
                placeholder={form.targetScope === 'SUBSCRIPTION' ? 'e.g. PROSAVE15' : 'e.g. INSTA20'}
                value={form.code}
                onChange={(e) => update('code', e.target.value.toUpperCase().replace(/\s+/g, ''))}
              />
            </div>
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
              <label>Campaign Description *</label>
              <input
                required
                className="input-field"
                placeholder="e.g. New Year Special 15% Off on Pro & Ultra plans"
                value={form.description}
                onChange={(e) => update('description', e.target.value)}
              />
            </div>

            {form.targetScope !== 'SERVICE' && (
              <>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Applicable Subscription Plans (leave empty for all paid plans)</label>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
                    {SUB_PLANS.map((planCode) => {
                      const checked = (form.applicablePlans || []).includes(planCode);
                      return (
                        <label
                          key={planCode}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '6px 12px',
                            borderRadius: '10px',
                            border: checked ? '2px solid var(--blue)' : '1px solid var(--glass-edge)',
                            background: checked ? 'rgba(37, 99, 235, 0.08)' : '#fff',
                            cursor: 'pointer',
                            fontWeight: 700,
                            fontSize: '0.82rem',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePlan(planCode)}
                          />
                          {planCode}
                        </label>
                      );
                    })}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--ink-3)', marginTop: '6px' }}>
                    Profit-protection caps auto-enforced at checkout: <strong>1M max 25%</strong> · <strong>6M max 15%</strong> · <strong>1Y max 10%</strong>.
                  </div>
                </div>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(form.isPublicBanner)}
                      onChange={(e) => update('isPublicBanner', e.target.checked)}
                    />
                    <span>Show publicly as a 1-click offer banner on Subscriptions & Checkout page</span>
                  </label>
                </div>
              </>
            )}

            <div className="input-group">
              <label>Discount Type</label>
              <select className="input-field" value={form.discountType} onChange={(e) => update('discountType', e.target.value)}>
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FLAT">Flat (₹)</option>
              </select>
            </div>
            <div className="input-group">
              <label>Discount Value *</label>
              <input required className="input-field" type="number" min={1} value={form.discountValue} onChange={(e) => update('discountValue', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Max Discount (₹, 0 = No Cap)</label>
              <input className="input-field" type="number" min={0} value={form.maxDiscountInr} onChange={(e) => update('maxDiscountInr', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Min Order / Plan Amount (₹)</label>
              <input className="input-field" type="number" min={0} value={form.minOrderInr} onChange={(e) => update('minOrderInr', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Total Usage Limit</label>
              <input required className="input-field" type="number" min={1} value={form.usageLimit} onChange={(e) => update('usageLimit', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Per-User Limit</label>
              <input required className="input-field" type="number" min={1} value={form.perUserLimit} onChange={(e) => update('perUserLimit', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Valid From (Date & Time) *</label>
              <input required className="input-field" type="datetime-local" value={form.validFrom} onChange={(e) => update('validFrom', e.target.value)} />
            </div>
            <div className="input-group">
              <label>Valid Until (Date & Time) *</label>
              <input required className="input-field" type="datetime-local" value={form.validUntil} onChange={(e) => update('validUntil', e.target.value)} />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="pb" disabled={submitting}>
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Create Offer'}
            </button>
            <button type="button" className="sb gl sm" onClick={() => { setShowForm(false); setEditingId(null); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <SkeletonCardGrid count={3} />
      ) : filteredCoupons.length === 0 ? (
        <EmptyState
          icon={HiOutlineTicket}
          title="No offers match this filter"
          description='Click "Create Offer" to launch a Service or Subscription offer with exact start/end time.'
        />
      ) : (
        <div className="coupons-grid">
          {filteredCoupons
            .slice((currentPage - 1) * pageSize, currentPage * pageSize)
            .map((c) => {
              const pctUsed = c.usageLimit > 0 ? Math.min(100, Math.round((c.usedCount / c.usageLimit) * 100)) : 0;
              const scope = c.targetScope || 'SERVICE';
              const scopeText =
                scope === 'SUBSCRIPTION'
                  ? `Subscription${c.applicablePlans?.length ? ` · ${c.applicablePlans.join(', ')}` : ' · All Paid'}`
                  : scope === 'ALL'
                  ? 'Service + Subscription'
                  : 'Service Only';
              return (
                <div key={c.id} className={`coupon-card ${!c.isActive ? 'inactive' : ''}`}>
                  <div className="coupon-top">
                    <div className="coupon-code">{c.code}</div>
                    <Toggle
                      small
                      checked={Boolean(c.isActive)}
                      onChange={() => toggleActive(c)}
                      title="Toggle Active / Paused"
                      aria-label={`Toggle offer ${c.code}`}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
                    <StatusPill tone={scope === 'SERVICE' ? 'inf' : 'ok'} label={scopeText} />
                    <StatusPill tone={STATUS_TONE[c.statusLabel] || 'def'} label={c.statusLabel || (c.isActive ? 'LIVE' : 'PAUSED')} />
                    {c.isPublicBanner && <StatusPill tone="wn" label="Public Banner" />}
                  </div>
                  <p className="coupon-desc">{c.description}</p>
                  <div className="coupon-value">
                    {c.discountType === 'PERCENTAGE' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                  </div>
                  <div className="coupon-meta">
                    {c.maxDiscountInr > 0 && <span>Max: ₹{c.maxDiscountInr}</span>}
                    {c.minOrderInr > 0 && <span>Min: ₹{c.minOrderInr}</span>}
                    <span>Limit: {c.perUserLimit}/user</span>
                  </div>
                  <div className="coupon-usage">
                    <div className="pg sk" style={{ flex: 1 }}>
                      <div className="f" style={{ width: `${pctUsed}%` }} />
                    </div>
                    <span className="usage-text">{c.usedCount}/{c.usageLimit} used</span>
                  </div>
                  <div className="coupon-dates" style={{ fontSize: '0.72rem' }}>
                    <span>{formatDisplayDateTime(c.validFrom)} → {formatDisplayDateTime(c.validUntil)}</span>
                  </div>
                  <div className="coupon-actions">
                    <button type="button" className="sb gl sm sz-s" onClick={() => openEdit(c)}>
                      <HiOutlinePencilSquare /> Edit
                    </button>
                    <button type="button" className="pb rd sz-s" onClick={() => setConfirmDeleteCoupon(c)}>
                      <HiOutlineTrash /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteCoupon)}
        title={`Delete offer ${confirmDeleteCoupon?.code || ''}?`}
        message="This removes the offer immediately and customers will no longer be able to apply it."
        confirmLabel="Delete Offer"
        busy={deletingCoupon}
        onConfirm={() => confirmDeleteCoupon && deleteCoupon(confirmDeleteCoupon)}
        onCancel={() => !deletingCoupon && setConfirmDeleteCoupon(null)}
      />

      {filteredCoupons.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalItems={filteredCoupons.length}
          pageSize={pageSize}
          pageSizeOptions={[6, 12, 24]}
          onPageChange={(page) => setCurrentPage(page)}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setCurrentPage(1);
          }}
          itemName="offers"
        />
      )}
    </div>
  );
};

export default AdminCoupons;
