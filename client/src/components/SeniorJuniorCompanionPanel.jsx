import { useEffect, useState } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineCheckBadge,
  HiOutlinePhone,
  HiOutlineUserGroup,
  HiOutlineUserPlus,
  HiOutlineXMark,
} from 'react-icons/hi2';
import {
  assignJuniorToBooking,
  fetchAvailableJuniorsForBooking,
  removeJuniorFromBooking,
} from '../pages/worker/workerApi';

const ACK_BADGE = {
  NOTIFIED: { label: 'Briefing Sent · Awaiting Ack', bg: '#fef3c7', color: '#92400e' },
  ACKNOWLEDGED: { label: 'Ready to Accompany ✓', bg: '#dcfce7', color: '#166534' },
  WITH_SENIOR: { label: 'Joined Senior on Site ✓', bg: '#dbeafe', color: '#1e40af' },
};

export default function SeniorJuniorCompanionPanel({
  token,
  job,
  onUpdated,
  onNotify,
}) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [juniors, setJuniors] = useState([]);
  const [selectedJuniorId, setSelectedJuniorId] = useState('');
  const [mentorNote, setMentorNote] = useState('');
  const [loadError, setLoadError] = useState('');

  const paired = job?.supervisedJunior;
  const companionMeta = job?.workflowState?.juniorCompanion || null;
  const ackKey = companionMeta?.juniorAckStatus || 'NOTIFIED';
  const ackInfo = ACK_BADGE[ackKey] || ACK_BADGE.NOTIFIED;

  const defaultBriefing = `Work: ${job?.service?.name || 'Service'} at ${job?.address || 'Customer Site'}. Bring standard tools & PPE, call me once ready.`;

  const loadCandidates = async () => {
    if (!token || !job?.id) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchAvailableJuniorsForBooking(token, job.id);
      const list = res?.juniors || [];
      setJuniors(list);
      const firstFree = list.find((j) => j.availabilityState === 'ONLINE_FREE');
      setSelectedJuniorId((prev) => {
        if (prev && list.some((j) => j.workerProfileId === prev && j.availabilityState === 'ONLINE_FREE')) {
          return prev;
        }
        return firstFree?.workerProfileId || '';
      });
    } catch (err) {
      setLoadError(err.message || 'Could not load available Junior workers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (expanded) {
      loadCandidates();
      setMentorNote((prev) => prev || companionMeta?.mentorNote || defaultBriefing);
    }
  }, [expanded, job?.id]);

  const handleAssign = async () => {
    if (!selectedJuniorId) {
      onNotify?.('Select an On-Duty & Free Junior worker first.');
      return;
    }
    setSaving(true);
    try {
      await assignJuniorToBooking(
        token,
        job.id,
        selectedJuniorId,
        mentorNote.trim() || defaultBriefing
      );
      setExpanded(false);
      onNotify?.('Junior companion selected & full job briefing sent!');
      await onUpdated?.();
    } catch (err) {
      onNotify?.(err.message || 'Could not assign Junior companion.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setSaving(true);
    try {
      await removeJuniorFromBooking(token, job.id);
      setSelectedJuniorId('');
      onNotify?.('Junior companion removed from this job.');
      await onUpdated?.();
    } catch (err) {
      onNotify?.(err.message || 'Could not remove Junior companion.');
    } finally {
      setSaving(false);
    }
  };

  const freeJuniors = juniors.filter((j) => j.availabilityState === 'ONLINE_FREE');
  const unavailableJuniors = juniors.filter((j) => j.availabilityState !== 'ONLINE_FREE');

  return (
    <div
      style={{
        padding: '14px',
        borderRadius: '14px',
        background: paired ? '#f0fdf4' : '#f8fafc',
        border: paired ? '1px solid #86efac' : '1px solid #cbd5e1',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <HiOutlineUserGroup style={{ fontSize: '1.2rem', color: paired ? '#15803d' : '#1d4ed8' }} />
          <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>
            Junior Companion (Supervised Mentorship)
          </strong>
          {paired ? (
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 800,
                background: ackInfo.bg,
                color: ackInfo.color,
              }}
            >
              {ackInfo.label}
            </span>
          ) : (
            <span
              style={{
                padding: '3px 9px',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 700,
                background: '#e0f2fe',
                color: '#0369a1',
              }}
            >
              Take an On-Duty Free Junior with you
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={saving}
            onClick={() => setExpanded((v) => !v)}
          >
            <HiOutlineUserPlus style={{ marginRight: '4px' }} />
            {expanded ? 'Close List' : paired ? 'Change Junior' : 'Select On-Duty Junior'}
          </button>
          {paired && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ borderColor: '#fecaca', color: '#b91c1c' }}
              disabled={saving}
              onClick={handleRemove}
            >
              <HiOutlineXMark /> Remove
            </button>
          )}
        </div>
      </div>

      {paired && !expanded && (
        <div style={{ marginTop: '10px', fontSize: '0.82rem', color: '#1e293b', display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span>
              Assigned Junior: <strong>{paired.user?.fullName}</strong> ({paired.workerCode})
            </span>
            {paired.user?.phone && (
              <a
                href={`tel:${paired.user.phone}`}
                style={{ color: '#047857', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <HiOutlinePhone /> {paired.user.phone}
              </a>
            )}
          </div>
          {companionMeta?.mentorNote && (
            <div style={{ fontSize: '0.78rem', color: '#475569', background: '#ffffff', padding: '8px 10px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
              <strong>Briefing Sent:</strong> {companionMeta.mentorNote}
            </div>
          )}
        </div>
      )}

      {expanded && (
        <div style={{ marginTop: '12px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
              Verified Juniors for Skill: <strong>{job.requiredSkill?.name || job.service?.name}</strong> ({freeJuniors.length} On Duty &amp; Free)
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading}
              onClick={loadCandidates}
            >
              <HiOutlineArrowPath /> {loading ? 'Checking...' : 'Refresh On-Duty Status'}
            </button>
          </div>

          {loadError && (
            <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', fontSize: '0.8rem', marginBottom: '8px' }}>
              {loadError}
            </div>
          )}

          {!loading && juniors.length === 0 && !loadError && (
            <div style={{ fontSize: '0.82rem', color: '#64748b', padding: '10px 0' }}>
              No Junior workers are currently registered under this skill.
            </div>
          )}

          {freeJuniors.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '8px', marginBottom: '10px' }}>
              {freeJuniors.map((jr) => {
                const isSelected = selectedJuniorId === jr.workerProfileId;
                return (
                  <button
                    key={jr.workerProfileId}
                    type="button"
                    onClick={() => setSelectedJuniorId(jr.workerProfileId)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      border: isSelected ? '2px solid #16a34a' : '1px solid #cbd5e1',
                      background: isSelected ? '#dcfce7' : '#ffffff',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <strong style={{ fontSize: '0.84rem', color: '#0f172a' }}>{jr.fullName}</strong>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, background: '#16a34a', color: '#fff', padding: '2px 7px', borderRadius: '999px' }}>
                        On Duty · Free
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#475569' }}>
                      {jr.workerCode} · {jr.city}
                      {jr.distanceKm != null ? ` · ${jr.distanceKm.toFixed(1)} km` : ''}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#0369a1', fontWeight: 700 }}>
                      Supervised Progress: {jr.supervisedJobsCompleted} / {jr.supervisedJobsRequired || 3} · 📞 {jr.phone}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {unavailableJuniors.length > 0 && (
            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: '4px', textTransform: 'uppercase' }}>
                Busy or Off Duty ({unavailableJuniors.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {unavailableJuniors.map((jr) => (
                  <span
                    key={jr.workerProfileId}
                    style={{
                      fontSize: '0.72rem',
                      padding: '4px 9px',
                      borderRadius: '8px',
                      background: '#f1f5f9',
                      color: '#64748b',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    {jr.fullName} ({jr.workerCode}) —{' '}
                    <strong>{jr.availabilityState === 'ONLINE_BUSY' ? 'Busy on Another Job' : 'Off Duty'}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
              Work Briefing &amp; Meetup Instructions for Junior (Sent directly to Junior):
            </label>
            <textarea
              rows="2"
              className="input-field"
              value={mentorNote}
              onChange={(e) => setMentorNote(e.target.value)}
              placeholder="e.g. Gate 2 pe 15 min me milna, AC gas check & coil wash hai. Safety gloves saath lana."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={saving || !selectedJuniorId}
                onClick={handleAssign}
              >
                <HiOutlineCheckBadge style={{ marginRight: '4px' }} />
                {saving ? 'Sending Details...' : 'Assign & Send Job Details to Junior'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
