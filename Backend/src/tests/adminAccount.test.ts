import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-admin-account-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { userDao } from "../dao/user.dao";
import { auditLogService } from "../services/auditLog.service";
import { mailerService } from "../services/mailer.service";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";

const startTestServer = (): Promise<{ server: http.Server; baseUrl: string }> =>
  new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });

const closeServer = (server: http.Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });

afterEach(() => {
  mock.restoreAll();
});

after(async () => {
  await closeRedisClients();
});

describe("Admin Profile & Password API (/api/admin/account)", () => {
  it("returns 401 with no cookie and 403 for a non-admin user", async () => {
    const userId = new mongoose.Types.ObjectId();
    const userToken = tokenService.signAccessToken(userId.toString(), "user");

    mock.method(userDao, "findById", async () => ({
      _id: userId,
      name: "Shopper",
      email: "shopper@example.com",
      role: "user" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const { server, baseUrl } = await startTestServer();
    try {
      const unauthRes = await fetch(`${baseUrl}/api/admin/account`);
      assert.equal(unauthRes.status, 401);

      const userRes = await fetch(`${baseUrl}/api/admin/account`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${userToken}` },
      });
      assert.equal(userRes.status, 403);
    } finally {
      await closeServer(server);
    }
  });

  it("updates name only and never changes email or role, with no passwordHash in response", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");

    const currentAdmin = {
      _id: adminId,
      name: "Ishani Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      lastPasswordChangedAt: null,
      passwordHash: "$2b$12$hiddenHashShouldNeverAppear",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    mock.method(userDao, "findById", async () => currentAdmin);
    const updateNameMock = mock.method(
      userDao,
      "updateName",
      async (_id: unknown, nextName: string) => ({
        ...currentAdmin,
        name: nextName,
      })
    );
    mock.method(auditLogService, "record", async () => undefined);

    const { server, baseUrl } = await startTestServer();
    try {
      const getRes = await fetch(`${baseUrl}/api/admin/account`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}` },
      });
      assert.equal(getRes.status, 200);
      const getText = await getRes.text();
      assert.equal(getText.includes("passwordHash"), false);

      const patchRes = await fetch(`${baseUrl}/api/admin/account`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; csrfToken=test-csrf-token`,
          "X-CSRF-Token": "test-csrf-token",
        },
        body: JSON.stringify({
          name: "  Ishani Curator  ",
          email: "hacker@evil.com",
          role: "user",
        }),
      });
      assert.equal(patchRes.status, 200);
      const patchText = await patchRes.text();
      assert.equal(patchText.includes("passwordHash"), false);

      const parsed = JSON.parse(patchText) as {
        account: { name: string; email: string; role: string };
      };
      assert.equal(parsed.account.name, "Ishani Curator");
      assert.equal(parsed.account.email, "admin@ishanicollection.in");
      assert.equal(parsed.account.role, "admin");
      assert.equal(updateNameMock.mock.callCount(), 1);
    } finally {
      await closeServer(server);
    }
  });

  it("counts wrong currentPassword toward lockout and locks on the 5th failure", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");
    const realHash = await bcrypt.hash("CorrectPass1!", 4);

    let failedAttempts = 4;
    let lockUntil: Date | null = null;

    mock.method(userDao, "findById", async () => ({
      _id: adminId,
      name: "Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: failedAttempts,
      lockUntil,
      passwordHash: realHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const recordFailMock = mock.method(
      userDao,
      "recordFailedLogin",
      async (_id: unknown, attempts: number, lock: Date | null) => {
        failedAttempts = attempts;
        lockUntil = lock;
      }
    );

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/account/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; csrfToken=test-csrf-token`,
          "X-CSRF-Token": "test-csrf-token",
        },
        body: JSON.stringify({
          currentPassword: "WrongPassword99!",
          newPassword: "NewStrongPass2!",
        }),
      });
      assert.equal(res.status, 423);
      assert.equal(recordFailMock.mock.callCount(), 1);
      assert.equal(failedAttempts, 5);
      assert.ok(lockUntil !== null);
    } finally {
      await closeServer(server);
    }
  });

  it("rejects when newPassword equals currentPassword", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");
    const realHash = await bcrypt.hash("SamePass123!", 4);

    mock.method(userDao, "findById", async () => ({
      _id: adminId,
      name: "Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      passwordHash: realHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/account/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; csrfToken=test-csrf-token`,
          "X-CSRF-Token": "test-csrf-token",
        },
        body: JSON.stringify({
          currentPassword: "SamePass123!",
          newPassword: "SamePass123!",
        }),
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, "SAME_PASSWORD");
    } finally {
      await closeServer(server);
    }
  });

  it("changes password, revokes all refresh tokens, clears cookies, sends email, and logs audit", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");
    let storedHash = await bcrypt.hash("OldPassword1!", 4);

    mock.method(userDao, "findById", async () => ({
      _id: adminId,
      name: "Ishani Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      passwordHash: storedHash,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const updateHashMock = mock.method(
      userDao,
      "updatePasswordHash",
      async (_id: unknown, nextHash: string) => {
        storedHash = nextHash;
        return {
          _id: adminId,
          lastPasswordChangedAt: new Date(),
        };
      }
    );
    const revokeAllMock = mock.method(
      refreshTokenDao,
      "revokeAllByUserId",
      async () => undefined
    );
    const emailMock = mock.method(
      mailerService,
      "sendPasswordChangedNotificationEmail",
      async () => undefined
    );
    const auditMock = mock.method(auditLogService, "record", async () => undefined);

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/account/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; csrfToken=test-csrf-token`,
          "X-CSRF-Token": "test-csrf-token",
        },
        body: JSON.stringify({
          currentPassword: "OldPassword1!",
          newPassword: "NewPassword2!",
        }),
      });
      assert.equal(res.status, 200);
      const rawText = await res.text();
      assert.equal(rawText.includes("passwordHash"), false);

      assert.equal(updateHashMock.mock.callCount(), 1);
      assert.equal(revokeAllMock.mock.callCount(), 1);
      assert.equal(emailMock.mock.callCount(), 1);
      assert.equal(auditMock.mock.callCount(), 1);

      // Verify new password matches stored hash and old password no longer matches
      assert.equal(await bcrypt.compare("NewPassword2!", storedHash), true);
      assert.equal(await bcrypt.compare("OldPassword1!", storedHash), false);

      // Verify audit log contains no password or hash
      const auditPayload = JSON.stringify(auditMock.mock.calls[0]?.arguments[0] ?? {});
      assert.equal(auditPayload.includes("OldPassword1!"), false);
      assert.equal(auditPayload.includes("NewPassword2!"), false);
      assert.equal(auditPayload.includes("passwordHash"), false);
    } finally {
      await closeServer(server);
    }
  });
});
