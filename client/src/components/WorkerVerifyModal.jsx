import React, { useEffect, useRef, useState } from 'react';
import QrScanner from 'qr-scanner';
import { motion, AnimatePresence } from 'framer-motion';
import {
  HiOutlineCamera,
  HiOutlineCheckBadge,
  HiOutlineClock,
  HiOutlineExclamationTriangle,
  HiOutlineLockClosed,
  HiOutlineQrCode,
  HiOutlineShieldCheck,
  HiOutlineStar,
  HiXMark,
} from 'react-icons/hi2';
import { getSession } from '../utils/authSession';
import { verifyWorkerQrPayload } from '../pages/worker/workerApi';

const VIEW_WINDOW_SECONDS = 15;

const WorkerVerifyModal = ({ isOpen, onClose, onVerificationSuccess = null }) => {
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const busyScanRef = useRef(false);

  const [cameraState, setCameraState] = useState('starting'); // 'starting' | 'active' | 'denied' | 'unavailable'
  const [cameraError, setCameraError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [verifiedWorker, setVerifiedWorker] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);

  const stopCamera = () => {
    if (scannerRef.current) {
      try {
        scannerRef.current.stop();
        scannerRef.current.destroy();
      } catch {
        // ignore
      }
      scannerRef.current = null;
    }
  };

  const resetAndClose = () => {
    stopCamera();
    busyScanRef.current = false;
    setVerifiedWorker(null);
    setSecondsLeft(0);
    setExpiredNotice(false);
    setError('');
    setCameraError('');
    onClose?.();
  };

  const verifyEncryptedPayload = async (rawText) => {
    const trimmed = (rawText || '').trim();
    if (!trimmed.startsWith('SCID1:')) {
      setError('Invalid QR code. Only encrypted ServeCircle Worker ID cards can be scanned here.');
      return;
    }

    const token = getSession()?.token;
    if (!token) {
      setError('Please sign in to ServeCircle to scan and verify a Worker ID card.');
      return;
    }

    setVerifying(true);
    setError('');
    setExpiredNotice(false);
    try {
      const res = await verifyWorkerQrPayload(token, trimmed);
      const duration = Number(res.expiresInSeconds) || VIEW_WINDOW_SECONDS;
      stopCamera();
      setVerifiedWorker(res.worker);
      setSecondsLeft(duration);
      if (onVerificationSuccess) {
        onVerificationSuccess(res);
      }
    } catch (err) {
      setError(err.message || 'Could not verify this Worker ID card.');
    } finally {
      setVerifying(false);
    }
  };

  // Start live camera scanner when modal is open and no worker card is currently displayed
  useEffect(() => {
    if (!isOpen || verifiedWorker || expiredNotice) {
      stopCamera();
      return undefined;
    }

    let cancelled = false;
    const startCamera = async () => {
      setCameraState('starting');
      setCameraError('');
      busyScanRef.current = false;

      await new Promise((r) => setTimeout(r, 80));
      if (cancelled || !videoRef.current) return;

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Live camera is not available on this browser/origin. Use "Scan from ID Card Photo" below.');
        return;
      }

      try {
        const scanner = new QrScanner(
          videoRef.current,
          async (result) => {
            if (busyScanRef.current || cancelled) return;
            busyScanRef.current = true;
            const raw = typeof result === 'string' ? result : result?.data;
            await verifyEncryptedPayload(raw);
            if (!cancelled) {
              setTimeout(() => {
                busyScanRef.current = false;
              }, 1200);
            }
          },
          {
            preferredCamera: 'environment',
            highlightScanRegion: true,
            highlightCodeOutline: true,
            returnDetailedScanResult: true,
          }
        );
        scannerRef.current = scanner;
        await scanner.start();
        if (!cancelled) {
          setCameraState('active');
        } else {
          scanner.stop();
          scanner.destroy();
        }
      } catch (err) {
        if (cancelled) return;
        const msg = String(err?.message || err || '');
        const isDenied = /denied|permission|notallowed/i.test(msg);
        setCameraState(isDenied ? 'denied' : 'unavailable');
        setCameraError(
          isDenied
            ? 'Camera permission was denied. Allow Camera access in your browser and click Retry Camera.'
            : 'Could not start camera stream. Ensure a camera is connected or upload an ID card photo below.'
        );
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, verifiedWorker, expiredNotice, cameraRetryKey]);

  // Strict 15-second auto-expire countdown after successful scan
  useEffect(() => {
    if (!verifiedWorker || secondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setVerifiedWorker(null);
          setExpiredNotice(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [verifiedWorker, secondsLeft > 0]);

  const handleQrFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setVerifying(true);
    try {
      const scanResult = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      const rawValue = typeof scanResult === 'string' ? scanResult : scanResult?.data;
      await verifyEncryptedPayload(rawValue);
    } catch {
      setError('No readable ServeCircle QR code found in that image.');
      setVerifying(false);
    }
  };

  if (!isOpen) return null;

  const progressPct = Math.max(0, Math.min(100, (secondsLeft / VIEW_WINDOW_SECONDS) * 100));

  return (
    <AnimatePresence>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.78)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '16px',
        }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 14 }}
          style={{
            background: 'white',
            borderRadius: '22px',
            width: '100%',
            maxWidth: '460px',
            overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)',
            maxHeight: '90dvh',
            overflowY: 'auto',
          }}
        >
          {/* Header */}
          <div
            style={{
              background: 'linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%)',
              color: 'white',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  background: '#2563eb',
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.15rem',
                }}
              >
                <HiOutlineShieldCheck />
              </div>
              <div>
                <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>ServeCircle ID Scanner</h3>
                <span style={{ fontSize: '0.74rem', opacity: 0.85, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <HiOutlineLockClosed size={11} /> Encrypted ServeCircle-Only Verification
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              aria-label="Close scanner"
              style={{
                background: 'rgba(255, 255, 255, 0.16)',
                border: 'none',
                color: 'white',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                fontSize: '1.15rem',
              }}
            >
              <HiXMark />
            </button>
          </div>

          <div style={{ padding: '18px 20px' }}>
            {error && (
              <div
                style={{
                  background: '#fef2f2',
                  border: '1.5px solid #fecaca',
                  color: '#991b1b',
                  borderRadius: '12px',
                  padding: '10px 12px',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <HiOutlineExclamationTriangle size={20} style={{ flexShrink: 0, color: '#dc2626' }} />
                <span>{error}</span>
              </div>
            )}

            {/* 15-Second Verified ID Card View */}
            {verifiedWorker ? (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    padding: '8px 12px',
                    borderRadius: '10px',
                    marginBottom: '10px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: '#92400e',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <HiOutlineClock size={16} /> Security View Auto-Closes in {secondsLeft}s
                  </span>
                  <span>1-Time Scan</span>
                </div>
                <div style={{ height: '5px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden', marginBottom: '14px' }}>
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: '100%',
                      background: secondsLeft <= 5 ? '#dc2626' : '#16a34a',
                      transition: 'width 0.9s linear',
                    }}
                  />
                </div>

                <div
                  style={{
                    background: 'linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%)',
                    borderRadius: '16px',
                    padding: '18px',
                    color: 'white',
                    border: '2px solid #22c55e',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <span style={{ fontWeight: 900, fontSize: '0.95rem' }}>ServeCircle Verified ID</span>
                    <span style={{ background: '#22c55e', color: 'white', fontSize: '0.68rem', fontWeight: 800, padding: '3px 10px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <HiOutlineCheckBadge size={13} /> VERIFIED
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                    {verifiedWorker.avatarUrl ? (
                      <img
                        src={verifiedWorker.avatarUrl}
                        alt={verifiedWorker.fullName}
                        style={{ width: '74px', height: '74px', borderRadius: '12px', objectFit: 'cover', border: '2px solid #38bdf8', flexShrink: 0 }}
                      />
                    ) : (
                      <div style={{ width: '74px', height: '74px', borderRadius: '12px', background: '#1e293b', border: '2px solid #38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', fontWeight: 800, flexShrink: 0 }}>
                        {verifiedWorker.fullName?.[0] || 'W'}
                      </div>
                    )}

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '1.1rem', fontWeight: 900 }}>{verifiedWorker.fullName}</div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#fef08a', marginTop: '2px' }}>
                        {verifiedWorker.workerCode}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginTop: '3px' }}>
                        {verifiedWorker.city || 'Verified Zone'} · <HiOutlineStar style={{ verticalAlign: 'middle', color: '#fbbf24' }} /> {Number(verifiedWorker.ratingAvg || 5).toFixed(1)} ({verifiedWorker.completedBookingsCount || 0} jobs)
                      </div>
                    </div>
                  </div>

                  {verifiedWorker.approvedSkills?.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.15)' }}>
                      {verifiedWorker.approvedSkills.map((sk) => (
                        <span
                          key={sk.id}
                          style={{ fontSize: '0.7rem', fontWeight: 700, background: 'rgba(59,130,246,0.28)', border: '1px solid rgba(147,197,253,0.4)', color: '#e0f2fe', padding: '3px 8px', borderRadius: '999px' }}
                        >
                          {sk.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={resetAndClose}
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                >
                  Close ID Card Now ({secondsLeft}s)
                </button>
              </div>
            ) : expiredNotice ? (
              <div style={{ textAlign: 'center', padding: '18px 8px' }}>
                <HiOutlineLockClosed size={40} style={{ color: '#d97706', marginBottom: '8px' }} />
                <h4 style={{ margin: '0 0 6px', fontSize: '1.05rem', color: '#0f172a' }}>
                  15-Second View Window Expired
                </h4>
                <p style={{ fontSize: '0.84rem', color: '#475569', margin: '0 0 16px' }}>
                  For worker privacy &amp; safety, the ID card closes after 15 seconds. Scan the worker&apos;s encrypted QR code again to view it again.
                </p>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={resetAndClose}>
                    Close
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1.4 }}
                    onClick={() => {
                      setExpiredNotice(false);
                      setError('');
                      setCameraRetryKey((k) => k + 1);
                    }}
                  >
                    <HiOutlineQrCode size={16} /> Scan Again
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '250px',
                    background: '#0f172a',
                    borderRadius: '16px',
                    overflow: 'hidden',
                    border: '2px solid #3b82f6',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      display: cameraState === 'active' || cameraState === 'starting' ? 'block' : 'none',
                    }}
                  />
                  {cameraState !== 'active' && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '16px', textAlign: 'center', color: 'white', background: 'rgba(15,23,42,0.85)' }}>
                      <HiOutlineCamera size={36} style={{ color: '#60a5fa', marginBottom: '8px' }} />
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: '8px' }}>
                        {cameraState === 'starting' ? 'Starting camera for ServeCircle QR scan...' : cameraError}
                      </div>
                      {cameraState !== 'starting' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setCameraRetryKey((k) => k + 1)}
                        >
                          Retry Camera
                        </button>
                      )}
                    </div>
                  )}
                  {verifying && (
                    <div style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: '0.9rem' }}>
                      Decrypting &amp; verifying ID...
                    </div>
                  )}
                </div>

                <p style={{ fontSize: '0.78rem', color: '#475569', textAlign: 'center', margin: '10px 0 12px' }}>
                  Point camera at the worker&apos;s encrypted ServeCircle QR ID Card. Only works inside ServeCircle (15s view limit).
                </p>

                <label
                  htmlFor="worker-id-card-image"
                  className="btn btn-outline"
                  style={{ width: '100%', cursor: verifying ? 'wait' : 'pointer', justifyContent: 'center' }}
                >
                  <HiOutlineQrCode size={17} /> Scan from ID Card Photo
                </label>
                <input
                  id="worker-id-card-image"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleQrFile}
                  disabled={verifying}
                  style={{ display: 'none' }}
                />
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default WorkerVerifyModal;
