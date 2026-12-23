import { requestApi } from './authSession';
import { compressImageToDataUrl } from './imageCompressor';

export const PET_FLOW_STORAGE_KEY = 'servecircle_pending_pet_flow';

export const PET_DOC_TYPE_OPTIONS = [
  { value: 'VACCINATION', label: 'Vaccination Certificate' },
  { value: 'PRESCRIPTION', label: 'Vet Prescription' },
  { value: 'MEDICAL_REPORT', label: 'Medical / Lab Report' },
  { value: 'FITNESS_CERTIFICATE', label: 'Fit-to-Travel / Fitness Certificate' },
  { value: 'INSURANCE', label: 'Pet Insurance Policy' },
  { value: 'OTHER', label: 'Other Pet Document' },
];

export const PET_DOC_TYPE_LABELS = Object.fromEntries(
  PET_DOC_TYPE_OPTIONS.map((o) => [o.value, o.label])
);

export const PET_CARE_LOG_CATEGORIES = [
  { value: 'WALK', label: 'Walk / Exercise' },
  { value: 'MEAL_WATER', label: 'Meal / Water' },
  { value: 'GROOMING', label: 'Grooming Step' },
  { value: 'MEDICATION', label: 'Medication / Vaccine' },
  { value: 'TRAINING', label: 'Training Progress' },
  { value: 'PHOTO_UPDATE', label: 'Photo Check-in' },
  { value: 'GENERAL', label: 'Care Note' },
];

export const PET_CARE_CATEGORY_LABELS = Object.fromEntries(
  PET_CARE_LOG_CATEGORIES.map((c) => [c.value, c.label])
);

export const PET_SERVICE_CHECKLISTS = {
  'pet-grooming': [
    { key: 'coatMattingAndSkinCheck', label: 'Coat matting, ticks & sensitive-skin inspection done' },
    { key: 'earCleaningDone', label: 'Ear canal inspected & gently cleaned with pet-safe solution' },
    { key: 'nailTrimmingDone', label: 'Nails clipped & filed safely (quick powder on standby)' },
    { key: 'allergySafeBathDone', label: 'pH-neutral / allergy-safe bath & thorough rinse completed' },
    { key: 'warmBlowDryAndBrush', label: 'Warm blow-dry, de-shedding brush & paw balm applied' },
  ],
  'vet-visit': [
    { key: 'certAndHistoryReviewed', label: 'Vaccination booklet & uploaded certificates reviewed' },
    { key: 'vitalsTempChecked', label: 'Temperature, weight & pulse/respiration checked' },
    { key: 'earsEyesDentalChecked', label: 'Eyes, ears, skin, coat & dental exam completed' },
    { key: 'vaccineColdChainVerified', label: 'Cold-chain seal verified (if administering vaccine/dewormer)' },
    { key: 'postCareAdviceShared', label: 'Diet/medication advice & next due date shared with parent' },
  ],
  'pet-walking': [
    { key: 'harnessAndLeashChecked', label: 'Collar/harness fit & backup leash clip safety checked' },
    { key: 'waterBottleCarried', label: 'Fresh drinking water & waste bags carried on walk' },
    { key: 'pacedRouteCompleted', label: '45-min paced walk completed away from heavy traffic' },
    { key: 'hydrationAndPawClean', label: 'Post-walk water offered & paws wiped clean' },
    { key: 'safeDoorstepHandover', label: 'Safe indoor handover confirmed with pet parent' },
  ],
  boarding: [
    { key: 'intakeCertVerified', label: 'Vaccination certificate & emergency vet contact verified' },
    { key: 'fencedSafeSpaceChecked', label: 'Secure escape-proof sleeping & play area checked' },
    { key: 'feedingScheduleFollowed', label: 'Exact parent diet & allergy-free feeding schedule followed' },
    { key: 'dailyUpdatesShared', label: 'Photo/care updates shared with pet parent' },
    { key: 'handoverBelongingsChecked', label: 'Pre-return brush-down, leash & belongings handed back' },
  ],
  training: [
    { key: 'forceFreeMandateChecked', label: '100% positive reinforcement (zero shock/prong collar)' },
    { key: 'allergiesCheckedForTreats', label: 'Treat ingredients verified against pet allergies' },
    { key: 'foundationDrillsDone', label: 'Target command / leash-manner drills completed' },
    { key: 'parentCoachingDone', label: 'Pet parent practiced cues & timing guidance' },
    { key: 'homeworkNoteLogged', label: 'Session homework & next milestone logged for parent' },
  ],
  photography: [
    { key: 'calmEnvironmentSetup', label: 'Calm, pet-safe lighting & noise-free setup ready' },
    { key: 'treatsAllergyChecked', label: 'Squeakers & allergy-safe treats verified with parent' },
    { key: 'breakPacingFollowed', label: 'Stress-free pacing with water/rest breaks followed' },
    { key: 'keyPosesCaptured', label: 'Key portrait & candid action frames captured' },
    { key: 'deliveryTimelineConfirmed', label: 'Edited gallery delivery timeline confirmed with parent' },
  ],
  'pet-relocation': [
    { key: 'fitToTravelVerified', label: 'Vaccination & fit-to-travel certificate verified' },
    { key: 'crateSanitizedSecured', label: 'Ventilated sanitized carrier secured inside AC vehicle' },
    { key: 'hydrationBreakLogged', label: 'Scheduled water/bio-break & cabin temp logged' },
    { key: 'destinationHandoverVerified', label: 'Receiver identity confirmed & pet handed over safely' },
  ],
  'aquarium-cleaning': [
    { key: 'fishSafeHoldingReady', label: 'Safe oxygenated holding tank prepared before draining' },
    { key: 'algaeGlassScraped', label: 'Glass panels scraped & substrate gently vacuumed' },
    { key: 'filterMediaRinsed', label: 'Filter media rinsed in dechlorinated tank water' },
    { key: 'waterPhTempChecked', label: 'Dechlorinated refill, pH & temperature balanced' },
  ],
};

export function resolvePetServiceType(bookingOrService) {
  const req = bookingOrService?.serviceRequirements || bookingOrService?.requirements || {};
  const flowType = String(req.petFlowType || '').toLowerCase();
  if (flowType && PET_SERVICE_CHECKLISTS[flowType]) return flowType;
  if (flowType === 'relocation') return 'pet-relocation';
  const slug = String(bookingOrService?.service?.slug || '').toLowerCase();
  if (slug === 'pet-sitting') return 'boarding';
  if (slug && PET_SERVICE_CHECKLISTS[slug]) return slug;
  const text = `${bookingOrService?.service?.name || ''} ${bookingOrService?.service || ''} ${req.petFlowLabel || ''}`.toLowerCase();
  if (text.includes('vet') || text.includes('vaccin') || text.includes('checkup')) return 'vet-visit';
  if (text.includes('board') || text.includes('sit') || text.includes('overnight') || text.includes('homestay')) return 'boarding';
  if (text.includes('train')) return 'training';
  if (text.includes('photo')) return 'photography';
  if (text.includes('relocat') || text.includes('transit')) return 'pet-relocation';
  if (text.includes('aquarium') || text.includes('fish tank')) return 'aquarium-cleaning';
  if (text.includes('walk')) return 'pet-walking';
  return 'pet-grooming';
}

export function getChecklistForServiceType(type) {
  return PET_SERVICE_CHECKLISTS[type] || PET_SERVICE_CHECKLISTS['pet-grooming'];
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export async function preparePetFileForUpload(file) {
  if (!file) throw new Error('Please choose a file.');
  const mime = String(file.type || '').toLowerCase();
  const nameLower = String(file.name || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || nameLower.endsWith('.pdf');
  const isImage = mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(nameLower);

  if (!isPdf && !isImage) {
    throw new Error('Only JPG, PNG, WebP images or PDF files are supported.');
  }

  if (isImage) {
    const fileDataUrl = await compressImageToDataUrl(file, 'proof');
    const b64 = fileDataUrl.split(',')[1] || '';
    const fileSizeBytes = Math.floor((b64.length * 3) / 4);
    return {
      fileDataUrl,
      fileName: file.name || 'pet-certificate.jpg',
      mimeType: fileDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
      fileSizeBytes,
    };
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error('PDF file exceeds the 5 MB limit. Please upload a smaller PDF or photo.');
  }

  const fileDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
    reader.readAsDataURL(file);
  });

  if (!fileDataUrl.startsWith('data:application/pdf;base64,')) {
    throw new Error('Invalid PDF file format.');
  }

  return {
    fileDataUrl,
    fileName: file.name || 'pet-certificate.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: file.size || 0,
  };
}

export function savePendingPetFlow(data) {
  try {
    sessionStorage.setItem(PET_FLOW_STORAGE_KEY, JSON.stringify({ ...data, savedAt: Date.now() }));
  } catch {
    // ignore storage errors
  }
}

export function readPendingPetFlow() {
  try {
    const raw = sessionStorage.getItem(PET_FLOW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > 2 * 60 * 60 * 1000) {
      sessionStorage.removeItem(PET_FLOW_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingPetFlow() {
  try {
    sessionStorage.removeItem(PET_FLOW_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ── API calls ─────────────────────────────────────────────────────────────

export async function fetchPetProfiles() {
  const data = await requestApi('/api/pets/profiles');
  return data.profiles || [];
}

export async function createPetProfile(payload) {
  const data = await requestApi('/api/pets/profiles', { method: 'POST', body: payload });
  return data.profile;
}

export async function updatePetProfile(profileId, payload) {
  const data = await requestApi(`/api/pets/profiles/${encodeURIComponent(profileId)}`, {
    method: 'PUT',
    body: payload,
  });
  return data.profile;
}

export async function setDefaultPetProfile(profileId) {
  const data = await requestApi(`/api/pets/profiles/${encodeURIComponent(profileId)}/default`, {
    method: 'POST',
  });
  return data.profile;
}

export async function deletePetProfile(profileId) {
  return requestApi(`/api/pets/profiles/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
  });
}

export async function fetchPetDocuments(petProfileId) {
  const qs = petProfileId ? `?petProfileId=${encodeURIComponent(petProfileId)}` : '';
  const data = await requestApi(`/api/pets/documents${qs}`);
  return data.documents || [];
}

export async function uploadPetDocument(payload) {
  const data = await requestApi('/api/pets/documents', {
    method: 'POST',
    body: payload,
  });
  return data.document;
}

export async function deletePetDocument(docId) {
  return requestApi(`/api/pets/documents/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
  });
}

export async function attachPetDocsToBooking(bookingId, payload) {
  return requestApi(`/api/pets/bookings/${encodeURIComponent(bookingId)}/attach-documents`, {
    method: 'POST',
    body: payload,
  });
}

export async function verifyPetDocumentOnBooking(bookingId, docId, payload, token) {
  return requestApi(
    `/api/pets/bookings/${encodeURIComponent(bookingId)}/documents/${encodeURIComponent(docId)}/verify`,
    {
      method: 'PATCH',
      body: payload,
      ...(token ? { token } : {}),
    }
  );
}

export async function addPetCareLog(bookingId, payload, token) {
  return requestApi(`/api/pets/bookings/${encodeURIComponent(bookingId)}/care-log`, {
    method: 'POST',
    body: payload,
    ...(token ? { token } : {}),
  });
}

export async function savePetVitals(bookingId, payload, token) {
  return requestApi(`/api/pets/bookings/${encodeURIComponent(bookingId)}/vitals`, {
    method: 'POST',
    body: payload,
    ...(token ? { token } : {}),
  });
}

export async function updatePetChecklist(bookingId, checklist, token) {
  return requestApi(`/api/pets/bookings/${encodeURIComponent(bookingId)}/checklist`, {
    method: 'PATCH',
    body: { checklist },
    ...(token ? { token } : {}),
  });
}
