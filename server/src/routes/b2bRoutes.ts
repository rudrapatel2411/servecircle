import { Router } from 'express';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createB2BContractRequest,
  createB2BSupportTicket,
  createB2BWorkOrder,
  deleteB2BLocation,
  deleteB2BTeamMember,
  getB2BCatalog,
  getB2BClientOverview,
  payB2BInvoice,
  quoteB2BWorkOrder,
  updateB2BOrganizationProfile,
  upsertB2BLocation,
  upsertB2BTeamMember,
} from '../services/b2bService.js';

export const b2bRouter = Router();

b2bRouter.use(requireAuth, requireRole(UserRole.B2B, UserRole.ADMIN));

b2bRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const overview = await getB2BClientOverview(req.auth!.userId);
    res.json(overview);
  })
);

b2bRouter.patch(
  '/organization',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(160),
      orgType: z.string().trim().min(2).max(80).default('Residential Society'),
      gstin: z.string().trim().max(24).optional().nullable(),
      contactName: z.string().trim().min(2).max(120),
      contactPhone: z.string().trim().min(10).max(20),
      contactEmail: z.string().trim().email().optional().nullable(),
      address: z.string().trim().min(4).max(300),
      city: z.string().trim().min(2).max(80).default('Ahmedabad'),
      pincode: z.string().trim().max(12).optional().nullable(),
    });
    const data = schema.parse(req.body);
    const organization = await updateB2BOrganizationProfile(req.auth!.userId, data);
    res.json({ organization });
  })
);

b2bRouter.post(
  '/locations',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      id: z.string().optional(),
      name: z.string().trim().min(2).max(120),
      blockType: z.string().trim().min(2).max(80).default('Residential Tower'),
      unitsCount: z.coerce.number().int().min(1).max(5000).default(48),
      floorInfo: z.string().trim().max(80).optional().nullable(),
      supervisorName: z.string().trim().max(100).optional().nullable(),
      supervisorPhone: z.string().trim().max(20).optional().nullable(),
      address: z.string().trim().max(250).optional().nullable(),
    });
    const data = schema.parse(req.body);
    const location = await upsertB2BLocation(req.auth!.userId, data);
    res.status(201).json({ location });
  })
);

b2bRouter.delete(
  '/locations/:id',
  asyncHandler(async (req, res) => {
    await deleteB2BLocation(req.auth!.userId, String(req.params.id));
    res.json({ ok: true });
  })
);

b2bRouter.post(
  '/team',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      id: z.string().optional(),
      name: z.string().trim().min(2).max(120),
      role: z.string().trim().min(2).max(60).default('Supervisor'),
      phone: z.string().trim().min(10).max(20),
      email: z.string().trim().email().optional().nullable(),
      assignedArea: z.string().trim().max(120).optional().nullable(),
    });
    const data = schema.parse(req.body);
    const member = await upsertB2BTeamMember(req.auth!.userId, data);
    res.status(201).json({ member });
  })
);

b2bRouter.delete(
  '/team/:id',
  asyncHandler(async (req, res) => {
    await deleteB2BTeamMember(req.auth!.userId, String(req.params.id));
    res.json({ ok: true });
  })
);

b2bRouter.post(
  '/contracts',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(3).max(180),
      categoryName: z.string().trim().min(2).max(100).default('Facility Operations'),
      engagementType: z.enum(['MONTHLY_AMC', 'QUARTERLY_AMC', 'ANNUAL_AMC', 'AD_HOC']).default('MONTHLY_AMC'),
      frequency: z.string().trim().min(2).max(80).default('Monthly'),
      workersAllocated: z.coerce.number().int().min(1).max(100).default(2),
      monthlyValueInr: z.coerce.number().int().min(0).max(10000000).default(0),
      startDate: z.string().trim().min(4).max(30),
      endDate: z.string().trim().max(30).optional().nullable(),
      slaTerms: z.string().trim().max(400).optional().nullable(),
      contactName: z.string().trim().min(2).max(120),
      contactPhone: z.string().trim().min(10).max(20),
      locationSummary: z.string().trim().min(2).max(200),
    });
    const data = schema.parse(req.body);
    const contract = await createB2BContractRequest(req.auth!.userId, data);
    res.status(201).json({ contract });
  })
);

b2bRouter.get('/catalog', (_req, res) => {
  res.json(getB2BCatalog());
});

b2bRouter.post(
  '/price-quote',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      serviceId: z.string().trim().max(40).optional().nullable(),
      serviceName: z.string().trim().max(180).optional().nullable(),
      categoryId: z.string().trim().max(80).optional().nullable(),
      workersRequired: z.coerce.number().int().min(1).max(50).default(2),
      engagementType: z.enum(['ONE_TIME', 'MONTHLY_AMC', 'QUARTERLY_AMC']).default('ONE_TIME'),
      urgency: z.enum(['ROUTINE', 'HIGH_PRIORITY', 'EMERGENCY']).default('ROUTINE'),
      timeSlot: z.string().trim().min(1).max(100).default('Morning (09:00 AM - 01:00 PM)'),
      customBaseRateInr: z.coerce.number().min(0).max(10000000).optional(),
    });
    const data = schema.parse(req.body);
    const result = await quoteB2BWorkOrder(req.auth!.userId, data);
    res.json(result);
  })
);

b2bRouter.post(
  '/work-orders',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      locationId: z.string().optional().nullable(),
      serviceId: z.string().trim().max(40).optional().nullable(),
      serviceName: z.string().trim().min(2).max(180),
      categoryId: z.string().trim().max(80).default('general'),
      categoryName: z.string().trim().max(120).default('Facility Operations'),
      engagementType: z.enum(['ONE_TIME', 'MONTHLY_AMC', 'QUARTERLY_AMC']).default('ONE_TIME'),
      locationLabel: z.string().trim().min(2).max(180),
      fullSiteAddress: z.string().trim().min(5).max(320),
      pincode: z.string().trim().max(12).optional().nullable(),
      orgName: z.string().trim().min(2).max(160),
      gstin: z.string().trim().max(24).optional().nullable(),
      contactName: z.string().trim().min(2).max(120),
      contactPhone: z.string().trim().min(10).max(20),
      alternatePhone: z.string().trim().max(20).optional().nullable(),
      executionDate: z.string().trim().min(4).max(30),
      timeSlot: z.string().trim().min(2).max(100),
      urgency: z.enum(['ROUTINE', 'HIGH_PRIORITY', 'EMERGENCY']).default('ROUTINE'),
      workersRequired: z.coerce.number().int().min(1).max(50).default(2),
      basePriceInr: z.coerce.number().int().min(0).max(10000000).optional(),
      accessInstructions: z.string().trim().max(600).optional().nullable(),
    });
    const data = schema.parse(req.body);
    const result = await createB2BWorkOrder(req.auth!.userId, data);
    res.status(201).json(result);
  })
);

b2bRouter.post(
  '/invoices/:id/pay',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      paymentMethod: z.string().trim().min(2).max(60).default('NEFT / Corporate UPI'),
    });
    const data = schema.parse(req.body || {});
    const invoice = await payB2BInvoice(req.auth!.userId, String(req.params.id), data.paymentMethod);
    res.json({ invoice });
  })
);

b2bRouter.post(
  '/support',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      subject: z.string().trim().min(3).max(180),
      category: z.string().trim().max(80).default('Operations'),
      priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
      contactName: z.string().trim().min(2).max(120),
      contactPhone: z.string().trim().min(10).max(20),
      description: z.string().trim().min(5).max(1500),
    });
    const data = schema.parse(req.body);
    const ticket = await createB2BSupportTicket(req.auth!.userId, data);
    res.status(201).json({ ticket });
  })
);
