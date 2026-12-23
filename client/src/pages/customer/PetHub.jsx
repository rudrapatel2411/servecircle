import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconTile, StatusPill } from '../../components/ui';
import {
  HiOutlineArrowLeft,
  HiOutlineArrowTopRightOnSquare,
  HiOutlineCheckCircle,
  HiOutlineClipboardDocumentList,
  HiOutlineDocumentArrowUp,
  HiOutlineDocumentText,
  HiOutlineExclamationTriangle,
  HiOutlineEye,
  HiOutlineHeart,
  HiOutlineMapPin,
  HiOutlinePencilSquare,
  HiOutlinePlus,
  HiOutlineShieldCheck,
  HiOutlineSparkles,
  HiOutlineTrash,
} from 'react-icons/hi2';
import {
  PET_DOC_TYPE_LABELS,
  PET_DOC_TYPE_OPTIONS,
  attachPetDocsToBooking,
  createPetProfile,
  deletePetDocument,
  deletePetProfile,
  fetchPetDocuments,
  fetchPetProfiles,
  formatBytes,
  preparePetFileForUpload,
  setDefaultPetProfile,
  updatePetProfile,
  uploadPetDocument,
} from '../../utils/petApi';
import { fetchCustomerBookings } from '../../utils/bookingApi';
import { PetDocumentPreviewModal } from '../../components/PetDetailsAndDocsCard';
import { resolveApiUrl } from '../../utils/authSession';
import LocationMapPicker from '../../components/LocationMapPicker';
import '../Dashboard.css';
import './CustomerPages.css';

const EMPTY_PET_FORM = {
  name: '',
  petType: 'Dog',
  breed: '',
  age: '',
  weightKg: '',
  gender: '',
  temperament: '',
  allergies: '',
  specialNeeds: '',
  feedingNotes: '',
  medicalConditions: '',
  emergencyVetName: '',
  emergencyVetPhone: '',
  isVaccinated: false,
  lastVaccinationDate: '',
  nextVaccinationDueDate: '',
  photoDataUrl: null,
  clearPhoto: false,
};

const EMPTY_DOC_FORM = {
  title: '',
  docType: 'VACCINATION',
  issuedDate: '',
  expiryDate: '',
  notes: '',
  file: null,
};

function dateInputVal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function fmtShortDate(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function docBadgeStyle(doc) {
  if (doc.status === 'VERIFIED_BY_WORKER') {
    return { label: 'Verified by Pro', bg: '#dcfce7', color: '#166534', border: '#22c55e' };
  }
  if (doc.status === 'ACTION_REQUIRED') {
    return { label: 'Action Required', bg: '#fee2e2', color: '#991b1b', border: '#ef4444' };
  }
  if (doc.isExpired || doc.status === 'EXPIRED') {
    return { label: 'Expired', bg: '#fef2f2', color: '#b91c1c', border: '#ef4444' };
  }
  if (doc.dueSoon) {
    return { label: 'Due Soon', bg: '#fef3c7', color: '#92400e', border: '#f59e0b' };
  }
  return { label: 'Uploaded', bg: '#eff6ff', color: '#1d4ed8', border: '#3b82f6' };
}

const PetHub = () => {
  const { t } = useTranslation();

  const [profiles, setProfiles] = useState([]);
  const [selectedPetId, setSelectedPetId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [petBookings, setPetBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState({ text: '', tone: 'ok' });
  const [errorMsg, setErrorMsg] = useState('');

  // Pet Profile Form
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [editingPetId, setEditingPetId] = useState(null);
  const [petForm, setPetForm] = useState(EMPTY_PET_FORM);
  const [savingPet, setSavingPet] = useState(false);

  // Legacy localStorage pet prompt (only if user has zero DB pets)
  const [legacyPet] = useState(() => {
    try {
      const raw = localStorage.getItem('servecircle_pet_profile');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.name ? parsed : null;
    } catch {
      return null;
    }
  });

  // Document Upload Form & Preview
  const [showDocForm, setShowDocForm] = useState(false);
  const [docForm, setDocForm] = useState(EMPTY_DOC_FORM);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [deletingDocId, setDeletingDocId] = useState(null);

  // Walk Tracker Preview
  const [showWalkTracker, setShowWalkTracker] = useState(false);
  const [walkCoords, setWalkCoords] = useState(null);
  const [attachingBookingId, setAttachingBookingId] = useState(null);

  const notify = useCallback((text, tone = 'ok') => {
    setToast({ text, tone });
    setTimeout(() => setToast({ text: '', tone: 'ok' }), 3800);
  }, []);

  const loadAll = useCallback(async (preferredPetId = null) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [profs, allBookings] = await Promise.all([
        fetchPetProfiles(),
        fetchCustomerBookings({ limit: 30 }).catch(() => []),
      ]);
      setProfiles(profs);

      const petOnly = (allBookings || []).filter(
        (b) =>
          b.category?.slug === 'pet-services' ||
          Boolean(b.serviceRequirements?.petName)
      );
      setPetBookings(petOnly);

      const activeId =
        preferredPetId && profs.some((p) => p.id === preferredPetId)
          ? preferredPetId
          : profs[0]?.id || null;
      setSelectedPetId(activeId);

      const docs = await fetchPetDocuments(activeId || undefined);
      setDocuments(docs);
    } catch (err) {
      setErrorMsg(err.message || 'Could not load your pet profile and health vault.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activePet = profiles.find((p) => p.id === selectedPetId) || profiles[0] || null;

  const handleSelectPet = async (petId) => {
    setSelectedPetId(petId);
    try {
      const docs = await fetchPetDocuments(petId);
      setDocuments(docs);
    } catch (err) {
      notify(err.message || 'Failed to load pet documents', 'err');
    }
  };

  useEffect(() => {
    if (!showWalkTracker || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setWalkCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        // leave empty cleanly without fake coordinates
      }
    );
  }, [showWalkTracker]);

  const openAddPetForm = () => {
    setEditingPetId(null);
    setPetForm({ ...EMPTY_PET_FORM });
    setShowProfileForm(true);
  };

  const openEditPetForm = (pet) => {
    setEditingPetId(pet.id);
    setPetForm({
      name: pet.name || '',
      petType: pet.petType || 'Dog',
      breed: pet.breed || '',
      age: pet.age || '',
      weightKg: pet.weightKg != null ? String(pet.weightKg) : '',
      gender: pet.gender || '',
      temperament: pet.temperament || '',
      allergies: pet.allergies || '',
      specialNeeds: pet.specialNeeds || '',
      feedingNotes: pet.feedingNotes || '',
      medicalConditions: pet.medicalConditions || '',
      emergencyVetName: pet.emergencyVetName || '',
      emergencyVetPhone: pet.emergencyVetPhone || '',
      isVaccinated: Boolean(pet.isVaccinated),
      lastVaccinationDate: dateInputVal(pet.lastVaccinationDate),
      nextVaccinationDueDate: dateInputVal(pet.nextVaccinationDueDate),
      photoDataUrl: null,
      clearPhoto: false,
    });
    setShowProfileForm(true);
  };

  const handleImportLegacyPet = async () => {
    if (!legacyPet) return;
    setSavingPet(true);
    try {
      const created = await createPetProfile({
        name: legacyPet.name,
        petType: legacyPet.type || 'Dog',
        breed: legacyPet.breed || '',
        age: legacyPet.age || '',
        specialNeeds: legacyPet.specialNeeds || '',
        isDefault: true,
      });
      localStorage.removeItem('servecircle_pet_profile');
      notify(`Imported ${created.name} into your account!`);
      await loadAll(created.id);
    } catch (err) {
      notify(err.message || 'Could not import saved pet', 'err');
    } finally {
      setSavingPet(false);
    }
  };

  const handlePetPhotoPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const prepared = await preparePetFileForUpload(file);
      if (prepared.mimeType === 'application/pdf') {
        notify('Please pick a JPG, PNG, or WebP photo for the pet avatar.', 'err');
        return;
      }
      setPetForm((prev) => ({ ...prev, photoDataUrl: prepared.fileDataUrl, clearPhoto: false }));
    } catch (err) {
      notify(err.message || 'Invalid photo', 'err');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!petForm.name.trim()) {
      notify('Please enter your pet name.', 'err');
      return;
    }
    setSavingPet(true);
    try {
      const payload = {
        name: petForm.name.trim(),
        petType: petForm.petType || 'Dog',
        breed: petForm.breed.trim() || null,
        age: petForm.age.trim() || null,
        weightKg: petForm.weightKg ? Number(petForm.weightKg) : null,
        gender: petForm.gender || null,
        temperament: petForm.temperament.trim() || null,
        allergies: petForm.allergies.trim() || null,
        specialNeeds: petForm.specialNeeds.trim() || null,
        feedingNotes: petForm.feedingNotes.trim() || null,
        medicalConditions: petForm.medicalConditions.trim() || null,
        emergencyVetName: petForm.emergencyVetName.trim() || null,
        emergencyVetPhone: petForm.emergencyVetPhone.trim() || null,
        isVaccinated: Boolean(petForm.isVaccinated),
        lastVaccinationDate: petForm.lastVaccinationDate || null,
        nextVaccinationDueDate: petForm.nextVaccinationDueDate || null,
        ...(petForm.photoDataUrl ? { photoDataUrl: petForm.photoDataUrl } : {}),
        ...(petForm.clearPhoto ? { clearPhoto: true } : {}),
      };
      const saved = editingPetId
        ? await updatePetProfile(editingPetId, payload)
        : await createPetProfile({ ...payload, isDefault: profiles.length === 0 });
      setShowProfileForm(false);
      setEditingPetId(null);
      notify(`${saved.name}'s profile saved and synced for workers!`);
      await loadAll(saved.id);
    } catch (err) {
      notify(err.message || 'Could not save pet profile.', 'err');
    } finally {
      setSavingPet(false);
    }
  };

  const handleDeletePet = async (pet) => {
    if (!window.confirm(`Delete ${pet.name}'s profile and linked records?`)) return;
    try {
      await deletePetProfile(pet.id);
      notify(`${pet.name} removed.`);
      await loadAll();
    } catch (err) {
      notify(err.message || 'Could not delete pet profile.', 'err');
    }
  };

  const handleSetDefaultPet = async (petId) => {
    try {
      await setDefaultPetProfile(petId);
      notify('Default pet updated.');
      await loadAll(petId);
    } catch (err) {
      notify(err.message || 'Could not update default pet.', 'err');
    }
  };

  const handleDocFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocForm((prev) => ({
      ...prev,
      file,
      title: prev.title || file.name.replace(/\.[^.]+$/, '').slice(0, 60),
    }));
  };

  const handleDocUploadSubmit = async (e) => {
    e.preventDefault();
    if (!docForm.file) {
      notify('Please select a JPG, PNG, WebP, or PDF file.', 'err');
      return;
    }
    if (!docForm.title.trim()) {
      notify('Please enter a document title.', 'err');
      return;
    }
    setUploadingDoc(true);
    try {
      const prepared = await preparePetFileForUpload(docForm.file);
      const uploaded = await uploadPetDocument({
        petProfileId: activePet?.id || null,
        title: docForm.title.trim(),
        docType: docForm.docType,
        fileDataUrl: prepared.fileDataUrl,
        fileName: prepared.fileName,
        issuedDate: docForm.issuedDate || null,
        expiryDate: docForm.expiryDate || null,
        notes: docForm.notes.trim() || null,
      });
      setDocuments((prev) => [uploaded, ...prev]);
      setDocForm(EMPTY_DOC_FORM);
      setShowDocForm(false);
      notify(`"${uploaded.title}" uploaded securely! It will be shared with your assigned worker.`);
      if (activePet && docForm.docType === 'VACCINATION') {
        const refreshedProfiles = await fetchPetProfiles();
        setProfiles(refreshedProfiles);
      }
    } catch (err) {
      notify(err.message || 'Upload failed. Please check file format & size (max 5 MB).', 'err');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDoc = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}" from your Health Vault?`)) return;
    setDeletingDocId(doc.id);
    try {
      await deletePetDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      notify('Document removed.');
    } catch (err) {
      notify(err.message || 'Could not remove document.', 'err');
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleAttachAllDocsToBooking = async (bookingId) => {
    if (documents.length === 0) {
      notify('Upload at least one certificate first.', 'err');
      return;
    }
    setAttachingBookingId(bookingId);
    try {
      await attachPetDocsToBooking(bookingId, {
        documentIds: documents.map((d) => d.id),
      });
      notify('All vault certificates shared with your assigned worker!');
      await loadAll(activePet?.id || null);
    } catch (err) {
      notify(err.message || 'Could not attach certificates.', 'err');
    } finally {
      setAttachingBookingId(null);
    }
  };

  const buildBookingUrl = (serviceId, serviceLabel, price) => {
    const qs = new URLSearchParams({
      serviceId,
      service: serviceLabel,
      category: 'pet-services',
      price: String(price),
    });
    if (activePet) {
      qs.set('petId', activePet.id);
      qs.set('petName', activePet.name);
      qs.set('petType', activePet.petType || 'Dog');
      if (activePet.breed) qs.set('petBreed', activePet.breed);
      if (activePet.specialNeeds) qs.set('specialNeeds', activePet.specialNeeds);
    }
    return `/customer/book?${qs.toString()}`;
  };

  const buildFlowUrl = (flowType) => {
    const qs = new URLSearchParams({ type: flowType });
    if (activePet) {
      qs.set('petId', activePet.id);
      qs.set('petName', activePet.name);
      qs.set('petType', activePet.petType || 'Dog');
      if (activePet.breed) qs.set('petBreed', activePet.breed);
    }
    return `/customer/pet-flow?${qs.toString()}`;
  };

  const activeWalkBooking = petBookings.find(
    (b) =>
      b.service?.slug === 'pet-walking' &&
      ['SEARCHING', 'ACCEPTED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(
        b.status
      )
  );

  const petDisplayName = activePet?.name || 'your pet';

  return (
    <div className="page-content" style={{ minHeight: '92vh', paddingBottom: '80px' }}>
      {toast.text && (
        <div
          style={{
            position: 'fixed',
            top: '84px',
            right: '16px',
            zIndex: 1300,
            maxWidth: '340px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: toast.tone === 'err' ? '#991b1b' : '#0f172a',
            color: '#fff',
            fontWeight: 700,
            fontSize: '0.84rem',
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.28)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {toast.tone === 'err' ? (
            <HiOutlineExclamationTriangle size={18} />
          ) : (
            <HiOutlineCheckCircle size={18} style={{ color: '#4ade80' }} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Back Button */}
      <Link
        to="/customer/general-services"
        className="sidebar-link"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          color: 'var(--navy-600)',
          fontWeight: 700,
          fontSize: '0.85rem',
          textDecoration: 'none',
          marginBottom: '20px',
          width: 'fit-content',
        }}
      >
        <HiOutlineArrowLeft /> Back to General Services
      </Link>

      {errorMsg && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            padding: '12px 16px',
            borderRadius: '14px',
            marginBottom: '18px',
            fontWeight: 700,
            fontSize: '0.86rem',
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* TOP SECTION: Dashboard (Pet Profile & Health Vault) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))',
          gap: '24px',
          marginBottom: '36px',
        }}
      >
        {/* Interactive Pet Profile Card (DB Synced) */}
        <div
          className="glass"
          style={{
            border: '1px solid var(--glass-edge)',
            borderRadius: '26px',
            padding: '26px',
            boxShadow: 'var(--sh-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ fontSize: '1.18rem', color: 'var(--navy-800)', fontWeight: 800, margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <HiOutlineHeart style={{ color: 'var(--accent-rose-text)' }} /> {t('petHub.customizer', 'Pet Profile Customizer')}
              </h3>
              <p style={{ fontSize: '0.78rem', color: 'var(--gray-500)', margin: 0 }}>
                Saved securely in your account and shared with your assigned worker.
              </p>
            </div>
            {!showProfileForm && (
              <button
                type="button"
                onClick={openAddPetForm}
                className="sb gl sm sz-s"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <HiOutlinePlus size={15} /> Add Pet
              </button>
            )}
          </div>

          {/* Multi-pet switcher pills */}
          {!showProfileForm && profiles.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {profiles.map((p) => {
                const selected = p.id === activePet?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPet(p.id)}
                    className={`chip gl sm ${selected ? 'active' : ''}`}
                    style={{ fontSize: '0.76rem' }}
                  >
                    {p.name} {p.isDefault ? '★' : ''}
                  </button>
                );
              })}
            </div>
          )}

          {loading ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--gray-500)', fontSize: '0.86rem' }}>
              Loading pet profile...
            </div>
          ) : !showProfileForm ? (
            activePet ? (
              <div
                style={{
                  background: 'linear-gradient(135deg, var(--accent-rose-tint) 0%, #fff 100%)',
                  border: '1px solid rgba(236,72,153,0.2)',
                  borderRadius: '18px',
                  padding: '18px',
                }}
              >
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '12px' }}>
                  {activePet.photoUrl ? (
                    <img
                      src={activePet.photoUrl}
                      alt={activePet.name}
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '16px',
                        objectFit: 'cover',
                        border: '2px solid rgba(236,72,153,0.3)',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '16px',
                        background: 'rgba(236,72,153,0.12)',
                        color: 'var(--accent-rose-text)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <HiOutlineHeart size={28} />
                    </div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '1.18rem', fontWeight: 900, color: 'var(--accent-rose-text)', margin: 0 }}>
                        {activePet.name}
                      </h4>
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background:
                            activePet.vaccinationStatus === 'VACCINATED'
                              ? '#dcfce7'
                              : activePet.vaccinationStatus === 'OVERDUE'
                                ? '#fee2e2'
                                : '#fef3c7',
                          color:
                            activePet.vaccinationStatus === 'VACCINATED'
                              ? '#166534'
                              : activePet.vaccinationStatus === 'OVERDUE'
                                ? '#991b1b'
                                : '#92400e',
                        }}
                      >
                        {activePet.vaccinationStatus === 'VACCINATED'
                          ? 'Vaccinated'
                          : activePet.vaccinationStatus === 'DUE_SOON'
                            ? 'Vaccine Due Soon'
                            : activePet.vaccinationStatus === 'OVERDUE'
                              ? 'Booster Overdue'
                              : 'Unvaccinated'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--navy-700)', fontWeight: 600, marginTop: '2px' }}>
                      {activePet.petType}
                      {activePet.breed ? ` · ${activePet.breed}` : ''}
                      {activePet.gender ? ` · ${activePet.gender}` : ''}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '6px 12px', fontSize: '0.8rem', color: 'var(--navy-800)' }}>
                  {activePet.age && <span><strong>Age:</strong> {activePet.age}</span>}
                  {activePet.weightKg != null && <span><strong>Weight:</strong> {activePet.weightKg} kg</span>}
                  {activePet.temperament && <span><strong>Temperament:</strong> {activePet.temperament}</span>}
                  {activePet.allergies && <span style={{ color: '#9a3412' }}><strong>Allergies:</strong> {activePet.allergies}</span>}
                  {activePet.specialNeeds && <span><strong>Special Needs:</strong> {activePet.specialNeeds}</span>}
                  {activePet.medicalConditions && <span><strong>Medical:</strong> {activePet.medicalConditions}</span>}
                  {activePet.feedingNotes && <span><strong>Feeding:</strong> {activePet.feedingNotes}</span>}
                  {(activePet.emergencyVetName || activePet.emergencyVetPhone) && (
                    <span>
                      <strong>Vet:</strong> {[activePet.emergencyVetName, activePet.emergencyVetPhone].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  {activePet.nextVaccinationDueDate && (
                    <span><strong>Next Vaccine:</strong> {fmtShortDate(activePet.nextVaccinationDueDate)}</span>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}>
                  <button
                    type="button"
                    onClick={() => openEditPetForm(activePet)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: 'var(--accent-rose-text)',
                      color: 'white',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '8px 14px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <HiOutlinePencilSquare size={15} /> {t('petHub.editProfileCard', 'Edit Profile')}
                  </button>
                  {!activePet.isDefault && (
                    <button
                      type="button"
                      onClick={() => handleSetDefaultPet(activePet.id)}
                      className="sb gl sm sz-s"
                    >
                      Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeletePet(activePet)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid #fecaca',
                      background: '#fff',
                      color: '#b91c1c',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <HiOutlineTrash size={15} /> Delete
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  border: '1.5px dashed var(--glass-edge)',
                  borderRadius: '18px',
                  padding: '22px',
                  textAlign: 'center',
                  background: 'var(--bg-page)',
                }}
              >
                <HiOutlineHeart size={32} style={{ color: 'var(--accent-rose-text)', marginBottom: '6px' }} />
                <div style={{ fontWeight: 800, color: 'var(--navy-900)', marginBottom: '4px' }}>
                  No Pet Profile Added Yet
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--gray-500)', margin: '0 0 14px' }}>
                  Add your pet’s breed, allergies, temperament & emergency vet details so every assigned specialist is prepared.
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn-primary" onClick={openAddPetForm}>
                    + Add Your Pet
                  </button>
                  {legacyPet && (
                    <button
                      type="button"
                      className="sb gl sm sz-s"
                      disabled={savingPet}
                      onClick={handleImportLegacyPet}
                    >
                      Import &ldquo;{legacyPet.name}&rdquo;
                    </button>
                  )}
                </div>
              </div>
            )
          ) : (
            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--glass-edge)',
                    background: 'var(--bg-page)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <HiOutlineDocumentArrowUp size={15} />
                  {petForm.photoDataUrl ? 'Change Pet Photo' : 'Upload Pet Photo (Optional)'}
                  <input type="file" accept="image/*" onChange={handlePetPhotoPick} style={{ display: 'none' }} />
                </label>
                {petForm.photoDataUrl && (
                  <img
                    src={petForm.photoDataUrl}
                    alt="Pet preview"
                    style={{ width: '36px', height: '36px', borderRadius: '10px', objectFit: 'cover' }}
                  />
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Pet Name *</label>
                  <input
                    type="text"
                    required
                    value={petForm.name}
                    onChange={(e) => setPetForm({ ...petForm, name: e.target.value })}
                    placeholder="e.g. Bruno"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Pet Type</label>
                  <select
                    value={petForm.petType}
                    onChange={(e) => setPetForm({ ...petForm, petType: e.target.value })}
                    className="input-field"
                  >
                    <option value="Dog">{t('petHub.dog', 'Dog')}</option>
                    <option value="Cat">{t('petHub.cat', 'Cat')}</option>
                    <option value="Rabbit">{t('petHub.rabbit', 'Rabbit')}</option>
                    <option value="Bird">{t('petHub.bird', 'Bird')}</option>
                    <option value="Fish">Fish</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Breed</label>
                  <input
                    type="text"
                    value={petForm.breed}
                    onChange={(e) => setPetForm({ ...petForm, breed: e.target.value })}
                    placeholder="e.g. Labrador"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Age</label>
                  <input
                    type="text"
                    value={petForm.age}
                    onChange={(e) => setPetForm({ ...petForm, age: e.target.value })}
                    placeholder="e.g. 2 Years"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Weight (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="200"
                    value={petForm.weightKg}
                    onChange={(e) => setPetForm({ ...petForm, weightKg: e.target.value })}
                    placeholder="e.g. 12.5"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Gender</label>
                  <select
                    value={petForm.gender}
                    onChange={(e) => setPetForm({ ...petForm, gender: e.target.value })}
                    className="input-field"
                  >
                    <option value="">Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Temperament / Habits</label>
                  <input
                    type="text"
                    value={petForm.temperament}
                    onChange={(e) => setPetForm({ ...petForm, temperament: e.target.value })}
                    placeholder="Friendly, shy, pulls on leash..."
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Allergies</label>
                  <input
                    type="text"
                    value={petForm.allergies}
                    onChange={(e) => setPetForm({ ...petForm, allergies: e.target.value })}
                    placeholder="Shampoo, chicken, none..."
                    className="input-field"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Special Needs / Handling</label>
                  <input
                    type="text"
                    value={petForm.specialNeeds}
                    onChange={(e) => setPetForm({ ...petForm, specialNeeds: e.target.value })}
                    placeholder="Sensitive skin, loud noise fear..."
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Feeding Instructions</label>
                  <input
                    type="text"
                    value={petForm.feedingNotes}
                    onChange={(e) => setPetForm({ ...petForm, feedingNotes: e.target.value })}
                    placeholder="Twice daily kibble + water..."
                    className="input-field"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Emergency Vet Name</label>
                  <input
                    type="text"
                    value={petForm.emergencyVetName}
                    onChange={(e) => setPetForm({ ...petForm, emergencyVetName: e.target.value })}
                    placeholder="Clinic / Doctor name"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Emergency Vet Phone</label>
                  <input
                    type="tel"
                    value={petForm.emergencyVetPhone}
                    onChange={(e) => setPetForm({ ...petForm, emergencyVetPhone: e.target.value })}
                    placeholder="+91 98XXXXXXXX"
                    className="input-field"
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', alignItems: 'end' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, paddingBottom: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={petForm.isVaccinated}
                    onChange={(e) => setPetForm({ ...petForm, isVaccinated: e.target.checked })}
                  />
                  Vaccinated
                </label>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Last Vaccine Date</label>
                  <input
                    type="date"
                    value={petForm.lastVaccinationDate}
                    onChange={(e) => setPetForm({ ...petForm, lastVaccinationDate: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Next Due Date</label>
                  <input
                    type="date"
                    value={petForm.nextVaccinationDueDate}
                    onChange={(e) => setPetForm({ ...petForm, nextVaccinationDueDate: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                <button type="submit" disabled={savingPet} className="btn btn-primary btn-sm" style={{ flex: 1 }}>
                  {savingPet ? 'Saving...' : t('petHub.saveProfile', 'Save Profile')}
                </button>
                <button type="button" onClick={() => setShowProfileForm(false)} className="sb gl sm sz-s" style={{ flex: 1 }}>
                  {t('petHub.cancel', 'Cancel')}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Digital Pet Health Vault (REAL Upload & Preview) */}
        <div
          className="glass"
          style={{
            border: '1px solid var(--glass-edge)',
            borderRadius: '26px',
            padding: '26px',
            boxShadow: 'var(--sh-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ background: 'var(--accent-violet-tint)', color: 'var(--accent-violet-text)', padding: '11px', borderRadius: '12px', fontSize: '1.35rem', display: 'flex' }}>
                <HiOutlineClipboardDocumentList />
              </div>
              <div>
                <h3 style={{ fontSize: '1.18rem', color: 'var(--navy-800)', fontWeight: 800, margin: '0 0 2px' }}>
                  Digital Pet Health Vault
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--gray-500)', margin: 0 }}>
                  Real uploaded certificates automatically shared with your assigned worker.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowDocForm((v) => !v)}
              className="sb gl sm sz-s"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            >
              <HiOutlineDocumentArrowUp size={16} />
              {showDocForm ? 'Close' : 'Upload Doc'}
            </button>
          </div>

          {showDocForm && (
            <form
              onSubmit={handleDocUploadSubmit}
              style={{
                background: 'var(--bg-page)',
                border: '1px solid var(--glass-edge)',
                borderRadius: '14px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Document Type</label>
                  <select
                    value={docForm.docType}
                    onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
                    className="input-field"
                  >
                    {PET_DOC_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Title *</label>
                  <input
                    type="text"
                    required
                    value={docForm.title}
                    onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                    placeholder="e.g. Anti-Rabies Certificate"
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Issued Date</label>
                  <input
                    type="date"
                    value={docForm.issuedDate}
                    onChange={(e) => setDocForm({ ...docForm, issuedDate: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: '3px' }}>Expiry / Next Due</label>
                  <input
                    type="date"
                    value={docForm.expiryDate}
                    onChange={(e) => setDocForm({ ...docForm, expiryDate: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <input
                type="text"
                value={docForm.notes}
                onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })}
                placeholder="Optional note (batch no., clinic name, dosage...)"
                className="input-field"
              />
              <label
                style={{
                  background: '#fff',
                  border: '1.5px dashed #cbd5e1',
                  borderRadius: '10px',
                  padding: '12px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  display: 'block',
                }}
              >
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--navy-800)' }}>
                  {docForm.file
                    ? `Selected: ${docForm.file.name} (${formatBytes(docForm.file.size)})`
                    : 'Choose Certificate File (JPG, PNG, WebP, or PDF · max 5 MB)'}
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleDocFileChange}
                  style={{ display: 'none' }}
                />
              </label>
              <button type="submit" disabled={uploadingDoc} className="btn btn-primary btn-sm">
                {uploadingDoc ? 'Uploading to Secure Vault...' : 'Upload & Save Certificate'}
              </button>
            </form>
          )}

          {/* Uploaded Documents List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {loading ? (
              <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.84rem', color: 'var(--gray-500)' }}>
                Loading documents...
              </div>
            ) : documents.length === 0 ? (
              <div
                style={{
                  background: 'var(--bg-page)',
                  border: '1.5px dashed var(--glass-edge)',
                  borderRadius: '14px',
                  padding: '20px',
                  textAlign: 'center',
                }}
              >
                <HiOutlineDocumentText size={28} style={{ color: 'var(--ink-3)', marginBottom: '4px' }} />
                <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--navy-800)' }}>
                  No certificates uploaded yet
                </div>
                <p style={{ fontSize: '0.76rem', color: 'var(--gray-500)', margin: '4px 0 12px' }}>
                  Upload vaccination cards, prescriptions, or fitness certificates (JPG, PNG, PDF).
                </p>
                <button type="button" onClick={() => setShowDocForm(true)} className="sb gl sm sz-s">
                  + Upload Vaccination / Prescription
                </button>
              </div>
            ) : (
              documents.map((doc) => {
                const badge = docBadgeStyle(doc);
                return (
                  <div
                    key={doc.id}
                    style={{
                      background: '#fff',
                      border: '1px solid var(--glass-edge)',
                      borderLeft: `4px solid ${badge.border}`,
                      padding: '10px 12px',
                      borderRadius: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--navy-900)', wordBreak: 'break-word' }}>
                        {doc.title}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--gray-500)' }}>
                        {PET_DOC_TYPE_LABELS[doc.docType] || doc.docType}
                        {doc.expiryDate ? ` · Valid till ${fmtShortDate(doc.expiryDate)}` : ''}
                        {doc.fileSizeBytes ? ` · ${formatBytes(doc.fileSizeBytes)}` : ''}
                      </div>
                      {doc.verificationNote && (
                        <div style={{ fontSize: '0.72rem', color: doc.status === 'ACTION_REQUIRED' ? '#b91c1c' : '#166534', fontWeight: 700, marginTop: '2px' }}>
                          Worker Note: {doc.verificationNote}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: '0.68rem',
                          background: badge.bg,
                          color: badge.color,
                          padding: '3px 8px',
                          borderRadius: '999px',
                          fontWeight: 800,
                        }}
                      >
                        {badge.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        title="Preview Document"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          padding: '5px 8px',
                          borderRadius: '7px',
                          border: '1px solid #cbd5e1',
                          background: '#f8fafc',
                          color: '#0f172a',
                          cursor: 'pointer',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                        }}
                      >
                        <HiOutlineEye size={14} /> View
                      </button>
                      <a
                        href={resolveApiUrl(doc.previewUrl || doc.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={doc.fileName || undefined}
                        title="Open / Download"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          padding: '5px 7px',
                          borderRadius: '7px',
                          border: '1px solid #bfdbfe',
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          textDecoration: 'none',
                        }}
                      >
                        <HiOutlineArrowTopRightOnSquare size={14} />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(doc)}
                        disabled={deletingDocId === doc.id}
                        title="Remove Record"
                        aria-label={`Remove ${doc.title}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '5px 7px',
                          borderRadius: '7px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          cursor: 'pointer',
                        }}
                      >
                        <HiOutlineTrash size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* MIDDLE SECTION: Core Services Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          marginBottom: '40px',
        }}
      >
        {/* Grooming */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineSparkles} tone="teal" size={44} />
            <StatusPill status="Confirmed" label="Doorstep Spa" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Premium Grooming
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--accent-teal-text)', marginBottom: '10px' }}>
            ₹599
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '20px', flex: 1 }}>
            {t('petHub.groomingDesc', 'Includes oatmeal bath, nail clipping, ear sanitation, and full coat conditioning customized for')} {petDisplayName}.
          </p>
          <Link
            to={buildBookingUrl('pet-grooming', 'Pet Grooming & Bath (Dog/Cat)', 599)}
            className="btn-primary"
            style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}
          >
            Book Grooming for {petDisplayName}
          </Link>
        </div>

        {/* Vet Home Checkup */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineHeart} tone="rose" size={44} />
            <StatusPill status="Completed" label="Verified Vet" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Vet Home Checkup
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--blue)', marginBottom: '10px' }}>
            ₹799
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '20px', flex: 1 }}>
            {t('petHub.vetDesc', 'At-home pet immunization checkups, general diagnostics, deworming, and health booklet updates.')}
          </p>
          <Link
            to={buildBookingUrl('vet-visit', 'Vet Doctor Home Visit (Pet Checkup)', 799)}
            className="btn-primary"
            style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}
          >
            Book Vet for {petDisplayName}
          </Link>
        </div>

        {/* Daily Dog Walking */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineMapPin} tone="blue" size={44} />
            <StatusPill status="In progress" label="GPS Tracked" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Daily Dog Walking
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--blue)', marginBottom: '10px' }}>
            ₹199
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '20px', flex: 1 }}>
            45-min guided walk for {petDisplayName} with live GPS tracking & post-walk paw cleaning.
          </p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Link
              to={buildBookingUrl('pet-walking', 'Dog Walking & Basic Training', 199)}
              className="btn-primary"
              style={{ flex: 1, textAlign: 'center', textDecoration: 'none' }}
            >
              Book Walk
            </Link>
            <button
              type="button"
              onClick={() => setShowWalkTracker((v) => !v)}
              className="btn-secondary"
              style={{ flex: 1, cursor: 'pointer' }}
            >
              {activeWalkBooking ? 'Live Track' : showWalkTracker ? 'Hide Map' : 'Preview Map'}
            </button>
          </div>
        </div>
      </div>

      {/* Live Walk Tracker / Map Preview */}
      {showWalkTracker && (
        <div
          className="glass"
          style={{
            border: '1px solid var(--glass-edge)',
            borderRadius: '26px',
            padding: '22px',
            boxShadow: 'var(--sh-card)',
            marginBottom: '36px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1.08rem', color: 'var(--navy-800)', fontWeight: 800, margin: 0 }}>
                {activeWalkBooking
                  ? `Active Walk: ${activeWalkBooking.bookingCode}`
                  : `GPS Walk Tracker Preview for ${petDisplayName}`}
              </h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--gray-500)', margin: '4px 0 0' }}>
                {activeWalkBooking
                  ? `Status: ${activeWalkBooking.status} · Live updates stream straight from your assigned dog walker.`
                  : 'Once you book Daily Dog Walking and a walker starts the trip, live GPS tracking appears in your booking tracker.'}
              </p>
            </div>
            {activeWalkBooking && (
              <Link to={`/customer/live-tracking/${activeWalkBooking.id}`} className="btn-primary" style={{ textDecoration: 'none' }}>
                Open Live Tracker →
              </Link>
            )}
          </div>
          {activeWalkBooking ? (
            <LocationMapPicker
              latitude={activeWalkBooking.latitude}
              longitude={activeWalkBooking.longitude}
              workerLocation={
                activeWalkBooking.workerLiveLocation?.latitude != null
                  ? {
                      latitude: activeWalkBooking.workerLiveLocation.latitude,
                      longitude: activeWalkBooking.workerLiveLocation.longitude,
                    }
                  : null
              }
              interactive={false}
              customerLabel="Your Home"
              workerLabel="Dog Walker"
              height="260px"
            />
          ) : walkCoords ? (
            <LocationMapPicker
              latitude={walkCoords.lat}
              longitude={walkCoords.lng}
              interactive={false}
              customerLabel="Your Current Location (Preview)"
              height="260px"
            />
          ) : (
            <div style={{ padding: '24px', borderRadius: '14px', background: 'var(--bg-page)', border: '1px dashed #cbd5e1', textAlign: 'center', fontSize: '0.84rem', color: 'var(--gray-600)' }}>
              Enable browser location access to preview your walk zone map, or book a walk to unlock live walker GPS tracking.
            </div>
          )}
        </div>
      )}

      {/* PREMIUM ADD-ONS SECTION */}
      <h3 style={{ fontSize: '1.4rem', color: 'var(--navy-900)', fontWeight: 900, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <HiOutlineSparkles style={{ color: 'var(--accent-violet-text)' }} /> Premium Add-ons
      </h3>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          marginBottom: '40px',
        }}
      >
        {/* Boarding */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineShieldCheck} tone="coral" size={44} />
            <StatusPill status="Confirmed" label="Cage-Free Verified" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Pet Boarding & Sitting
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--status-danger-text)', marginBottom: '8px' }}>
            ₹899<span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)' }}>/night</span>
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>
            Verified homestays for {petDisplayName} while you travel. Includes daily care updates, fenced lawns & custom diet tracking.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Daily Care Logs</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Police Checked</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Custom Diet</span>
          </div>
          <Link
            to={buildFlowUrl('boarding')}
            className="btn-primary"
            style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}
          >
            Book Boarding
          </Link>
        </div>

        {/* Training */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineClipboardDocumentList} tone="amber" size={44} />
            <StatusPill status="Confirmed" label="100% Force-Free" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Certified Training
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--status-warning-text)', marginBottom: '8px' }}>
            ₹1,299<span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)' }}>/session</span>
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>
            In-home obedience, leash-pulling, and behavioral mastery with KCI-certified positive reinforcement trainers.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>LIMA Certified</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Zero Shock Collars</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Trial Available</span>
          </div>
          <Link
            to={buildFlowUrl('training')}
            className="btn-primary"
            style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}
          >
            Book Trainer
          </Link>
        </div>

        {/* Photography */}
        <div
          className="glass is-clickable"
          style={{
            borderRadius: '26px',
            padding: '26px',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <IconTile icon={HiOutlineSparkles} tone="purple" size={44} />
            <StatusPill status="In progress" label="Studio & Park" />
          </div>
          <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>
            Pet Photography
          </h4>
          <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--purple, #7c3aed)', marginBottom: '8px' }}>
            ₹2,499<span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)' }}> onwards</span>
          </span>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>
            Professional photoshoot with patient animal handlers, squeaker toys, allergy-safe treats, and framed keepsake album.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>15+ Retouched Photos</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Framed Print</span>
            <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Calming Pacing</span>
          </div>
          <Link
            to={buildFlowUrl('photography')}
            className="btn-primary"
            style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}
          >
            Book Photoshoot
          </Link>
        </div>
      </div>

      {/* Recent Pet Bookings (Live Sync with Worker Care Logs & Certificate Status) */}
      {petBookings.length > 0 && (
        <div
          className="glass"
          style={{
            border: '1px solid var(--glass-edge)',
            borderRadius: '26px',
            padding: '24px',
            boxShadow: 'var(--sh-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--navy-900)' }}>
              Your Recent Pet Bookings ({petBookings.length})
            </h3>
            <Link to="/customer/bookings" style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary, #1646D6)', textDecoration: 'none' }}>
              View All →
            </Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: '12px' }}>
            {petBookings.slice(0, 6).map((b) => {
              const attachedDocs = Array.isArray(b.serviceRequirements?.petDocuments)
                ? b.serviceRequirements.petDocuments
                : [];
              const verifiedCount = attachedDocs.filter((d) => d.status === 'VERIFIED_BY_WORKER').length;
              const logsCount = Array.isArray(b.workflowState?.petCareLogs)
                ? b.workflowState.petCareLogs.length
                : 0;
              const canAttach = !['CANCELLED', 'EXPIRED', 'NO_WORKER_FOUND'].includes(b.status);
              return (
                <div
                  key={b.id}
                  style={{
                    background: '#fff',
                    border: '1px solid var(--glass-edge)',
                    borderRadius: '14px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#be185d' }}>
                      {b.bookingCode}
                    </span>
                    <StatusPill status={b.status} />
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                    {b.serviceRequirements?.petFlowLabel || b.service?.name}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                    Pet: <strong>{b.serviceRequirements?.petName || 'Pet'}</strong> · {attachedDocs.length} cert(s)
                    {verifiedCount > 0 ? ` (${verifiedCount} verified)` : ''}
                    {logsCount > 0 ? ` · ${logsCount} care log(s)` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto' }}>
                    <Link
                      to={`/customer/live-tracking/${b.id}`}
                      className="btn-primary"
                      style={{ flex: 1, textAlign: 'center', textDecoration: 'none', padding: '7px 10px', fontSize: '0.78rem' }}
                    >
                      Track & View Care
                    </Link>
                    {canAttach && documents.length > attachedDocs.length && (
                      <button
                        type="button"
                        disabled={attachingBookingId === b.id}
                        onClick={() => handleAttachAllDocsToBooking(b.id)}
                        className="sb gl sm sz-s"
                        style={{ fontSize: '0.74rem' }}
                      >
                        {attachingBookingId === b.id ? 'Syncing...' : 'Share Vault Docs'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <PetDocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};

export default PetHub;
