/**
 * Shared Fare Breakdown & Extra-Work Quotation Status List
 * Used across Customer (LiveTracking, BookingHistory, PostServiceReview) and Worker (WorkerJobs).
 */

const QUOTE_STATUS_META = {
  APPROVED: {
    customerLabel: 'Approved & Added to Total',
    workerLabel: 'Accepted by Customer',
    adminLabel: 'Approved',
    bg: '#ecfdf5',
    border: '#86efac',
    text: '#166534',
    pillBg: '#dcfce7',
  },
  REJECTED: {
    customerLabel: 'Declined',
    workerLabel: 'Declined by Customer',
    adminLabel: 'Declined',
    bg: '#fef2f2',
    border: '#fecaca',
    text: '#991b1b',
    pillBg: '#fee2e2',
  },
  PENDING: {
    customerLabel: 'Pending Approval',
    workerLabel: 'Awaiting Customer Approval',
    adminLabel: 'Pending Approval',
    bg: '#fffbeb',
    border: '#fde68a',
    text: '#92400e',
    pillBg: '#fef3c7',
  },
  SUPERSEDED: {
    customerLabel: 'Replaced by Newer Quote',
    workerLabel: 'Superseded',
    adminLabel: 'Superseded',
    bg: '#f8fafc',
    border: '#e2e8f0',
    text: '#475569',
    pillBg: '#e2e8f0',
  },
};

function formatRs(value) {
  const num = Number(value || 0);
  return `₹${num.toLocaleString('en-IN')}`;
}

export function QuotationSummaryList({
  quotations = [],
  viewer = 'customer',
  compact = false,
  includePending = true,
  title,
}) {
  const list = Array.isArray(quotations)
    ? quotations.filter((q) => includePending || q?.status !== 'PENDING')
    : [];

  if (list.length === 0) return null;

  const heading =
    title ||
    (viewer === 'worker'
      ? `Submitted Quotations (${list.length})`
      : `Extra-Work Quotations (${list.length})`);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '8px' : '10px' }}>
      <div
        style={{
          fontSize: compact ? '0.72rem' : '0.78rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--ink-2, #4E5F85)',
        }}
      >
        {heading}
      </div>

      {list.map((q) => {
        const statusKey = String(q.status || 'PENDING').toUpperCase();
        const meta = QUOTE_STATUS_META[statusKey] || QUOTE_STATUS_META.PENDING;
        const badgeLabel =
          viewer === 'worker'
            ? meta.workerLabel
            : viewer === 'admin'
            ? meta.adminLabel
            : meta.customerLabel;
        const items = Array.isArray(q.items) ? q.items : [];
        const extraAmt = Number(q.extraAmount || 0);

        return (
          <div
            key={q.id || `q-${q.version}`}
            style={{
              padding: compact ? '10px 12px' : '12px 14px',
              borderRadius: compact ? '12px' : '16px',
              background: meta.bg,
              border: `1px solid ${meta.border}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontSize: compact ? '0.8rem' : '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ color: '#0f172a' }}>
                  Quote v{q.version || 1} ({extraAmt >= 0 ? `+${formatRs(extraAmt)}` : formatRs(extraAmt)})
                </strong>
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    background: meta.pillBg,
                    color: meta.text,
                  }}
                >
                  {badgeLabel}
                </span>
              </div>
              {q.revisedTotal != null && (
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: meta.text }}>
                  Revised Total: {formatRs(q.revisedTotal)}
                </span>
              )}
            </div>

            {q.reason && (
              <div style={{ color: '#334155', fontSize: compact ? '0.78rem' : '0.82rem' }}>
                <strong>Reason:</strong> {q.reason}
              </div>
            )}

            {items.length > 0 && (
              <div
                style={{
                  background: 'rgba(255,255,255,0.72)',
                  borderRadius: '10px',
                  padding: '6px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                {items.map((it, idx) => (
                  <div
                    key={`${q.id || q.version}-it-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '8px',
                      fontSize: compact ? '0.77rem' : '0.82rem',
                      color: '#1e293b',
                    }}
                  >
                    <span>
                      {it.label}
                      {it.category ? ` (${it.category})` : ''}
                    </span>
                    <strong>{formatRs(it.amount)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FareBreakdownCard({ booking, compact = false, title = 'Price & Bill Breakdown' }) {
  if (!booking) return null;

  const baseAmount = Number(booking.baseAmount || 0);
  const requirementsDelta = Number(booking.requirementsDelta || 0);
  const extraWorkAmount = Number(booking.extraWorkAmount || 0);
  const discountAmount = Number(booking.discountAmount || 0);
  const platformFee = Number(booking.platformFee || 0);
  const visitingFeeAmount = Number(booking.visitingFeeAmount || 0);
  const tipAmount = Number(booking.tipAmount || 0);
  const depositPaid = Number(booking.depositPaid || 0);
  const totalAmount = Number(booking.totalAmount || 0);
  const approvedCount = (Array.isArray(booking.quotations) ? booking.quotations : []).filter(
    (q) => String(q.status || '').toUpperCase() === 'APPROVED'
  ).length;

  const rows = [
    { label: 'Base Service', value: formatRs(baseAmount), show: true },
    { label: 'Scope & Requirements Adjustment', value: `+${formatRs(requirementsDelta)}`, show: requirementsDelta > 0 },
    {
      label: approvedCount > 0 ? `Approved Extra-Work Quotation (${approvedCount})` : 'Approved Extra-Work Quotation',
      value: `+${formatRs(extraWorkAmount)}`,
      show: extraWorkAmount > 0,
      highlight: '#166534',
      pillBg: '#dcfce7',
    },
    { label: 'Platform & Convenience Fee', value: formatRs(platformFee), show: platformFee > 0 },
    { label: 'Visiting / Arrival Fee', value: formatRs(visitingFeeAmount), show: visitingFeeAmount > 0 },
    {
      label: booking.couponCode ? `Discount (${booking.couponCode})` : 'Plan / Promo Discount',
      value: `-${formatRs(discountAmount)}`,
      show: discountAmount > 0,
      highlight: '#15803d',
    },
    { label: 'Optional Specialist Tip', value: `+${formatRs(tipAmount)}`, show: tipAmount > 0 },
  ].filter((r) => r.show);

  return (
    <div
      style={{
        padding: compact ? '10px 12px' : '14px 16px',
        borderRadius: compact ? '14px' : '18px',
        background: 'rgba(255, 255, 255, 0.72)',
        border: '1px solid rgba(148, 163, 184, 0.28)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }}
    >
      <div
        style={{
          fontSize: compact ? '0.72rem' : '0.78rem',
          fontWeight: 800,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--ink-2, #4E5F85)',
          marginBottom: '2px',
        }}
      >
        {title}
      </div>

      {rows.map((r) => (
        <div
          key={r.label}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            fontSize: compact ? '0.8rem' : '0.86rem',
            color: r.highlight || '#1e293b',
            fontWeight: r.highlight ? 700 : 500,
            background: r.pillBg || 'transparent',
            padding: r.pillBg ? '4px 8px' : '1px 0',
            borderRadius: r.pillBg ? '8px' : 0,
          }}
        >
          <span>{r.label}</span>
          <strong>{r.value}</strong>
        </div>
      ))}

      <div
        style={{
          marginTop: '4px',
          paddingTop: '8px',
          borderTop: '1px dashed rgba(15, 23, 42, 0.16)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: compact ? '0.9rem' : '1rem',
          fontWeight: 900,
          color: 'var(--navy, #0B1E4F)',
        }}
      >
        <span>Grand Total{tipAmount > 0 ? ' (incl. Tip)' : ''}</span>
        <span>{formatRs(totalAmount + tipAmount)}</span>
      </div>

      {depositPaid > 0 && depositPaid < totalAmount && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#047857', fontWeight: 700 }}>
          <span>Already Paid</span>
          <span>-{formatRs(depositPaid)} (Due: {formatRs(Math.max(0, totalAmount - depositPaid))})</span>
        </div>
      )}
    </div>
  );
}
