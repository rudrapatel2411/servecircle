import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { forwardGeocodeAddress, reverseGeocodeCoords } from '../services/geoService.js';

export const locationRouter = Router();

locationRouter.use(requireAuth);

locationRouter.post(
  '/reverse-geocode',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    });
    const { latitude, longitude } = schema.parse(req.body);
    const result = await reverseGeocodeCoords(latitude, longitude);
    res.json({ address: result });
  })
);

locationRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 3) {
      throw new AppError(400, 'Enter at least 3 characters to search an address', 'QUERY_TOO_SHORT');
    }
    const results = await forwardGeocodeAddress(q, 5);
    res.json({ results });
  })
);

locationRouter.get(
  '/addresses',
  asyncHandler(async (req, res) => {
    const addresses = await prisma.customerSavedAddress.findMany({
      where: { userId: req.auth!.userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    res.json({ addresses });
  })
);

locationRouter.post(
  '/addresses',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      label: z.string().trim().min(1).max(40).default('Home'),
      houseNumber: z.string().trim().max(80).optional(),
      streetArea: z.string().trim().max(180).optional(),
      city: z.string().trim().min(2).max(80),
      state: z.string().trim().max(80).optional(),
      pinCode: z.string().trim().max(16).optional(),
      landmark: z.string().trim().max(150).optional(),
      formattedAddress: z.string().trim().min(4).max(320),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      isDefault: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const saved = await prisma.customerSavedAddress.create({
      data: {
        userId: req.auth!.userId,
        ...data,
        isDefault: Boolean(data.isDefault),
      },
    });
    res.status(201).json({ address: saved });
  })
);

locationRouter.delete(
  '/addresses/:id',
  asyncHandler(async (req, res) => {
    const deleted = await prisma.customerSavedAddress.deleteMany({
      where: { id: String(req.params.id), userId: req.auth!.userId },
    });
    if (deleted.count === 0) {
      throw new AppError(404, 'Saved address not found', 'NOT_FOUND');
    }
    res.json({ ok: true });
  })
);
