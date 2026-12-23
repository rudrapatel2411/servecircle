import { UserRole } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { emitToRoom } from './realtime.js';
import {
  B2B_CATEGORIES,
  B2B_SERVICES,
  calculateB2BPriceQuote,
  findB2BCatalogService,
  type B2BEngagementType,
  type B2BUrgency,
} from './b2bCatalog.js';
import { getCommercialConfig } from './configService.js';
import { invalidateWorkerEarningsCache } from './workerPayoutService.js';

function genCode(prefix: string): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${rand}`;
}

export async function ensureOrgForUser(userId: string) {
  let org = await prisma.b2BOrganization.findFirst({
    where: { ownerId: userId },
  });
  if (org) return org;

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found.');
  }

  org = await prisma.b2BOrganization.create({
    data: {
      ownerId: userId,
      name: user.fullName?.includes('Manager')
        ? 'Green Valley Cooperative Housing Society'
        : `${user.fullName || 'Enterprise'} Organization`,
      orgType: 'Residential Society',
      contactName: user.fullName || 'Site Manager',
      contactPhone: user.phone || '9876543210',
      contactEmail: user.email,
      address: user.address || 'Bhavnagar, Gujarat',
      city: user.city || 'Bhavnagar',
      status: 'ACTIVE',
    },
  });
  return org;
}

async function notifyAdmins(params: {
  type: string;
  title: string;
  message: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
}) {
  const managers = await prisma.user.findMany({
    where: { role: UserRole.MANAGER },
    select: { id: true },
  });
  const targetUrl = params.actionUrl || '/manager/b2b';
  if (managers.length > 0) {
    await prisma.notification.createMany({
      data: managers.map((m) => ({
        userId: m.id,
        type: params.type,
        title: params.title,
        message: params.message,
        actionUrl: targetUrl,
        metadata: (params.metadata || {}) as any,
      })),
    });
    for (const m of managers) {
      emitToRoom(`user:${m.id}`, params.type, {
        title: params.title,
        message: params.message,
        actionUrl: targetUrl,
        ...(params.metadata || {}),
      });
    }
  }
}

async function notifyUser(
  userId: string,
  params: { type: string; title: string; message: string; actionUrl?: string; metadata?: Record<string, unknown> }
) {
  await prisma.notification.create({
    data: {
      userId,
      type: params.type,
      title: params.title,
      message: params.message,
      actionUrl: params.actionUrl,
      metadata: (params.metadata || {}) as any,
    },
  });
  emitToRoom(`user:${userId}`, params.type, {
    title: params.title,
    message: params.message,
    actionUrl: params.actionUrl,
    ...(params.metadata || {}),
  });
}

export async function getB2BClientOverview(userId: string) {
  const org = await ensureOrgForUser(userId);
  const [locations, contracts, workOrders, invoices, supportTickets, teamMembers] = await Promise.all([
    prisma.b2BLocation.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: 'desc' } }),
    prisma.b2BContract.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: 'desc' } }),
    prisma.b2BWorkOrder.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: 'desc' },
      include: {
        assignments: {
          include: {
            workerProfile: {
              include: { user: { select: { id: true, fullName: true, phone: true } } },
            },
          },
        },
        invoice: true,
      },
    }),
    prisma.b2BInvoice.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: 'desc' },
      include: { workOrder: { select: { orderCode: true, serviceName: true } } },
    }),
    prisma.b2BSupportTicket.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: 'desc' } }),
    prisma.b2BTeamMember.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: 'desc' } }),
  ]);

  const activeContractsCount = contracts.filter((c) => c.status === 'ACTIVE').length;
  const openOrdersCount = workOrders.filter((w) => ['REQUESTED', 'ASSIGNED', 'IN_PROGRESS'].includes(w.status)).length;
  const completedOrdersCount = workOrders.filter((w) => w.status === 'COMPLETED').length;
  const totalSpentInr = invoices
    .filter((inv) => inv.status === 'PAID')
    .reduce((sum, inv) => sum + inv.totalAmountInr, 0);

  return {
    organization: org,
    kpis: {
      activeContractsCount,
      totalLocations: locations.length,
      openOrdersCount,
      completedOrdersCount,
      totalSpentInr,
      pendingInvoicesCount: invoices.filter((i) => i.status === 'UNPAID').length,
    },
    locations,
    contracts,
    workOrders,
    invoices,
    supportTickets,
    teamMembers,
  };
}

export async function updateB2BOrganizationProfile(
  userId: string,
  input: {
    name: string;
    orgType: string;
    gstin?: string | null;
    contactName: string;
    contactPhone: string;
    contactEmail?: string | null;
    address: string;
    city: string;
    pincode?: string | null;
  }
) {
  const org = await ensureOrgForUser(userId);
  return prisma.b2BOrganization.update({
    where: { id: org.id },
    data: {
      name: input.name,
      orgType: input.orgType,
      gstin: input.gstin || null,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      contactEmail: input.contactEmail || org.contactEmail,
      address: input.address,
      city: input.city,
      pincode: input.pincode || null,
    },
  });
}

export async function upsertB2BLocation(
  userId: string,
  input: {
    id?: string;
    name: string;
    blockType: string;
    unitsCount: number;
    floorInfo?: string | null;
    supervisorName?: string | null;
    supervisorPhone?: string | null;
    address?: string | null;
  }
) {
  const org = await ensureOrgForUser(userId);
  if (input.id) {
    const existing = await prisma.b2BLocation.findFirst({ where: { id: input.id, organizationId: org.id } });
    if (!existing) throw new AppError(404, 'LOCATION_NOT_FOUND', 'B2B site/tower not found.');
    return prisma.b2BLocation.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        blockType: input.blockType,
        unitsCount: input.unitsCount,
        floorInfo: input.floorInfo || null,
        supervisorName: input.supervisorName || null,
        supervisorPhone: input.supervisorPhone || null,
        address: input.address || null,
      },
    });
  }
  return prisma.b2BLocation.create({
    data: {
      organizationId: org.id,
      name: input.name,
      blockType: input.blockType,
      unitsCount: input.unitsCount,
      floorInfo: input.floorInfo || null,
      supervisorName: input.supervisorName || null,
      supervisorPhone: input.supervisorPhone || null,
      address: input.address || null,
    },
  });
}

export async function deleteB2BLocation(userId: string, locationId: string) {
  const org = await ensureOrgForUser(userId);
  const existing = await prisma.b2BLocation.findFirst({ where: { id: locationId, organizationId: org.id } });
  if (!existing) throw new AppError(404, 'LOCATION_NOT_FOUND', 'Location not found.');
  await prisma.b2BLocation.delete({ where: { id: existing.id } });
}

export async function upsertB2BTeamMember(
  userId: string,
  input: {
    id?: string;
    name: string;
    role: string;
    phone: string;
    email?: string | null;
    assignedArea?: string | null;
  }
) {
  const org = await ensureOrgForUser(userId);
  if (input.id) {
    const existing = await prisma.b2BTeamMember.findFirst({ where: { id: input.id, organizationId: org.id } });
    if (!existing) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');
    return prisma.b2BTeamMember.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        role: input.role,
        phone: input.phone,
        email: input.email || null,
        assignedArea: input.assignedArea || null,
      },
    });
  }
  return prisma.b2BTeamMember.create({
    data: {
      organizationId: org.id,
      name: input.name,
      role: input.role,
      phone: input.phone,
      email: input.email || null,
      assignedArea: input.assignedArea || null,
    },
  });
}

export async function deleteB2BTeamMember(userId: string, memberId: string) {
  const org = await ensureOrgForUser(userId);
  const existing = await prisma.b2BTeamMember.findFirst({ where: { id: memberId, organizationId: org.id } });
  if (!existing) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');
  await prisma.b2BTeamMember.delete({ where: { id: existing.id } });
}

export async function createB2BContractRequest(
  userId: string,
  input: {
    title: string;
    categoryName: string;
    engagementType: 'MONTHLY_AMC' | 'QUARTERLY_AMC' | 'ANNUAL_AMC' | 'AD_HOC';
    frequency: string;
    workersAllocated: number;
    monthlyValueInr: number;
    startDate: string;
    endDate?: string | null;
    slaTerms?: string | null;
    contactName: string;
    contactPhone: string;
    locationSummary: string;
  }
) {
  const org = await ensureOrgForUser(userId);
  const contract = await prisma.b2BContract.create({
    data: {
      contractCode: genCode('AMC'),
      organizationId: org.id,
      title: input.title,
      categoryName: input.categoryName,
      engagementType: input.engagementType,
      frequency: input.frequency,
      workersAllocated: input.workersAllocated,
      monthlyValueInr: input.monthlyValueInr,
      startDate: input.startDate,
      endDate: input.endDate || null,
      slaTerms: input.slaTerms || null,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      locationSummary: input.locationSummary,
      status: 'PENDING_APPROVAL',
    },
  });

  await notifyAdmins({
    type: 'b2b:contract_requested',
    title: `New B2B AMC Contract Request (${contract.contractCode})`,
    message: `${org.name} requested "${contract.title}" · POC: ${input.contactName} (${input.contactPhone})`,
    actionUrl: '/manager/b2b?tab=contracts',
    metadata: { contractId: contract.id, contractCode: contract.contractCode, orgName: org.name },
  });

  return contract;
}

export function getB2BCatalog() {
  return {
    categories: B2B_CATEGORIES,
    services: B2B_SERVICES,
  };
}

export async function quoteB2BWorkOrder(
  userId: string,
  input: {
    serviceId?: string | null;
    serviceName?: string | null;
    categoryId?: string | null;
    workersRequired: number;
    engagementType: B2BEngagementType;
    urgency: B2BUrgency;
    timeSlot: string;
    customBaseRateInr?: number;
  }
) {
  const org = await ensureOrgForUser(userId);
  const activeContracts = await prisma.b2BContract.count({
    where: { organizationId: org.id, status: 'ACTIVE' },
  });
  const hasActiveAmc = activeContracts > 0;
  const quote = calculateB2BPriceQuote({
    ...input,
    hasActiveAmc,
  });
  return { hasActiveAmc, quote };
}

export async function createB2BWorkOrder(
  userId: string,
  input: {
    locationId?: string | null;
    serviceId?: string | null;
    serviceName: string;
    categoryId: string;
    categoryName: string;
    engagementType: 'ONE_TIME' | 'MONTHLY_AMC' | 'QUARTERLY_AMC';
    locationLabel: string;
    fullSiteAddress: string;
    pincode?: string | null;
    orgName: string;
    gstin?: string | null;
    contactName: string;
    contactPhone: string;
    alternatePhone?: string | null;
    executionDate: string;
    timeSlot: string;
    urgency: 'ROUTINE' | 'HIGH_PRIORITY' | 'EMERGENCY';
    workersRequired: number;
    basePriceInr?: number;
    accessInstructions?: string | null;
  }
) {
  const org = await ensureOrgForUser(userId);
  const activeContracts = await prisma.b2BContract.count({
    where: { organizationId: org.id, status: 'ACTIVE' },
  });
  const matchedService = findB2BCatalogService(input.serviceId, input.serviceName);
  const matchedCat = B2B_CATEGORIES.find(
    (c) => c.id === (matchedService?.categoryId || input.categoryId)
  );

  const quote = calculateB2BPriceQuote({
    serviceId: matchedService?.id ?? input.serviceId ?? null,
    serviceName: matchedService?.name ?? input.serviceName,
    categoryId: matchedCat?.id ?? input.categoryId,
    workersRequired: input.workersRequired,
    engagementType: input.engagementType,
    urgency: input.urgency,
    timeSlot: input.timeSlot,
    hasActiveAmc: activeContracts > 0,
    customBaseRateInr: input.basePriceInr,
  });

  const resolvedServiceName = matchedService?.name ?? input.serviceName;
  const resolvedCategoryId = matchedCat?.id ?? input.categoryId;
  const resolvedCategoryName = matchedCat?.title ?? input.categoryName;
  const basePriceInr = quote.taxableSubtotalInr;
  const gstAmountInr = quote.gstAmountInr;
  const totalAmountInr = quote.totalAmountInr;

  let contractId: string | null = null;
  let linkedContract = null;
  if (input.engagementType !== 'ONE_TIME') {
    linkedContract = await prisma.b2BContract.create({
      data: {
        contractCode: genCode('AMC'),
        organizationId: org.id,
        title: `${resolvedServiceName} (${input.engagementType.replace('_', ' ')})`,
        categoryName: resolvedCategoryName,
        engagementType: input.engagementType,
        frequency: input.engagementType === 'QUARTERLY_AMC' ? 'Quarterly' : 'Monthly',
        workersAllocated: quote.workersRequested,
        monthlyValueInr: totalAmountInr,
        startDate: input.executionDate,
        contactName: input.contactName,
        contactPhone: input.contactPhone,
        locationSummary: input.locationLabel,
        status: 'PENDING_APPROVAL',
      },
    });
    contractId = linkedContract.id;
  }

  const workOrder = await prisma.b2BWorkOrder.create({
    data: {
      orderCode: genCode('WO'),
      organizationId: org.id,
      locationId: input.locationId || null,
      contractId,
      serviceName: resolvedServiceName,
      categoryId: resolvedCategoryId,
      categoryName: resolvedCategoryName,
      engagementType: input.engagementType,
      locationLabel: input.locationLabel,
      fullSiteAddress: input.fullSiteAddress,
      pincode: input.pincode || null,
      orgNameSnapshot: input.orgName,
      gstinSnapshot: input.gstin || null,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      alternatePhone: input.alternatePhone || null,
      executionDate: input.executionDate,
      timeSlot: input.timeSlot,
      urgency: input.urgency,
      workersRequired: quote.workersRequested,
      basePriceInr,
      gstAmountInr,
      totalAmountInr,
      accessInstructions: input.accessInstructions || null,
      status: 'REQUESTED',
    },
    include: { assignments: true },
  });

  // Update organization contact details if changed
  await prisma.b2BOrganization.update({
    where: { id: org.id },
    data: {
      name: input.orgName,
      gstin: input.gstin || org.gstin,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      address: input.fullSiteAddress,
      pincode: input.pincode || org.pincode,
    },
  });

  await notifyAdmins({
    type: 'b2b:work_order_created',
    title: `New B2B Work Order ${workOrder.orderCode}`,
    message: `${input.orgName} · ${input.serviceName} (${input.workersRequired} workers) · POC: ${input.contactName} (${input.contactPhone})`,
    actionUrl: '/manager/b2b',
    metadata: {
      workOrderId: workOrder.id,
      orderCode: workOrder.orderCode,
      orgName: input.orgName,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      urgency: input.urgency,
    },
  });

  return { workOrder, contract: linkedContract, priceBreakdown: quote };
}

export async function payB2BInvoice(userId: string, invoiceId: string, paymentMethod: string) {
  const org = await ensureOrgForUser(userId);
  const inv = await prisma.b2BInvoice.findFirst({ where: { id: invoiceId, organizationId: org.id } });
  if (!inv) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  if (inv.status === 'PAID') return inv;

  const updated = await prisma.b2BInvoice.update({
    where: { id: inv.id },
    data: { status: 'PAID', paymentMethod, paidAt: new Date() },
  });

  await notifyAdmins({
    type: 'b2b:invoice_paid',
    title: `B2B Invoice Paid (${inv.invoiceNumber})`,
    message: `${org.name} settled ₹${inv.totalAmountInr.toLocaleString('en-IN')} via ${paymentMethod}.`,
    actionUrl: '/manager/b2b?tab=invoices',
    metadata: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber },
  });

  return updated;
}

export async function createB2BSupportTicket(
  userId: string,
  input: {
    subject: string;
    category: string;
    priority: 'NORMAL' | 'HIGH' | 'URGENT';
    contactName: string;
    contactPhone: string;
    description: string;
  }
) {
  const org = await ensureOrgForUser(userId);
  const ticket = await prisma.b2BSupportTicket.create({
    data: {
      ticketCode: genCode('SUP'),
      organizationId: org.id,
      subject: input.subject,
      category: input.category,
      priority: input.priority,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      description: input.description,
      status: 'OPEN',
    },
  });

  await notifyAdmins({
    type: 'b2b:support_ticket_created',
    title: `B2B Support Ticket ${ticket.ticketCode}`,
    message: `${org.name}: ${ticket.subject} · Call ${input.contactName} (${input.contactPhone})`,
    actionUrl: '/manager/b2b',
    metadata: { ticketId: ticket.id, ticketCode: ticket.ticketCode },
  });

  return ticket;
}

// ============================================================================
// ADMIN B2B OPERATIONS
// ============================================================================

export async function getAdminB2BOverview() {
  const [organizations, workOrders, contracts, locations, invoices, supportTickets, workers] = await Promise.all([
    prisma.b2BOrganization.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { id: true, fullName: true, email: true, phone: true } },
        _count: { select: { locations: true, contracts: true, workOrders: true } },
      },
    }),
    prisma.b2BWorkOrder.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        organization: { select: { id: true, name: true, orgType: true, city: true } },
        assignments: {
          include: {
            workerProfile: {
              include: {
                user: { select: { id: true, fullName: true, phone: true } },
              },
            },
          },
        },
        invoice: true,
      },
    }),
    prisma.b2BContract.findMany({
      orderBy: { createdAt: 'desc' },
      include: { organization: { select: { id: true, name: true, contactName: true, contactPhone: true } } },
    }),
    prisma.b2BLocation.findMany({
      orderBy: { createdAt: 'desc' },
      include: { organization: { select: { id: true, name: true } } },
    }),
    prisma.b2BInvoice.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        organization: { select: { id: true, name: true, gstin: true, contactName: true, contactPhone: true } },
        workOrder: { select: { orderCode: true, serviceName: true } },
      },
    }),
    prisma.b2BSupportTicket.findMany({
      orderBy: { createdAt: 'desc' },
      include: { organization: { select: { id: true, name: true } } },
    }),
    prisma.workerProfile.findMany({
      where: { isApprovedWorker: true },
      orderBy: [{ dutyStatus: 'asc' }, { completedBookingsCount: 'desc' }],
      include: {
        user: { select: { id: true, fullName: true, phone: true } },
        approvedSkills: {
          where: { approvalStatus: 'ACTIVE' },
          include: { skill: { select: { name: true, category: { select: { name: true } } } } },
        },
      },
    }),
  ]);

  return {
    organizations,
    workOrders,
    contracts,
    locations,
    invoices,
    supportTickets,
    availableWorkers: workers.map((w) => ({
      id: w.id,
      workerCode: w.workerCode,
      fullName: w.user.fullName,
      phone: w.user.phone,
      city: w.city,
      dutyStatus: w.dutyStatus,
      isOccupied: w.isOccupied,
      skills: w.approvedSkills.map((as) => as.skill.name),
      categories: [...new Set(w.approvedSkills.map((as) => as.skill.category.name))],
    })),
  };
}

export async function reviewB2BContract(
  contractId: string,
  input: { status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'PENDING_APPROVAL'; monthlyValueInr?: number; adminNote?: string }
) {
  const existing = await prisma.b2BContract.findUnique({
    where: { id: contractId },
    include: { organization: true },
  });
  if (!existing) throw new AppError(404, 'CONTRACT_NOT_FOUND', 'B2B contract not found.');

  const updated = await prisma.b2BContract.update({
    where: { id: contractId },
    data: {
      status: input.status,
      monthlyValueInr: input.monthlyValueInr !== undefined ? input.monthlyValueInr : existing.monthlyValueInr,
      adminNote: input.adminNote !== undefined ? input.adminNote : existing.adminNote,
    },
  });

  await notifyUser(existing.organization.ownerId, {
    type: 'b2b:contract_updated',
    title: `AMC Contract ${existing.contractCode} — ${input.status}`,
    message: input.adminNote || `Admin updated your contract "${existing.title}" to ${input.status}.`,
    actionUrl: '/b2b/contracts',
    metadata: { contractId: updated.id, status: updated.status },
  });

  return updated;
}

export async function assignWorkersToWorkOrder(
  workOrderId: string,
  input: { workerProfileIds: string[]; adminNotes?: string }
) {
  const wo = await prisma.b2BWorkOrder.findUnique({
    where: { id: workOrderId },
    include: { organization: true },
  });
  if (!wo) throw new AppError(404, 'WORK_ORDER_NOT_FOUND', 'Work order not found.');

  const uniqueWorkerIds = [...new Set(input.workerProfileIds)].filter(Boolean);
  if (uniqueWorkerIds.length === 0) {
    throw new AppError(400, 'WORKERS_REQUIRED', 'Select at least one verified worker to assign.');
  }

  const workers = await prisma.workerProfile.findMany({
    where: { id: { in: uniqueWorkerIds }, isApprovedWorker: true },
    include: { user: { select: { id: true, fullName: true, phone: true } } },
  });
  if (workers.length === 0) {
    throw new AppError(404, 'NO_VALID_WORKERS', 'No approved workers matched selection.');
  }

  const commercialCfg = await getCommercialConfig();
  const workerShareFactor = Math.max(0.5, 1 - (commercialCfg.defaultCommissionPct ?? 25) / 100);
  const perWorkerPayout = Math.max(
    199,
    Math.round(((wo.basePriceInr || 1500) * workerShareFactor) / workers.length)
  );

  await prisma.$transaction(async (tx) => {
    await tx.b2BWorkOrderAssignment.deleteMany({
      where: { workOrderId: wo.id, status: { in: ['ASSIGNED', 'DECLINED'] } },
    });

    for (let i = 0; i < workers.length; i++) {
      const wp = workers[i];
      await tx.b2BWorkOrderAssignment.upsert({
        where: { workOrderId_workerProfileId: { workOrderId: wo.id, workerProfileId: wp.id } },
        update: {
          roleLabel: i === 0 ? 'Site Lead' : 'Crew Specialist',
          status: 'ASSIGNED',
          payoutInr: perWorkerPayout,
        },
        create: {
          workOrderId: wo.id,
          workerProfileId: wp.id,
          roleLabel: i === 0 ? 'Site Lead' : 'Crew Specialist',
          status: 'ASSIGNED',
          payoutInr: perWorkerPayout,
        },
      });
    }

    await tx.b2BWorkOrder.update({
      where: { id: wo.id },
      data: {
        status: 'ASSIGNED',
        assignedAt: new Date(),
        adminNotes: input.adminNotes !== undefined ? input.adminNotes : wo.adminNotes,
      },
    });
  });

  // Notify each assigned worker in DB + Socket.IO
  for (const wp of workers) {
    await notifyUser(wp.user.id, {
      type: 'b2b:job_assigned',
      title: `New B2B Site Job: ${wo.orderCode}`,
      message: `${wo.orgNameSnapshot} (${wo.locationLabel}) · ${wo.serviceName} · POC: ${wo.contactName} (${wo.contactPhone})`,
      actionUrl: '/worker/jobs',
      metadata: { workOrderId: wo.id, orderCode: wo.orderCode, workerProfileId: wp.id },
    });
    emitToRoom(`worker:${wp.id}`, 'b2b:job_assigned', {
      workOrderId: wo.id,
      orderCode: wo.orderCode,
      orgName: wo.orgNameSnapshot,
      serviceName: wo.serviceName,
      locationLabel: wo.locationLabel,
      contactName: wo.contactName,
      contactPhone: wo.contactPhone,
    });
  }

  // Notify B2B client
  const workerNames = workers.map((w) => w.user.fullName).join(', ');
  await notifyUser(wo.organization.ownerId, {
    type: 'b2b:work_order_updated',
    title: `Crew Assigned for ${wo.orderCode}`,
    message: `${workers.length} verified specialist(s) assigned: ${workerNames}.`,
    actionUrl: '/b2b/history',
    metadata: { workOrderId: wo.id, status: 'ASSIGNED' },
  });

  return prisma.b2BWorkOrder.findUnique({
    where: { id: wo.id },
    include: {
      assignments: {
        include: { workerProfile: { include: { user: { select: { id: true, fullName: true, phone: true } } } } },
      },
    },
  });
}

async function ensureWorkOrderInvoice(woId: string) {
  const wo = await prisma.b2BWorkOrder.findUnique({ where: { id: woId } });
  if (!wo) return null;
  const existing = await prisma.b2BInvoice.findUnique({ where: { workOrderId: wo.id } });
  if (existing) return existing;

  const subtotal = wo.basePriceInr > 0 ? wo.basePriceInr : 1500;
  const gst = wo.gstAmountInr > 0 ? wo.gstAmountInr : Math.round(subtotal * 0.18);
  const total = wo.totalAmountInr > 0 ? wo.totalAmountInr : subtotal + gst;
  const due = new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);

  return prisma.b2BInvoice.create({
    data: {
      invoiceNumber: genCode('INV-B2B'),
      organizationId: wo.organizationId,
      workOrderId: wo.id,
      contractId: wo.contractId,
      title: `${wo.serviceName} (${wo.locationLabel})`,
      subtotalInr: subtotal,
      gstAmountInr: gst,
      totalAmountInr: total,
      dueDate: due,
      status: 'UNPAID',
    },
  });
}

export async function updateAdminB2BWorkOrderStatus(
  workOrderId: string,
  input: { status: 'REQUESTED' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; adminNotes?: string }
) {
  const existing = await prisma.b2BWorkOrder.findUnique({
    where: { id: workOrderId },
    include: { organization: true },
  });
  if (!existing) throw new AppError(404, 'WORK_ORDER_NOT_FOUND', 'Work order not found.');

  const updated = await prisma.b2BWorkOrder.update({
    where: { id: workOrderId },
    data: {
      status: input.status,
      adminNotes: input.adminNotes !== undefined ? input.adminNotes : existing.adminNotes,
      startedAt: input.status === 'IN_PROGRESS' && !existing.startedAt ? new Date() : existing.startedAt,
      completedAt: input.status === 'COMPLETED' ? new Date() : existing.completedAt,
    },
  });

  if (input.status === 'COMPLETED') {
    const affectedAssignments = await prisma.b2BWorkOrderAssignment.findMany({
      where: { workOrderId, status: { not: 'DECLINED' } },
      select: { workerProfileId: true },
    });
    await prisma.b2BWorkOrderAssignment.updateMany({
      where: { workOrderId, status: { not: 'DECLINED' } },
      data: { status: 'COMPLETED' },
    });
    for (const a of affectedAssignments) {
      invalidateWorkerEarningsCache(a.workerProfileId);
    }
    await ensureWorkOrderInvoice(workOrderId);
  }

  await notifyUser(existing.organization.ownerId, {
    type: 'b2b:work_order_updated',
    title: `Work Order ${existing.orderCode} — ${input.status}`,
    message: input.adminNotes || `Status updated to ${input.status} for ${existing.serviceName}.`,
    actionUrl: '/b2b/history',
    metadata: { workOrderId: updated.id, status: updated.status },
  });

  return updated;
}

export async function replyAdminB2BSupportTicket(
  ticketId: string,
  input: { status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'; adminReply: string }
) {
  const existing = await prisma.b2BSupportTicket.findUnique({
    where: { id: ticketId },
    include: { organization: true },
  });
  if (!existing) throw new AppError(404, 'TICKET_NOT_FOUND', 'Support ticket not found.');

  const updated = await prisma.b2BSupportTicket.update({
    where: { id: ticketId },
    data: {
      status: input.status,
      adminReply: input.adminReply,
      resolvedAt: input.status === 'RESOLVED' ? new Date() : null,
    },
  });

  await notifyUser(existing.organization.ownerId, {
    type: 'b2b:support_updated',
    title: `Support Ticket ${existing.ticketCode} (${input.status})`,
    message: input.adminReply,
    actionUrl: '/b2b/support',
    metadata: { ticketId: updated.id, status: updated.status },
  });

  return updated;
}

export async function markAdminB2BInvoicePaid(
  invoiceId: string,
  input: { status: 'PAID' | 'UNPAID' | 'CANCELLED'; paymentMethod?: string }
) {
  const existing = await prisma.b2BInvoice.findUnique({
    where: { id: invoiceId },
    include: { organization: true },
  });
  if (!existing) throw new AppError(404, 'INVOICE_NOT_FOUND', 'B2B Invoice not found.');

  const updated = await prisma.b2BInvoice.update({
    where: { id: invoiceId },
    data: {
      status: input.status,
      paymentMethod: input.paymentMethod || existing.paymentMethod || 'Bank Transfer (Admin Verified)',
      paidAt: input.status === 'PAID' ? new Date() : null,
    },
  });

  await notifyUser(existing.organization.ownerId, {
    type: 'b2b:invoice_updated',
    title: `Invoice ${existing.invoiceNumber} — ${input.status}`,
    message: `Invoice status updated to ${input.status}.`,
    actionUrl: '/b2b/invoices',
    metadata: { invoiceId: updated.id, status: updated.status },
  });

  return updated;
}

// ============================================================================
// WORKER B2B SITE ASSIGNMENTS
// ============================================================================

export async function getWorkerB2BAssignments(workerUserId: string) {
  const profile = await prisma.workerProfile.findUnique({ where: { userId: workerUserId } });
  if (!profile) throw new AppError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');

  return prisma.b2BWorkOrderAssignment.findMany({
    where: { workerProfileId: profile.id },
    orderBy: { assignedAt: 'desc' },
    include: {
      workOrder: {
        include: {
          organization: { select: { id: true, name: true, orgType: true } },
        },
      },
    },
  });
}

export async function updateWorkerB2BAssignmentStatus(
  workerUserId: string,
  assignmentId: string,
  input: { status: 'ACCEPTED' | 'EN_ROUTE' | 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED'; completionNote?: string }
) {
  const profile = await prisma.workerProfile.findUnique({
    where: { userId: workerUserId },
    include: { user: { select: { fullName: true } } },
  });
  if (!profile) throw new AppError(404, 'WORKER_NOT_FOUND', 'Worker profile not found.');

  const existing = await prisma.b2BWorkOrderAssignment.findFirst({
    where: { id: assignmentId, workerProfileId: profile.id },
    include: { workOrder: { include: { organization: true } } },
  });
  if (!existing) throw new AppError(404, 'ASSIGNMENT_NOT_FOUND', 'B2B job assignment not found.');

  const updated = await prisma.b2BWorkOrderAssignment.update({
    where: { id: existing.id },
    data: {
      status: input.status,
      completionNote: input.completionNote || existing.completionNote,
    },
  });

  const wo = existing.workOrder;
  if (input.status === 'IN_PROGRESS') {
    await prisma.b2BWorkOrder.update({
      where: { id: wo.id },
      data: { status: 'IN_PROGRESS', startedAt: wo.startedAt || new Date() },
    });
  } else if (input.status === 'COMPLETED') {
    invalidateWorkerEarningsCache(profile.id);
    await prisma.b2BWorkOrder.update({
      where: { id: wo.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await ensureWorkOrderInvoice(wo.id);
    await notifyAdmins({
      type: 'b2b:work_order_completed',
      title: `B2B Work Order Completed (${wo.orderCode})`,
      message: `${profile.user.fullName} completed ${wo.serviceName} at ${wo.orgNameSnapshot}. Tax invoice generated.`,
      actionUrl: '/manager/b2b?tab=invoices',
      metadata: { workOrderId: wo.id, orderCode: wo.orderCode },
    });
  }

  await notifyUser(wo.organization.ownerId, {
    type: 'b2b:work_order_updated',
    title: `Crew Update (${wo.orderCode})`,
    message: `${profile.user.fullName} marked status: ${input.status.replace('_', ' ')}`,
    actionUrl: '/b2b/history',
    metadata: { workOrderId: wo.id, status: input.status },
  });

  return updated;
}
