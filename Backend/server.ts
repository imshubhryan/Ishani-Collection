import http from "node:http";
import mongoose from "mongoose";
import app from "./src/app";
import { connectDB } from "./src/config/db";
import { env } from "./src/config/env";
import { userDao } from "./src/dao/user.dao";
import { closeSocketServer, initSocketServer } from "./src/realtime/socket";
import { createGracefulShutdown } from "./src/utils/shutdown";

const UNVERIFIED_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

const runUnverifiedCleanup = async (): Promise<void> => {
  if (mongoose.connection.readyState !== 1) {
    return;
  }
  try {
    const cutoff = new Date(Date.now() - UNVERIFIED_CLEANUP_AGE_MS);
    const removed = await userDao.cleanupExpiredUnverifiedUsers(cutoff);
    if (removed > 0) {
      console.info(`Cleaned up ${removed} expired unverified user(s).`);
    }
  } catch (err) {
    console.error("Unverified user cleanup error:", err);
  }
};

const startServer = async (): Promise<void> => {
  await connectDB(env.MONGO_URI);
  await runUnverifiedCleanup();

  const timer = setInterval(() => {
    void runUnverifiedCleanup();
  }, CLEANUP_INTERVAL_MS);
  timer.unref();

  const httpServer = http.createServer(app);
  await initSocketServer(httpServer);

  httpServer.listen(env.PORT, () => {
    console.log(`Server running on http://localhost:${env.PORT}`);
  });

  const shutdown = createGracefulShutdown({
    beforeShutdown: () => clearInterval(timer),
    closeHttp: () =>
      new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      }),
    closeSocket: closeSocketServer,
    closeDb: () => mongoose.disconnect(),
    timeoutMs: 10_000,
  });

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("uncaughtException", (error) => {
    console.error("[process] Uncaught exception:", error instanceof Error ? error.message : String(error));
    void shutdown("uncaughtException").finally(() => process.exit(1));
  });
};

process.on("unhandledRejection", (reason) => {
  console.error(
    "[process] Unhandled promise rejection:",
    reason instanceof Error ? reason.message : String(reason)
  );
});

startServer().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
