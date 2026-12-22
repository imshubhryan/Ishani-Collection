import http from "node:http";
import mongoose from "mongoose";
import app from "../../app";
import { env } from "../../config/env";
import { closeSocketServer, initSocketServer } from "../../realtime/socket";

async function main(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(env.MONGO_URI);
  }
  const server = http.createServer(app);
  await initSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind worker server");
  }
  console.log(`READY:${addr.port}`);

  const shutdown = async (): Promise<void> => {
    await closeSocketServer();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

void main().catch(async (err: unknown) => {
  console.error("WORKER_STARTUP_ERROR:", err instanceof Error ? err.message : err);
  await closeSocketServer().catch(() => undefined);
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect().catch(() => undefined);
  }
  process.exit(1);
});
