import { useState } from 'react';
import {
  HiOutlineArrowTopRightOnSquare,
  HiOutlineCheckCircle,
  HiOutlineDocumentText,
  HiOutlineExclamationTriangle,
  HiOutlineEye,
  HiOutlineHeart,
  HiOutlinePhone,
  HiOutlineShieldCheck,
  HiOutlineXMark,
} from 'react-icons/hi2';
import {
  PET_CARE_CATEGORY_LABELS,
  PET_DOC_TYPE_LABELS,
  formatBytes,
} from '../utils/petApi';
import { resolveApiUrl } from '../utils/authSession';

function docStatusMeta(doc) {
  if (doc.status === 'VERIFIED_BY_WORKER') {
    return { label: 'Verified by Pro', bg: '#dcfce7', color: '#166534', border: '#86efac' };
  }
  if (doc.status === 'ACTION_REQUIRED') {
    return { label: 'Action Required', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' };
  }
  if (doc.isExpired || doc.status === 'EXPIRED') {
    return { label: 'Expired', bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' };
  }
  if (doc.dueSoon) {
    return { label: 'Due Soon', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' };
  }
  return { label: 'Uploaded', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
}

function fmtShortDate(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function PetDocumentPreviewModal({ doc, onClose }) {
  if (!doc) return null;
  const isPdf =
    String(doc.mimeType || '').toLowerCase() === 'application/pdf' ||
    /\.pdf(\?|$)/i.test(String(doc.fileUrl || doc.fileName || ''));
  const viewHref = resolveApiUrl(doc.previewUrl || doc.fileUrl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${doc.title}`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '760px',
          maxHeight: '90vh',
          background: '#fff',
          borderRadius: '20px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35)',
        }}
      >
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '0.98rem', color: '#0f172a' }}>
              {doc.title}
            </div>
            <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
              {PET_DOC_TYPE_LABELS[doc.docType] || doc.docType}
              {doc.fileName ? ` · ${doc.fileName}` : ''}
              {doc.fileSizeBytes ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
            <a
              href={viewHref}
              target="_blank"
              rel="noopener noreferrer"
              download={doc.fileName || undefined}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '8px',
                background: '#eff6ff',
                color: '#1d4ed8',
                fontSize: '0.78rem',
                fontWeight: 700,
                textDecoration: 'none',
                border: '1px solid #bfdbfe',
              }}
            >
              <HiOutlineArrowTopRightOnSquare /> Open / Download
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#0f172a',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <HiOutlineXMark size={18} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            overflow: 'auto',
            background: '#f1f5f9',
            padding: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '320px',
          }}
        >
          {isPdf ? (
            <iframe
              src={viewHref}
              title={doc.title}
              style={{
                width: '100%',
                height: '62vh',
                border: '1px solid #cbd5e1',
                borderRadius: '12px',
                background: '#fff',
              }}
            />
          ) : (
            <img
              src={doc.fileUrl}
              alt={doc.title}
              style={{
                maxWidth: '100%',
                maxHeight: '65vh',
                borderRadius: '12px',
                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
                objectFit: 'contain',
                background: '#fff',
              }}
            />
          )}
        </div>

        {(doc.issuedDate || doc.expiryDate || doc.notes || doc.verificationNote) && (
          <div
            style={{
              padding: '12px 18px',
              borderTop: '1px solid #e2e8f0',
              background: '#fff',
              fontSize: '0.8rem',
              color: '#334155',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            {doc.issuedDate && <span><strong>Issued:</strong> {fmtShortDate(doc.issuedDate)}</span>}
            {doc.expiryDate && <span><strong>Valid Until:</strong> {fmtShortDate(doc.expiryDate)}</span>}
            {doc.notes && <span><strong>Notes:</strong> {doc.notes}</span>}
            {doc.verificationNote && (
              <span style={{ color: doc.status === 'ACTION_REQUIRED' ? '#b91c1c' : '#166534' }}>
                <strong>Worker Note:</strong> {doc.verificationNote}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Reusable Pet Details, Safety Alerts, Package Summary, Certificates & Care Timeline card.
 * Used across WorkerJobs, WorkerPetServices, Customer LiveTracking, and BookingHistory.
 */
export default function PetDetailsAndDocsCard({
  booking,
  viewer = 'worker', // 'worker' | 'customer'
  onVerifyDocument,
  verifyBusyId = null,
  showCareLogs = true,
  showVitals = true,
  compact = false,
}) {
  const [previewDoc, setPreviewDoc] = useState(null);
  const [flaggingDocId, setFlaggingDocId] = useState(null);
  const [flagNote, setFlagNote] = useState('');

  const req = booking?.serviceRequirements || {};
  const wf = booking?.workflowState || {};
  const docs = Array.isArray(req.petDocuments) ? req.petDocuments : [];
  const careLogs = Array.isArray(wf.petCareLogs) ? wf.petCareLogs : [];
  const vitals = wf.petVitals && typeof wf.petVitals === 'object' ? wf.petVitals : null;
  const flowDetails =
    req.petFlowDetails && typeof req.petFlowDetails === 'object' ? req.petFlowDetails : null;

  const hasPetData = Boolean(
    booking?.category?.slug === 'pet-services' ||
      req.petName ||
      req.petType ||
      req.petBreed ||
      docs.length > 0 ||
      careLogs.length > 0 ||
      vitals
  );

  if (!hasPetData) return null;

  const petName = req.petName || 'Pet';
  const hasSafetyAlert = Boolean(req.allergies || req.medicalConditions || req.specialNeeds);
  const canVerify = viewer === 'worker' && typeof onVerifyDocument === 'function';

  const handleFlagSubmit = async (docId) => {
    if (!onVerifyDocument) return;
    await onVerifyDocument(docId, 'ACTION_REQUIRED', flagNote.trim());
    setFlaggingDocId(null);
    setFlagNote('');
  };

  return (
    <div
      style={{
        borderRadius: '16px',
        border: '1px solid #fbcfe8',
        background: 'linear-gradient(135deg, #fdf2f8 0%, #ffffff 65%)',
        padding: compact ? '12px' : '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      {/* Pet Identity Header */}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        {req.petPhotoUrl ? (
          <img
            src={req.petPhotoUrl}
            alt={petName}
            style={{
              width: compact ? '44px' : '54px',
              height: compact ? '44px' : '54px',
              borderRadius: '14px',
              objectFit: 'cover',
              border: '2px solid #fbcfe8',
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: compact ? '44px' : '54px',
              height: compact ? '44px' : '54px',
              borderRadius: '14px',
              background: '#fce7f3',
              color: '#be185d',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <HiOutlineHeart size={compact ? 22 : 26} />
          </div>
        )}

        <div style={{ flex: 1, minWidth: '160px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 900, fontSize: compact ? '0.96rem' : '1.08rem', color: '#831843' }}>
              {petName}
            </span>
            {(req.petType || req.petBreed) && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  background: '#fff',
                  color: '#be185d',
                  border: '1px solid #fbcfe8',
                  padding: '2px 8px',
                  borderRadius: '999px',
                }}
              >
                {[req.petType, req.petBreed].filter(Boolean).join(' · ')}
              </span>
            )}
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                background: req.isVaccinated ? '#dcfce7' : '#fef3c7',
                color: req.isVaccinated ? '#166534' : '#92400e',
                padding: '2px 8px',
                borderRadius: '999px',
              }}
            >
              {req.isVaccinated ? 'Vaccinated' : 'Vaccination Unconfirmed'}
            </span>
          </div>

          <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {req.petAge && <span><strong>Age:</strong> {req.petAge}</span>}
            {req.petWeightKg != null && req.petWeightKg !== '' && <span><strong>Weight:</strong> {req.petWeightKg} kg</span>}
            {req.petGender && <span><strong>Gender:</strong> {req.petGender}</span>}
            {req.nextVaccinationDueDate && (
              <span><strong>Next Vaccine Due:</strong> {fmtShortDate(req.nextVaccinationDueDate)}</span>
            )}
          </div>
        </div>
      </div>

      {/* High-Visibility Safety Alerts */}
      {hasSafetyAlert && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: '#fff7ed',
            border: '1px solid #fed7aa',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            fontSize: '0.8rem',
            color: '#9a3412',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800 }}>
            <HiOutlineExclamationTriangle size={16} /> Safety & Handling Notes
          </div>
          {req.allergies && <div><strong>Allergies:</strong> {req.allergies}</div>}
          {req.medicalConditions && <div><strong>Medical Conditions:</strong> {req.medicalConditions}</div>}
          {req.specialNeeds && <div><strong>Special Needs:</strong> {req.specialNeeds}</div>}
        </div>
      )}

      {/* Care Info Grid */}
      {(req.temperament || req.feedingNotes || req.emergencyVetName || req.emergencyVetPhone) && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '8px',
            fontSize: '0.78rem',
            color: '#334155',
          }}
        >
          {req.temperament && (
            <div style={{ background: '#fff', padding: '8px 10px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <strong style={{ display: 'block', color: '#0f172a', marginBottom: '2px' }}>Temperament / Habits</strong>
              {req.temperament}
            </div>
          )}
          {req.feedingNotes && (
            <div style={{ background: '#fff', padding: '8px 10px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <strong style={{ display: 'block', color: '#0f172a', marginBottom: '2px' }}>Feeding Instructions</strong>
              {req.feedingNotes}
            </div>
          )}
          {(req.emergencyVetName || req.emergencyVetPhone) && (
            <div style={{ background: '#fff', padding: '8px 10px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <strong style={{ display: 'block', color: '#0f172a', marginBottom: '2px' }}>Emergency Vet</strong>
              {req.emergencyVetName && <span>{req.emergencyVetName} </span>}
              {req.emergencyVetPhone && (
                <a
                  href={`tel:${String(req.emergencyVetPhone).replace(/[^0-9+]/g, '')}`}
                  style={{ color: '#047857', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                >
                  <HiOutlinePhone size={13} /> {req.emergencyVetPhone}
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* Package / Flow Details */}
      {flowDetails && Object.keys(flowDetails).length > 0 && (
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '12px',
            padding: '10px 12px',
            fontSize: '0.78rem',
            color: '#334155',
          }}
        >
          <strong style={{ display: 'block', color: '#0f172a', marginBottom: '6px' }}>
            {req.petFlowLabel || 'Selected Package Details'}
          </strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {Object.entries(flowDetails)
              .filter(([, v]) => v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0))
              .map(([k, v]) => (
                <span
                  key={k}
                  style={{
                    background: '#fff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '3px 8px',
                  }}
                >
                  <strong>{k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}:</strong>{' '}
                  {Array.isArray(v) ? v.join(', ') : String(v)}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Uploaded Certificates & Health Vault */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: '5px', textTransform: 'uppercase' }}>
            <HiOutlineShieldCheck style={{ color: '#be185d' }} size={16} />
            Certificates & Health Documents ({docs.length})
          </span>
        </div>

        {docs.length === 0 ? (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px dashed #cbd5e1',
              background: '#fff',
              fontSize: '0.78rem',
              color: '#64748b',
            }}
          >
            {viewer === 'worker'
              ? 'No certificates were attached by the pet parent for this booking.'
              : 'No certificates attached yet. Upload vaccination or prescription records to share them with your specialist.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {docs.map((doc) => {
              const meta = docStatusMeta(doc);
              const isFlagging = flaggingDocId === doc.id;
              return (
                <div
                  key={doc.id}
                  style={{
                    background: '#fff',
                    border: '1px solid #e2e8f0',
                    borderLeft: `4px solid ${meta.border}`,
                    borderRadius: '10px',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
                      <HiOutlineDocumentText size={20} style={{ color: '#be185d', flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#0f172a', wordBreak: 'break-word' }}>
                          {doc.title}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          {PET_DOC_TYPE_LABELS[doc.docType] || doc.docType}
                          {doc.expiryDate ? ` · Valid till ${fmtShortDate(doc.expiryDate)}` : ''}
                          {doc.fileSizeBytes ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
                        </div>
                        {doc.verificationNote && (
                          <div style={{ fontSize: '0.74rem', color: doc.status === 'ACTION_REQUIRED' ? '#b91c1c' : '#166534', marginTop: '2px', fontWeight: 600 }}>
                            Note: {doc.verificationNote}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '3px 8px',
                          borderRadius: '999px',
                          background: meta.bg,
                          color: meta.color,
                          border: `1px solid ${meta.border}`,
                        }}
                      >
                        {meta.label}
                      </span>

                      <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 9px',
                          borderRadius: '7px',
                          border: '1px solid #cbd5e1',
                          background: '#f8fafc',
                          color: '#0f172a',
                          fontSize: '0.73rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineEye size={14} /> View
                      </button>

                      <a
                        href={resolveApiUrl(doc.previewUrl || doc.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={doc.fileName || undefined}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 8px',
                          borderRadius: '7px',
                          border: '1px solid #bfdbfe',
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          fontSize: '0.73rem',
                          fontWeight: 700,
                          textDecoration: 'none',
                        }}
                      >
                        <HiOutlineArrowTopRightOnSquare size={13} /> Open
                      </a>
                    </div>
                  </div>

                  {canVerify && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', paddingTop: '4px', borderTop: '1px solid #f1f5f9' }}>
                      <button
                        type="button"
                        disabled={verifyBusyId === doc.id}
                        onClick={() => onVerifyDocument(doc.id, 'VERIFIED_BY_WORKER', '')}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 10px',
                          borderRadius: '7px',
                          border: 'none',
                          background: doc.status === 'VERIFIED_BY_WORKER' ? '#dcfce7' : '#16a34a',
                          color: doc.status === 'VERIFIED_BY_WORKER' ? '#166534' : '#fff',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineCheckCircle size={14} />
                        {doc.status === 'VERIFIED_BY_WORKER' ? 'Verified' : 'Mark Verified'}
                      </button>

                      <button
                        type="button"
                        disabled={verifyBusyId === doc.id}
                        onClick={() => {
                          setFlaggingDocId(isFlagging ? null : doc.id);
                          setFlagNote(doc.verificationNote || '');
                        }}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '7px',
                          border: '1px solid #fca5a5',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Flag Issue
                      </button>

                      {isFlagging && (
                        <div style={{ display: 'flex', gap: '6px', flex: '1 1 220px', flexWrap: 'wrap', marginTop: '4px' }}>
                          <input
                            type="text"
                            placeholder="Reason (e.g., booster expired, image blurry)"
                            value={flagNote}
                            onChange={(e) => setFlagNote(e.target.value)}
                            style={{
                              flex: 1,
                              minWidth: '160px',
                              padding: '5px 8px',
                              borderRadius: '7px',
                              border: '1px solid #fca5a5',
                              fontSize: '0.75rem',
                            }}
                          />
                          <button
                            type="button"
                            disabled={verifyBusyId === doc.id || !flagNote.trim()}
                            onClick={() => handleFlagSubmit(doc.id)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '7px',
                              border: 'none',
                              background: '#dc2626',
                              color: '#fff',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Send Flag
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pet Vitals Summary (if recorded) */}
      {showVitals && vitals && (
        <div
          style={{
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            borderRadius: '12px',
            padding: '10px 12px',
            fontSize: '0.78rem',
            color: '#14532d',
          }}
        >
          <div style={{ fontWeight: 800, marginBottom: '6px' }}>
            Checkup & Vitals Summary {vitals.recordedBy ? `· ${vitals.recordedBy}` : ''}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {vitals.weightKg != null && <span><strong>Weight:</strong> {vitals.weightKg} kg</span>}
            {vitals.temperatureC && <span><strong>Temp:</strong> {vitals.temperatureC} °C</span>}
            {vitals.heartRateBpm && <span><strong>Pulse:</strong> {vitals.heartRateBpm} bpm</span>}
            {vitals.coatCondition && <span><strong>Coat:</strong> {vitals.coatCondition}</span>}
            {vitals.earCondition && <span><strong>Ears:</strong> {vitals.earCondition}</span>}
            {vitals.nailCondition && <span><strong>Nails:</strong> {vitals.nailCondition}</span>}
            {vitals.hydrationStatus && <span><strong>Hydration:</strong> {vitals.hydrationStatus}</span>}
            {vitals.nextVaccineDueDate && (
              <span><strong>Next Vaccine Due:</strong> {fmtShortDate(vitals.nextVaccineDueDate)}</span>
            )}
          </div>
          {vitals.behaviorNote && <div style={{ marginTop: '4px' }}><strong>Behavior:</strong> {vitals.behaviorNote}</div>}
          {vitals.advice && <div style={{ marginTop: '4px' }}><strong>Care Advice:</strong> {vitals.advice}</div>}
        </div>
      )}

      {/* Live Pet Care Logs Timeline */}
      {showCareLogs && careLogs.length > 0 && (
        <div>
          <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', marginBottom: '6px' }}>
            Care Updates Log ({careLogs.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {careLogs.map((log) => (
              <div
                key={log.id}
                style={{
                  background: '#fff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '8px 10px',
                  fontSize: '0.78rem',
                  display: 'flex',
                  gap: '10px',
                  alignItems: 'flex-start',
                }}
              >
                {log.photoUrl && (
                  <a href={log.photoUrl} target="_blank" rel="noopener noreferrer" style={{ flexShrink: 0 }}>
                    <img
                      src={log.photoUrl}
                      alt={log.category}
                      style={{ width: '44px', height: '44px', borderRadius: '8px', objectFit: 'cover', display: 'block', border: '1px solid #cbd5e1' }}
                    />
                  </a>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '2px' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, background: '#fdf2f8', color: '#be185d', padding: '1px 7px', borderRadius: '999px' }}>
                      {PET_CARE_CATEGORY_LABELS[log.category] || log.category}
                    </span>
                    <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                      {log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                      {log.loggedBy ? ` · ${log.loggedBy}` : ''}
                    </span>
                  </div>
                  <div style={{ color: '#1e293b' }}>{log.note}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PetDocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
