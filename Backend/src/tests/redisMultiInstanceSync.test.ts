import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { io as createClient, type Socket } from "socket.io-client";
import { env } from "../config/env";
import { UserModel } from "../models/user.model";
import { startWorker, stopWorker } from "./helpers/syncWorkerClient";

const ADAPTER_KEY = `socket.io-multi-${process.pid}-${Date.now()}`;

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

describe("Redis Multi-Instance Storefront Invalidation", () => {
  let procA: ChildProcess | null = null;
  let procB: ChildProcess | null = null;
  let portA = 0;
  let portB = 0;
  let adminToken = "";
  let customerToken = "";
  let createdBannerId = "";

  before(async () => {
    if (!env.REDIS_URL) {
      throw new Error("REDIS_URL is required for multi-instance Redis Pub/Sub verification");
    }
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }

    const admin = await UserModel.findOneAndUpdate(
      { email: "multi-admin@ishanicollection.local" },
      {
        $setOnInsert: {
          name: "Multi Instance Admin",
          email: "multi-admin@ishanicollection.local",
          role: "admin",
          isActive: true,
        },
      },
      { upsert: true, returnDocument: "after" }
    );
    const customer = await UserModel.findOneAndUpdate(
      { email: "multi-customer@ishanicollection.local" },
      {
        $setOnInsert: {
          name: "Multi Instance Customer",
          email: "multi-customer@ishanicollection.local",
          role: "user",
          isActive: true,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    adminToken = jwt.sign(
      { sub: admin._id.toString(), role: "admin" },
      env.JWT_SECRET,
      { expiresIn: "15m" }
    );
    customerToken = jwt.sign(
      { sub: customer._id.toString(), role: "user" },
      env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    const settled = await Promise.allSettled([
      startWorker(ADAPTER_KEY),
      startWorker(ADAPTER_KEY),
    ]);
    const started = settled
      .filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof startWorker>>> =>
          r.status === "fulfilled"
      )
      .map((r) => r.value);
    const firstRejection = settled.find(
      (r): r is PromiseRejectedResult => r.status === "rejected"
    );
    if (firstRejection) {
      await Promise.all(started.map((w) => stopWorker(w.proc)));
      throw firstRejection.reason;
    }
    const [a, b] = started;
    procA = a.proc;
    portA = a.port;
    procB = b.proc;
    portB = b.port;
  });

  after(async () => {
    if (createdBannerId && portA) {
      await fetch(`http://127.0.0.1:${portA}/api/admin/banners/${createdBannerId}`, {
        method: "DELETE",
        headers: {
          Cookie: `accessToken=${adminToken}; csrfToken=multi-csrf`,
          "X-CSRF-Token": "multi-csrf",
        },
      }).catch(() => undefined);
    }
    await Promise.all([stopWorker(procA), stopWorker(procB)]);
    await UserModel.deleteMany({
      email: {
        $in: [
          "multi-admin@ishanicollection.local",
          "multi-customer@ishanicollection.local",
        ],
      },
    });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("delivers storefront:invalidate from Instance A admin mutation to Instance B customer socket via Redis", async () => {
    const customerSocketOnB = await connectSocket(
      `http://127.0.0.1:${portB}`,
      customerToken
    );

    try {
      const eventPromise = new Promise<{ scope: string; timestamp: number }>(
        (resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Timed out waiting for Redis Pub/Sub event on Instance B")),
            6000
          );
          customerSocketOnB.once(
            "storefront:invalidate",
            (payload: { scope: string; timestamp: number }) => {
              clearTimeout(timer);
              resolve(payload);
            }
          );
        }
      );

      // Execute actual admin mutation on Instance A
      const res = await fetch(`http://127.0.0.1:${portA}/api/admin/banners`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `accessToken=${adminToken}; csrfToken=multi-csrf`,
          "X-CSRF-Token": "multi-csrf",
        },
        body: JSON.stringify({
          title: `Redis Sync Test ${Date.now()}`,
          subtitle: "Multi-instance pubsub verification",
          link: "/shop",
          placement: "strip",
          isActive: false,
        }),
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as { banner?: { _id?: string } };
      createdBannerId = body.banner?._id ?? "";

      const received = await eventPromise;
      assert.equal(received.scope, "banners");
      assert.equal(typeof received.timestamp, "number");
    } finally {
      customerSocketOnB.close();
    }
  });
});
