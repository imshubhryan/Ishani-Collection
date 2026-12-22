import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";
import { io as createSocketClient, type Socket } from "socket.io-client";

process.env.JWT_SECRET ??= "test-jwt-secret-for-order-notifications-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";
process.env.REDIS_URL = "";

import {
  notificationDao,
  type CreateNotificationInput,
} from "../dao/notification.dao";
import { orderDao } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { closeSocketServer, initSocketServer } from "../realtime/socket";
import { auditLogService } from "../services/auditLog.service";
import { extractUserId, orderService } from "../services/order.service";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";

const startSocketTestServer = async (customerId: mongoose.Types.ObjectId) => {
  const server = http.createServer();
  await initSocketServer(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const token = tokenService.signAccessToken(customerId.toString(), "user");
  mock.method(userDao, "findById", async () => ({
    _id: customerId,
    name: "Test Customer",
    email: "customer@example.com",
    role: "user" as const,
    emailVerified: true,
    isActive: true,
    failedLoginAttempts: 0,
    lockUntil: null,
  }));

  const socket: Socket = await new Promise((resolve, reject) => {
    const client = createSocketClient(baseUrl, {
      extraHeaders: { Cookie: `${ACCESS_TOKEN_COOKIE}=${token}` },
      transports: ["websocket"],
      reconnection: false,
    });
    const timer = setTimeout(() => {
      client.disconnect();
      reject(new Error("Socket connection timeout"));
    }, 5000);
    client.once("connect", () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  const cleanup = async () => {
    socket.disconnect();
    await closeSocketServer();
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  };

  return { socket, cleanup };
};

const waitForNotification = (socket: Socket) =>
  new Promise<{ type: string; entityId: string; title: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for notification:new"));
    }, 5000);
    socket.once("notification:new", (payload: { type: string; entityId: string; title: string }) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

afterEach(() => {
  mock.restoreAll();
});

describe("Order Status & Tracking Customer Notifications (P0-3)", () => {
  it("extracts customer ID from populated user documents, ObjectIds, and strings", () => {
    const id = new mongoose.Types.ObjectId();
    assert.equal(
      extractUserId({ _id: id, name: "Asha", email: "asha@example.com" }),
      id.toString()
    );
    assert.equal(extractUserId(id), id.toString());
    assert.equal(extractUserId(id.toString()), id.toString());
    assert.equal(extractUserId(null), "");
  });

  it("creates customer Notification and emits to user:${customerId} when admin updates status with populated userId", async () => {
    const orderId = new mongoose.Types.ObjectId().toString();
    const customerId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    const { socket, cleanup } = await startSocketTestServer(customerId);
    try {
      const populatedOrder = {
        _id: orderId,
        orderNumber: "IC-2026-0101",
        userId: { _id: customerId, name: "Meera", email: "meera@example.com" },
        status: "paid",
        payment: { method: "razorpay", status: "captured" },
        totalPaise: 245000,
        items: [],
        statusHistory: [{ status: "paid", changedAt: new Date() }],
      };

      mock.method(orderDao, "findById", async () => populatedOrder as never);
      mock.method(mongoose, "startSession", async () =>
        ({
          withTransaction: async (fn: () => Promise<void>) => fn(),
          endSession: async () => undefined,
        }) as never
      );
      mock.method(Order, "findOneAndUpdate", async () =>
        ({
          ...populatedOrder,
          status: "packed",
        }) as never
      );
      mock.method(auditLogService, "record", async () => undefined);

      const createdInputs: CreateNotificationInput[] = [];
      mock.method(
        notificationDao,
        "createIdempotent",
        async (input: CreateNotificationInput) => {
          createdInputs.push(input);
          return {
            created: true,
            notification: {
              _id: new mongoose.Types.ObjectId(),
              recipientId: new mongoose.Types.ObjectId(input.recipientId ?? undefined),
              recipientType: input.recipientType,
              type: input.type,
              title: input.title,
              message: input.message,
              entityType: input.entityType,
              entityId: input.entityId,
              link: input.link ?? "",
              isRead: false,
              readAt: null,
              eventId: input.eventId,
              createdAt: new Date(),
            } as never,
          };
        }
      );
      mock.method(notificationDao, "countUnread", async () => 1);

      const eventPromise = waitForNotification(socket);
      await orderService.updateStatus(
        orderId,
        { status: "packed", note: "Packed in muslin wrap" },
        { adminId, ip: "127.0.0.1" }
      );
      const received = await eventPromise;

      assert.equal(createdInputs.length, 1);
      assert.equal(createdInputs[0]?.recipientType, "customer");
      assert.equal(createdInputs[0]?.recipientId, customerId.toString());
      assert.equal(createdInputs[0]?.type, "order.packed");
      assert.equal(received.type, "order.packed");
      assert.equal(received.entityId, orderId);
    } finally {
      await cleanup();
    }
  });

  it("creates customer Notification and emits to user:${customerId} on updateTracking for both populated and unpopulated userId", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();

    for (const mode of ["populated", "unpopulated"] as const) {
      const orderId = new mongoose.Types.ObjectId().toString();
      const customerId = new mongoose.Types.ObjectId();

      const { socket, cleanup } = await startSocketTestServer(customerId);
      try {
        const orderDoc = {
          _id: orderId,
          orderNumber: `IC-2026-${mode === "populated" ? "0102" : "0103"}`,
          userId:
            mode === "populated"
              ? { _id: customerId, name: "Kavya", email: "kavya@example.com" }
              : customerId,
          status: "packed",
          tracking: {},
        };

        mock.method(orderDao, "findById", async () => orderDoc as never);
        mock.method(orderDao, "updateById", async () =>
          ({
            ...orderDoc,
            tracking: {
              courier: "Delhivery",
              trackingNumber: "DLV123456",
              trackingUrl: "https://track.example.com/DLV123456",
            },
          }) as never
        );
        mock.method(auditLogService, "record", async () => undefined);

        const createdInputs: CreateNotificationInput[] = [];
        mock.method(
          notificationDao,
          "createIdempotent",
          async (input: CreateNotificationInput) => {
            createdInputs.push(input);
            return {
              created: true,
              notification: {
                _id: new mongoose.Types.ObjectId(),
                recipientId: new mongoose.Types.ObjectId(input.recipientId ?? undefined),
                recipientType: input.recipientType,
                type: input.type,
                title: input.title,
                message: input.message,
                entityType: input.entityType,
                entityId: input.entityId,
                link: input.link ?? "",
                isRead: false,
                readAt: null,
                eventId: input.eventId,
                createdAt: new Date(),
              } as never,
            };
          }
        );
        mock.method(notificationDao, "countUnread", async () => 2);

        const eventPromise = waitForNotification(socket);
        await orderService.updateTracking(
          orderId,
          {
            courier: "Delhivery",
            trackingNumber: "DLV123456",
            trackingUrl: "https://track.example.com/DLV123456",
          },
          { adminId, ip: "127.0.0.1" }
        );
        const received = await eventPromise;

        assert.equal(createdInputs.length, 1);
        assert.equal(createdInputs[0]?.recipientType, "customer");
        assert.equal(createdInputs[0]?.recipientId, customerId.toString());
        assert.equal(createdInputs[0]?.type, "order.tracking_updated");
        assert.equal(received.type, "order.tracking_updated");
        assert.equal(received.entityId, orderId);
      } finally {
        await cleanup();
        mock.restoreAll();
      }
    }
  });

  it("does not fail updateTracking when safeNotify catches a notification persistence error", async () => {
    const orderId = new mongoose.Types.ObjectId().toString();
    const customerId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    mock.method(orderDao, "findById", async () =>
      ({
        _id: orderId,
        orderNumber: "IC-2026-0104",
        userId: { _id: customerId, name: "Rani", email: "rani@example.com" },
        tracking: {},
      }) as never
    );
    mock.method(orderDao, "updateById", async () =>
      ({
        _id: orderId,
        orderNumber: "IC-2026-0104",
        tracking: {
          courier: "BlueDart",
          trackingNumber: "BD999",
          trackingUrl: "",
        },
      }) as never
    );
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(notificationDao, "createIdempotent", async () => {
      throw new Error("Simulated notification DB error");
    });

    const result = await orderService.updateTracking(
      orderId,
      { courier: "BlueDart", trackingNumber: "BD999", trackingUrl: "" },
      { adminId, ip: "127.0.0.1" }
    );
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(result);
    assert.equal(result.tracking?.trackingNumber, "BD999");
  });
});
