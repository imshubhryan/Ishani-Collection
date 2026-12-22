import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-cod-lifecycle-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { buildPaidRevenueMatch } from "../dao/adminDashboard.dao";
import { orderDao } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { auditLogService } from "../services/auditLog.service";
import { notificationService } from "../services/notification.service";
import { isTransitionAllowed, orderService } from "../services/order.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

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

describe("COD Order Fulfillment Lifecycle & Accounting (P0-2)", () => {
  it("allows COD fulfillment transitions created -> packed -> shipped -> delivered and keeps Razorpay transitions unchanged", () => {
    // COD fulfillment path
    assert.equal(isTransitionAllowed("created", "packed", "cod"), true);
    assert.equal(isTransitionAllowed("packed", "shipped", "cod"), true);
    assert.equal(isTransitionAllowed("shipped", "delivered", "cod"), true);
    assert.equal(isTransitionAllowed("created", "cancelled", "cod"), true);
    // COD should not jump directly to paid via status transition
    assert.equal(isTransitionAllowed("created", "paid", "cod"), false);
    assert.equal(isTransitionAllowed("delivered", "paid", "cod"), false);

    // Razorpay transitions remain unchanged
    assert.equal(isTransitionAllowed("created", "paid", "razorpay"), true);
    assert.equal(isTransitionAllowed("created", "packed", "razorpay"), false);
    assert.equal(isTransitionAllowed("paid", "packed", "razorpay"), true);
    assert.equal(isTransitionAllowed("packed", "shipped", "razorpay"), true);
    assert.equal(isTransitionAllowed("shipped", "delivered", "razorpay"), true);
  });

  it("keeps COD payment.status pending throughout created -> packed -> shipped -> delivered", async () => {
    const orderId = new mongoose.Types.ObjectId().toString();
    const customerId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    const state = {
      _id: orderId,
      orderNumber: "IC-COD-001",
      userId: customerId,
      status: "created" as "created" | "packed" | "shipped" | "delivered",
      payment: { method: "cod" as const, status: "pending" as const, refundedPaise: 0 },
      totalPaise: 150000,
      items: [],
      statusHistory: [{ status: "created", note: "Placed", at: new Date() }],
    };

    mock.method(orderDao, "findById", async () => ({ ...state }) as never);
    mock.method(mongoose, "startSession", async () =>
      ({
        withTransaction: async (fn: () => Promise<void>) => fn(),
        endSession: async () => undefined,
      }) as never
    );
    mock.method(
      Order,
      "findOneAndUpdate",
      async (_filter: unknown, update: { $set: { status: typeof state.status; "payment.status"?: string } }) => {
        assert.equal(update.$set["payment.status"], undefined);
        state.status = update.$set.status;
        return { ...state } as never;
      }
    );
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(notificationService, "notifyOrderStatusChanged", async () => undefined);

    await orderService.updateStatus(orderId, { status: "packed", note: "" }, { adminId, ip: "127.0.0.1" });
    assert.equal(state.status, "packed");
    assert.equal(state.payment.status, "pending");

    await orderService.updateStatus(orderId, { status: "shipped", note: "" }, { adminId, ip: "127.0.0.1" });
    assert.equal(state.status, "shipped");
    assert.equal(state.payment.status, "pending");

    await orderService.updateStatus(orderId, { status: "delivered", note: "" }, { adminId, ip: "127.0.0.1" });
    assert.equal(state.status, "delivered");
    assert.equal(state.payment.status, "pending");
  });

  it("confirms COD collection via POST /api/admin/orders/:id/cod-collect, rejects duplicates and cancelled orders", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");
    const orderId = new mongoose.Types.ObjectId();

    mock.method(userDao, "findById", async () => ({
      _id: adminId,
      name: "Admin",
      email: "admin@ishanicollection.in",
      role: "admin" as const,
      emailVerified: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
    }));

    const codOrder = {
      _id: orderId,
      orderNumber: "IC-COD-002",
      userId: new mongoose.Types.ObjectId(),
      status: "delivered" as const,
      payment: {
        method: "cod" as const,
        status: "pending" as "pending" | "paid",
        paidAt: null as Date | null,
        refundedPaise: 0,
      },
      totalPaise: 200000,
      statusHistory: [] as Array<{ status: string; note: string; at: Date }>,
    };

    mock.method(orderDao, "findById", async () => ({
      ...codOrder,
      payment: { ...codOrder.payment },
    }) as never);
    mock.method(
      Order,
      "findOneAndUpdate",
      async (_filter: unknown, update: { $set: { "payment.status": "paid"; "payment.paidAt": Date }; $push: { statusHistory: { status: string; note: string; at: Date } } }) => {
        codOrder.payment.status = update.$set["payment.status"];
        codOrder.payment.paidAt = update.$set["payment.paidAt"];
        codOrder.statusHistory.push(update.$push.statusHistory);
        return codOrder as never;
      }
    );
    const auditMock = mock.method(auditLogService, "record", async () => undefined);

    const { server, baseUrl } = await startTestServer();
    try {
      const headers = {
        "Content-Type": "application/json",
        Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; ${CSRF_TOKEN_COOKIE}=test-csrf`,
        "X-CSRF-Token": "test-csrf",
      };

      // First explicit collection succeeds
      const firstRes = await fetch(
        `${baseUrl}/api/admin/orders/${orderId.toString()}/cod-collect`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ note: "Cash received by courier" }),
        }
      );
      assert.equal(firstRes.status, 200);
      const firstJson = (await firstRes.json()) as {
        order: { status: string; payment: { status: string; paidAt: string | null } };
      };
      assert.equal(firstJson.order.status, "delivered");
      assert.equal(firstJson.order.payment.status, "paid");
      assert.ok(firstJson.order.payment.paidAt);
      assert.equal(auditMock.mock.callCount(), 1);

      // Duplicate collection confirmation is rejected with 409
      const dupRes = await fetch(
        `${baseUrl}/api/admin/orders/${orderId.toString()}/cod-collect`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ note: "Duplicate attempt" }),
        }
      );
      assert.equal(dupRes.status, 409);
      const dupJson = (await dupRes.json()) as { code?: string };
      assert.equal(dupJson.code, "COD_ALREADY_COLLECTED");
    } finally {
      await closeServer(server);
    }
  });

  it("rejects COD collection confirmation for cancelled orders", async () => {
    const orderId = new mongoose.Types.ObjectId().toString();
    const adminId = new mongoose.Types.ObjectId().toString();

    mock.method(orderDao, "findById", async () => ({
      _id: orderId,
      orderNumber: "IC-COD-003",
      status: "cancelled",
      payment: { method: "cod", status: "pending", refundedPaise: 0 },
    }) as never);

    await assert.rejects(
      () =>
        orderService.collectCodPayment(
          orderId,
          { note: "Should fail" },
          { adminId, ip: "127.0.0.1" }
        ),
      (err: unknown) =>
        typeof err === "object" &&
        err !== null &&
        (err as { statusCode?: number; code?: string }).statusCode === 400 &&
        (err as { code?: string }).code === "COD_CANCELLED_ORDER"
    );
  });

  it("includes only collected/paid orders in dashboard revenue match filter", () => {
    const match = buildPaidRevenueMatch(new Date("2026-01-01T00:00:00.000Z")) as {
      status: { $in: string[] };
      "payment.status": { $in: string[] };
    };
    assert.deepEqual(match.status.$in, ["paid", "packed", "shipped", "delivered"]);
    assert.deepEqual(match["payment.status"].$in, ["paid", "partially_refunded"]);
    assert.equal(match["payment.status"].$in.includes("pending"), false);
    assert.equal(match["payment.status"].$in.includes("refunded"), false);
  });

  after(async () => {
    await closeRedisClients();
  });
});
