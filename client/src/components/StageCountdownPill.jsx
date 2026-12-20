import React, { useEffect, useState } from 'react';
import { HiOutlineClock } from 'react-icons/hi2';

function formatRemaining(ms) {
  if (ms <= 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * Minimal real-time countdown pill backed by server-computed booking.stageDeadline.
 */
export default function StageCountdownPill({ deadline }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!deadline?.expiresAt) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [deadline?.expiresAt]);

  if (!deadline?.expiresAt) return null;

  const targetMs = new Date(deadline.expiresAt).getTime();
  if (!Number.isFinite(targetMs)) return null;

  const remainingMs = targetMs - nowMs;
  const isExpired = remainingMs <= 0;
  const isUrgent = !isExpired && remainingMs <= 5 * 60_000;
  const isWarning = !isExpired && !isUrgent && remainingMs <= 15 * 60_000;

  const style = isExpired || isUrgent
    ? { background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' }
    : isWarning
    ? { background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a' }
    : { background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' };

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: '4px 10px',
        borderRadius: '999px',
        fontSize: '0.74rem',
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        ...style,
      }}
      title={`${deadline.label || 'Time limit'} — auto-expires when timer reaches 00:00`}
    >
      <HiOutlineClock style={{ fontSize: '0.9rem' }} />
      <span>{deadline.label || 'Time left'}:</span>
      <span>{isExpired ? 'Expiring...' : `${formatRemaining(remainingMs)}`}</span>
    </span>
  );
}
