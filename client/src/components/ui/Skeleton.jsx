/**
 * Structural Loading Skeletons (v4.2)
 * Mimics cards, KPI stats, tables, detail pages, and lists cleanly to eliminate CLS
 * and replace plain text loading states across Phone, Tablet, and Desktop.
 */

export function Skeleton({ className = '', style = {}, ...rest }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" {...rest} />;
}

export function SkeletonStatRow({ count = 4 }) {
  return (
    <div className="sc-stats-4" role="status" aria-label="Loading summary metrics">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="glass"
          style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}
        >
          <Skeleton style={{ width: '44px', height: '44px', borderRadius: '14px', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <Skeleton style={{ height: '12px', width: '58%' }} />
            <Skeleton style={{ height: '22px', width: '44%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonCardGrid({ count = 6, className = 'sc-auto-grid' }) {
  return (
    <div className={className} role="status" aria-label="Loading cards">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="glass"
          style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Skeleton style={{ width: '42px', height: '42px', borderRadius: '12px', flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <Skeleton style={{ height: '14px', width: '72%' }} />
              <Skeleton style={{ height: '11px', width: '48%' }} />
            </div>
          </div>
          <Skeleton style={{ height: '12px', width: '92%' }} />
          <Skeleton style={{ height: '12px', width: '76%' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
            <Skeleton style={{ height: '18px', width: '64px' }} />
            <Skeleton style={{ height: '32px', width: '92px', borderRadius: '999px' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 4 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} role="status" aria-label="Loading list">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="glass-sm"
          style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px' }}
        >
          <Skeleton style={{ width: '38px', height: '38px', borderRadius: '12px', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '7px' }}>
            <Skeleton style={{ height: '14px', width: '56%' }} />
            <Skeleton style={{ height: '11px', width: '38%' }} />
          </div>
          <Skeleton style={{ height: '24px', width: '76px', borderRadius: '999px', flexShrink: 0 }} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 5, columns = 5 }) {
  return (
    <div className="glass" style={{ padding: '16px' }} role="status" aria-label="Loading table">
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: '12px', paddingBottom: '12px', borderBottom: '1px solid rgba(15, 23, 42, 0.06)' }}>
        {Array.from({ length: columns }).map((_, c) => (
          <Skeleton key={c} style={{ height: '12px', width: '70%' }} />
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '14px' }}>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: '12px', alignItems: 'center' }}>
            {Array.from({ length: columns }).map((__, c) => (
              <Skeleton key={c} style={{ height: '14px', width: c === 0 ? '82%' : '66%' }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonDashboard() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} role="status" aria-label="Loading dashboard">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Skeleton style={{ height: '28px', width: '240px', maxWidth: '75%' }} />
        <Skeleton style={{ height: '14px', width: '340px', maxWidth: '90%' }} />
      </div>
      <SkeletonStatRow count={4} />
      <SkeletonCardGrid count={6} />
    </div>
  );
}

export function SkeletonDetail() {
  return (
    <div className="sc-split-aside" role="status" aria-label="Loading details">
      <div className="glass" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <Skeleton style={{ height: '24px', width: '58%' }} />
        <Skeleton style={{ height: '14px', width: '88%' }} />
        <Skeleton style={{ height: '14px', width: '74%' }} />
        <Skeleton style={{ height: '120px', width: '100%', borderRadius: '14px', marginTop: '6px' }} />
      </div>
      <div className="glass" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <Skeleton style={{ height: '18px', width: '48%' }} />
        <Skeleton style={{ height: '14px', width: '80%' }} />
        <Skeleton style={{ height: '14px', width: '65%' }} />
        <Skeleton style={{ height: '42px', width: '100%', borderRadius: '999px', marginTop: '8px' }} />
      </div>
    </div>
  );
}
