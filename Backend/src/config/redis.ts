import Redis, { type RedisOptions } from "ioredis";
import { env } from "./env";

export interface RedisClients {
  pubClient: Redis;
  subClient: Redis;
}

export interface RedisStatus {
  configured: boolean;
  adapterAttached: boolean;
  pubStatus: string;
  subStatus: string;
}

let clients: RedisClients | null = null;
let commandClient: Redis | null = null;
let commandConnectPromise: Promise<Redis | null> | null = null;
let adapterAttached = false;
let shuttingDown = false;

const buildRedisOptions = (): RedisOptions => ({
  lazyConnect: true,
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  connectTimeout: 8000,
  retryStrategy(times: number): number | null {
    if (shuttingDown) {
      return null;
    }
    // Exponential backoff capped at 10s so transient network drops recover safely.
    const delay = Math.min(times * 500, 10_000);
    return delay;
  },
});

const attachListeners = (client: Redis, label: "pub" | "sub"): void => {
  client.on("connect", () => {
    console.info(`[Redis:${label}] TCP connection established.`);
  });
  client.on("ready", () => {
    console.info(`[Redis:${label}] Client ready.`);
  });
  client.on("reconnecting", (delayMs: number) => {
    console.warn(`[Redis:${label}] Reconnecting in ${delayMs}ms...`);
  });
  client.on("error", (err: Error) => {
    // Log without throwing so transient Redis outages never crash the HTTP/WS server.
    console.error(`[Redis:${label}] Error:`, err.message);
  });
  client.on("end", () => {
    console.warn(`[Redis:${label}] Connection closed.`);
  });
};

export const initRedisClients = async (): Promise<RedisClients | null> => {
  shuttingDown = false;
  if (!env.REDIS_URL) {
    console.info(
      "[Redis] REDIS_URL is not configured. Socket.IO will run in single-instance mode."
    );
    return null;
  }

  if (clients) {
    return clients;
  }

  const options = buildRedisOptions();
  const pubClient = new Redis(env.REDIS_URL, options);
  const subClient = pubClient.duplicate();

  attachListeners(pubClient, "pub");
  attachListeners(subClient, "sub");

  try {
    await Promise.all([pubClient.connect(), subClient.connect()]);
    clients = { pubClient, subClient };
    return clients;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `[Redis] Initial connection failed (${message}). Falling back to single-instance Socket.IO mode.`
    );
    await Promise.allSettled([pubClient.quit(), subClient.quit()]);
    return null;
  }
};

export const markRedisAdapterAttached = (attached: boolean): void => {
  adapterAttached = attached;
};

export const getRedisStatus = (): RedisStatus => {
  const pubStatus = clients?.pubClient.status ?? "disconnected";
  const subStatus = clients?.subClient.status ?? "disconnected";
  return {
    configured: Boolean(env.REDIS_URL),
    adapterAttached: adapterAttached && pubStatus === "ready" && subStatus === "ready",
    pubStatus,
    subStatus,
  };
};

export const getRedisCommandClient = async (): Promise<Redis | null> => {
  if (shuttingDown || !env.REDIS_URL) {
    return null;
  }
  if (clients?.pubClient && clients.pubClient.status === "ready") {
    return clients.pubClient;
  }
  if (commandClient && commandClient.status === "ready") {
    return commandClient;
  }
  if (commandConnectPromise) {
    return commandConnectPromise;
  }

  commandConnectPromise = (async () => {
    try {
      if (!commandClient || commandClient.status === "end") {
        commandClient = new Redis(env.REDIS_URL, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableReadyCheck: true,
          connectTimeout: 4000,
          retryStrategy: () => null,
        });
        commandClient.on("error", (err: Error) => {
          console.error("[Redis:cmd] Error:", err.message);
        });
      }
      if (commandClient.status === "wait") {
        await commandClient.connect();
      }
      return commandClient.status === "ready" ? commandClient : null;
    } catch {
      return null;
    } finally {
      commandConnectPromise = null;
    }
  })();

  return commandConnectPromise;
};

export const closeRedisClients = async (): Promise<void> => {
  shuttingDown = true;
  const toClose: Redis[] = [];
  if (clients) {
    toClose.push(clients.pubClient, clients.subClient);
    clients = null;
  }
  if (commandClient) {
    toClose.push(commandClient);
    commandClient = null;
  }
  commandConnectPromise = null;
  adapterAttached = false;
  if (toClose.length === 0) {
    return;
  }
  await Promise.race([
    Promise.allSettled(toClose.map((c) => c.quit())),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
  for (const c of toClose) {
    c.disconnect();
  }
};
