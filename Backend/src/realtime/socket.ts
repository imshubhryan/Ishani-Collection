import { createAdapter } from "@socket.io/redis-adapter";
import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { env, getAllowedCorsOrigins } from "../config/env";
import {
  closeRedisClients,
  getRedisStatus,
  initRedisClients,
  markRedisAdapterAttached,
  type RedisStatus,
} from "../config/redis";
import { userDao } from "../dao/user.dao";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";
import { tokenBlacklistService } from "../services/tokenBlacklist.service";
import type { UserRole } from "../types/auth.types";
import { AppError } from "../types/common";

export const ADMIN_NOTIFICATION_ROOM = "admin:notifications";
export const customerNotificationRoom = (userId: string): string =>
  `user:${userId}`;
export const userSessionRoom = (userId: string): string =>
  `session:${userId}`;

interface SocketAuthData {
  userId: string;
  role: UserRole;
}

let ioInstance: SocketIOServer | null = null;

const parseCookieHeader = (cookieHeader: string | undefined): Record<string, string> => {
  if (!cookieHeader) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
};

const authenticateSocket = async (socket: Socket): Promise<SocketAuthData> => {
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const rawToken = cookies[ACCESS_TOKEN_COOKIE];
  if (!rawToken) {
    throw new Error("UNAUTHENTICATED");
  }

  const payload = tokenService.verifyAccessToken(rawToken);
  const revoked = await tokenBlacklistService.isAccessTokenRevoked(payload);
  if (revoked) {
    throw new Error("UNAUTHENTICATED");
  }

  const user = await userDao.findById(payload.sub, true);
  if (!user || !user.isActive) {
    throw new Error("UNAUTHENTICATED");
  }

  if (user.lastPasswordChangedAt) {
    const changedAtMs = user.lastPasswordChangedAt.getTime();
    const issuedBeforeChange =
      typeof payload.iatMs === "number"
        ? payload.iatMs < changedAtMs
        : typeof payload.iat === "number" &&
          (payload.iat + 1) * 1000 <= changedAtMs;
    if (issuedBeforeChange) {
      throw new Error("UNAUTHENTICATED");
    }
  }

  return {
    userId: user._id.toString(),
    role: user.role,
  };
};

export const initSocketServer = async (
  httpServer: HttpServer
): Promise<SocketIOServer | null> => {
  if (!env.SOCKET_IO_ENABLED) {
    console.info("[Socket.IO] Disabled via SOCKET_IO_ENABLED=false.");
    return null;
  }

  if (ioInstance) {
    return ioInstance;
  }

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: Array.from(getAllowedCorsOrigins()),
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  const redisClients = await initRedisClients();
  if (redisClients) {
    const adapterKey = process.env.SOCKET_REDIS_ADAPTER_KEY?.trim() || "socket.io";
    io.adapter(createAdapter(redisClients.pubClient, redisClients.subClient, { key: adapterKey }));
    markRedisAdapterAttached(true);
    console.info("[Socket.IO] Redis Pub/Sub adapter attached.");
  } else {
    markRedisAdapterAttached(false);
    console.info("[Socket.IO] Running in single-instance mode (no Redis adapter).");
  }

  io.use((socket, next) => {
    void authenticateSocket(socket)
      .then((authData) => {
        socket.data.userId = authData.userId;
        socket.data.role = authData.role;
        next();
      })
      .catch((err) => {
        if (err instanceof AppError && err.statusCode === 503) {
          next(new Error("SERVICE_UNAVAILABLE"));
          return;
        }
        next(new Error("UNAUTHENTICATED"));
      });
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId as string | undefined;
    const role = socket.data.role as UserRole | undefined;

    if (!userId || !role) {
      socket.disconnect(true);
      return;
    }

    void socket.join(userSessionRoom(userId));
    if (role === "admin") {
      void socket.join(ADMIN_NOTIFICATION_ROOM);
    } else {
      void socket.join(customerNotificationRoom(userId));
    }

    socket.on("disconnect", () => {
      // Socket.IO automatically leaves all rooms on disconnect.
    });
  });

  ioInstance = io;
  return io;
};

export type StorefrontSyncScope =
  | "products"
  | "categories"
  | "collections"
  | "banners"
  | "cms"
  | "settings"
  | "sales";

export interface StorefrontInvalidatePayload {
  scope: StorefrontSyncScope;
  timestamp: number;
}

export const getIO = (): SocketIOServer | null => ioInstance;

export const emitToAdmin = (event: string, payload: unknown): void => {
  if (!ioInstance) {
    return;
  }
  ioInstance.to(ADMIN_NOTIFICATION_ROOM).emit(event, payload);
};

export const emitToCustomer = (
  userId: string,
  event: string,
  payload: unknown
): void => {
  if (!ioInstance || !userId) {
    return;
  }
  ioInstance.to(customerNotificationRoom(userId)).emit(event, payload);
};

/**
 * Disconnects all active Socket.IO connections for `userId` across all instances
 * (via the Redis Pub/Sub adapter when attached) without affecting other users.
 */
export const disconnectUserSockets = (userId: string): void => {
  if (!ioInstance || !userId) {
    return;
  }
  ioInstance.in(userSessionRoom(userId)).disconnectSockets(true);
};

/**
 * Broadcasts a public-safe cache-invalidation signal to all connected authenticated sessions.
 * Never includes private admin data, unpublished slugs, or inventory counts.
 */
export const emitStorefrontInvalidation = (scope: StorefrontSyncScope): void => {
  if (!ioInstance) {
    return;
  }
  const payload: StorefrontInvalidatePayload = {
    scope,
    timestamp: Date.now(),
  };
  ioInstance.emit("storefront:invalidate", payload);
};

export const getSocketHealth = (): {
  enabled: boolean;
  initialized: boolean;
  redis: RedisStatus;
} => ({
  enabled: env.SOCKET_IO_ENABLED,
  initialized: Boolean(ioInstance),
  redis: getRedisStatus(),
});

export const closeSocketServer = async (): Promise<void> => {
  if (ioInstance) {
    await new Promise<void>((resolve) => {
      ioInstance?.close(() => resolve());
    });
    ioInstance = null;
  }
  await closeRedisClients();
};
