import { Router } from 'express';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  PET_DOC_TYPES,
  addPetCareLog,
  attachDocumentsToPetBooking,
  createPetProfile,
  deletePetDocument,
  deletePetProfile,
  fetchPetDocumentStreamData,
  listPetDocuments,
  listPetProfiles,
  savePetVitals,
  setDefaultPetProfile,
  updatePetChecklist,
  updatePetProfile,
  uploadPetDocument,
  verifyPetDocumentOnBooking,
  verifyPetDocumentPreviewToken,
} from '../services/petService.js';
import { AppError } from '../lib/errors.js';
import { env } from '../config/env.js';

export const petRouter = Router();

// Signed inline preview / download proxy for uploaded PDFs & certificates
// (registered before requireAuth so browser <iframe> and new-tab links work cleanly with HMAC exp+sig)
petRouter.get(
  '/documents/:id/file',
  asyncHandler(async (req, res) => {
    const docId = String(req.params.id);
    const exp = typeof req.query.exp === 'string' ? req.query.exp : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    if (!verifyPetDocumentPreviewToken(docId, exp, sig)) {
      throw new AppError(403, 'Document link expired or invalid. Refresh the page and try again.', 'INVALID_DOC_LINK');
    }

    const file = await fetchPetDocumentStreamData(docId);
    const ancestors = ["'self'", ...env.allowedOrigins].join(' ');
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', `frame-ancestors ${ancestors}`);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.buffer);
  })
);

petRouter.use(requireAuth);

const petProfileSchema = z.object({
  name: z.string().trim().min(1, 'Pet name is required').max(80),
  petType: z.string().trim().min(2).max(40).default('Dog'),
  breed: z.string().trim().max(80).nullable().optional(),
  age: z.string().trim().max(40).nullable().optional(),
  weightKg: z.number().min(0.1).max(200).nullable().optional(),
  gender: z.string().trim().max(20).nullable().optional(),
  photoDataUrl: z.string().nullable().optional(),
  clearPhoto: z.boolean().optional(),
  temperament: z.string().trim().max(400).nullable().optional(),
  allergies: z.string().trim().max(400).nullable().optional(),
  specialNeeds: z.string().trim().max(500).nullable().optional(),
  feedingNotes: z.string().trim().max(500).nullable().optional(),
  medicalConditions: z.string().trim().max(500).nullable().optional(),
  emergencyVetName: z.string().trim().max(120).nullable().optional(),
  emergencyVetPhone: z.string().trim().max(30).nullable().optional(),
  isVaccinated: z.boolean().optional(),
  lastVaccinationDate: z.string().nullable().optional(),
  nextVaccinationDueDate: z.string().nullable().optional(),
  isDefault: z.boolean().optional(),
});

const uploadDocSchema = z.object({
  petProfileId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2, 'Document title is required').max(120),
  docType: z.enum(PET_DOC_TYPES).default('VACCINATION'),
  fileDataUrl: z.string().min(30, 'Valid file content is required'),
  fileName: z.string().trim().min(1).max(180),
  issuedDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

// Customer Pet Profiles
petRouter.get(
  '/profiles',
  requireRole(UserRole.CUSTOMER, UserRole.B2B, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const profiles = await listPetProfiles(req.auth!.userId);
    res.json({ profiles });
  })
);

petRouter.post(
  '/profiles',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = petProfileSchema.parse(req.body);
    const profile = await createPetProfile(req.auth!.userId, data);
    res.status(201).json({ profile });
  })
);

petRouter.put(
  '/profiles/:id',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = petProfileSchema.parse(req.body);
    const profile = await updatePetProfile(req.auth!.userId, String(req.params.id), data);
    res.json({ profile });
  })
);

petRouter.post(
  '/profiles/:id/default',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const profile = await setDefaultPetProfile(req.auth!.userId, String(req.params.id));
    res.json({ profile });
  })
);

petRouter.delete(
  '/profiles/:id',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const result = await deletePetProfile(req.auth!.userId, String(req.params.id));
    res.json(result);
  })
);

// Customer Health Vault Documents
petRouter.get(
  '/documents',
  requireRole(UserRole.CUSTOMER, UserRole.B2B, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const petProfileId =
      typeof req.query.petProfileId === 'string' && req.query.petProfileId.trim()
        ? req.query.petProfileId.trim()
        : null;
    const documents = await listPetDocuments(req.auth!.userId, petProfileId);
    res.json({ documents });
  })
);

petRouter.post(
  '/documents',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const data = uploadDocSchema.parse(req.body);
    const document = await uploadPetDocument(req.auth!.userId, data);
    res.status(201).json({ document });
  })
);

petRouter.delete(
  '/documents/:id',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const result = await deletePetDocument(req.auth!.userId, String(req.params.id));
    res.json(result);
  })
);

// Customer attaches extra docs to an existing pet booking
petRouter.post(
  '/bookings/:bookingId/attach-documents',
  requireRole(UserRole.CUSTOMER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      documentIds: z.array(z.string().uuid()).min(1).max(20),
      extraPetNotes: z.string().trim().max(500).optional(),
    });
    const data = schema.parse(req.body);
    const result = await attachDocumentsToPetBooking(
      req.auth!.userId,
      String(req.params.bookingId),
      data
    );
    res.json(result);
  })
);

// Worker verifies or flags an attached pet certificate
petRouter.patch(
  '/bookings/:bookingId/documents/:docId/verify',
  requireRole(UserRole.WORKER),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      status: z.enum(['VERIFIED_BY_WORKER', 'ACTION_REQUIRED']),
      note: z.string().trim().max(400).optional(),
    });
    const data = schema.parse(req.body);
    const result = await verifyPetDocumentOnBooking(
      req.auth!.userId,
      String(req.params.bookingId),
      String(req.params.docId),
      data
    );
    res.json(result);
  })
);

// Worker logs a live pet care update (optional photo)
petRouter.post(
  '/bookings/:bookingId/care-log',
  requireRole(UserRole.WORKER),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      category: z
        .enum(['WALK', 'MEAL_WATER', 'GROOMING', 'MEDICATION', 'TRAINING', 'PHOTO_UPDATE', 'GENERAL'])
        .default('GENERAL'),
      note: z.string().trim().min(2, 'Please enter a short care update.').max(600),
      photoDataUrl: z.string().nullable().optional(),
    });
    const data = schema.parse(req.body);
    const result = await addPetCareLog(req.auth!.userId, String(req.params.bookingId), data);
    res.status(201).json(result);
  })
);

// Worker saves pet vitals / checkup summary
petRouter.post(
  '/bookings/:bookingId/vitals',
  requireRole(UserRole.WORKER),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      weightKg: z.number().min(0.1).max(200).nullable().optional(),
      temperatureC: z.string().trim().max(20).nullable().optional(),
      heartRateBpm: z.string().trim().max(20).nullable().optional(),
      coatCondition: z.string().trim().max(120).nullable().optional(),
      earCondition: z.string().trim().max(120).nullable().optional(),
      nailCondition: z.string().trim().max(120).nullable().optional(),
      hydrationStatus: z.string().trim().max(80).nullable().optional(),
      behaviorNote: z.string().trim().max(400).nullable().optional(),
      advice: z.string().trim().max(600).nullable().optional(),
      nextVaccineDueDate: z.string().nullable().optional(),
      syncToProfile: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const result = await savePetVitals(req.auth!.userId, String(req.params.bookingId), data);
    res.json(result);
  })
);

// Worker saves service-specific checklist
petRouter.patch(
  '/bookings/:bookingId/checklist',
  requireRole(UserRole.WORKER),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      checklist: z.record(z.string(), z.boolean()),
    });
    const data = schema.parse(req.body);
    const result = await updatePetChecklist(
      req.auth!.userId,
      String(req.params.bookingId),
      data.checklist
    );
    res.json(result);
  })
);
