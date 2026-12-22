import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { io as createClient, type Socket } from "socket.io-client";
import app from "../app";
import { env } from "../config/env";
import { closeRedisClients, getRedisCommandClient } from "../config/redis";
import { UserModel } from "../models/user.model";
import { closeSocketServer, initSocketServer } from "../realtime/socket";
import { tokenService } from "../services/token.service";
import { startWorker, stopWorker } from "./helpers/syncWorkerClient";
import {
  buildRevokedJtiKey,
  buildUserRevokedKey,
  setRedisUnavailableForTests,
} from "../services/tokenBlacklist.service";

const ADAPTER_KEY = `socket.io-jwt-${process.pid}-${Date.now()}`;

function connectSocket(baseUrl: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(baseUrl, {
      transports: ["websocket"],
      extraHeaders: { Cookie: `accessToken=${token}` },
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Socket connection timeout"));
    }, 6000);
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on("connect_error", (err) => {
      clearTimeout(timer);
      socket.close();
      reject(err);
    });
  });
}

function parseCookies(setCookieHeaders: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(";");
    const eq = pair.indexOf("=");
    if (eq > 0) {
      map[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
  }
  return map;
}

describe("JWT Access Token Blacklisting & Socket.IO Revocation", () => {
  let server: http.Server;
  let baseUrl = "";
  let userId = "";
  let otherUserId = "";
  const testEmail = `jwt-blacklist-${Date.now()}@ishanicollection.local`;
  const otherEmail = `jwt-other-${Date.now()}@ishanicollection.local`;
  const password = "BlacklistTest!2026";

  before(async () => {
    if (!env.REDIS_URL) {
      throw new Error("REDIS_URL is required for JWT blacklist tests");
    }
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [user, other] = await Promise.all([
      UserModel.create({
        name: "Blacklist Test User",
        email: testEmail,
        passwordHash,
        role: "user",
        emailVerified: true,
        isActive: true,
      }),
      UserModel.create({
        name: "Other Active User",
        email: otherEmail,
        passwordHash,
        role: "user",
        emailVerified: true,
        isActive: true,
      }),
    ]);
    userId = user._id.toString();
    otherUserId = other._id.toString();

    process.env.SOCKET_REDIS_ADAPTER_KEY = ADAPTER_KEY;
    server = http.createServer(app);
    await initSocketServer(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Server address unavailable");
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    setRedisUnavailableForTests(false);
    const redis = await getRedisCommandClient().catch(() => null);
    if (redis) {
      await redis.del(buildUserRevokedKey(userId)).catch(() => undefined);
    }
    await closeSocketServer();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeRedisClients();
    await UserModel.deleteMany({ _id: { $in: [userId, otherUserId] } });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("issues access tokens with unique jti and rejects revoked tokens on HTTP & Socket.IO after logout", async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: "csrfToken=csrf-1",
        "X-CSRF-Token": "csrf-1",
      },
      body: JSON.stringify({ email: testEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    const cookies = parseCookies(loginRes.headers.getSetCookie());
    const accessToken = cookies.accessToken;
    const refreshToken = cookies.refreshToken;
    assert.ok(accessToken);
    assert.ok(refreshToken);

    const decoded = tokenService.verifyAccessToken(accessToken);
    assert.ok(decoded.jti && decoded.jti.length >= 16);
    assert.equal(typeof decoded.exp, "number");

    // 1. Normal access token works on HTTP API
    const meBefore = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${accessToken}` },
    });
    assert.equal(meBefore.status, 200);

    // 2. Connect Socket.IO for both target user and another unrelated user
    const otherToken = tokenService.signAccessToken(otherUserId, "user");
    const targetSocket = await connectSocket(baseUrl, accessToken);
    const otherSocket = await connectSocket(baseUrl, otherToken);

    const targetDisconnected = new Promise<void>((resolve) => {
      targetSocket.once("disconnect", () => resolve());
    });

    // 3. Logout must blacklist accessToken in Redis and disconnect target user's socket
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: `accessToken=${accessToken}; refreshToken=${refreshToken}; csrfToken=csrf-1`,
        "X-CSRF-Token": "csrf-1",
      },
    });
    assert.equal(logoutRes.status, 200);

    await targetDisconnected;
    assert.equal(targetSocket.connected, false);
    assert.equal(otherSocket.connected, true);
    otherSocket.close();

    // 4. Redis key auth:revoked:<jti> exists with TTL matching remaining lifetime (not -1)
    const redis = await getRedisCommandClient();
    assert.ok(redis);
    const redisVal = await redis.get(buildRevokedJtiKey(decoded.jti!));
    assert.equal(redisVal, "1");
    const ttl = await redis.ttl(buildRevokedJtiKey(decoded.jti!));
    assert.ok(ttl > 0 && ttl <= 15 * 60);

    // 5. Logged-out access token immediately fails on HTTP API with 401
    const meAfter = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${accessToken}` },
    });
    assert.equal(meAfter.status, 401);

    // 6. Logged-out access token cannot establish a new Socket.IO connection
    await assert.rejects(
      () => connectSocket(baseUrl, accessToken),
      (err: Error) => err.message === "UNAUTHENTICATED"
    );
  });

  it("handles legacy access tokens without jti safely until expiry", async () => {
    const legacyToken = jwt.sign(
      { sub: otherUserId, role: "user", iatMs: Date.now() },
      env.JWT_SECRET,
      { expiresIn: "5m" }
    );
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${legacyToken}` },
    });
    assert.equal(res.status, 200);
  });

  it("fails closed with 503 on HTTP and SERVICE_UNAVAILABLE on Socket.IO during Redis outage", async () => {
    const validToken = tokenService.signAccessToken(otherUserId, "user");
    setRedisUnavailableForTests(true);
    try {
      const httpRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: `accessToken=${validToken}` },
      });
      assert.equal(httpRes.status, 503);
      const body = (await httpRes.json()) as { message?: string };
      assert.doesNotMatch(body.message ?? "", /upstash|redis|password|tcp/i);

      await assert.rejects(
        () => connectSocket(baseUrl, validToken),
        (err: Error) => err.message === "SERVICE_UNAVAILABLE"
      );
    } finally {
      setRedisUnavailableForTests(false);
    }
  });

  it("expires short-lived Redis blacklist entries cleanly", async () => {
    const redis = await getRedisCommandClient();
    assert.ok(redis);
    const tempJti = `exp-test-${Date.now()}`;
    const key = buildRevokedJtiKey(tempJti);
    await redis.set(key, "1", "EX", 1);
    assert.equal(await redis.get(key), "1");
    await new Promise((r) => setTimeout(r, 1400));
    assert.equal(await redis.get(key), null);
  });

  it("logout-all invalidates tokens across multiple devices and backend instances via Redis", async () => {
    const settled = await Promise.allSettled([
      startWorker(ADAPTER_KEY),
      startWorker(ADAPTER_KEY),
    ]);
    const startedWorkers = settled
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof startWorker>>> =>
          r.status === "fulfilled"
      )
      .map((r) => r.value);
    const firstRejection = settled.find(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );
    if (firstRejection) {
      await Promise.all(startedWorkers.map((w) => stopWorker(w.proc)));
      throw firstRejection.reason;
    }
    const [workerA, workerB] = startedWorkers;
    try {
      const device1Token = tokenService.signAccessToken(userId, "user");
      const device2Token = tokenService.signAccessToken(userId, "user");

      const sockOnB = await connectSocket(`http://127.0.0.1:${workerB.port}`, device2Token);
      const disconnectedPromise = new Promise<void>((resolve) => {
        sockOnB.once("disconnect", () => resolve());
      });

      // Execute logout-all on Instance A
      const logoutAllRes = await fetch(`http://127.0.0.1:${workerA.port}/api/auth/logout-all`, {
        method: "POST",
        headers: {
          Cookie: `accessToken=${device1Token}; csrfToken=csrf-ma`,
          "X-CSRF-Token": "csrf-ma",
        },
      });
      assert.equal(logoutAllRes.status, 200);

      // Device 2 socket connected to Instance B must disconnect
      await disconnectedPromise;
      assert.equal(sockOnB.connected, false);

      // Device 2 token must be rejected on Instance B HTTP & Socket.IO
      const meOnB = await fetch(`http://127.0.0.1:${workerB.port}/api/auth/me`, {
        headers: { Cookie: `accessToken=${device2Token}` },
      });
      assert.equal(meOnB.status, 401);

      await assert.rejects(() =>
        connectSocket(`http://127.0.0.1:${workerB.port}`, device2Token)
      );

      // Newly issued token after logout-all works
      await new Promise((r) => setTimeout(r, 20));
      const freshToken = tokenService.signAccessToken(userId, "user");
      const freshMe = await fetch(`http://127.0.0.1:${workerB.port}/api/auth/me`, {
        headers: { Cookie: `accessToken=${freshToken}` },
      });
      assert.equal(freshMe.status, 200);
    } finally {
      await Promise.all([stopWorker(workerA.proc), stopWorker(workerB.proc)]);
    }
  });

  it("preserves refresh-token rotation/reuse detection, password-change invalidation, and deactivation", async () => {
    // 1. Refresh rotation & reuse detection
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: "csrfToken=csrf-rot",
        "X-CSRF-Token": "csrf-rot",
      },
      body: JSON.stringify({ email: testEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginCookies = parseCookies(loginRes.headers.getSetCookie());
    const oldRefresh = loginCookies.refreshToken;

    const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: "POST",
      headers: {
        Cookie: `refreshToken=${oldRefresh}; csrfToken=csrf-rot`,
        "X-CSRF-Token": "csrf-rot",
      },
    });
    assert.equal(refreshRes.status, 200);

    // Reusing rotated refresh token must fail with 401
    const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: "POST",
      headers: {
        Cookie: `refreshToken=${oldRefresh}; csrfToken=csrf-rot`,
        "X-CSRF-Token": "csrf-rot",
      },
    });
    assert.equal(reuseRes.status, 401);

    // 2. Password change invalidates previously issued access token
    const preChangeToken = tokenService.signAccessToken(userId, "user");
    await new Promise((r) => setTimeout(r, 20));
    await UserModel.findByIdAndUpdate(userId, { $set: { lastPasswordChangedAt: new Date() } });
    const afterPwChange = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${preChangeToken}` },
    });
    assert.equal(afterPwChange.status, 401);

    // 3. Account deactivation invalidates access token
    const preDeactivateToken = tokenService.signAccessToken(otherUserId, "user");
    await UserModel.findByIdAndUpdate(otherUserId, { $set: { isActive: false } });
    const afterDeactivate = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${preDeactivateToken}` },
    });
    assert.equal(afterDeactivate.status, 401);
  });
});
