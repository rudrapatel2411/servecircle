import { NotificationChannel, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  metadata?: Prisma.InputJsonValue;
  channel?: NotificationChannel;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Persistent notification service with channel abstraction.
 * Persists in-app notifications in PostgreSQL; push/email providers can be wired here later.
 */
export async function createNotification(
  input: CreateNotificationInput,
  db: DbClient = prisma
) {
  return db.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      metadata: input.metadata ?? undefined,
      channel: input.channel ?? NotificationChannel.IN_APP,
    },
  });
}
