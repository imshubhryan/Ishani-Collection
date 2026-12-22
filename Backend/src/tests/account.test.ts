import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-customer-account-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { addressDao } from "../dao/address.dao";
import { orderDao } from "../dao/order.dao";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { userDao } from "../dao/user.dao";
import { wishlistDao } from "../dao/wishlist.dao";
import { authService } from "../services/auth.service";
import { mailerService } from "../services/mailer.service";
import { notificationService } from "../services/notification.service";
import { notificationDao } from "../dao/notification.dao";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import { normalizeIndianPhone } from "../validators/account.validator";

const authMutationHeaders = (
  token: string,
  extra: Record<string, string> = {}
): Record<string, string> => {
  const csrf = "test-csrf-token-account";
  return {
    Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${CSRF_TOKEN_COOKIE}=${csrf}`,
    "X-CSRF-Token": csrf,
    ...extra,
  };
};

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

after(async () => {
  await closeRedisClients();
});

const makeUserDoc = (id: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) => ({
  _id: id,
  name: "Meera Nair",
  email: "meera@example.com",
  phone: "9876543210",
  role: "user" as const,
  emailVerified: true,
  isActive: true,
  failedLoginAttempts: 0,
  lockUntil: null,
  passwordHash: "$2b$12$hidden",
  notificationPreferences: { orderEmails: true, offerEmails: false },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...overrides,
});

afterEach(() => {
  mock.restoreAll();
});

describe("Customer Account Auth & Isolation", () => {
  it("returns 401 without cookie and 403 when user calls /api/admin/dashboard", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    mock.method(userDao, "findById", async () => makeUserDoc(userId));

    const { server, baseUrl } = await startTestServer();
    try {
      const noCookie = await fetch(`${baseUrl}/api/account/profile`);
      assert.equal(noCookie.status, 401);

      const adminAttempt = await fetch(`${baseUrl}/api/admin/dashboard`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${token}` },
      });
      assert.equal(adminAttempt.status, 403);
    } finally {
      await closeServer(server);
    }
  });

  it("prevents reading/updating another user's address or order (returns 404)", async () => {
    const userA = new mongoose.Types.ObjectId();
    const tokenA = tokenService.signAccessToken(userA.toString(), "user");
    const otherAddressId = new mongoose.Types.ObjectId().toString();
    const otherOrderId = new mongoose.Types.ObjectId().toString();

    mock.method(userDao, "findById", async () => makeUserDoc(userA));
    mock.method(addressDao, "findOneByUserAndId", async () => null);
    mock.method(orderDao, "findByUserAndId", async () => null);

    const { server, baseUrl } = await startTestServer();
    try {
      const noCsrfRes = await fetch(`${baseUrl}/api/account/addresses/${otherAddressId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${tokenA}`,
        },
        body: JSON.stringify({ city: "Jaipur" }),
      });
      assert.equal(noCsrfRes.status, 403);

      const addrRes = await fetch(`${baseUrl}/api/account/addresses/${otherAddressId}`, {
        method: "PATCH",
        headers: authMutationHeaders(tokenA, { "Content-Type": "application/json" }),
        body: JSON.stringify({ city: "Jaipur" }),
      });
      assert.equal(addrRes.status, 404);

      const orderRes = await fetch(`${baseUrl}/api/account/orders/${otherOrderId}`, {
        headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${tokenA}` },
      });
      assert.equal(orderRes.status, 404);
    } finally {
      await closeServer(server);
    }
  });
});

describe("Customer Account Phone, PIN & Address Rules", () => {
  it("normalizes Indian phone numbers and rejects invalid phone or PIN code", async () => {
    assert.equal(normalizeIndianPhone("+91 98765-43210"), "9876543210");
    assert.equal(normalizeIndianPhone("09876543210"), "9876543210");

    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    mock.method(userDao, "findById", async () => makeUserDoc(userId));

    const { server, baseUrl } = await startTestServer();
    try {
      const badPhone = await fetch(`${baseUrl}/api/account/profile`, {
        method: "PATCH",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({ name: "Meera", phone: "12345" }),
      });
      assert.equal(badPhone.status, 400);

      const badPin = await fetch(`${baseUrl}/api/account/addresses`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          fullName: "Meera Nair",
          phone: "9876543210",
          line1: "12 MG Road",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "012345",
          label: "Home",
        }),
      });
      assert.equal(badPin.status, 400);
    } finally {
      await closeServer(server);
    }
  });

  it("enforces max 10 addresses and reassigns default when default is deleted", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    const addr1 = new mongoose.Types.ObjectId();
    const addr2 = new mongoose.Types.ObjectId();

    mock.method(userDao, "findById", async () => makeUserDoc(userId));
    mock.method(addressDao, "countByUser", async () => 10);

    const { server, baseUrl } = await startTestServer();
    try {
      const maxRes = await fetch(`${baseUrl}/api/account/addresses`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          fullName: "Meera Nair",
          phone: "9876543210",
          line1: "12 MG Road",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          label: "Home",
        }),
      });
      assert.equal(maxRes.status, 400);
      const maxBody = (await maxRes.json()) as { code?: string };
      assert.equal(maxBody.code, "ADDRESS_LIMIT_REACHED");

      mock.method(addressDao, "deleteByUserAndId", async () => ({
        _id: addr1,
        isDefault: true,
      }));
      mock.method(addressDao, "findMostRecentByUser", async () => ({
        _id: addr2,
        isDefault: false,
      }));
      const updateAddrMock = mock.method(
        addressDao,
        "updateByUserAndId",
        async () => ({ _id: addr2, isDefault: true })
      );

      const delRes = await fetch(`${baseUrl}/api/account/addresses/${addr1.toString()}`, {
        method: "DELETE",
        headers: authMutationHeaders(token),
      });
      assert.equal(delRes.status, 200);
      assert.equal(updateAddrMock.mock.callCount(), 1);
    } finally {
      await closeServer(server);
    }
  });
});

describe("Customer Orders, Security, Sessions & Account Deletion", () => {
  it("rejects cancel for shipped or delivered orders", async () => {
    const userId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");

    mock.method(userDao, "findById", async () => makeUserDoc(userId));
    mock.method(orderDao, "findByUserAndId", async () => ({
      _id: orderId,
      userId,
      status: "shipped",
      items: [],
    }));

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/account/orders/${orderId.toString()}/cancel`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({ reason: "Late" }),
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, "CANCEL_NOT_ALLOWED");
    } finally {
      await closeServer(server);
    }
  });

  it("rejects wrong current password and logs out all devices on valid password change", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    const hash = await bcrypt.hash("MySecret1!", 4);

    mock.method(userDao, "findById", async () =>
      makeUserDoc(userId, { passwordHash: hash })
    );
    const updateHashMock = mock.method(userDao, "updatePasswordHash", async () =>
      makeUserDoc(userId)
    );
    const revokeAllMock = mock.method(refreshTokenDao, "revokeAllByUserId", async () => undefined);
    const emailMock = mock.method(
      mailerService,
      "sendPasswordChangedNotificationEmail",
      async () => undefined
    );
    const notifMock = mock.method(
      notificationService,
      "safeCreateAndEmit",
      async () => undefined
    );

    const { server, baseUrl } = await startTestServer();
    try {
      const wrongRes = await fetch(`${baseUrl}/api/account/change-password`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          currentPassword: "WrongPassword1!",
          newPassword: "NewPassword2!",
        }),
      });
      assert.equal(wrongRes.status, 401);

      const okRes = await fetch(`${baseUrl}/api/account/change-password`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          currentPassword: "MySecret1!",
          newPassword: "NewPassword2!",
        }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(updateHashMock.mock.callCount(), 1);
      assert.equal(revokeAllMock.mock.callCount(), 1);
      assert.equal(emailMock.mock.callCount(), 1);
      assert.equal(notifMock.mock.callCount(), 1);
    } finally {
      await closeServer(server);
    }
  });

  it("handles notification persistence failure safely without unhandledRejection on password change", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    const hash = await bcrypt.hash("MySecret1!", 4);

    mock.method(userDao, "findById", async () =>
      makeUserDoc(userId, { passwordHash: hash })
    );
    mock.method(userDao, "updatePasswordHash", async () => makeUserDoc(userId));
    mock.method(refreshTokenDao, "revokeAllByUserId", async () => undefined);
    mock.method(
      mailerService,
      "sendPasswordChangedNotificationEmail",
      async () => undefined
    );
    mock.method(notificationDao, "createIdempotent", async () => {
      throw new Error("Simulated notification persistence error");
    });

    const loggedErrors: unknown[] = [];
    mock.method(console, "error", (...args: unknown[]) => {
      loggedErrors.push(args);
    });

    let unhandledCount = 0;
    const onUnhandled = (): void => {
      unhandledCount += 1;
    };
    process.on("unhandledRejection", onUnhandled);

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/account/change-password`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          currentPassword: "MySecret1!",
          newPassword: "NewPassword2!",
        }),
      });
      assert.equal(res.status, 200);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(unhandledCount, 0);
      assert.ok(loggedErrors.length >= 1);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      await closeServer(server);
    }
  });

  it("lists sessions without tokenHash, revokes a session, and rejects refresh with revoked token", async () => {
    const userId = new mongoose.Types.ObjectId();
    const sessionId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    const rawRefresh = "sample-refresh-token-value";
    const refreshHash = tokenService.hashToken(rawRefresh);

    mock.method(userDao, "findById", async () => makeUserDoc(userId));
    mock.method(refreshTokenDao, "findActiveByUserId", async () => [
      {
        _id: sessionId,
        userId,
        tokenHash: refreshHash,
        userAgent: "Mozilla/5.0 Chrome/120.0 Windows",
        ip: "127.0.0.1",
        expiresAt: new Date(Date.now() + 86400000),
        revokedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    mock.method(refreshTokenDao, "findActiveByUserAndId", async () => ({
      _id: sessionId,
      userId,
      revokedAt: null,
    }));
    const revokeOneMock = mock.method(refreshTokenDao, "revokeById", async () => undefined);

    const { server, baseUrl } = await startTestServer();
    try {
      const listRes = await fetch(`${baseUrl}/api/account/sessions`, {
        headers: {
          Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${REFRESH_TOKEN_COOKIE}=${rawRefresh}`,
        },
      });
      assert.equal(listRes.status, 200);
      const listText = await listRes.text();
      assert.equal(listText.includes("tokenHash"), false);
      assert.equal(listText.includes(refreshHash), false);

      const revRes = await fetch(`${baseUrl}/api/account/sessions/${sessionId.toString()}`, {
        method: "DELETE",
        headers: authMutationHeaders(token),
      });
      assert.equal(revRes.status, 200);
      assert.equal(revokeOneMock.mock.callCount(), 1);

      // Revoked refresh token cannot refresh
      mock.method(refreshTokenDao, "findByTokenHash", async () => ({
        _id: sessionId,
        userId,
        tokenHash: refreshHash,
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      }));
      mock.method(refreshTokenDao, "revokeAllByUserId", async () => undefined);

      await assert.rejects(
        () => authService.refresh(rawRefresh, { userAgent: "", ip: "" }),
        (err: unknown) => (err as { statusCode?: number }).statusCode === 401
      );
    } finally {
      await closeServer(server);
    }
  });

  it("anonymizes user on delete account, sends confirmation email, and preserves orders", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");
    const hash = await bcrypt.hash("DeletePass1!", 4);

    mock.method(userDao, "findById", async () =>
      makeUserDoc(userId, { passwordHash: hash })
    );
    const delEmailMock = mock.method(
      mailerService,
      "sendAccountDeletedEmail",
      async () => undefined
    );
    const delAddrMock = mock.method(addressDao, "deleteAllByUser", async () => undefined);
    const delWishMock = mock.method(wishlistDao, "deleteAllByUser", async () => undefined);
    const revMock = mock.method(refreshTokenDao, "revokeAllByUserId", async () => undefined);
    const anonMock = mock.method(userDao, "anonymizeUser", async () => undefined);

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/account/delete`, {
        method: "POST",
        headers: authMutationHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({ password: "DeletePass1!" }),
      });
      assert.equal(res.status, 200);
      const raw = await res.text();
      assert.equal(raw.includes("passwordHash"), false);
      assert.equal(delEmailMock.mock.callCount(), 1);
      assert.equal(delAddrMock.mock.callCount(), 1);
      assert.equal(delWishMock.mock.callCount(), 1);
      assert.equal(revMock.mock.callCount(), 1);
      assert.equal(anonMock.mock.callCount(), 1);
    } finally {
      await closeServer(server);
    }
  });
});
