import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  HiOutlineBanknotes,
  HiOutlineCheckCircle,
  HiOutlineClock,
  HiOutlineDocumentText,
  HiOutlinePencilSquare,
  HiOutlinePhone,
  HiOutlinePlus,
  HiOutlineShieldCheck,
  HiOutlineTrash,
} from 'react-icons/hi2';
import { decideBookingQuotation } from '../utils/bookingApi';
import { startQuoteFirstJob, submitQuoteRevision } from '../pages/worker/workerApi';

const CATEGORY_PRESETS = {
  'food-kitchen': [
    { label: 'Base Cooking / Chef Service', category: 'LABOUR', amount: 1500 },
    { label: 'Extra Guests / Plates', category: 'OTHER', amount: 1200 },
    { label: 'Additional Dishes / Live Counter', category: 'PART', amount: 1800 },
    { label: 'Groceries / Ingredients Actuals', category: 'PART', amount: 900 },
    { label: 'Serving Staff / Disposables', category: 'LABOUR', amount: 600 },
    { label: 'Delivery & Thermal Packaging', category: 'OTHER', amount: 300 },
  ],
  'travel-commute': [
    { label: 'Base Vehicle / Driver Fare', category: 'LABOUR', amount: 1800 },
    { label: 'Extra KM Charge', category: 'OTHER', amount: 650 },
    { label: 'Toll / FASTag Actuals', category: 'OTHER', amount: 350 },
    { label: 'Airport / Station Parking', category: 'OTHER', amount: 180 },
    { label: 'Waiting Charges', category: 'LABOUR', amount: 250 },
    { label: 'Driver Night Halt / Bhatta', category: 'LABOUR', amount: 500 },
    { label: 'State Border Permit Tax', category: 'OTHER', amount: 750 },
  ],
  'events-hub': [
    { label: 'Theme Decor & Stage Setup', category: 'PART', amount: 3500 },
    { label: 'Extra Guests / Catering Plates', category: 'PART', amount: 2500 },
    { label: 'DJ / Sound / Overtime Hours', category: 'LABOUR', amount: 1500 },
    { label: 'Additional Lighting / Generator', category: 'PART', amount: 1800 },
    { label: 'Photography / Extra Reels', category: 'LABOUR', amount: 1200 },
    { label: 'Rain Canopy / Tent Backup', category: 'PART', amount: 2200 },
  ],
};

function fmtInr(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

export default function QuoteFirstPanel({
  booking,
  viewer = 'customer', // 'customer' | 'worker'
  workerToken = null,
  onUpdated,
  onNotify,
}) {
  const categorySlug = booking?.category?.slug || 'food-kitchen';
  const presets = CATEGORY_PRESETS[categorySlug] || CATEGORY_PRESETS['food-kitchen'];
  const quotations = booking?.quotations || [];
  const pendingQuote = useMemo(() => quotations.find((q) => q.status === 'PENDING') || null, [quotations]);
  const latestApprovedQuote = useMemo(() => quotations.find((q) => q.status === 'APPROVED') || null, [quotations]);
  const hasAdvancePaid =
    Number(booking?.depositPaid || 0) > 0 &&
    ['DEPOSIT_PAID', 'PAID'].includes(booking?.paymentStatus);
  const isClosed = ['COMPLETED', 'CLOSED', 'CANCELLED'].includes(booking?.status);
  const isStarted = ['IN_PROGRESS', 'OTP_VERIFIED'].includes(booking?.status);
  const balanceDue = Math.max(0, Number(booking?.totalAmount || 0) - Number(booking?.depositPaid || 0));

  const [builderOpen, setBuilderOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [advancePct, setAdvancePct] = useState(30);
  const [items, setItems] = useState(() => {
    const baseItems = latestApprovedQuote?.items || pendingQuote?.items;
    if (Array.isArray(baseItems) && baseItems.length > 0) {
      return baseItems.map((it) => ({
        label: it.label || '',
        category: it.category || 'LABOUR',
        amount: Number(it.amount || 0),
      }));
    }
    return [
      {
        label: booking?.service?.name || 'Base Service Charge',
        category: 'LABOUR',
        amount: Math.max(100, Number(booking?.totalAmount || booking?.baseAmount || 1000)),
      },
    ];
  });
  const [busy, setBusy] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);

  const builderTotal = items.reduce((s, it) => s + (Math.round(Number(it.amount)) || 0), 0);
  const previewAdvanceAmount = Math.min(builderTotal, Math.max(1, Math.round((builderTotal * advancePct) / 100)));

  const notify = (msg) => {
    if (onNotify) onNotify(msg);
  };

  const openEditor = () => {
    const seed = latestApprovedQuote?.items || pendingQuote?.items;
    if (Array.isArray(seed) && seed.length > 0) {
      setItems(
        seed.map((it) => ({
          label: it.label || '',
          category: it.category || 'LABOUR',
          amount: Number(it.amount || 0),
        }))
      );
    } else {
      setItems([
        {
          label: booking?.service?.name || 'Base Service Charge',
          category: 'LABOUR',
          amount: Math.max(100, Number(booking?.totalAmount || booking?.baseAmount || 1000)),
        },
      ]);
    }
    setReason(
      hasAdvancePaid
        ? categorySlug === 'travel-commute'
          ? 'Trip extra km / toll / parking update'
          : categorySlug === 'events-hub'
          ? 'Additional event scope / hours'
          : 'Updated menu / guest count / actual expenses'
        : 'Initial itemized quotation after requirement call'
    );
    setBuilderOpen(true);
  };

  const handleSubmitQuote = async (e) => {
    e.preventDefault();
    if (!workerToken || !booking?.id) return;
    const cleanItems = items
      .map((it) => ({
        label: String(it.label || '').trim(),
        category: it.category || 'OTHER',
        amount: Math.round(Number(it.amount) || 0),
      }))
      .filter((it) => it.label.length >= 2 && it.amount > 0);

    if (cleanItems.length === 0) {
      notify('Add at least one valid line item with amount > ₹0.');
      return;
    }
    if (!reason.trim() || reason.trim().length < 3) {
      notify('Enter a short reason/summary for this quotation.');
      return;
    }

    setBusy(true);
    try {
      await submitQuoteRevision(workerToken, booking.id, {
        quoteType: hasAdvancePaid ? 'REVISION' : 'INITIAL',
        reason: reason.trim(),
        notes: notes.trim() || undefined,
        suggestedAdvancePct: hasAdvancePaid ? undefined : advancePct,
        items: cleanItems,
      });
      setBuilderOpen(false);
      setNotes('');
      notify(
        hasAdvancePaid
          ? 'Revised quotation sent to customer for approval!'
          : `Quotation sent (${fmtInr(builderTotal)} · Advance ${advancePct}% = ${fmtInr(previewAdvanceAmount)})!`
      );
      if (onUpdated) await onUpdated();
    } catch (err) {
      notify(err.message || 'Could not send quotation.');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomerDecision = async (quoteId, decision) => {
    setBusy(true);
    try {
      const res = await decideBookingQuotation(
        booking.id,
        quoteId,
        decision,
        decision === 'REJECTED'
          ? rejectNote.trim() || 'Customer requested changes on quotation'
          : 'Customer approved quotation'
      );
      setShowRejectBox(false);
      setRejectNote('');
      if (decision === 'APPROVED') {
        notify(
          res?.awaitingAdvance
            ? `Quotation approved! Please pay advance ${fmtInr(res.depositRequired)} to start.`
            : 'Updated quotation approved! Bill total updated.'
        );
      } else {
        notify(
          res?.revisionRequested
            ? 'Changes requested (₹0 penalty). Call specialist or wait for revised quote.'
            : 'Revised quote declined. Your original agreed scope stays active.'
        );
      }
      if (onUpdated) await onUpdated();
    } catch (err) {
      notify(err.message || 'Could not submit decision.');
    } finally {
      setBusy(false);
    }
  };

  const handleWorkerStart = async () => {
    if (!workerToken || !booking?.id) return;
    setBusy(true);
    try {
      await startQuoteFirstJob(workerToken, booking.id, {
        notes:
          categorySlug === 'travel-commute'
            ? 'Trip started after advance verification (GPS lock waived)'
            : categorySlug === 'events-hub'
            ? 'Event execution started after advance verification'
            : 'Cooking/prep started after advance verification',
      });
      notify('Service started! You can still revise the quotation until it ends.');
      if (onUpdated) await onUpdated();
    } catch (err) {
      notify(err.message || 'Cannot start yet — advance payment required.');
    } finally {
      setBusy(false);
    }
  };

  const counterpartName =
    viewer === 'worker'
      ? booking?.customer?.fullName || 'Customer'
      : booking?.assignedWorker?.user?.fullName || 'Assigned Specialist';
  const counterpartPhone =
    viewer === 'worker'
      ? booking?.customer?.phone
      : booking?.assignedWorker?.user?.phone;

  const stepIndex = !booking?.assignedWorker && viewer === 'customer'
    ? 0
    : quotations.length === 0
    ? 1
    : pendingQuote && !hasAdvancePaid
    ? 2
    : booking?.status === 'AWAITING_PAYMENT' && !hasAdvancePaid
    ? 3
    : hasAdvancePaid && !isStarted && !isClosed
    ? 4
    : isStarted
    ? 5
    : 6;

  return (
    <div
      className="gl gl-static"
      style={{
        padding: '18px 20px',
        borderRadius: '22px',
        border: '1.5px solid rgba(22, 70, 214, 0.14)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      {/* Header & Lifecycle Pill */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <HiOutlineDocumentText style={{ verticalAlign: 'middle', marginRight: '4px' }} />
            Quotation-First &amp; Advance Protected
          </div>
          <h3 style={{ margin: '3px 0 0', fontSize: '1.08rem', color: '#0f172a' }}>
            {booking?.service?.name || 'Service'} · {booking?.bookingCode}
          </h3>
          <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '2px' }}>
            No blind GPS lock · Editable quotation until service finishes · Advance required before start
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>Current Total</div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0f172a' }}>
            {fmtInr(booking?.totalAmount)}
          </div>
          {Number(booking?.depositPaid || 0) > 0 && (
            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#047857' }}>
              Advance Paid: {fmtInr(booking.depositPaid)} · Due: {fmtInr(balanceDue)}
            </div>
          )}
        </div>
      </div>

      {/* Progress Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', fontWeight: 700 }}>
        {[
          '1. Needs Sent',
          '2. Quote Sent',
          '3. Approved',
          '4. Advance Paid',
          '5. Live & Editable',
          '6. Final Bill',
        ].map((lbl, idx) => {
          const done = stepIndex > idx;
          const active = stepIndex === idx;
          return (
            <span
              key={lbl}
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                background: done ? '#dcfce7' : active ? '#dbeafe' : '#f1f5f9',
                color: done ? '#166534' : active ? '#1d4ed8' : '#64748b',
                border: active ? '1px solid #93c5fd' : '1px solid transparent',
              }}
            >
              {done ? '✓ ' : ''}
              {lbl}
            </span>
          );
        })}
      </div>

      {/* Direct Phone Number Coordination Card (Customer <-> Worker) */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          padding: '12px 14px',
          borderRadius: '14px',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
        }}
      >
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1e40af', textTransform: 'uppercase' }}>
            Direct Call for Coordination
          </div>
          <div style={{ fontWeight: 800, fontSize: '0.94rem', color: '#0f172a' }}>
            {counterpartName}
          </div>
          <div style={{ fontSize: '0.76rem', color: '#475569' }}>
            {counterpartPhone
              ? 'Discuss menu, route, timings & custom expenses openly before finalizing.'
              : 'Phone number appears here as soon as a specialist is assigned.'}
          </div>
        </div>
        {counterpartPhone ? (
          <a
            href={`tel:${counterpartPhone}`}
            className="btn btn-primary btn-sm"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <HiOutlinePhone /> {counterpartPhone}
          </a>
        ) : (
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b' }}>Awaiting assignment</span>
        )}
      </div>

      {/* Customer: Pending Quotation Decision Card */}
      {viewer === 'customer' && pendingQuote && (
        <div
          style={{
            padding: '16px',
            borderRadius: '16px',
            background: '#fffbeb',
            border: '2px solid #f59e0b',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
            <strong style={{ color: '#92400e', fontSize: '0.96rem' }}>
              {pendingQuote.quoteType === 'INITIAL'
                ? `Quotation v${pendingQuote.version} Ready — Please Review`
                : `Revised Quotation v${pendingQuote.version} — Scope / Expense Update`}
            </strong>
            <span style={{ fontSize: '0.75rem', fontWeight: 800, background: '#fde68a', color: '#78350f', padding: '2px 8px', borderRadius: '999px' }}>
              {pendingQuote.quoteType}
            </span>
          </div>
          <div style={{ fontSize: '0.84rem', color: '#78350f', marginBottom: '10px' }}>
            <strong>Note:</strong> {pendingQuote.reason}
            {pendingQuote.notes ? ` — ${pendingQuote.notes}` : ''}
          </div>
          <div style={{ background: '#fff', borderRadius: '12px', padding: '10px 12px', border: '1px solid #fde68a', marginBottom: '12px' }}>
            {(pendingQuote.items || []).map((it, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', padding: '4px 0', borderBottom: i < (pendingQuote.items.length - 1) ? '1px dashed #e2e8f0' : 'none' }}>
                <span>{it.label} <small style={{ color: '#64748b' }}>({it.category})</small></span>
                <strong>{fmtInr(it.amount)}</strong>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', paddingTop: '8px', borderTop: '1.5px solid #cbd5e1', fontWeight: 900, color: '#0f172a' }}>
              <span>
                {pendingQuote.quoteType === 'REVISION'
                  ? `Updated Total (was ${fmtInr(pendingQuote.previousTotal)})`
                  : 'Total Quotation'}
              </span>
              <span>{fmtInr(pendingQuote.revisedTotal)}</span>
            </div>
            {pendingQuote.quoteType === 'INITIAL' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 800, color: '#1d4ed8', marginTop: '4px' }}>
                <span>Advance to Start ({pendingQuote.suggestedAdvancePct || 30}%)</span>
                <span>{fmtInr(pendingQuote.suggestedAdvanceAmount)}</span>
              </div>
            )}
          </div>

          <div style={{ fontSize: '0.76rem', color: '#475569', marginBottom: '10px' }}>
            {pendingQuote.quoteType === 'INITIAL'
              ? '✓ Free & safe: Declining before advance payment has ₹0 penalty. You can discuss changes over call.'
              : '✓ Safe protection: Declining this revision keeps your previously agreed booking active (no ₹199 penalty).'}
          </div>

          {!showRejectBox ? (
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCustomerDecision(pendingQuote.id, 'APPROVED')}
                className="btn btn-primary btn-sm"
                style={{ background: '#059669', borderColor: '#059669' }}
              >
                <HiOutlineCheckCircle />{' '}
                {pendingQuote.quoteType === 'INITIAL'
                  ? `Done — Approve & Pay Advance (${fmtInr(pendingQuote.suggestedAdvanceAmount)})`
                  : `Approve Updated Total (${fmtInr(pendingQuote.revisedTotal)})`}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowRejectBox(true)}
                className="btn btn-outline btn-sm"
              >
                {pendingQuote.quoteType === 'INITIAL' ? 'Ask for Change / Decline (₹0)' : 'Decline Update'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Tell specialist what change you need (e.g., reduce plates, remove item)..."
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
              />
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCustomerDecision(pendingQuote.id, 'REJECTED')}
                  className="btn btn-primary btn-sm"
                  style={{ background: '#dc2626', borderColor: '#dc2626' }}
                >
                  Confirm Decline
                </button>
                <button type="button" onClick={() => setShowRejectBox(false)} className="btn btn-outline btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Customer: Pay Advance Deposit CTA after quote approved */}
      {viewer === 'customer' && booking?.status === 'AWAITING_PAYMENT' && !hasAdvancePaid && Number(booking?.depositRequired || 0) > 0 && (
        <div
          style={{
            padding: '16px',
            borderRadius: '16px',
            background: '#ecfdf5',
            border: '2px solid #10b981',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div>
            <strong style={{ color: '#065f46', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <HiOutlineBanknotes /> Quotation Approved! Pay Advance to Start
            </strong>
            <div style={{ fontSize: '0.82rem', color: '#047857', marginTop: '2px' }}>
              Advance deposit: <strong>{fmtInr(booking.depositRequired)}</strong> (remaining{' '}
              {fmtInr(Math.max(0, Number(booking.totalAmount || 0) - Number(booking.depositRequired || 0)))} paid at end).
              Online UPI / Card / Wallet only for payment safety.
            </div>
          </div>
          <Link to={`/customer/pay/${booking.id}`} className="btn btn-primary btn-sm" style={{ textDecoration: 'none', background: '#059669', borderColor: '#059669' }}>
            Pay Advance {fmtInr(booking.depositRequired)} →
          </Link>
        </div>
      )}

      {/* Worker: Actions & Editable Quotation Builder */}
      {viewer === 'worker' && !isClosed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => (builderOpen ? setBuilderOpen(false) : openEditor())}
              className="btn btn-primary btn-sm"
            >
              <HiOutlinePencilSquare />{' '}
              {builderOpen
                ? 'Close Quote Builder'
                : quotations.length === 0
                ? 'Send Quotation v1 + Advance %'
                : 'Edit / Revise Quotation'}
            </button>

            {!isStarted && (
              <button
                type="button"
                disabled={busy || !hasAdvancePaid}
                onClick={handleWorkerStart}
                className="btn btn-outline btn-sm"
                title={hasAdvancePaid ? 'Start service without GPS lock' : 'Blocked until customer approves quote and pays advance'}
                style={{
                  borderColor: hasAdvancePaid ? '#059669' : '#cbd5e1',
                  color: hasAdvancePaid ? '#047857' : '#94a3b8',
                  cursor: hasAdvancePaid ? 'pointer' : 'not-allowed',
                }}
              >
                <HiOutlineShieldCheck />{' '}
                {hasAdvancePaid
                  ? categorySlug === 'travel-commute'
                    ? 'Start Trip (Advance Paid ✓)'
                    : 'Start Service (Advance Paid ✓)'
                  : '🔒 Start Locked (Waiting Advance Payment)'}
              </button>
            )}
          </div>

          {!hasAdvancePaid && (
            <div style={{ fontSize: '0.78rem', color: '#92400e', background: '#fffbeb', padding: '8px 12px', borderRadius: '10px', border: '1px solid #fde68a' }}>
              <HiOutlineClock style={{ verticalAlign: 'middle', marginRight: '4px' }} />
              Safety rule: Call customer to confirm scope, send Quotation v1 with advance %, and wait until customer approves &amp; pays advance before starting.
            </div>
          )}

          {pendingQuote && !builderOpen && (
            <div style={{ fontSize: '0.8rem', color: '#1d4ed8', background: '#eff6ff', padding: '8px 12px', borderRadius: '10px', border: '1px solid #bfdbfe' }}>
              Quotation v{pendingQuote.version} ({fmtInr(pendingQuote.revisedTotal)}) is waiting for customer approval. You can edit it again if needed.
            </div>
          )}

          {builderOpen && (
            <form
              onSubmit={handleSubmitQuote}
              style={{
                padding: '14px',
                borderRadius: '14px',
                background: '#f8fafc',
                border: '1.5px solid #cbd5e1',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                {hasAdvancePaid
                  ? 'Edit / Send Revised Quotation (Keep full scope list updated)'
                  : 'Build Initial Itemized Quotation v1'}
              </div>

              {/* 1-click Domain Presets */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {presets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setItems((prev) => [...prev, { ...p }])}
                    style={{
                      fontSize: '0.7rem',
                      padding: '4px 8px',
                      borderRadius: '999px',
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    + {p.label} ({fmtInr(p.amount)})
                  </button>
                ))}
              </div>

              {/* Editable Line Items */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {items.map((it, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 105px 36px', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Item / Dish / Charge"
                      value={it.label}
                      onChange={(e) =>
                        setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))
                      }
                    />
                    <select
                      className="form-input"
                      value={it.category}
                      onChange={(e) =>
                        setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, category: e.target.value } : row)))
                      }
                    >
                      <option value="LABOUR">Labour</option>
                      <option value="PART">Material/Dish</option>
                      <option value="OTHER">Other/Toll</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      className="form-input"
                      placeholder="₹"
                      value={it.amount}
                      onChange={(e) =>
                        setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row)))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '8px', height: '38px', cursor: 'pointer' }}
                      aria-label="Remove item"
                    >
                      <HiOutlineTrash />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, { label: '', category: 'OTHER', amount: 500 }])}
                  className="btn btn-outline btn-sm"
                  style={{ width: 'fit-content' }}
                >
                  <HiOutlinePlus /> Add Custom Line Item
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Summary / reason for quote or revision *"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Optional note (e.g., toll receipts attached, Jain meal separate)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {!hasAdvancePaid && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', background: '#fff', padding: '10px 12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    Advance Deposit: <strong>{advancePct}%</strong> ({fmtInr(previewAdvanceAmount)})
                  </label>
                  <input
                    type="range"
                    min="20"
                    max="50"
                    step="5"
                    value={advancePct}
                    onChange={(e) => setAdvancePct(Number(e.target.value))}
                    style={{ flex: 1, minWidth: '140px' }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ fontWeight: 900, fontSize: '1rem', color: '#0f172a' }}>
                  Full Scope Total: {fmtInr(builderTotal)}
                </div>
                <button type="submit" disabled={busy} className="btn btn-primary btn-sm">
                  {busy ? 'Sending...' : hasAdvancePaid ? 'Send Revised Quotation' : 'Send Quotation v1'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Immutable Version History */}
      {quotations.length > 0 && (
        <details style={{ background: '#f8fafc', borderRadius: '12px', padding: '10px 12px', border: '1px solid #e2e8f0' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: '0.82rem', color: '#334155' }}>
            Quotation History ({quotations.length} version{quotations.length > 1 ? 's' : ''})
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
            {quotations.map((q) => (
              <div
                key={q.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: '#fff',
                  border: '1px solid #e2e8f0',
                  fontSize: '0.78rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, gap: '8px' }}>
                  <span>
                    v{q.version} · {q.quoteType} · {q.reason}
                  </span>
                  <span
                    style={{
                      color:
                        q.status === 'APPROVED'
                          ? '#059669'
                          : q.status === 'PENDING'
                          ? '#d97706'
                          : '#64748b',
                    }}
                  >
                    {q.status} · {fmtInr(q.revisedTotal)}
                  </span>
                </div>
                <div style={{ color: '#64748b', marginTop: '2px' }}>
                  {(q.items || []).map((it) => `${it.label}: ₹${it.amount}`).join(' · ')}
                  {q.decisionNote ? ` | Note: ${q.decisionNote}` : ''}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
