import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { io as createClient, type Socket } from "socket.io-client";
import app from "../app";
import { env } from "../config/env";
import { UserModel } from "../models/user.model";
import {
  closeSocketServer,
  emitStorefrontInvalidation,
  initSocketServer,
  type StorefrontInvalidatePayload,
} from "../realtime/socket";

let server: http.Server;
let baseUrl = "";
let customerToken = "";

const connectSocket = (token: string): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = createClient(baseUrl, {
      transports: ["websocket"],
      extraHeaders: { Cookie: `accessToken=${token}` },
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Socket connection timeout"));
    }, 5000);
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

const waitForInvalidate = (socket: Socket): Promise<StorefrontInvalidatePayload> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for storefront:invalidate")), 4000);
    socket.once("storefront:invalidate", (payload: StorefrontInvalidatePayload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

describe("Storefront Realtime Cache Invalidation", () => {
  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }
    const customer = await UserModel.findOneAndUpdate(
      { email: "sync-customer@ishanicollection.local" },
      {
        $setOnInsert: {
          name: "Sync Test Customer",
          email: "sync-customer@ishanicollection.local",
          role: "user",
          isActive: true,
        },
      },
      { upsert: true, returnDocument: "after" }
    );
    customerToken = jwt.sign(
      { sub: customer._id.toString(), role: "user" },
      env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    process.env.SOCKET_REDIS_ADAPTER_KEY = `socket.io-rt-${process.pid}-${Date.now()}`;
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
    await closeSocketServer();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await UserModel.deleteOne({ email: "sync-customer@ishanicollection.local" });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("broadcasts public-safe storefront:invalidate payloads to connected authenticated customers", async () => {
    const clientA = await connectSocket(customerToken);
    const clientB = await connectSocket(customerToken);

    try {
      const pA = waitForInvalidate(clientA);
      const pB = waitForInvalidate(clientB);
      emitStorefrontInvalidation("products");

      const [resA, resB] = await Promise.all([pA, pB]);
      assert.equal(resA.scope, "products");
      assert.equal(resB.scope, "products");
      assert.equal(typeof resA.timestamp, "number");
      // Ensure no private admin/inventory/unpublished fields are exposed
      assert.deepEqual(Object.keys(resA).sort(), ["scope", "timestamp"]);
    } finally {
      clientA.close();
      clientB.close();
    }
  });

  it("supports all storefront sync scopes without leaking private fields", async () => {
    const client = await connectSocket(customerToken);
    try {
      for (const scope of [
        "categories",
        "collections",
        "banners",
        "cms",
        "settings",
        "sales",
      ] as const) {
        const p = waitForInvalidate(client);
        emitStorefrontInvalidation(scope);
        const res = await p;
        assert.equal(res.scope, scope);
        assert.deepEqual(Object.keys(res).sort(), ["scope", "timestamp"]);
      }
    } finally {
      client.close();
    }
  });
});
