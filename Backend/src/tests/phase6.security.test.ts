import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-phase6-unit-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { couponDao } from "../dao/coupon.dao";
import { customerDao } from "../dao/customer.dao";
import { orderDao } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { auditLogService } from "../services/auditLog.service";
import { toPublicUser } from "../services/auth.service";
import { couponService } from "../services/coupon.service";
import {
  ALLOWED_ORDER_TRANSITIONS,
  isTransitionAllowed,
  orderService,
} from "../services/order.service";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";
import { AppError } from "../types/common";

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

describe("Phase 6: Security & Admin Role Guards", () => {
  it("returns 401 when accessing /api/admin/dashboard without an access cookie", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/dashboard`);
      assert.equal(res.status, 401);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, "UNAUTHENTICATED");
    } finally {
      await closeServer(server);
    }
  });

  it("returns 403 when a non-admin user accesses /api/admin/dashboard", async () => {
    const userId = new mongoose.Types.ObjectId();
    const token = tokenService.signAccessToken(userId.toString(), "user");

    mock.method(userDao, "findById", async () => ({
      _id: userId,
      name: "Shopper User",
      email: "shopper@example.com",
      role: "user" as const,
      emailVerified: true,
      isActive: true,
      passwordHash: "$2b$12$secretHashShouldNeverLeak",
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/dashboard`, {
        headers: {
          Cookie: `${ACCESS_TOKEN_COOKIE}=${token}`,
        },
      });
      assert.equal(res.status, 403);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, "FORBIDDEN");
    } finally {
      await closeServer(server);
    }
  });

  it("sets CORS headers for configured CLIENT_URL on preflight", async () => {
    const origin = process.env.CLIENT_URL || "http://localhost:5173";
    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/dashboard`, {
        method: "OPTIONS",
        headers: { Origin: origin },
      });
      assert.equal(res.status, 204);
      assert.equal(res.headers.get("access-control-allow-origin"), origin);
      assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    } finally {
      await closeServer(server);
    }
  });
});

describe("Phase 6: Order Status Transitions & Atomic Stock Return", () => {
  it("enforces the exact allowed order status transition matrix", () => {
    assert.equal(isTransitionAllowed("created", "paid"), true);
    assert.equal(isTransitionAllowed("created", "cancelled"), true);
    assert.equal(isTransitionAllowed("paid", "packed"), true);
    assert.equal(isTransitionAllowed("paid", "cancelled"), true);
    assert.equal(isTransitionAllowed("packed", "shipped"), true);
    assert.equal(isTransitionAllowed("packed", "cancelled"), true);
    assert.equal(isTransitionAllowed("shipped", "delivered"), true);
    assert.equal(isTransitionAllowed("delivered", "return_requested"), true);
    assert.equal(isTransitionAllowed("return_requested", "returned"), true);

    assert.equal(isTransitionAllowed("created", "shipped"), false);
    assert.equal(isTransitionAllowed("shipped", "cancelled"), false);
    assert.equal(isTransitionAllowed("delivered", "cancelled"), false);
    assert.deepEqual(ALLOWED_ORDER_TRANSITIONS.cancelled, []);
    assert.deepEqual(ALLOWED_ORDER_TRANSITIONS.returned, []);
  });

  it("rejects invalid order status transitions with 400 INVALID_STATUS_TRANSITION", async () => {
    const orderId = new mongoose.Types.ObjectId();
    mock.method(orderDao, "findById", async () => ({
      _id: orderId,
      status: "shipped",
      payment: { status: "paid" },
      items: [],
    }));

    await assert.rejects(
      () =>
        orderService.updateStatus(
          orderId.toString(),
          { status: "cancelled", note: "Attempt invalid cancel" },
          { adminId: new mongoose.Types.ObjectId().toString(), ip: "127.0.0.1" }
        ),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 400 &&
        err.code === "INVALID_STATUS_TRANSITION"
    );
  });

  it("restores variant stock atomically when transitioning to cancelled", async () => {
    const orderId = new mongoose.Types.ObjectId();
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();

    const fakeOrder = {
      _id: orderId,
      status: "paid" as const,
      payment: { status: "paid" as const },
      items: [
        {
          productId,
          variantId,
          name: "Chanderi Silk",
          colour: "Ivory",
          unit: "metre" as const,
          quantity: 3.5,
          unitPricePaise: 120_000,
          linePaise: 420_000,
        },
      ],
    };

    mock.method(orderDao, "findById", async () => fakeOrder);
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => {
        await fn();
      },
      endSession: async () => undefined,
    }));
    mock.method(Order, "findOneAndUpdate", async () => ({
      ...fakeOrder,
      status: "cancelled",
    }));

    const productUpdateMock = mock.method(
      Product,
      "updateOne",
      (() => ({
        exec: async () => ({
          acknowledged: true,
          matchedCount: 1,
          modifiedCount: 1,
        }),
      })) as never
    );
    const auditMock = mock.method(auditLogService, "record", async () => undefined);

    await orderService.updateStatus(
      orderId.toString(),
      { status: "cancelled", note: "Customer requested cancel" },
      { adminId: adminId.toString(), ip: "127.0.0.1" }
    );

    assert.equal(productUpdateMock.mock.callCount(), 1);
    const updateArgs = productUpdateMock.mock.calls[0]?.arguments as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    assert.deepEqual(updateArgs[0], {
      _id: productId,
      "variants._id": variantId,
    });
    assert.deepEqual(updateArgs[1], {
      $inc: { "variants.$.stockQty": 3.5 },
    });
    assert.equal(auditMock.mock.callCount(), 1);
  });
});

describe("Phase 6: Refund Limits & Coupon Validation", () => {
  it("rejects refund when payment status is pending", async () => {
    const orderId = new mongoose.Types.ObjectId();
    mock.method(Order, "findOneAndUpdate", (() => ({ exec: async () => null })) as never);
    mock.method(orderDao, "findById", async () => ({
      _id: orderId,
      status: "created",
      totalPaise: 100_000,
      payment: { status: "pending", refundedPaise: 0 },
    }));

    await assert.rejects(
      () =>
        orderService.recordRefund(
          orderId.toString(),
          { amountPaise: 50_000, reason: "Test" },
          { adminId: new mongoose.Types.ObjectId().toString(), ip: "127.0.0.1" }
        ),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 400 &&
        err.code === "REFUND_NOT_ALLOWED"
    );
  });

  it("rejects refund when amount exceeds remaining paid balance", async () => {
    const orderId = new mongoose.Types.ObjectId();
    mock.method(Order, "findOneAndUpdate", (() => ({ exec: async () => null })) as never);
    mock.method(orderDao, "findById", async () => ({
      _id: orderId,
      status: "delivered",
      totalPaise: 100_000,
      payment: { status: "partially_refunded", refundedPaise: 60_000 },
    }));

    await assert.rejects(
      () =>
        orderService.recordRefund(
          orderId.toString(),
          { amountPaise: 50_000, reason: "Exceeds 400 INR remaining" },
          { adminId: new mongoose.Types.ObjectId().toString(), ip: "127.0.0.1" }
        ),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 400 &&
        err.code === "REFUND_EXCEEDS_PAID"
    );
  });

  it("returns invalid for unknown coupon codes in validateCoupon", async () => {
    mock.method(couponDao, "findByCode", async () => null);
    const result = await couponService.validateCoupon({
      code: "doesnotexist",
      subtotalPaise: 200_000,
    });
    assert.equal(result.valid, false);
    assert.equal(result.discountPaise, 0);
    assert.equal(result.code, "DOESNOTEXIST");
  });
});

describe("Phase 6: No passwordHash Leakage", () => {
  it("never includes passwordHash in toPublicUser or admin customer responses", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const customerId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");

    const publicUser = toPublicUser({
      _id: customerId,
      name: "Asha",
      email: "asha@example.com",
      role: "user",
      emailVerified: true,
      isActive: true,
      passwordHash: "$2b$12$secret",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    assert.equal("passwordHash" in publicUser, false);

    mock.method(userDao, "findById", async () => ({
      _id: adminId,
      name: "Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      passwordHash: "$2b$12$adminSecretHash",
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    mock.method(customerDao, "findPaginated", async () => ({
      items: [
        {
          _id: customerId,
          name: "Asha",
          email: "asha@example.com",
          role: "user",
          emailVerified: true,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      total: 1,
    }));

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/api/admin/customers`, {
        headers: {
          Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}`,
        },
      });
      assert.equal(res.status, 200);
      const rawText = await res.text();
      assert.equal(rawText.includes("passwordHash"), false);
    } finally {
      await closeServer(server);
    }
  });
});
