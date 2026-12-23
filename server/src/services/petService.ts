import crypto from 'node:crypto';
import { BookingStatus, Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import {
  buildSignedCloudinaryRawDownloadUrl,
  isDataImageUrl,
  uploadDocumentToCloudinary,
  uploadImageToCloudinary,
} from './cloudinaryService.js';
import { emitToRoom } from './realtime.js';

export const PET_DOC_TYPES = [
  'VACCINATION',
  'PRESCRIPTION',
  'MEDICAL_REPORT',
  'FITNESS_CERTIFICATE',
  'INSURANCE',
  'OTHER',
] as const;

export type PetDocType = (typeof PET_DOC_TYPES)[number];

export interface PetProfileInput {
  name: string;
  petType: string;
  breed?: string | null;
  age?: string | null;
  weightKg?: number | null;
  gender?: string | null;
  photoDataUrl?: string | null;
  clearPhoto?: boolean;
  temperament?: string | null;
  allergies?: string | null;
  specialNeeds?: string | null;
  feedingNotes?: string | null;
  medicalConditions?: string | null;
  emergencyVetName?: string | null;
  emergencyVetPhone?: string | null;
  isVaccinated?: boolean;
  lastVaccinationDate?: string | null;
  nextVaccinationDueDate?: string | null;
  isDefault?: boolean;
}

export interface PetDocumentSnapshot {
  id: string;
  petProfileId: string | null;
  title: string;
  docType: string;
  fileUrl: string;
  previewUrl?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  issuedDate: string | null;
  expiryDate: string | null;
  notes: string | null;
  status: string;
  verificationNote: string | null;
  verifiedAt: string | null;
  isExpired: boolean;
  dueSoon: boolean;
}

function parseOptionalDate(val?: string | null): Date | null {
  if (!val) return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

function computeDocExpiryFlags(expiryDate: Date | string | null | undefined) {
  if (!expiryDate) return { isExpired: false, dueSoon: false };
  const exp = expiryDate instanceof Date ? expiryDate : new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) return { isExpired: false, dueSoon: false };
  const diffDays = (exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  return {
    isExpired: diffDays < 0,
    dueSoon: diffDays >= 0 && diffDays <= 30,
  };
}

function signDocumentAccess(docId: string, expUnix: number): string {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`petdoc:${docId}:${expUnix}`)
    .digest('hex');
}

export function buildPetDocumentPreviewUrl(docId: string): string {
  const expUnix = Math.floor(Date.now() / 1000) + 60 * 60 * 6; // 6 hours
  const sig = signDocumentAccess(docId, expUnix);
  return `/api/pets/documents/${encodeURIComponent(docId)}/file?exp=${expUnix}&sig=${sig}`;
}

export function verifyPetDocumentPreviewToken(docId: string, expStr: string, sig: string): boolean {
  const expUnix = Number(expStr);
  if (!Number.isFinite(expUnix) || expUnix < Math.floor(Date.now() / 1000)) return false;
  if (!sig || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  const expected = signDocumentAccess(docId, expUnix);
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

function serializeDocument(doc: {
  id: string;
  petProfileId: string | null;
  title: string;
  docType: string;
  fileUrl: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  issuedDate: Date | null;
  expiryDate: Date | null;
  notes: string | null;
  status: string;
  verificationNote: string | null;
  verifiedAt: Date | null;
  createdAt?: Date;
}): PetDocumentSnapshot & { createdAt?: string } {
  const { isExpired, dueSoon } = computeDocExpiryFlags(doc.expiryDate);
  const isPdf = String(doc.mimeType || '').toLowerCase() === 'application/pdf';
  return {
    id: doc.id,
    petProfileId: doc.petProfileId,
    title: doc.title,
    docType: doc.docType,
    fileUrl: doc.fileUrl,
    previewUrl: isPdf ? buildPetDocumentPreviewUrl(doc.id) : doc.fileUrl,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    issuedDate: doc.issuedDate ? doc.issuedDate.toISOString() : null,
    expiryDate: doc.expiryDate ? doc.expiryDate.toISOString() : null,
    notes: doc.notes,
    status: isExpired && doc.status !== 'VERIFIED_BY_WORKER' ? 'EXPIRED' : doc.status,
    verificationNote: doc.verificationNote,
    verifiedAt: doc.verifiedAt ? doc.verifiedAt.toISOString() : null,
    isExpired,
    dueSoon,
    ...(doc.createdAt ? { createdAt: doc.createdAt.toISOString() } : {}),
  };
}

export async function fetchPetDocumentStreamData(docId: string) {
  const doc = await prisma.petHealthDocument.findUnique({ where: { id: docId } });
  if (!doc) {
    throw new AppError(404, 'Pet document not found.', 'PET_DOC_NOT_FOUND');
  }

  const safeName = (doc.fileName || 'certificate').replace(/["\r\n]/g, '_');

  if (doc.fileUrl.startsWith('data:')) {
    const match = doc.fileUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new AppError(400, 'Corrupt stored document.', 'CORRUPT_DOCUMENT');
    return {
      buffer: Buffer.from(match[2], 'base64'),
      mimeType: doc.mimeType || match[1],
      fileName: safeName,
    };
  }

  const isPdf = String(doc.mimeType || '').toLowerCase() === 'application/pdf';
  const fetchUrl = isPdf
    ? buildSignedCloudinaryRawDownloadUrl(doc.fileUrl) || doc.fileUrl
    : doc.fileUrl;

  const response = await fetch(fetchUrl);
  if (!response.ok) {
    throw new AppError(502, `Could not retrieve document from storage (${response.status}).`, 'STORAGE_FETCH_FAILED');
  }
  const arrayBuf = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    mimeType: doc.mimeType || response.headers.get('content-type') || 'application/octet-stream',
    fileName: safeName,
  };
}

function serializeProfile(profile: any) {
  const { isExpired, dueSoon } = computeDocExpiryFlags(profile.nextVaccinationDueDate);
  let vaccinationStatus: 'VACCINATED' | 'DUE_SOON' | 'OVERDUE' | 'UNVACCINATED' = 'UNVACCINATED';
  if (profile.isVaccinated) {
    vaccinationStatus = isExpired ? 'OVERDUE' : dueSoon ? 'DUE_SOON' : 'VACCINATED';
  }
  return {
    id: profile.id,
    ownerId: profile.ownerId,
    name: profile.name,
    petType: profile.petType,
    breed: profile.breed || '',
    age: profile.age || '',
    weightKg: profile.weightKg ?? null,
    gender: profile.gender || '',
    photoUrl: profile.photoUrl || null,
    temperament: profile.temperament || '',
    allergies: profile.allergies || '',
    specialNeeds: profile.specialNeeds || '',
    feedingNotes: profile.feedingNotes || '',
    medicalConditions: profile.medicalConditions || '',
    emergencyVetName: profile.emergencyVetName || '',
    emergencyVetPhone: profile.emergencyVetPhone || '',
    isVaccinated: Boolean(profile.isVaccinated),
    lastVaccinationDate: profile.lastVaccinationDate
      ? profile.lastVaccinationDate.toISOString()
      : null,
    nextVaccinationDueDate: profile.nextVaccinationDueDate
      ? profile.nextVaccinationDueDate.toISOString()
      : null,
    vaccinationStatus,
    isDefault: Boolean(profile.isDefault),
    documentCount: profile._count?.documents ?? 0,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

function sanitizeOptionalText(val?: string | null): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function resolvePetPhotoUrl(
  ownerId: string,
  photoDataUrl?: string | null,
  clearPhoto?: boolean,
  existingUrl?: string | null
): Promise<string | null> {
  if (clearPhoto) return null;
  if (!photoDataUrl) return existingUrl ?? null;
  const trimmed = photoDataUrl.trim();
  if (!trimmed) return existingUrl ?? null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!isDataImageUrl(trimmed)) {
    throw new AppError(400, 'Pet photo must be a JPG, PNG, or WebP image.', 'INVALID_PET_PHOTO');
  }
  const uploaded = await uploadImageToCloudinary(
    trimmed,
    `pet-photos/${ownerId.slice(0, 8)}`,
    `pet_${ownerId.slice(0, 8)}_${Date.now()}`
  );
  return uploaded.url;
}

export async function listPetProfiles(ownerId: string) {
  const profiles = await prisma.petProfile.findMany({
    where: { ownerId },
    include: { _count: { select: { documents: true } } },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return profiles.map(serializeProfile);
}

export async function createPetProfile(ownerId: string, input: PetProfileInput) {
  const existingCount = await prisma.petProfile.count({ where: { ownerId } });
  const shouldBeDefault = existingCount === 0 || Boolean(input.isDefault);
  const photoUrl = await resolvePetPhotoUrl(ownerId, input.photoDataUrl, false, null);

  const created = await prisma.$transaction(async (tx) => {
    if (shouldBeDefault) {
      await tx.petProfile.updateMany({ where: { ownerId }, data: { isDefault: false } });
    }
    return tx.petProfile.create({
      data: {
        ownerId,
        name: input.name.trim(),
        petType: input.petType.trim() || 'Dog',
        breed: sanitizeOptionalText(input.breed),
        age: sanitizeOptionalText(input.age),
        weightKg: input.weightKg !== undefined && input.weightKg !== null ? Number(input.weightKg) : null,
        gender: sanitizeOptionalText(input.gender),
        photoUrl,
        temperament: sanitizeOptionalText(input.temperament),
        allergies: sanitizeOptionalText(input.allergies),
        specialNeeds: sanitizeOptionalText(input.specialNeeds),
        feedingNotes: sanitizeOptionalText(input.feedingNotes),
        medicalConditions: sanitizeOptionalText(input.medicalConditions),
        emergencyVetName: sanitizeOptionalText(input.emergencyVetName),
        emergencyVetPhone: sanitizeOptionalText(input.emergencyVetPhone),
        isVaccinated: Boolean(input.isVaccinated),
        lastVaccinationDate: parseOptionalDate(input.lastVaccinationDate),
        nextVaccinationDueDate: parseOptionalDate(input.nextVaccinationDueDate),
        isDefault: shouldBeDefault,
      },
      include: { _count: { select: { documents: true } } },
    });
  });

  return serializeProfile(created);
}

export async function updatePetProfile(ownerId: string, profileId: string, input: PetProfileInput) {
  const existing = await prisma.petProfile.findUnique({ where: { id: profileId } });
  if (!existing || existing.ownerId !== ownerId) {
    throw new AppError(404, 'Pet profile not found.', 'PET_NOT_FOUND');
  }

  const photoUrl = await resolvePetPhotoUrl(
    ownerId,
    input.photoDataUrl,
    input.clearPhoto,
    existing.photoUrl
  );

  const updated = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.petProfile.updateMany({
        where: { ownerId, id: { not: profileId } },
        data: { isDefault: false },
      });
    }
    return tx.petProfile.update({
      where: { id: profileId },
      data: {
        name: input.name.trim(),
        petType: input.petType.trim() || existing.petType,
        breed: sanitizeOptionalText(input.breed),
        age: sanitizeOptionalText(input.age),
        weightKg: input.weightKg !== undefined && input.weightKg !== null ? Number(input.weightKg) : null,
        gender: sanitizeOptionalText(input.gender),
        photoUrl,
        temperament: sanitizeOptionalText(input.temperament),
        allergies: sanitizeOptionalText(input.allergies),
        specialNeeds: sanitizeOptionalText(input.specialNeeds),
        feedingNotes: sanitizeOptionalText(input.feedingNotes),
        medicalConditions: sanitizeOptionalText(input.medicalConditions),
        emergencyVetName: sanitizeOptionalText(input.emergencyVetName),
        emergencyVetPhone: sanitizeOptionalText(input.emergencyVetPhone),
        isVaccinated: Boolean(input.isVaccinated),
        lastVaccinationDate: parseOptionalDate(input.lastVaccinationDate),
        nextVaccinationDueDate: parseOptionalDate(input.nextVaccinationDueDate),
        ...(input.isDefault ? { isDefault: true } : {}),
      },
      include: { _count: { select: { documents: true } } },
    });
  });

  return serializeProfile(updated);
}

export async function setDefaultPetProfile(ownerId: string, profileId: string) {
  const existing = await prisma.petProfile.findUnique({ where: { id: profileId } });
  if (!existing || existing.ownerId !== ownerId) {
    throw new AppError(404, 'Pet profile not found.', 'PET_NOT_FOUND');
  }
  const updated = await prisma.$transaction(async (tx) => {
    await tx.petProfile.updateMany({ where: { ownerId }, data: { isDefault: false } });
    return tx.petProfile.update({
      where: { id: profileId },
      data: { isDefault: true },
      include: { _count: { select: { documents: true } } },
    });
  });
  return serializeProfile(updated);
}

export async function deletePetProfile(ownerId: string, profileId: string) {
  const existing = await prisma.petProfile.findUnique({ where: { id: profileId } });
  if (!existing || existing.ownerId !== ownerId) {
    throw new AppError(404, 'Pet profile not found.', 'PET_NOT_FOUND');
  }
  await prisma.$transaction(async (tx) => {
    await tx.petProfile.delete({ where: { id: profileId } });
    if (existing.isDefault) {
      const nextPet = await tx.petProfile.findFirst({
        where: { ownerId },
        orderBy: { createdAt: 'asc' },
      });
      if (nextPet) {
        await tx.petProfile.update({ where: { id: nextPet.id }, data: { isDefault: true } });
      }
    }
  });
  return { ok: true, deletedId: profileId };
}

export async function listPetDocuments(ownerId: string, petProfileId?: string | null) {
  const where: Prisma.PetHealthDocumentWhereInput = { ownerId };
  if (petProfileId) {
    where.OR = [{ petProfileId }, { petProfileId: null }];
  }
  const docs = await prisma.petHealthDocument.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });
  return docs.map(serializeDocument);
}

export async function uploadPetDocument(
  ownerId: string,
  input: {
    petProfileId?: string | null;
    title: string;
    docType: PetDocType;
    fileDataUrl: string;
    fileName: string;
    issuedDate?: string | null;
    expiryDate?: string | null;
    notes?: string | null;
  }
) {
  let targetPetId: string | null = null;
  if (input.petProfileId) {
    const pet = await prisma.petProfile.findUnique({ where: { id: input.petProfileId } });
    if (!pet || pet.ownerId !== ownerId) {
      throw new AppError(404, 'Selected pet profile not found.', 'PET_NOT_FOUND');
    }
    targetPetId = pet.id;
  }

  let uploaded;
  try {
    uploaded = await uploadDocumentToCloudinary(
      input.fileDataUrl,
      `pet-documents/${ownerId.slice(0, 8)}`,
      `petdoc_${ownerId.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
    );
  } catch (err: any) {
    throw new AppError(400, err?.message || 'Could not upload pet document.', 'DOCUMENT_UPLOAD_FAILED');
  }

  const issuedDate = parseOptionalDate(input.issuedDate);
  const expiryDate = parseOptionalDate(input.expiryDate);
  const { isExpired } = computeDocExpiryFlags(expiryDate);

  const created = await prisma.$transaction(async (tx) => {
    const doc = await tx.petHealthDocument.create({
      data: {
        ownerId,
        petProfileId: targetPetId,
        title: input.title.trim(),
        docType: input.docType,
        fileUrl: uploaded.url,
        fileName: input.fileName.trim().slice(0, 180) || 'certificate',
        mimeType: uploaded.mimeType,
        fileSizeBytes: uploaded.fileSizeBytes,
        issuedDate,
        expiryDate,
        notes: sanitizeOptionalText(input.notes),
        status: isExpired ? 'EXPIRED' : 'UPLOADED',
      },
    });

    if (targetPetId && input.docType === 'VACCINATION') {
      const petUpdate: Prisma.PetProfileUpdateInput = { isVaccinated: true };
      if (issuedDate) petUpdate.lastVaccinationDate = issuedDate;
      if (expiryDate) petUpdate.nextVaccinationDueDate = expiryDate;
      await tx.petProfile.update({ where: { id: targetPetId }, data: petUpdate });
    }

    return doc;
  });

  return serializeDocument(created);
}

export async function deletePetDocument(ownerId: string, docId: string) {
  const existing = await prisma.petHealthDocument.findUnique({ where: { id: docId } });
  if (!existing || existing.ownerId !== ownerId) {
    throw new AppError(404, 'Pet document not found.', 'PET_DOC_NOT_FOUND');
  }
  await prisma.petHealthDocument.delete({ where: { id: docId } });
  return { ok: true, deletedId: docId };
}

/**
 * Enriches `Booking.serviceRequirements` for `pet-services` bookings with
 * authoritative PetProfile & PetHealthDocument snapshots from PostgreSQL.
 */
export async function enrichPetBookingRequirements(
  customerId: string,
  rawRequirements: Record<string, unknown> | undefined,
  categorySlug: string
): Promise<Record<string, unknown>> {
  const reqObj = { ...(rawRequirements || {}) };
  if (categorySlug !== 'pet-services') {
    return reqObj;
  }

  const requestedPetId =
    typeof reqObj.petProfileId === 'string' && reqObj.petProfileId.trim()
      ? reqObj.petProfileId.trim()
      : null;

  let pet = null;
  if (requestedPetId) {
    pet = await prisma.petProfile.findFirst({
      where: { id: requestedPetId, ownerId: customerId },
    });
  } else if (!reqObj.skipAutoPetProfile) {
    pet = await prisma.petProfile.findFirst({
      where: { ownerId: customerId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  if (pet) {
    reqObj.petProfileId = pet.id;
    reqObj.petName = (typeof reqObj.petName === 'string' && reqObj.petName.trim()) || pet.name;
    reqObj.petType = (typeof reqObj.petType === 'string' && reqObj.petType.trim()) || pet.petType;
    reqObj.petBreed =
      (typeof reqObj.petBreed === 'string' && reqObj.petBreed.trim()) || pet.breed || '';
    reqObj.petAge =
      (typeof reqObj.petAge === 'string' && reqObj.petAge.trim()) || pet.age || '';
    reqObj.petWeightKg =
      reqObj.petWeightKg !== undefined && reqObj.petWeightKg !== '' && reqObj.petWeightKg !== null
        ? Number(reqObj.petWeightKg)
        : pet.weightKg ?? null;
    reqObj.petGender =
      (typeof reqObj.petGender === 'string' && reqObj.petGender.trim()) || pet.gender || '';
    reqObj.petPhotoUrl = pet.photoUrl || null;
    reqObj.temperament =
      (typeof reqObj.temperament === 'string' && reqObj.temperament.trim()) ||
      pet.temperament ||
      '';
    reqObj.allergies =
      (typeof reqObj.allergies === 'string' && reqObj.allergies.trim()) || pet.allergies || '';
    reqObj.specialNeeds =
      (typeof reqObj.specialNeeds === 'string' && reqObj.specialNeeds.trim()) ||
      pet.specialNeeds ||
      '';
    reqObj.feedingNotes =
      (typeof reqObj.feedingNotes === 'string' && reqObj.feedingNotes.trim()) ||
      pet.feedingNotes ||
      '';
    reqObj.medicalConditions =
      (typeof reqObj.medicalConditions === 'string' && reqObj.medicalConditions.trim()) ||
      pet.medicalConditions ||
      '';
    reqObj.emergencyVetName =
      (typeof reqObj.emergencyVetName === 'string' && reqObj.emergencyVetName.trim()) ||
      pet.emergencyVetName ||
      '';
    reqObj.emergencyVetPhone =
      (typeof reqObj.emergencyVetPhone === 'string' && reqObj.emergencyVetPhone.trim()) ||
      pet.emergencyVetPhone ||
      '';
    reqObj.isVaccinated =
      typeof reqObj.isVaccinated === 'boolean' ? reqObj.isVaccinated : Boolean(pet.isVaccinated);
    reqObj.lastVaccinationDate = pet.lastVaccinationDate
      ? pet.lastVaccinationDate.toISOString()
      : null;
    reqObj.nextVaccinationDueDate = pet.nextVaccinationDueDate
      ? pet.nextVaccinationDueDate.toISOString()
      : null;
  }

  // Strip untrusted client-supplied petDocuments and rebuild strictly from DB
  const requestedDocIds = Array.isArray(reqObj.documentIds)
    ? reqObj.documentIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : null;
  delete reqObj.petDocuments;

  let docs: any[] = [];
  if (requestedDocIds && requestedDocIds.length > 0) {
    docs = await prisma.petHealthDocument.findMany({
      where: {
        ownerId: customerId,
        id: { in: requestedDocIds },
      },
      orderBy: { createdAt: 'desc' },
    });
  } else if (requestedDocIds === null && reqObj.attachAllPetDocs !== false) {
    docs = await prisma.petHealthDocument.findMany({
      where: {
        ownerId: customerId,
        ...(pet ? { OR: [{ petProfileId: pet.id }, { petProfileId: null }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  reqObj.petDocuments = docs.map(serializeDocument);
  reqObj.documentIds = docs.map((d) => d.id);
  delete reqObj.skipAutoPetProfile;
  delete reqObj.attachAllPetDocs;
  return reqObj;
}

/**
 * Returns a privacy-safe pet summary for unaccepted worker requests (popups & Pending tab).
 * Never exposes owner/vet phone numbers or raw document URLs before worker accepts.
 */
export function buildPetSummaryForPendingRequest(
  categorySlug: string | undefined | null,
  serviceRequirements: unknown
) {
  if (categorySlug !== 'pet-services') return null;
  const req = (serviceRequirements as Record<string, unknown> | null) || {};
  const docs = Array.isArray(req.petDocuments) ? req.petDocuments : [];
  const hasAnyPetField = Boolean(req.petName || req.petType || req.petBreed || docs.length > 0);
  if (!hasAnyPetField) return null;

  return {
    petName: typeof req.petName === 'string' ? req.petName : 'Pet',
    petType: typeof req.petType === 'string' ? req.petType : '',
    petBreed: typeof req.petBreed === 'string' ? req.petBreed : '',
    petAge: typeof req.petAge === 'string' ? req.petAge : '',
    petWeightKg: typeof req.petWeightKg === 'number' ? req.petWeightKg : null,
    temperament: typeof req.temperament === 'string' ? req.temperament : '',
    allergies: typeof req.allergies === 'string' ? req.allergies : '',
    specialNeeds: typeof req.specialNeeds === 'string' ? req.specialNeeds : '',
    isVaccinated: Boolean(req.isVaccinated),
    documentCount: docs.length,
    petFlowType: typeof req.petFlowType === 'string' ? req.petFlowType : null,
    petFlowLabel: typeof req.petFlowLabel === 'string' ? req.petFlowLabel : null,
  };
}

/**
 * Batch-refreshes verification status/note on petDocuments inside assigned bookings
 * without creating N+1 queries.
 */
export async function enrichBookingsWithLivePetDocs<T extends { serviceRequirements?: unknown; category?: { slug?: string } }>(
  bookings: T[]
): Promise<T[]> {
  const docIds = new Set<string>();
  for (const b of bookings) {
    if (b.category?.slug !== 'pet-services') continue;
    const req = (b.serviceRequirements as Record<string, unknown> | null) || {};
    if (Array.isArray(req.petDocuments)) {
      for (const d of req.petDocuments) {
        if (d && typeof d === 'object' && typeof (d as any).id === 'string') {
          docIds.add((d as any).id);
        }
      }
    }
  }

  if (docIds.size === 0) return bookings;
  const liveDocs = await prisma.petHealthDocument.findMany({
    where: { id: { in: Array.from(docIds) } },
  });
  const liveMap = new Map(liveDocs.map((d) => [d.id, serializeDocument(d)]));

  return bookings.map((b) => {
    if (b.category?.slug !== 'pet-services') return b;
    const req = (b.serviceRequirements as Record<string, unknown> | null) || null;
    if (!req || !Array.isArray(req.petDocuments)) return b;
    const updatedDocs = req.petDocuments.map((d: any) =>
      d && typeof d.id === 'string' && liveMap.has(d.id) ? liveMap.get(d.id) : d
    );
    return {
      ...b,
      serviceRequirements: { ...req, petDocuments: updatedDocs },
    };
  });
}

async function assertAssignedPetWorker(workerUserId: string, bookingId: string) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: workerUserId },
    include: { user: { select: { fullName: true } } },
  });
  if (!profile) throw new AppError(404, 'Worker profile not found.', 'WORKER_NOT_FOUND');

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { category: true, service: true },
  });
  if (!booking) throw new AppError(404, 'Booking not found.', 'BOOKING_NOT_FOUND');
  if (booking.assignedWorkerId !== profile.id) {
    throw new AppError(403, 'You are not assigned to this booking.', 'FORBIDDEN');
  }
  return { profile, booking };
}

export async function attachDocumentsToPetBooking(
  customerId: string,
  bookingId: string,
  input: { documentIds: string[]; extraPetNotes?: string }
) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      category: true,
      assignedWorker: { select: { userId: true } },
    },
  });
  if (!booking || booking.customerId !== customerId) {
    throw new AppError(404, 'Booking not found.', 'BOOKING_NOT_FOUND');
  }
  if (
    ([BookingStatus.CANCELLED, BookingStatus.NO_WORKER_FOUND] as BookingStatus[]).includes(
      booking.status
    )
  ) {
    throw new AppError(409, 'Cannot update documents on a cancelled or expired booking.', 'INVALID_STATE');
  }

  const docs = await prisma.petHealthDocument.findMany({
    where: { ownerId: customerId, id: { in: input.documentIds } },
    orderBy: { createdAt: 'desc' },
  });
  if (docs.length === 0) {
    throw new AppError(400, 'No valid pet documents found to attach.', 'NO_VALID_DOCS');
  }

  const prevReq = (booking.serviceRequirements as Record<string, unknown> | null) || {};
  const existingDocs = Array.isArray(prevReq.petDocuments)
    ? (prevReq.petDocuments as PetDocumentSnapshot[])
    : [];
  const docMap = new Map<string, PetDocumentSnapshot>();
  for (const d of existingDocs) {
    if (d?.id) docMap.set(d.id, d);
  }
  for (const d of docs) {
    docMap.set(d.id, serializeDocument(d));
  }

  const mergedDocs = Array.from(docMap.values());
  const nextReq: Record<string, unknown> = {
    ...prevReq,
    petDocuments: mergedDocs,
    documentIds: mergedDocs.map((d) => d.id),
    ...(input.extraPetNotes !== undefined ? { specialNeeds: input.extraPetNotes.trim() } : {}),
  };

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: { serviceRequirements: nextReq as Prisma.InputJsonValue },
  });

  if (booking.assignedWorker?.userId) {
    await prisma.notification.create({
      data: {
        userId: booking.assignedWorker.userId,
        type: 'PET_DOCS_UPDATED',
        title: `Pet Certificates Updated (${booking.bookingCode})`,
        message: `Pet parent attached ${docs.length} health certificate(s) for ${String(nextReq.petName || 'the pet')}.`,
        metadata: { bookingId: booking.id },
      },
    });
    emitToRoom(`worker:${booking.assignedWorker.userId}`, 'booking:status_updated', {
      bookingId: booking.id,
      petDocsUpdated: true,
    });
  }
  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    petDocsUpdated: true,
  });

  return { booking: updated, petDocuments: mergedDocs };
}

export async function verifyPetDocumentOnBooking(
  workerUserId: string,
  bookingId: string,
  docId: string,
  input: { status: 'VERIFIED_BY_WORKER' | 'ACTION_REQUIRED'; note?: string }
) {
  const { profile, booking } = await assertAssignedPetWorker(workerUserId, bookingId);
  const reqObj = (booking.serviceRequirements as Record<string, unknown> | null) || {};
  const docs = Array.isArray(reqObj.petDocuments)
    ? (reqObj.petDocuments as PetDocumentSnapshot[])
    : [];
  const docIndex = docs.findIndex((d) => d?.id === docId);
  if (docIndex === -1) {
    throw new AppError(404, 'Certificate is not attached to this booking.', 'PET_DOC_NOT_FOUND');
  }

  const now = new Date();
  const cleanNote = sanitizeOptionalText(input.note);

  const dbDoc = await prisma.petHealthDocument.findUnique({ where: { id: docId } });
  if (dbDoc) {
    await prisma.petHealthDocument.update({
      where: { id: docId },
      data: {
        status: input.status,
        verificationNote: cleanNote,
        verifiedByWorkerId: profile.id,
        verifiedAt: now,
      },
    });
  }

  const nextDocs = docs.map((d) =>
    d.id === docId
      ? {
          ...d,
          status: input.status,
          verificationNote: cleanNote,
          verifiedAt: now.toISOString(),
        }
      : d
  );

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      serviceRequirements: { ...reqObj, petDocuments: nextDocs } as unknown as Prisma.InputJsonValue,
    },
  });

  await prisma.notification.create({
    data: {
      userId: booking.customerId,
      type: input.status === 'VERIFIED_BY_WORKER' ? 'PET_DOC_VERIFIED' : 'PET_DOC_FLAGGED',
      title:
        input.status === 'VERIFIED_BY_WORKER'
          ? `Certificate Verified: ${docs[docIndex].title}`
          : `Certificate Needs Attention: ${docs[docIndex].title}`,
      message:
        input.status === 'VERIFIED_BY_WORKER'
          ? `${profile.user.fullName} verified your pet document for ${booking.bookingCode}.`
          : `${profile.user.fullName} flagged "${docs[docIndex].title}"${cleanNote ? `: ${cleanNote}` : '.'}`,
      metadata: { bookingId: booking.id, docId, status: input.status },
    },
  });

  emitToRoom(`user:${booking.customerId}`, 'booking:status_updated', {
    bookingId: booking.id,
    petDocVerified: { docId, status: input.status, note: cleanNote },
  });
  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    petDocVerified: { docId, status: input.status, note: cleanNote },
  });

  return { ok: true, petDocuments: nextDocs };
}

export async function addPetCareLog(
  workerUserId: string,
  bookingId: string,
  input: {
    category: 'WALK' | 'MEAL_WATER' | 'GROOMING' | 'MEDICATION' | 'TRAINING' | 'PHOTO_UPDATE' | 'GENERAL';
    note: string;
    photoDataUrl?: string | null;
  }
) {
  const { profile, booking } = await assertAssignedPetWorker(workerUserId, bookingId);
  let photoUrl: string | null = null;
  if (input.photoDataUrl && input.photoDataUrl.trim()) {
    const trimmed = input.photoDataUrl.trim();
    if (isDataImageUrl(trimmed)) {
      const uploaded = await uploadImageToCloudinary(
        trimmed,
        `pet-care-logs/${booking.id.slice(0, 8)}`,
        `care_${booking.id.slice(0, 8)}_${Date.now()}`
      );
      photoUrl = uploaded.url;
    } else if (/^https?:\/\//i.test(trimmed)) {
      photoUrl = trimmed;
    } else {
      throw new AppError(400, 'Care log photo must be a JPG, PNG, or WebP image.', 'INVALID_IMAGE');
    }
  }

  const prevWf = (booking.workflowState as Record<string, unknown> | null) || {};
  const prevLogs = Array.isArray(prevWf.petCareLogs) ? (prevWf.petCareLogs as any[]) : [];

  const newLog = {
    id: crypto.randomUUID(),
    category: input.category,
    note: input.note.trim(),
    photoUrl,
    loggedBy: profile.user.fullName,
    createdAt: new Date().toISOString(),
  };

  const nextLogs = [...prevLogs, newLog];
  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      workflowState: { ...prevWf, petCareLogs: nextLogs } as Prisma.InputJsonValue,
    },
  });

  await prisma.notification.create({
    data: {
      userId: booking.customerId,
      type: 'PET_CARE_UPDATE',
      title: `Pet Care Update (${booking.bookingCode})`,
      message: `${profile.user.fullName}: ${newLog.note}`,
      metadata: { bookingId: booking.id, logId: newLog.id, category: newLog.category },
    },
  });

  emitToRoom(`user:${booking.customerId}`, 'booking:status_updated', {
    bookingId: booking.id,
    petCareLogAdded: newLog,
  });
  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    petCareLogAdded: newLog,
  });

  return { log: newLog, petCareLogs: nextLogs };
}

export async function savePetVitals(
  workerUserId: string,
  bookingId: string,
  input: {
    weightKg?: number | null;
    temperatureC?: string | null;
    heartRateBpm?: string | null;
    coatCondition?: string | null;
    earCondition?: string | null;
    nailCondition?: string | null;
    hydrationStatus?: string | null;
    behaviorNote?: string | null;
    advice?: string | null;
    nextVaccineDueDate?: string | null;
    syncToProfile?: boolean;
  }
) {
  const { profile, booking } = await assertAssignedPetWorker(workerUserId, bookingId);
  const prevWf = (booking.workflowState as Record<string, unknown> | null) || {};
  const reqObj = (booking.serviceRequirements as Record<string, unknown> | null) || {};

  const vitals = {
    weightKg: input.weightKg !== undefined && input.weightKg !== null ? Number(input.weightKg) : null,
    temperatureC: sanitizeOptionalText(input.temperatureC),
    heartRateBpm: sanitizeOptionalText(input.heartRateBpm),
    coatCondition: sanitizeOptionalText(input.coatCondition),
    earCondition: sanitizeOptionalText(input.earCondition),
    nailCondition: sanitizeOptionalText(input.nailCondition),
    hydrationStatus: sanitizeOptionalText(input.hydrationStatus),
    behaviorNote: sanitizeOptionalText(input.behaviorNote),
    advice: sanitizeOptionalText(input.advice),
    nextVaccineDueDate: input.nextVaccineDueDate || null,
    recordedBy: profile.user.fullName,
    recordedAt: new Date().toISOString(),
  };

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      workflowState: { ...prevWf, petVitals: vitals } as Prisma.InputJsonValue,
    },
  });

  if (input.syncToProfile && typeof reqObj.petProfileId === 'string') {
    const pet = await prisma.petProfile.findFirst({
      where: { id: reqObj.petProfileId, ownerId: booking.customerId },
    });
    if (pet) {
      const petUpdate: Prisma.PetProfileUpdateInput = {};
      if (vitals.weightKg !== null && Number.isFinite(vitals.weightKg)) {
        petUpdate.weightKg = vitals.weightKg;
      }
      const due = parseOptionalDate(vitals.nextVaccineDueDate);
      if (due) {
        petUpdate.nextVaccinationDueDate = due;
        petUpdate.isVaccinated = true;
      }
      if (Object.keys(petUpdate).length > 0) {
        await prisma.petProfile.update({ where: { id: pet.id }, data: petUpdate });
      }
    }
  }

  emitToRoom(`user:${booking.customerId}`, 'booking:status_updated', {
    bookingId: booking.id,
    petVitalsUpdated: vitals,
  });
  emitToRoom(`booking:${booking.id}`, 'booking:status_updated', {
    bookingId: booking.id,
    petVitalsUpdated: vitals,
  });

  return { petVitals: vitals };
}

export async function updatePetChecklist(
  workerUserId: string,
  bookingId: string,
  checklist: Record<string, boolean>
) {
  const { booking } = await assertAssignedPetWorker(workerUserId, bookingId);
  const prevWf = (booking.workflowState as Record<string, unknown> | null) || {};
  const merged = {
    ...((prevWf.serviceChecklist as Record<string, boolean> | undefined) || {}),
    ...checklist,
  };
  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      workflowState: { ...prevWf, serviceChecklist: merged } as Prisma.InputJsonValue,
    },
  });
  return { serviceChecklist: merged };
}
