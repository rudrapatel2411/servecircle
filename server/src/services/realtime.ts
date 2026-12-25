import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { AccountStatus, UserRole, WorkerRequestStatus } from '@prisma/client';
import { env, isAllowedOrigin } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { TtlCache } from '../lib/ttlCache.js';
import { buildPetSummaryForPendingRequest } from './petService.js';
import { getValidatedAuthSession } from '../middleware/auth.js';
import { flushOutboxForRooms } from './outboxService.js';
import { recordWorkerHeartbeat } from './presenceService.js';

interface SocketAuthData {
  userId: string;
  role: UserRole;
  workerProfileId: string | null;
}

let ioInstance: SocketIOServer | null = null;
const activeUserSockets = new Map<string, Set<string>>();
const socketWorkerIdCache = new TtlCache<string | null>(500);

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function isRoomConnected(room: string): boolean {
  if (!ioInstance) return false;
  const roomSet = ioInstance.sockets.adapter.rooms.get(room);
  return Boolean(roomSet && roomSet.size > 0);
}

export function emitToRoom(room: string, event: string, payload: unknown): boolean {
  if (!ioInstance) return false;
  if (!isRoomConnected(room)) return false;
  ioInstance.to(room).emit(event, payload);
  return true;
}

async function authenticateSocket(socket: Socket): Promise<SocketAuthData> {
  const rawAuth =
    (socket.handshake.auth?.token as string | undefined) ||
    (typeof socket.handshake.headers.authorization === 'string' &&
    socket.handshake.headers.authorization.startsWith('Bearer ')
      ? socket.handshake.headers.authorization.slice(7).trim()
      : undefined);

  if (!rawAuth) {
    throw new Error('UNAUTHORIZED');
  }

  const decoded = jwt.verify(rawAuth, env.jwtSecret) as { sub: string; role: UserRole; jti: string };
  const session = await getValidatedAuthSession(decoded.jti);

  if (!session) {
    throw new Error('SESSION_REVOKED');
  }
  if (
    session.user.accountStatus === AccountStatus.SUSPENDED ||
    session.user.accountStatus === AccountStatus.DEACTIVATED
  ) {
    throw new Error('ACCOUNT_DISABLED');
  }

  let workerProfileId: string | null = null;
  if (session.user.role === UserRole.WORKER) {
    workerProfileId = await socketWorkerIdCache.getOrSet(session.user.id, 5 * 60_000, async () => {
      const wp = await prisma.workerProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true },
      });
      return wp?.id ?? null;
    });
  }

  return {
    userId: session.user.id,
    role: session.user.role,
    workerProfileId,
  };
}

/**
 * Queries current valid (non-expired, pending) requests for a worker on reconnect/sync.
 */
export async function getValidPendingWorkerRequests(workerProfileId: string) {
  const now = new Date();
  const rows = await prisma.workerBookingRequest.findMany({
    where: {
      workerProfileId,
      status: WorkerRequestStatus.PENDING,
      expiresAt: { gt: now },
      booking: {
        status: { in: ['SEARCHING', 'PENDING_WORKER_ACCEPTANCE'] },
      },
    },
    include: {
      booking: {
        include: {
          service: true,
          category: true,
        },
      },
    },
    orderBy: { notifiedAt: 'desc' },
  });

  return rows.map((r) => ({
    requestId: r.id,
    bookingId: r.bookingId,
    bookingCode: r.booking.bookingCode,
    bookingMode: r.bookingMode,
    serviceName: r.booking.service.name,
    categoryName: r.booking.category.name,
    workDescription: r.booking.problemDescription,
    petSummary: buildPetSummaryForPendingRequest(
      r.booking.category.slug,
      r.booking.serviceRequirements
    ),
    approxLocation: `${r.booking.city} (${r.booking.landmark || 'Service Zone'})`,
    distanceKm: r.distanceKm,
    estimatedEarning: r.estimatedEarning,
    expiresAt: r.expiresAt.toISOString(),
    scheduledStartAt: r.booking.scheduledStartAt?.toISOString() ?? null,
    priority: r.bookingMode === 'FAST' ? 'URGENT' : 'HIGH',
  }));
}

export function initRealtimeServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} not allowed by Socket.IO CORS`));
        }
      },
      credentials: true,
    },
    path: '/socket.io',
  });

  io.use(async (socket, next) => {
    try {
      const auth = await authenticateSocket(socket);
      socket.data.auth = auth;
      next();
    } catch (err) {
      next(new Error(err instanceof Error ? err.message : 'UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket) => {
    const auth = socket.data.auth as SocketAuthData;
    await socket.join(`user:${auth.userId}`);
    if (auth.workerProfileId) {
      await socket.join(`worker:${auth.workerProfileId}`);
    }
    if (auth.role === UserRole.ADMIN) {
      await socket.join('admin:ops');
    }
    if (auth.role === UserRole.MANAGER) {
      await socket.join('manager:ops');
    }

    const set = activeUserSockets.get(auth.userId) || new Set<string>();
    set.add(socket.id);
    activeUserSockets.set(auth.userId, set);

    if (auth.workerProfileId) {
      const [, pendingRequests] = await Promise.all([
        prisma.workerProfile
          .update({
            where: { id: auth.workerProfileId },
            data: { socketConnected: true },
          })
          .catch(() => null),
        getValidPendingWorkerRequests(auth.workerProfileId).catch(() => []),
        flushOutboxForRooms([`user:${auth.userId}`, `worker:${auth.workerProfileId}`]).catch(() => null),
      ]);
      socket.emit('booking:requests:sync', { requests: pendingRequests });
    } else {
      void flushOutboxForRooms([`user:${auth.userId}`]).catch(() => null);
    }

    // Worker periodic socket heartbeat & live GPS sync
    socket.on(
      'worker:heartbeat',
      async (coords?: {
        latitude?: number;
        longitude?: number;
        accuracyMeters?: number;
        locationPermissionState?: string;
      }) => {
        if (!auth.workerProfileId) return;
        await recordWorkerHeartbeat({
          userId: auth.userId,
          latitude: coords?.latitude,
          longitude: coords?.longitude,
          accuracyMeters: coords?.accuracyMeters,
          locationPermissionState: coords?.locationPermissionState,
        }).catch(() => {});
      }
    );

    socket.on('disconnect', async () => {
      const sockets = activeUserSockets.get(auth.userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          activeUserSockets.delete(auth.userId);
        }
      }

      if (auth.workerProfileId && !isRoomConnected(`worker:${auth.workerProfileId}`)) {
        await prisma.workerProfile
          .update({
            where: { id: auth.workerProfileId },
            data: { socketConnected: false },
          })
          .catch(() => {});
      }
    });
  });

  ioInstance = io;
  return io;
}

export function closeRealtimeServer() {
  if (ioInstance) {
    ioInstance.close();
    ioInstance = null;
  }
  activeUserSockets.clear();
}
