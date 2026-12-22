import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import express from "express";
import multer from "multer";
import { io as createSocketClient } from "socket.io-client";

process.env.JWT_SECRET ??= "test-jwt-secret-for-reliability-fixes-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";
process.env.REDIS_URL = "";

import { env } from "../config/env";
import { closeRedisClients, getRedisStatus } from "../config/redis";
import { notificationDao } from "../dao/notification.dao";
import { requireCsrf } from "../middlewares/csrf.middleware";
import { errorHandler, redactSensitiveText, sanitizeErrorForLog } from "../middlewares/errorHandler";
import { closeSocketServer, initSocketServer } from "../realtime/socket";
import { notificationService } from "../services/notification.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import { createGracefulShutdown } from "../utils/shutdown";

afterEach(() => {
  mock.restoreAll();
});

describe("P1-5: Cookie configuration & CSRF enforcement", () => {
  it("sets SameSite=None with Secure=true when COOKIE_SAME_SITE=none and enforces CSRF on authenticated mutations", async () => {
    const prevSameSite = env.COOKIE_SAME_SITE;
    env.COOKIE_SAME_SITE = "none";

    try {
      const cookies: Array<{ name: string; options: Record<string, unknown> }> = [];
      const mockRes = {
        cookie(name: string, _val: string, options: Record<string, unknown>) {
          cookies.push({ name, options });
        },
      };

      tokenService.setAuthCookies(mockRes as never, "acc-token", "ref-token");
      assert.equal(cookies.length, 3);
      for (const c of cookies) {
        assert.equal(c.options.sameSite, "none");
        assert.equal(c.options.secure, true);
      }
      assert.equal(cookies.find((c) => c.name === CSRF_TOKEN_COOKIE)?.options.httpOnly, false);

      // CSRF middleware: empty auth cookie does not trigger CSRF rejection, non-empty without header returns 403
      let emptyCookieNextErr: unknown = null;
      requireCsrf(
        {
          method: "POST",
          originalUrl: "/api/account/profile",
          cookies: { [ACCESS_TOKEN_COOKIE]: "" },
          get: () => undefined,
        } as never,
        {} as never,
        (err?: unknown) => {
          emptyCookieNextErr = err ?? null;
        }
      );
      assert.equal(emptyCookieNextErr, null);

      let missingCsrfErr: unknown = null;
      requireCsrf(
        {
          method: "POST",
          originalUrl: "/api/account/profile",
          cookies: { [ACCESS_TOKEN_COOKIE]: "valid-jwt" },
          get: () => undefined,
        } as never,
        {} as never,
        (err?: unknown) => {
          missingCsrfErr = err ?? null;
        }
      );
      assert.equal((missingCsrfErr as { statusCode?: number; code?: string }).statusCode, 403);
      assert.equal((missingCsrfErr as { code?: string }).code, "CSRF_TOKEN_INVALID");
    } finally {
      env.COOKIE_SAME_SITE = prevSameSite;
    }
  });
});

describe("P1-6: Multer error handling & sensitive log redaction", () => {
  it("maps Multer LIMIT_FILE_SIZE to 413 FILE_TOO_LARGE and redacts secrets in 5xx logs", async () => {
    const app = express();
    app.get("/multer-large", (_req, _res, next) => {
      next(new multer.MulterError("LIMIT_FILE_SIZE"));
    });
    app.get("/multer-field", (_req, _res, next) => {
      next(new multer.MulterError("LIMIT_UNEXPECTED_FILE"));
    });
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const largeRes = await fetch(`http://127.0.0.1:${port}/multer-large`);
      assert.equal(largeRes.status, 413);
      const largeJson = (await largeRes.json()) as { code?: string };
      assert.equal(largeJson.code, "FILE_TOO_LARGE");

      const fieldRes = await fetch(`http://127.0.0.1:${port}/multer-field`);
      assert.equal(fieldRes.status, 400);
      const fieldJson = (await fieldRes.json()) as { code?: string };
      assert.equal(fieldJson.code, "UPLOAD_ERROR");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    const sanitized = sanitizeErrorForLog(
      new Error("Auth failed Bearer eyJhbGciOiJIUzI1NiJ9.abc password=MySecret123 rzp_test_key=rzp_test_12345"),
      { method: "POST", originalUrl: "/api/account/checkout?debug=1" }
    );
    assert.equal(sanitized.method, "POST");
    assert.equal(sanitized.path, "/api/account/checkout");
    assert.equal(String(sanitized.message).includes("MySecret123"), false);
    assert.equal(String(sanitized.message).includes("eyJhbGciOiJIUzI1NiJ9"), false);
    assert.equal(redactSensitiveText("token=abc123"), "[REDACTED]");
  });
});

describe("P1-7: Idempotent graceful shutdown order", () => {
  it("runs http -> socket -> db in order, handles repeated signals once, and continues on step errors", async () => {
    const steps: string[] = [];
    const exitCodes: number[] = [];

    const shutdown = createGracefulShutdown({
      closeHttp: async () => {
        steps.push("http");
      },
      closeSocket: async () => {
        steps.push("socket");
        throw new Error("socket close error");
      },
      closeDb: async () => {
        steps.push("db");
      },
      onExit: (code) => exitCodes.push(code),
      timeoutMs: 2000,
    });

    await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
    assert.deepEqual(steps, ["http", "socket", "db"]);
    assert.deepEqual(exitCodes, [1]);
  });
});

describe("P1-8 & P2-3: Socket auth, server-time notification sync, and Redis health", () => {
  it("rejects expired socket JWT with UNAUTHENTICATED and returns serverTime in listForScope", async () => {
    const server = http.createServer();
    await initSocketServer(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;

    try {
      const client = createSocketClient(`http://127.0.0.1:${port}`, {
        extraHeaders: { Cookie: `${ACCESS_TOKEN_COOKIE}=expired.invalid.jwt` },
        transports: ["websocket"],
        reconnection: false,
      });

      const errMsg = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Timeout")), 5000);
        client.once("connect_error", (err) => {
          clearTimeout(timer);
          resolve(err.message);
        });
        client.once("connect", () => {
          clearTimeout(timer);
          reject(new Error("Should not connect with invalid token"));
        });
      });
      client.disconnect();
      assert.equal(errMsg, "UNAUTHENTICATED");
    } finally {
      await closeSocketServer();
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }

    mock.method(notificationDao, "listPaginated", async () => ({
      items: [],
      total: 0,
      unreadCount: 0,
    }));
    const listRes = await notificationService.listNotifications(
      { recipientType: "admin", recipientId: null },
      { page: 1, limit: 20 }
    );
    assert.ok(typeof listRes.serverTime === "string");
    assert.ok(!Number.isNaN(Date.parse(listRes.serverTime)));

    // Redis health reports disconnected accurately when REDIS_URL is not configured
    await closeRedisClients();
    const redisStatus = getRedisStatus();
    assert.equal(redisStatus.adapterAttached, false);
    assert.equal(redisStatus.pubStatus, "disconnected");
    assert.equal(redisStatus.subStatus, "disconnected");
  });
});
