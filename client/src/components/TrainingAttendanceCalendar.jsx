import { useMemo, useState } from 'react';
import { HiOutlineChevronLeft, HiOutlineChevronRight } from 'react-icons/hi2';

const STATUS_STYLE = {
  PRESENT: { bg: '#dcfce7', color: '#166534', border: '#86efac', code: 'P', label: 'Present' },
  LATE: { bg: '#fef3c7', color: '#92400e', border: '#fcd34d', code: 'L', label: 'Late' },
  ABSENT: { bg: '#fee2e2', color: '#991b1b', border: '#fca5a5', code: 'A', label: 'Absent' },
  EXCUSED_LEAVE: { bg: '#e0f2fe', color: '#075985', border: '#7dd3fc', code: 'E', label: 'Excused' },
  CENTRE_HOLIDAY: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1', code: 'HOL', label: 'Holiday' },
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toIso(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const TrainingAttendanceCalendar = ({
  startDateIso,
  expectedEndDateIso,
  weeklyOffDay = 0,
  attendances = [],
  editable = false,
  onSelectDate,
}) => {
  const startDate = useMemo(() => parseIsoDate(startDateIso) || new Date(), [startDateIso]);
  const endDate = useMemo(() => parseIsoDate(expectedEndDateIso) || startDate, [expectedEndDateIso, startDate]);

  const initialMonth = useMemo(() => {
    const today = new Date();
    const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const startMonth = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1));
    if (todayUtc >= startMonth && todayUtc <= endMonth) return todayUtc;
    return startMonth;
  }, [startDate, endDate]);

  const [viewMonth, setViewMonth] = useState(initialMonth);

  const attendanceMap = useMemo(() => {
    const map = new Map();
    for (const a of attendances) {
      const iso = typeof a.attendanceDate === 'string' ? a.attendanceDate.slice(0, 10) : toIso(new Date(a.attendanceDate));
      map.set(iso, a);
    }
    return map;
  }, [attendances]);

  const todayIso = toIso(new Date());

  const cells = useMemo(() => {
    const year = viewMonth.getUTCFullYear();
    const month = viewMonth.getUTCMonth();
    const firstDayOfMonth = new Date(Date.UTC(year, month, 1));
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const leadingBlanks = firstDayOfMonth.getUTCDay();

    const list = [];
    for (let i = 0; i < leadingBlanks; i++) {
      list.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const cellDate = new Date(Date.UTC(year, month, day));
      const iso = toIso(cellDate);
      const inWindow = cellDate >= startDate && cellDate <= endDate;
      const record = attendanceMap.get(iso);
      const isWeeklyOff = cellDate.getUTCDay() === weeklyOffDay;
      const isFuture = iso > todayIso;
      list.push({ day, iso, inWindow, record, isWeeklyOff, isFuture });
    }
    return list;
  }, [viewMonth, startDate, endDate, attendanceMap, weeklyOffDay, todayIso]);

  const shiftMonth = (delta) => {
    setViewMonth((prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + delta, 1)));
  };

  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
        <div>
          <h4 style={{ margin: 0, fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>
            {MONTHS[viewMonth.getUTCMonth()]} {viewMonth.getUTCFullYear()}
          </h4>
          <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
            Window: {startDateIso || 'TBD'} to {expectedEndDateIso || 'TBD'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => shiftMonth(-1)} aria-label="Previous month">
            <HiOutlineChevronLeft size={16} />
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => shiftMonth(1)} aria-label="Next month">
            <HiOutlineChevronRight size={16} />
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '6px', textAlign: 'center' }}>
        {WEEKDAYS.map((w) => (
          <div key={w} style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', paddingBottom: '4px' }}>
            {w}
          </div>
        ))}
        {cells.map((c, idx) => {
          if (!c) return <div key={`blank-${idx}`} />;
          const st = c.record ? STATUS_STYLE[c.record.status] : null;
          const canClick = editable && c.inWindow && !c.isFuture && typeof onSelectDate === 'function';

          let bg = '#ffffff';
          let color = '#94a3b8';
          let border = '1px solid #f1f5f9';
          let badge = '';

          if (st) {
            bg = st.bg;
            color = st.color;
            border = `1px solid ${st.border}`;
            badge = st.code;
          } else if (c.inWindow && c.isWeeklyOff) {
            bg = '#f8fafc';
            color = '#64748b';
            border = '1px dashed #cbd5e1';
            badge = 'OFF';
          } else if (c.inWindow && !c.isFuture) {
            bg = '#fffbeb';
            color = '#92400e';
            border = '1px dashed #fcd34d';
            badge = '•';
          } else if (c.inWindow && c.isFuture) {
            bg = '#f8fafc';
            color = '#475569';
            border = '1px dashed #cbd5e1';
          }

          return (
            <button
              key={c.iso}
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onSelectDate(c.iso, c.record?.status || null)}
              title={
                c.record
                  ? `${c.iso}: ${STATUS_STYLE[c.record.status]?.label}${c.record.remarks ? ` (${c.record.remarks})` : ''}`
                  : c.inWindow
                  ? `${c.iso}${c.isWeeklyOff ? ' (Weekly Off)' : ''}`
                  : c.iso
              }
              style={{
                background: bg,
                color,
                border,
                borderRadius: '10px',
                padding: '6px 2px',
                minHeight: '44px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                cursor: canClick ? 'pointer' : 'default',
                fontWeight: c.inWindow ? 700 : 500,
                fontSize: '0.78rem',
                outline: c.iso === todayIso ? '2px solid #2563eb' : 'none',
              }}
            >
              <span>{c.day}</span>
              {badge && <span style={{ fontSize: '0.62rem', fontWeight: 800, lineHeight: 1 }}>{badge}</span>}
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '12px', fontSize: '0.74rem', color: '#475569' }}>
        {Object.entries(STATUS_STYLE).map(([k, v]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: v.bg, border: `1px solid ${v.border}`, display: 'inline-block' }} />
            {v.label} ({v.code})
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '3px', border: '2px solid #2563eb', display: 'inline-block' }} />
          Today
        </span>
      </div>
    </div>
  );
};

export default TrainingAttendanceCalendar;
