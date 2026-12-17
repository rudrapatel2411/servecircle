import { useState } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineCamera,
  HiOutlineKey,
  HiOutlineCheckBadge,
} from 'react-icons/hi2';
import { compressImageToDataUrl } from '../../utils/imageCompressor';

const SpecializedJobToolbar = ({
  job,
  accentColor = '#2563eb',
  busy = false,
  onVerifyOtp,
  onUploadProof,
  onReopenJob,
  onResetAllDemo,
}) => {
  const [otpInput, setOtpInput] = useState('');
  const [compressingStage, setCompressingStage] = useState('');

  if (!job) return null;

  const isArrivedLive = job.isLiveBackend && String(job.backendStatus || '').toUpperCase() === 'ARRIVED';
  const isInProgressLive =
    job.isLiveBackend &&
    ['OTP_VERIFIED', 'IN_PROGRESS'].includes(String(job.backendStatus || '').toUpperCase());

  const handleFileProof = async (stage, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadProof) return;
    setCompressingStage(stage);
    try {
      const compressedUrl = await compressImageToDataUrl(file, 'proof');
      await onUploadProof(job.id, stage, compressedUrl);
    } catch (err) {
      console.error('Could not compress specialized job proof photo:', err);
    } finally {
      setCompressingStage('');
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        padding: '10px 14px',
        marginBottom: '16px',
        borderRadius: '10px',
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
        {job.isLiveBackend ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              background: '#dcfce7',
              color: '#166534',
              fontSize: '0.72rem',
              fontWeight: 800,
            }}
          >
            <HiOutlineCheckBadge /> Live Order · {job.backendStatus || 'ACTIVE'}
          </span>
        ) : (
          <span className="pl pill s-in">
            Interactive Saved Roster
          </span>
        )}

        {isArrivedLive && onVerifyOtp && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <HiOutlineKey style={{ color: accentColor }} />
            <div className="fw sk" style={{ width: '108px', padding: '0 8px' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="Start OTP"
                className="fld"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                style={{
                  padding: '6px 2px',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                }}
              />
            </div>
            <button
              type="button"
              disabled={busy || otpInput.trim().length < 4}
              onClick={() => onVerifyOtp(job.id, otpInput)}
              className="pb sz-s"
              style={{
                background: accentColor,
                opacity: busy || otpInput.trim().length < 4 ? 0.6 : 1,
              }}
            >
              Verify &amp; Start
            </button>
          </div>
        )}

        {(isArrivedLive || isInProgressLive) && onUploadProof && (
          <>
            <label
              className="sb gl sm sz-s"
              style={{ cursor: compressingStage ? 'wait' : 'pointer', opacity: compressingStage === 'BEFORE_SERVICE' ? 0.65 : 1 }}
            >
              <HiOutlineCamera style={{ color: accentColor }} />
              <span>{compressingStage === 'BEFORE_SERVICE' ? 'Optimizing…' : 'Before Photo'}</span>
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                disabled={Boolean(compressingStage) || busy}
                onChange={(e) => handleFileProof('BEFORE_SERVICE', e)}
              />
            </label>
            <label
              className="sb gl sm sz-s"
              style={{ cursor: compressingStage ? 'wait' : 'pointer', opacity: compressingStage === 'AFTER_SERVICE' ? 0.65 : 1 }}
            >
              <HiOutlineCamera style={{ color: 'var(--ok)' }} />
              <span>{compressingStage === 'AFTER_SERVICE' ? 'Optimizing…' : 'After Photo'}</span>
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                disabled={Boolean(compressingStage) || busy}
                onChange={(e) => handleFileProof('AFTER_SERVICE', e)}
              />
            </label>
          </>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {!job.isLiveBackend && (job.status === 'completed' || job.status === 'rejected') && onReopenJob && (
          <button
            type="button"
            onClick={() => onReopenJob(job.id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '8px',
              border: `1px solid ${accentColor}`,
              background: '#fff',
              color: accentColor,
              fontSize: '0.74rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <HiOutlineArrowPath /> Reopen Job
          </button>
        )}
        {onResetAllDemo && (
          <button
            type="button"
            onClick={onResetAllDemo}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '5px 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#475569',
              fontSize: '0.74rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <HiOutlineArrowPath /> Reset Preview
          </button>
        )}
      </div>
    </div>
  );
};

export default SpecializedJobToolbar;
