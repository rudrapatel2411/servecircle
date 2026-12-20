import { Router } from 'express';
import { z } from 'zod';
import { AdPlacement, UserRole } from '@prisma/client';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  computeAdPriceQuote,
  createAdvertisement,
  getAdPricingConfig,
  getAdminAdsQueue,
  getMediaFeed,
  getMySubmittedAds,
  getPlatformSpotlightAds,
  getSavedAds,
  getSingleAdById,
  reviewAdvertisement,
  toggleAdSave,
  trackAdMetric,
  updateAdPricingConfig,
} from '../services/adService.js';

export const adRouter = Router();

// Public pricing config & quote calculator
adRouter.get(
  '/pricing',
  asyncHandler(async (_req, res) => {
    const pricing = await getAdPricingConfig();
    res.json({ pricing });
  })
);

adRouter.post(
  '/quote',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      placement: z.nativeEnum(AdPlacement).default(AdPlacement.MEDIA_ONLY),
      durationDays: z.number().int().min(1).max(30),
      targetAllCities: z.boolean().optional().default(false),
    });
    const data = schema.parse(req.body);
    const config = await getAdPricingConfig();
    const quote = computeAdPriceQuote({ ...data, config });
    res.json({ quote, pricing: config });
  })
);

// All authenticated ad feed / spotlight / apply endpoints
adRouter.get(
  '/feed',
  requireAuth,
  asyncHandler(async (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city : req.auth?.city || 'Bhavnagar';
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : undefined;
    const limit = Number(req.query.limit || 6);
    const result = await getMediaFeed({
      userId: req.auth?.userId,
      city,
      category,
      cursor,
      limit,
    });
    res.json(result);
  })
);

adRouter.get(
  '/spotlight',
  requireAuth,
  asyncHandler(async (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city : req.auth?.city || 'Bhavnagar';
    const result = await getPlatformSpotlightAds({
      userId: req.auth?.userId,
      userRole: req.auth?.role,
      city,
    });
    res.json(result);
  })
);

adRouter.get(
  '/saved',
  requireAuth,
  asyncHandler(async (req, res) => {
    const ads = await getSavedAds(req.auth!.userId);
    res.json({ ads });
  })
);

adRouter.get(
  '/my',
  requireAuth,
  asyncHandler(async (req, res) => {
    const ads = await getMySubmittedAds(req.auth!.userId);
    res.json({ ads });
  })
);

// Admin & Manager approval console routes (declared before /:id so Express matches cleanly)
adRouter.get(
  '/admin/queue',
  requireAuth,
  requireRole(UserRole.ADMIN, UserRole.MANAGER),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const city =
      req.auth?.role === UserRole.MANAGER
        ? typeof req.query.city === 'string'
          ? req.query.city
          : req.auth?.city || 'ALL'
        : typeof req.query.city === 'string'
        ? req.query.city
        : 'ALL';
    const result = await getAdminAdsQueue({ status, city });
    res.json(result);
  })
);

adRouter.patch(
  '/admin/:id/review',
  requireAuth,
  requireRole(UserRole.ADMIN, UserRole.MANAGER),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['APPROVE', 'REJECT', 'PAUSE', 'RESUME']),
      rejectionReason: z.string().trim().max(400).optional(),
    });
    const data = schema.parse(req.body);
    const ad = await reviewAdvertisement({
      adId: String(req.params.id),
      reviewerId: req.auth!.userId,
      action: data.action,
      rejectionReason: data.rejectionReason,
    });
    res.json({ ad });
  })
);

adRouter.patch(
  '/admin/pricing',
  requireAuth,
  requireRole(UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      mediaPricePerDay: z.number().int().min(1).max(10000).optional(),
      platformPricePerDay: z.number().int().min(1).max(50000).optional(),
      allCitiesExtraPct: z.number().int().min(0).max(200).optional(),
    });
    const data = schema.parse(req.body);
    const pricing = await updateAdPricingConfig(req.auth!.userId, data);
    res.json({ pricing });
  })
);

adRouter.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const ad = await getSingleAdById(String(req.params.id), req.auth?.userId, req.auth?.role);
    res.json({ ad });
  })
);

adRouter.post(
  '/',
  requireAuth,
  requireRole(UserRole.CUSTOMER, UserRole.WORKER, UserRole.B2B),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(3, 'Title is required (min 3 chars)').max(90),
      description: z.string().trim().min(10, 'Description is required (min 10 chars)').max(800),
      category: z.string().trim().min(2).max(60).default('General'),
      city: z.string().trim().min(2, 'City/location is required').max(80),
      targetAllCities: z.boolean().optional().default(false),
      images: z.array(z.string().trim().min(10).max(2_500_000)).min(1).max(5),
      ctaLabel: z.string().trim().max(30).optional(),
      ctaUrl: z
        .string()
        .trim()
        .max(240)
        .refine(
          (v) => !v || !/^(javascript|data|vbscript):/i.test(v),
          'Invalid URL scheme'
        )
        .optional(),
      placement: z.nativeEnum(AdPlacement).default(AdPlacement.MEDIA_ONLY),
      durationDays: z.number().int().min(1).max(30),
    });
    const data = schema.parse(req.body);
    const ad = await createAdvertisement({
      creatorId: req.auth!.userId,
      creatorRole: req.auth!.role,
      ...data,
    });
    res.status(201).json({ ad });
  })
);

adRouter.post(
  '/:id/save',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await toggleAdSave(String(req.params.id), req.auth!.userId);
    res.json(result);
  })
);

adRouter.post(
  '/:id/track',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      type: z.enum(['VIEW', 'CLICK']),
    });
    const { type } = schema.parse(req.body);
    const result = await trackAdMetric(String(req.params.id), type, req.auth?.userId);
    res.json(result);
  })
);
