import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { asyncHandler, AppError } from '../lib/errors.js';
import { env } from '../config/env.js';
import { getValidatedAuthSession } from '../middleware/auth.js';
import {
  decoratePlanWithCyclePricing,
  evaluateServiceEligibility,
} from '../services/subscriptionService.js';

export const catalogRouter = Router();
const catalogCache = new TtlCache<unknown>(300);
const CATALOG_TTL_MS = 5 * 60_000;

export function invalidateCatalogRouteCache() {
  catalogCache.clear();
}

export async function prewarmCatalogCaches() {
  try {
    await Promise.all([
      catalogCache.getOrSet('categories', CATALOG_TTL_MS, () =>
        prisma.serviceCategory.findMany({
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            skills: {
              where: { isActive: true },
              orderBy: { name: 'asc' },
            },
          },
        })
      ),
      catalogCache.getOrSet('plans_v2', CATALOG_TTL_MS, async () => {
        const rows = await prisma.subscriptionPlan.findMany({
          where: { isActive: true },
          orderBy: { monthlyPriceInr: 'asc' },
        });
        return rows.map(decoratePlanWithCyclePricing);
      }),
      catalogCache.getOrSet('services:all', CATALOG_TTL_MS, () =>
        prisma.serviceCatalogItem.findMany({
          where: { isActive: true },
          include: {
            category: { select: { id: true, slug: true, name: true } },
            requiredSkill: { select: { id: true, slug: true, name: true } },
          },
          orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
        })
      ),
    ]);
  } catch (err) {
    console.warn('[CachePrewarm] Skipped non-fatal error:', err instanceof Error ? err.message : err);
  }
}

async function getOptionalUserId(reqHeader?: string): Promise<string | null> {
  if (!reqHeader || !reqHeader.startsWith('Bearer ')) return null;
  const token = reqHeader.slice(7).trim();
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as { sub: string; jti: string; role: UserRole };
    const session = await getValidatedAuthSession(decoded.jti);
    return session ? session.user.id : null;
  } catch {
    return null;
  }
}

catalogRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await catalogCache.getOrSet('categories', CATALOG_TTL_MS, () =>
      prisma.serviceCategory.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        include: {
          skills: {
            where: { isActive: true },
            orderBy: { name: 'asc' },
          },
        },
      })
    );
    res.set('Cache-Control', 'public, max-age=20, stale-while-revalidate=120');
    res.json({ categories });
  })
);

catalogRouter.get(
  '/centres',
  asyncHandler(async (_req, res) => {
    const centres = await catalogCache.getOrSet('centres', CATALOG_TTL_MS, () =>
      prisma.assessmentCentre.findMany({
        where: { isActive: true },
        orderBy: [{ city: 'asc' }, { name: 'asc' }],
      })
    );
    res.json({ centres });
  })
);

catalogRouter.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const plans = await catalogCache.getOrSet('plans_v2', CATALOG_TTL_MS, async () => {
      const rows = await prisma.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: { monthlyPriceInr: 'asc' },
      });
      return rows.map(decoratePlanWithCyclePricing);
    });
    res.set('Cache-Control', 'public, max-age=20, stale-while-revalidate=120');
    res.json({ plans, isDemoMode: true });
  })
);

catalogRouter.get(
  '/services',
  asyncHandler(async (req, res) => {
    const categorySlug = typeof req.query.categorySlug === 'string' ? req.query.categorySlug : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const cacheKey = `services:${categorySlug || ''}:${search.toLowerCase()}`;

    const loadServices = () =>
      prisma.serviceCatalogItem.findMany({
        where: {
          isActive: true,
          ...(categorySlug ? { category: { slug: categorySlug } } : {}),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { description: { contains: search, mode: 'insensitive' } },
                  { slug: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          category: { select: { id: true, slug: true, name: true } },
          requiredSkill: { select: { id: true, slug: true, name: true } },
        },
        orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      });

    const services = search
      ? await loadServices()
      : await catalogCache.getOrSet(`services:${categorySlug || 'all'}`, CATALOG_TTL_MS, loadServices);

    if (!search) {
      res.set('Cache-Control', 'public, max-age=20, stale-while-revalidate=120');
    } else {
      res.set('Cache-Control', 'no-cache');
    }
    res.json({ services, count: services.length });
  })
);

catalogRouter.get(
  '/services/:slugOrId',
  asyncHandler(async (req, res) => {
    const slugOrId = String(req.params.slugOrId);
    const service = await catalogCache.getOrSet(
      `service_detail:${slugOrId}`,
      CATALOG_TTL_MS,
      () =>
        prisma.serviceCatalogItem.findFirst({
          where: {
            isActive: true,
            OR: [{ slug: slugOrId }, { id: slugOrId }],
          },
          include: {
            category: true,
            requiredSkill: true,
            planEntitlements: {
              include: { plan: { select: { code: true, name: true } } },
            },
          },
        })
    );

    if (!service) {
      throw new AppError(404, 'Service not found', 'SERVICE_NOT_FOUND');
    }

    const userId = await getOptionalUserId(req.headers.authorization);
    let eligibility = null;
    if (userId) {
      eligibility = await evaluateServiceEligibility({
        userId,
        serviceSlugOrId: service.id,
      }).catch(() => null);
    }

    res.json({
      service,
      eligibility,
    });
  })
);
