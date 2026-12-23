import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { forwardGeocodeAddress, reverseGeocodeCoords } from '../services/geoService.js';

export const locationRouter = Router();
const savedAddrCache = new TtlCache<unknown[]>(400);
const ADDR_CACHE_TTL_MS = 30_000;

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
  '/ip-approx',
  asyncHandler(async (_req, res) => {
    const tryFetch = async (url: string) => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4500);
      try {
        const r = await fetch(url, { signal: controller.signal });
        if (!r.ok) return null;
        return await r.json();
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };

    const ipwho = await tryFetch('https://ipwho.is/');
    if (ipwho?.success && typeof ipwho.latitude === 'number' && typeof ipwho.longitude === 'number') {
      return res.json({
        latitude: Number(ipwho.latitude.toFixed(6)),
        longitude: Number(ipwho.longitude.toFixed(6)),
        city: ipwho.city || '',
        state: ipwho.region || '',
        pinCode: ipwho.postal || '',
      });
    }

    const ipapi = await tryFetch('http://ip-api.com/json/?fields=status,lat,lon,city,regionName,zip');
    if (ipapi?.status === 'success' && typeof ipapi.lat === 'number' && typeof ipapi.lon === 'number') {
      return res.json({
        latitude: Number(ipapi.lat.toFixed(6)),
        longitude: Number(ipapi.lon.toFixed(6)),
        city: ipapi.city || '',
        state: ipapi.regionName || '',
        pinCode: ipapi.zip || '',
      });
    }

    throw new AppError(503, 'Network location lookup unavailable', 'IP_GEO_UNAVAILABLE');
  })
);

locationRouter.get(
  '/addresses',
  asyncHandler(async (req, res) => {
    const addresses = await savedAddrCache.getOrSet(
      req.auth!.userId,
      ADDR_CACHE_TTL_MS,
      () =>
        prisma.customerSavedAddress.findMany({
          where: { userId: req.auth!.userId },
          orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        })
    );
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
    savedAddrCache.del(req.auth!.userId);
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
    savedAddrCache.del(req.auth!.userId);
    res.json({ ok: true });
  })
);
