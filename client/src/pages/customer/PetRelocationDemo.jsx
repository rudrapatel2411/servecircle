import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineArrowLeft,
  HiOutlineArrowRight,
  HiOutlineCheckCircle,
  HiOutlineDocumentArrowUp,
  HiOutlineShieldCheck,
} from 'react-icons/hi2';
import {
  fetchPetDocuments,
  fetchPetProfiles,
  formatBytes,
  preparePetFileForUpload,
  savePendingPetFlow,
  uploadPetDocument,
} from '../../utils/petApi';
import '../Dashboard.css';
import './CustomerPages.css';

const TRANSPORT_MODES = [
  { id: 'shared', title: 'Shared Pet AC Carrier', desc: 'Travels with up to 3 other pets. Economical & climate-controlled.', price: 1499 },
  { id: 'private', title: 'Private VIP AC Cab', desc: 'Dedicated car only for your pet with certified pet handler.', price: 4999 },
  { id: 'air', title: 'Domestic Air Cargo Assistance', desc: 'Fastest transit coordination. Requires IATA crate & fit-to-travel cert.', price: 8999 },
];

const PetRelocationDemo = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [profiles, setProfiles] = useState([]);
  const [selectedPetId, setSelectedPetId] = useState('');
  const [petData, setPetData] = useState({
    type: 'Dog',
    name: '',
    breed: '',
    notes: '',
  });

  const [vaultDocs, setVaultDocs] = useState([]);
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [uploadingCert, setUploadingCert] = useState(false);
  const [transportMode, setTransportMode] = useState('private');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [profs, docs] = await Promise.all([
          fetchPetProfiles().catch(() => []),
          fetchPetDocuments().catch(() => []),
        ]);
        if (!active) return;
        setProfiles(profs);
        setVaultDocs(docs);
        if (profs[0]) {
          setSelectedPetId(profs[0].id);
          setPetData((prev) => ({
            ...prev,
            type: profs[0].petType || 'Dog',
            name: profs[0].name || '',
            breed: profs[0].breed || '',
          }));
        }
        setSelectedDocIds(docs.map((d) => d.id));
      } catch {
        // leave empty cleanly
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleCertUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setUploadingCert(true);
    try {
      const prepared = await preparePetFileForUpload(file);
      const doc = await uploadPetDocument({
        petProfileId: selectedPetId || null,
        title: `Vaccination / Travel Cert (${file.name.replace(/\.[^.]+$/, '').slice(0, 40)})`,
        docType: 'FITNESS_CERTIFICATE',
        fileDataUrl: prepared.fileDataUrl,
        fileName: prepared.fileName,
      });
      setVaultDocs((prev) => [doc, ...prev]);
      setSelectedDocIds((prev) => Array.from(new Set([doc.id, ...prev])));
    } catch (err) {
      setErrorMsg(err.message || 'Could not upload certificate.');
    } finally {
      setUploadingCert(false);
    }
  };

  const toggleDoc = (id) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  };

  const handleNext = () => {
    setErrorMsg('');
    if (step === 1) {
      if (!petData.name.trim() || !petData.breed.trim()) {
        setErrorMsg("Please enter your pet's name and breed.");
        return;
      }
      if (selectedDocIds.length === 0) {
        setErrorMsg('Please upload or select at least one vaccination / fit-to-travel certificate.');
        return;
      }
      setStep(2);
      return;
    }

    const modeObj = TRANSPORT_MODES.find((m) => m.id === transportMode);
    if (!modeObj) {
      setErrorMsg('Please select a transport mode.');
      return;
    }

    setLoading(true);
    savePendingPetFlow({
      flowType: 'relocation',
      serviceId: 'pet-sitting',
      flowLabel: `Pet Relocation: ${modeObj.title}`,
      calculatedSubtotal: modeObj.price,
      petProfileId: selectedPetId || null,
      petName: petData.name.trim(),
      petType: petData.type,
      petBreed: petData.breed.trim(),
      documentIds: selectedDocIds,
      petFlowDetails: {
        transportMode: modeObj.title,
        travelNotes: petData.notes.trim() || 'Standard climate-controlled care',
      },
      problemSummary: `Pet relocation (${modeObj.title}) for ${petData.name.trim()} (${petData.breed.trim()}).`,
    });

    const qs = new URLSearchParams({
      serviceId: 'pet-sitting',
      category: 'pet-services',
      type: 'relocation',
      price: String(modeObj.price),
      petName: petData.name.trim(),
      petType: petData.type,
      petBreed: petData.breed.trim(),
    });
    if (selectedPetId) qs.set('petId', selectedPetId);
    navigate(`/customer/book?${qs.toString()}`);
  };

  return (
    <div className="page-content" style={{ minHeight: '92vh', paddingBottom: '120px' }}>
      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '0 16px' }}>
        <button
          type="button"
          onClick={() => navigate('/customer/pet-services')}
          className="sb gl sm sz-s"
          style={{ marginBottom: '18px' }}
        >
          <HiOutlineArrowLeft /> Back to Pet Hub
        </button>

        <div
          style={{
            background: 'linear-gradient(135deg, #7c3aed 0%, #5b21b6 100%)',
            color: '#fff',
            padding: '28px 24px',
            borderRadius: '22px',
            marginBottom: '24px',
          }}
        >
          <h1 style={{ fontSize: '1.7rem', fontWeight: 900, margin: '0 0 6px' }}>
            Safe Pet Relocation
          </h1>
          <p style={{ margin: 0, fontSize: '0.92rem', opacity: 0.92 }}>
            Upload real vaccination/fitness certificates & proceed directly to verified live booking with GPS tracking.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '24px' }}>
          {[1, 2].map((s) => (
            <div
              key={s}
              style={{
                flex: 1,
                height: '6px',
                borderRadius: '999px',
                background: s <= step ? '#7c3aed' : 'var(--gray-200)',
              }}
            />
          ))}
        </div>

        {errorMsg && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '12px 16px', borderRadius: '12px', marginBottom: '16px', fontWeight: 700, fontSize: '0.86rem' }}>
            {errorMsg}
          </div>
        )}

        {step === 1 && (
          <div className="glass" style={{ padding: '24px', borderRadius: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
              1. Pet Details & Vaccination Certificate
            </h2>

            {profiles.length > 0 && (
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                  Select Saved Pet
                </label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {profiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip gl sm ${selectedPetId === p.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedPetId(p.id);
                        setPetData((prev) => ({
                          ...prev,
                          type: p.petType || 'Dog',
                          name: p.name || '',
                          breed: p.breed || '',
                        }));
                      }}
                    >
                      {p.name} ({p.petType})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
              {['Dog', 'Cat', 'Rabbit', 'Bird'].map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`chip gl ${petData.type === kind ? 'active' : ''}`}
                  onClick={() => setPetData({ ...petData, type: kind })}
                  style={{ padding: '10px', justifyContent: 'center', fontWeight: 700 }}
                >
                  {kind}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Pet Name *</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Bruno"
                  value={petData.name}
                  onChange={(e) => setPetData({ ...petData, name: e.target.value })}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Breed *</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Beagle"
                  value={petData.breed}
                  onChange={(e) => setPetData({ ...petData, breed: e.target.value })}
                />
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                Drop Destination & Travel Notes (optional)
              </label>
              <textarea
                rows={2}
                className="input-field"
                placeholder="Drop city/area, crate size, anxiety or water break notes..."
                value={petData.notes}
                onChange={(e) => setPetData({ ...petData, notes: e.target.value })}
              />
            </div>

            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <HiOutlineShieldCheck style={{ color: '#7c3aed' }} /> Vaccination / Fit-to-Travel Certificate *
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                    Uploaded certificates are saved to your Health Vault & shared with the assigned pet handler.
                  </div>
                </div>
                <label
                  className="sb gl sm sz-s"
                  style={{ cursor: uploadingCert ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <HiOutlineDocumentArrowUp size={16} />
                  {uploadingCert ? 'Uploading...' : 'Upload PDF / Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    disabled={uploadingCert}
                    onChange={handleCertUpload}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>

              {vaultDocs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {vaultDocs.map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          background: checked ? '#f5f3ff' : '#fff',
                          border: `1px solid ${checked ? '#c4b5fd' : '#e2e8f0'}`,
                          cursor: 'pointer',
                          fontSize: '0.8rem',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDoc(doc.id)}
                        />
                        <span style={{ flex: 1 }}>
                          <strong>{doc.title}</strong>
                          {doc.fileSizeBytes ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
                        </span>
                        {checked && <HiOutlineCheckCircle style={{ color: '#7c3aed' }} />}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="glass" style={{ padding: '24px', borderRadius: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
              2. Choose Transport Mode for {petData.name}
            </h2>
            {TRANSPORT_MODES.map((mode) => {
              const active = transportMode === mode.id;
              return (
                <div
                  key={mode.id}
                  onClick={() => setTransportMode(mode.id)}
                  style={{
                    border: `2px solid ${active ? '#7c3aed' : '#e2e8f0'}`,
                    background: active ? '#f5f3ff' : '#fff',
                    borderRadius: '14px',
                    padding: '16px',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>{mode.title}</div>
                    <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{mode.desc}</div>
                  </div>
                  <div style={{ fontWeight: 900, fontSize: '1.08rem', color: '#7c3aed', whiteSpace: 'nowrap' }}>
                    ₹{mode.price}
                  </div>
                </div>
              );
            })}
            <div style={{ fontSize: '0.8rem', color: '#475569', background: '#f8fafc', padding: '10px 12px', borderRadius: '10px' }}>
              Next step opens the live booking screen to confirm your exact pickup address on the map & dispatch a verified pet handler.
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px', gap: '12px' }}>
          <button
            type="button"
            className="sb gl sm sz-s"
            onClick={() => (step === 1 ? navigate('/customer/pet-services') : setStep(1))}
          >
            Back
          </button>
          <button
            type="button"
            className="pb sz-s"
            disabled={loading || uploadingCert}
            onClick={handleNext}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            {loading ? 'Opening Booking...' : step === 2 ? 'Continue to Live Booking' : 'Next'}
            {!loading && <HiOutlineArrowRight />}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PetRelocationDemo;
