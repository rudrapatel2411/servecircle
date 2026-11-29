import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface AuditLogInput {
  adminId: string;
  action: string;
  targetType: string;
  targetId: string;
  previousState?: Prisma.InputJsonValue;
  newState?: Prisma.InputJsonValue;
  note?: string;
}

export async function recordAdminAudit(input: AuditLogInput, db: DbClient = prisma) {
  return db.adminAuditLog.create({
    data: {
      adminId: input.adminId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      previousState: input.previousState ?? undefined,
      newState: input.newState ?? undefined,
      note: input.note,
    },
  });
}
