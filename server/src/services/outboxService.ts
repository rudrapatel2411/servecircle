import { NotificationChannel, NotificationPriority, OutboxStatus, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { emitToRoom, getIO } from './realtime.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface OutboxEnqueueInput {
  userId: string;
  bookingId?: string;
  eventType: string;
  room: string;
  priority?: NotificationPriority;
  title: string;
  message: string;
  category?: string;
  actionUrl?: string;
  expiresAt?: Date;
  metadata?: Prisma.InputJsonValue;
  payload: Prisma.InputJsonValue;
  dedupeKey: string;
  persistInApp?: boolean;
}

/**
 * Atomically persists an in-app notification (optional) AND a durable NotificationOutbox row
 * keyed by dedupeKey so retries never create duplicate requests or notifications.
 */
export async function enqueueNotificationOutbox(
  input: OutboxEnqueueInput,
  db: DbClient = prisma
) {
  const priority = input.priority ?? NotificationPriority.NORMAL;

  const outboxPromise = db.notificationOutbox.upsert({
    where: { dedupeKey: input.dedupeKey },
    update: {},
    create: {
      userId: input.userId,
      bookingId: input.bookingId ?? null,
      eventType: input.eventType,
      room: input.room,
      priority,
      payload: input.payload,
      dedupeKey: input.dedupeKey,
      status: OutboxStatus.PENDING,
      nextRetryAt: new Date(),
    },
  });

  if (input.persistInApp !== false) {
    const [, outboxRow] = await Promise.all([
      db.notification.create({
        data: {
          userId: input.userId,
          type: input.eventType,
          title: input.title,
          message: input.message,
          metadata: input.metadata ?? undefined,
          channel: NotificationChannel.IN_APP,
          priority,
          bookingId: input.bookingId ?? null,
          category: input.category ?? null,
          actionUrl: input.actionUrl ?? null,
          expiresAt: input.expiresAt ?? null,
        },
      }),
      outboxPromise,
    ]);
    return outboxRow;
  }

  return outboxPromise;
}

/**
 * Flushes due PENDING/FAILED outbox events over Socket.IO with retry backoff.
 * Returns count of delivered and deferred events for observability/testing.
 */
let outboxFlushScheduled = false;
let outboxFlushRunning = false;
let fastRetryTimer: NodeJS.Timeout | null = null;

function scheduleFastOutboxRetry(delayMs = 1500) {
  if (fastRetryTimer) return;
  fastRetryTimer = setTimeout(() => {
    fastRetryTimer = null;
    scheduleOutboxFlush();
  }, delayMs);
}

/**
 * Immediately emits newly committed outbox entries over Socket.IO in memory without
 * re-querying the outbox table first, then batch-marks DELIVERED rows.
 */
export async function deliverOutboxEntriesNow(
  entries: Array<{
    id: string;
    room: string;
    eventType: string;
    priority: NotificationPriority;
    payload: Prisma.JsonValue;
    attempts?: number;
    maxAttempts?: number;
  }>
): Promise<{ delivered: number; deferred: number }> {
  if (!entries || entries.length === 0) return { delivered: 0, deferred: 0 };
  const io = getIO();
  const deliveredIds: string[] = [];
  const failedEntries: Array<{
    id: string;
    attempts: number;
    maxAttempts: number;
    errReason: string;
  }> = [];

  for (const evt of entries) {
    let ok = false;
    let errReason = 'Socket.IO server not initialized';
    if (io) {
      ok = emitToRoom(evt.room, evt.eventType, {
        ...(evt.payload as Record<string, unknown>),
        outboxId: evt.id,
        eventType: evt.eventType,
        priority: evt.priority,
      });
      if (!ok) {
        errReason = `Target room ${evt.room} has no active connected socket`;
      }
    }
    if (ok) {
      deliveredIds.push(evt.id);
    } else {
      failedEntries.push({
        id: evt.id,
        attempts: evt.attempts ?? 0,
        maxAttempts: evt.maxAttempts ?? 5,
        errReason,
      });
    }
  }

  const now = new Date();
  const dbUpdates: Promise<unknown>[] = [];

  if (deliveredIds.length > 0) {
    dbUpdates.push(
      prisma.notificationOutbox.updateMany({
        where: { id: { in: deliveredIds } },
        data: {
          status: OutboxStatus.DELIVERED,
          attempts: { increment: 1 },
          deliveredAt: now,
          lastError: null,
        },
      })
    );
  }

  let hasQuickRetry = false;
  for (const f of failedEntries) {
    const nextAttempts = f.attempts + 1;
    const isDead = nextAttempts >= f.maxAttempts;
    const backoffMs = nextAttempts === 1 ? 1500 : Math.min(30000, Math.pow(2, nextAttempts) * 1000);
    if (!isDead && backoffMs <= 4000) hasQuickRetry = true;
    dbUpdates.push(
      prisma.notificationOutbox.update({
        where: { id: f.id },
        data: {
          status: isDead ? OutboxStatus.DEAD : OutboxStatus.FAILED,
          attempts: nextAttempts,
          nextRetryAt: new Date(Date.now() + backoffMs),
          lastError: f.errReason,
        },
      })
    );
  }

  if (dbUpdates.length > 0) {
    await Promise.all(dbUpdates);
  }
  if (hasQuickRetry) {
    scheduleFastOutboxRetry(1500);
  }

  return { delivered: deliveredIds.length, deferred: failedEntries.length };
}

/**
 * Flushes any pending/failed outbox events targeting specific rooms right on socket reconnect.
 */
export async function flushOutboxForRooms(rooms: string[]) {
  if (!rooms || rooms.length === 0) return { delivered: 0, deferred: 0 };
  const dueEvents = await prisma.notificationOutbox.findMany({
    where: {
      room: { in: rooms },
      status: { in: [OutboxStatus.PENDING, OutboxStatus.FAILED] },
      attempts: { lt: 5 },
    },
    orderBy: { createdAt: 'asc' },
    take: 25,
  });
  if (dueEvents.length === 0) return { delivered: 0, deferred: 0 };
  return deliverOutboxEntriesNow(dueEvents);
}

/**
 * Schedules a non-blocking coalesced background flush right after a transaction commits.
 * Keeps durable NotificationOutbox rows intact without stalling the HTTP response.
 */
export function scheduleOutboxFlush() {
  if (outboxFlushScheduled) return;
  outboxFlushScheduled = true;
  setImmediate(async () => {
    outboxFlushScheduled = false;
    if (outboxFlushRunning) {
      // One more quick pass after current flush finishes
      setTimeout(() => scheduleOutboxFlush(), 150);
      return;
    }
    outboxFlushRunning = true;
    try {
      await flushNotificationOutbox();
    } catch (err) {
      console.warn('[OutboxFlush] Deferred flush failed (scheduler will retry):', err instanceof Error ? err.message : err);
    } finally {
      outboxFlushRunning = false;
    }
  });
}

export async function flushNotificationOutbox(limit = 50): Promise<{ delivered: number; deferred: number }> {
  const now = new Date();
  const [hasDueRow] = await prisma.$queryRaw<Array<{ ok: boolean }>>`
    SELECT EXISTS(
      SELECT 1 FROM "notification_outbox"
      WHERE "status" IN ('PENDING', 'FAILED')
        AND "nextRetryAt" <= ${now}
        AND "attempts" < "maxAttempts"
    ) AS ok
  `;
  if (!hasDueRow?.ok) {
    return { delivered: 0, deferred: 0 };
  }

  const dueEvents = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "notification_outbox"
      WHERE "status" IN ('PENDING', 'FAILED')
        AND "nextRetryAt" <= ${now}
        AND "attempts" < "maxAttempts"
      ORDER BY "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    `;
    if (rows.length === 0) return [];
    return tx.notificationOutbox.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
    });
  });

  return deliverOutboxEntriesNow(dueEvents);
}
