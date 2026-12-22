import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { io as createSocketClient, type Socket } from "socket.io-client";
import app from "../app";
import { connectDB } from "../config/db";
import { env } from "../config/env";
import { Notification } from "../models/notification.model";
import { UserModel } from "../models/user.model";
import {
  closeSocketServer,
  getSocketHealth,
  initSocketServer,
} from "../realtime/socket";
import { notificationService } from "../services/notification.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

const TEST_PREFIX = `notif-test-${Date.now()}`;
let server: http.Server;
let baseUrl = "";
let adminId = "";
let customerAId = "";
let customerBId = "";
let adminCookie = "";
let customerACookie = "";
let customerBCookie = "";

const connectWithCookie = (cookie: string): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = createSocketClient(baseUrl, {
      extraHeaders: { Cookie: cookie },
      transports: ["websocket"],
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Socket connection timeout"));
    }, 5000);

    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", (err: Error) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(err);
    });
  });

const waitForEvent = <T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

before(async () => {
  await connectDB(env.MONGO_URI);

  const [adminUser, custA, custB] = await Promise.all([
    UserModel.create({
      name: "Test Admin",
      email: `${TEST_PREFIX}-admin@example.com`,
      passwordHash: "hash",
      role: "admin",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Customer A",
      email: `${TEST_PREFIX}-a@example.com`,
      passwordHash: "hash",
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Customer B",
      email: `${TEST_PREFIX}-b@example.com`,
      passwordHash: "hash",
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
  ]);

  adminId = adminUser._id.toString();
  customerAId = custA._id.toString();
  customerBId = custB._id.toString();

  adminCookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    adminId,
    "admin"
  )}`;
  customerACookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    customerAId,
    "user"
  )}`;
  customerBCookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    customerBId,
    "user"
  )}`;

  server = http.createServer(app);
  await initSocketServer(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to resolve test server address");
  }
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await Notification.deleteMany({ eventId: { $regex: `^${TEST_PREFIX}` } });
  await UserModel.deleteMany({
    _id: {
      $in: [adminId, customerAId, customerBId].filter((id) =>
        mongoose.isValidObjectId(id)
      ),
    },
  });
  await closeSocketServer();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await mongoose.disconnect();
});

test("Socket.IO initializes with Redis adapter when REDIS_URL is set or single-instance otherwise", () => {
  const health = getSocketHealth();
  assert.equal(health.initialized, true);
  if (env.REDIS_URL) {
    assert.equal(health.redis.configured, true);
    assert.equal(health.redis.adapterAttached, true);
    assert.equal(health.redis.pubStatus, "ready");
    assert.equal(health.redis.subStatus, "ready");
  } else {
    assert.equal(health.redis.configured, false);
    assert.equal(health.redis.adapterAttached, false);
  }
});

test("Rejects unauthenticated Socket.IO connection", async () => {
  await assert.rejects(
    () => connectWithCookie(""),
    (err: Error) => err.message.includes("UNAUTHENTICATED")
  );
});

test("Enforces room isolation between admin, customer A, and customer B", async () => {
  const [adminSocket, custASocket, custBSocket] = await Promise.all([
    connectWithCookie(adminCookie),
    connectWithCookie(customerACookie),
    connectWithCookie(customerBCookie),
  ]);

  try {
    let customerAReceivedAdminEvent = false;
    let customerBReceivedCustomerAEvent = false;

    custASocket.on("notification:new", (payload: { eventId?: string }) => {
      if (payload.eventId === `${TEST_PREFIX}:admin-only`) {
        customerAReceivedAdminEvent = true;
      }
    });
    custBSocket.on("notification:new", (payload: { eventId?: string }) => {
      if (payload.eventId === `${TEST_PREFIX}:cust-a-only`) {
        customerBReceivedCustomerAEvent = true;
      }
    });

    const adminPromise = waitForEvent<{ title: string; eventId: string }>(
      adminSocket,
      "notification:new"
    );
    await notificationService.createAndEmit({
      recipientType: "admin",
      recipientId: null,
      type: "order.created",
      title: "Admin order alert",
      message: "New order received",
      entityType: "order",
      entityId: "ord-1",
      link: "/admin/orders/ord-1",
      eventId: `${TEST_PREFIX}:admin-only`,
    });
    const adminPayload = await adminPromise;
    assert.equal(adminPayload.eventId, `${TEST_PREFIX}:admin-only`);

    const custAPromise = waitForEvent<{ title: string; eventId: string }>(
      custASocket,
      "notification:new"
    );
    await notificationService.createAndEmit({
      recipientType: "customer",
      recipientId: customerAId,
      type: "order.shipped",
      title: "Order shipped",
      message: "Your parcel is on the way",
      entityType: "order",
      entityId: "ord-2",
      link: "/account?tab=orders",
      eventId: `${TEST_PREFIX}:cust-a-only`,
    });
    const custAPayload = await custAPromise;
    assert.equal(custAPayload.eventId, `${TEST_PREFIX}:cust-a-only`);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(customerAReceivedAdminEvent, false);
    assert.equal(customerBReceivedCustomerAEvent, false);
  } finally {
    adminSocket.disconnect();
    custASocket.disconnect();
    custBSocket.disconnect();
  }
});

test("Deduplicates notifications by unique eventId", async () => {
  const eventId = `${TEST_PREFIX}:idempotent-1`;
  const first = await notificationService.createAndEmit({
    recipientType: "customer",
    recipientId: customerAId,
    type: "order.packed",
    title: "Order packed",
    message: "Packed carefully",
    entityType: "order",
    entityId: "ord-3",
    eventId,
  });
  const second = await notificationService.createAndEmit({
    recipientType: "customer",
    recipientId: customerAId,
    type: "order.packed",
    title: "Order packed",
    message: "Packed carefully",
    entityType: "order",
    entityId: "ord-3",
    eventId,
  });

  assert.equal(first.created, true);
  assert.equal(second.created, false);
  const count = await Notification.countDocuments({ eventId });
  assert.equal(count, 1);
});

test("REST API enforces RBAC, mark read, unread count, and reconnect reconciliation", async () => {
  const beforeMissed = new Date(Date.now() - 50).toISOString();
  await notificationService.createAndEmit({
    recipientType: "customer",
    recipientId: customerAId,
    type: "order.delivered",
    title: "Order delivered",
    message: "Delivered to your doorstep",
    entityType: "order",
    entityId: "ord-4",
    eventId: `${TEST_PREFIX}:reconcile-1`,
  });

  // Customer cannot access admin notifications
  const forbiddenRes = await fetch(`${baseUrl}/api/admin/notifications`, {
    headers: { Cookie: customerACookie },
  });
  assert.equal(forbiddenRes.status, 403);

  // Reconnect reconciliation with `since`
  const sinceRes = await fetch(
    `${baseUrl}/api/account/notifications?since=${encodeURIComponent(beforeMissed)}`,
    { headers: { Cookie: customerACookie } }
  );
  assert.equal(sinceRes.status, 200);
  const sinceBody = (await sinceRes.json()) as {
    data: { items: Array<{ id: string; eventId: string }>; unreadCount: number };
  };
  const missedItem = sinceBody.data.items.find(
    (item) => item.eventId === `${TEST_PREFIX}:reconcile-1`
  );
  assert.ok(missedItem, "Missed notification should be returned on reconnect query");

  // Customer B cannot mark Customer A's notification read
  const csrfToken = "test-csrf-token";
  const csrfHeader = {
    "X-CSRF-Token": csrfToken,
  };
  const withCsrfCookie = (authCookie: string): string =>
    `${authCookie}; ${CSRF_TOKEN_COOKIE}=${csrfToken}`;

  const crossUserRes = await fetch(
    `${baseUrl}/api/account/notifications/${missedItem.id}/read`,
    {
      method: "PATCH",
      headers: {
        Cookie: withCsrfCookie(customerBCookie),
        ...csrfHeader,
      },
    }
  );
  assert.equal(crossUserRes.status, 404);

  // Customer A marks one read
  const markReadRes = await fetch(
    `${baseUrl}/api/account/notifications/${missedItem.id}/read`,
    {
      method: "PATCH",
      headers: {
        Cookie: withCsrfCookie(customerACookie),
        ...csrfHeader,
      },
    }
  );
  assert.equal(markReadRes.status, 200);

  // Customer A marks all read
  const markAllRes = await fetch(
    `${baseUrl}/api/account/notifications/read-all`,
    {
      method: "PATCH",
      headers: {
        Cookie: withCsrfCookie(customerACookie),
        ...csrfHeader,
      },
    }
  );
  assert.equal(markAllRes.status, 200);
  const markAllBody = (await markAllRes.json()) as {
    data: { unreadCount: number };
  };
  assert.equal(markAllBody.data.unreadCount, 0);
});
