import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

import app from "../app";
import { env } from "../config/env";
import { closeRedisClients } from "../config/redis";
import { Order } from "../models/order.model";
import { UserModel } from "../models/user.model";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const createdUserIds: mongoose.Types.ObjectId[] = [];
const createdOrderIds: mongoose.Types.ObjectId[] = [];

describe("Customer My Orders & Tracking API (Isolated MongoDB + IDOR Security)", () => {
  let server: http.Server;
  let baseUrl: string;
  let cookieA: string;
  let cookieB: string;
  let orderAProcessingId: string;
  let orderAShippedId: string;
  let orderACancelledId: string;
  const tag = Date.now();

  before(async () => {
    await mongoose.connect(env.MONGO_URI, { dbName: TEST_DB_NAME });

    const userA = await UserModel.create({
      name: "Customer A",
      email: `cust-a-${tag}@test.local`,
      passwordHash: "hashed-placeholder",
      role: "user",
      emailVerified: true,
    });
    const userB = await UserModel.create({
      name: "Customer B",
      email: `cust-b-${tag}@test.local`,
      passwordHash: "hashed-placeholder",
      role: "user",
      emailVerified: true,
    });
    createdUserIds.push(userA._id, userB._id);

    const tokenA = tokenService.signAccessToken(userA._id.toString(), "user");
    const tokenB = tokenService.signAccessToken(userB._id.toString(), "user");
    cookieA = `${ACCESS_TOKEN_COOKIE}=${tokenA}`;
    cookieB = `${ACCESS_TOKEN_COOKIE}=${tokenB}`;

    const prodId = new mongoose.Types.ObjectId();
    const varId = new mongoose.Types.ObjectId();
    const baseAddr = {
      fullName: "Customer A",
      phone: "9876543210",
      line1: "12 Silk Lane",
      line2: "",
      city: "Jaipur",
      state: "Rajasthan",
      pincode: "302001",
      country: "India",
    };
    const baseItem = {
      productId: prodId,
      variantId: varId,
      name: "Chanderi Tissue",
      colour: "Ivory",
      unit: "metre" as const,
      quantity: 2,
      unitPricePaise: 100000,
      linePaise: 200000,
    };

    const o1 = await Order.create({
      orderNumber: `IC-ORD-${tag}-1`,
      userId: userA._id,
      items: [baseItem],
      shippingAddress: baseAddr,
      subtotalPaise: 200000,
      shippingPaise: 7900,
      platformFeePaise: 0,
      shippingProvider: "Shiprocket Lite",
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 207900,
      payment: {
        method: "cod",
        status: "pending",
        gatewaySignature: "secret-sig-must-not-leak",
        refundedPaise: 0,
      },
      status: "packed",
      statusHistory: [{ status: "created", note: "Placed", at: new Date() }],
      tracking: { courier: "", trackingNumber: "", trackingUrl: "" },
    });

    const o2 = await Order.create({
      orderNumber: `IC-ORD-${tag}-2`,
      userId: userA._id,
      items: [baseItem],
      shippingAddress: baseAddr,
      subtotalPaise: 300000,
      shippingPaise: 0,
      platformFeePaise: 0,
      shippingProvider: "Shiprocket Lite",
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 300000,
      payment: { method: "razorpay", status: "paid", gatewayPaymentId: "pay_test_123", refundedPaise: 0 },
      status: "shipped",
      statusHistory: [
        { status: "created", note: "Placed", at: new Date(Date.now() - 3600_000) },
        { status: "paid", note: "Paid", at: new Date(Date.now() - 3000_000) },
        { status: "packed", note: "Packed", at: new Date(Date.now() - 2000_000) },
        { status: "shipped", note: "Shipped", at: new Date(Date.now() - 1000_000) },
      ],
      tracking: {
        courier: "Delhivery Surface",
        trackingNumber: "AWBTEST999",
        trackingUrl: "https://shiprocket.co/tracking/AWBTEST999",
      },
      shipment: {
        provider: "Shiprocket Lite",
        shiprocketOrderId: "internal-sr-999",
        shipmentId: "internal-ship-999",
        awbCode: "AWBTEST999",
        courierName: "Delhivery Surface",
        status: "In Transit",
        trackingUrl: "https://shiprocket.co/tracking/AWBTEST999",
        lastError: "internal-error-must-not-leak",
        shipmentStatusHistory: [
          { status: "In Transit", location: "Jaipur Hub", activity: "Arrived at hub", at: new Date() },
        ],
      },
    });

    const o3 = await Order.create({
      orderNumber: `IC-ORD-${tag}-3`,
      userId: userA._id,
      items: [baseItem],
      shippingAddress: baseAddr,
      subtotalPaise: 200000,
      shippingPaise: 7900,
      platformFeePaise: 0,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 207900,
      payment: { method: "cod", status: "cancelled", refundedPaise: 0 },
      status: "cancelled",
      statusHistory: [{ status: "cancelled", note: "Cancelled by user", at: new Date() }],
      tracking: { courier: "", trackingNumber: "", trackingUrl: "" },
    });

    createdOrderIds.push(o1._id, o2._id, o3._id);
    orderAProcessingId = o1._id.toString();
    orderAShippedId = o2._id.toString();
    orderACancelledId = o3._id.toString();

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      if (createdOrderIds.length > 0) {
        await Order.deleteMany({ _id: { $in: createdOrderIds } }).exec();
      }
      if (createdUserIds.length > 0) {
        await UserModel.deleteMany({ _id: { $in: createdUserIds } }).exec();
      }
    } finally {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await closeRedisClients();
      await mongoose.disconnect();
    }
  });

  it("supports pagination, status filtering, and orderNumber search scoped to authenticated customer", async () => {
    const page1Res = await fetch(`${baseUrl}/api/account/orders?page=1&limit=2`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(page1Res.status, 200);
    const page1Json = (await page1Res.json()) as { items: unknown[]; pagination: { total: number; totalPages: number } };
    assert.equal(page1Json.items.length, 2);
    assert.equal(page1Json.pagination.total, 3);
    assert.equal(page1Json.pagination.totalPages, 2);

    const shippedRes = await fetch(`${baseUrl}/api/account/orders?status=shipped`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(shippedRes.status, 200);
    const shippedJson = (await shippedRes.json()) as { items: Array<{ _id: string }> };
    assert.equal(shippedJson.items.length, 1);
    assert.equal(shippedJson.items[0]!._id, orderAShippedId);

    const searchRes = await fetch(`${baseUrl}/api/account/orders?search=${encodeURIComponent(`IC-ORD-${tag}-3`)}`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { items: Array<{ _id: string }> };
    assert.equal(searchJson.items.length, 1);
    assert.equal(searchJson.items[0]!._id, orderACancelledId);

    // Customer B has 0 orders
    const bListRes = await fetch(`${baseUrl}/api/account/orders`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(bListRes.status, 200);
    const bListJson = (await bListRes.json()) as { items: unknown[] };
    assert.equal(bListJson.items.length, 0);
  });

  it("returns sanitized order details and tracking for owner and blocks IDOR / unauthenticated access", async () => {
    // Owner order details
    const detailRes = await fetch(`${baseUrl}/api/account/orders/${orderAShippedId}`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as { order: Record<string, unknown> };
    const payment = detailJson.order.payment as Record<string, unknown>;
    const shipment = detailJson.order.shipment as Record<string, unknown>;
    assert.equal(payment.gatewaySignature, undefined);
    assert.equal(shipment.lastError, undefined);
    assert.equal(shipment.shiprocketOrderId, undefined);
    assert.equal(shipment.awbCode, "AWBTEST999");

    // Owner tracking endpoint
    const trackRes = await fetch(`${baseUrl}/api/account/orders/${orderAShippedId}/tracking`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(trackRes.status, 200);
    const trackJson = (await trackRes.json()) as {
      tracking: { shipment: { awbCode: string; shipmentStatusHistory: unknown[] } };
    };
    assert.equal(trackJson.tracking.shipment.awbCode, "AWBTEST999");
    assert.equal(trackJson.tracking.shipment.shipmentStatusHistory.length, 1);

    // IDOR: Customer B cannot access Customer A's order or tracking
    const idorDetail = await fetch(`${baseUrl}/api/account/orders/${orderAProcessingId}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(idorDetail.status, 404);

    const idorTrack = await fetch(`${baseUrl}/api/account/orders/${orderAShippedId}/tracking`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(idorTrack.status, 404);

    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/account/orders/${orderAShippedId}/tracking`);
    assert.equal(unauth.status, 401);

    // Invalid ID returns 404
    const invalidId = await fetch(`${baseUrl}/api/account/orders/not-a-valid-id/tracking`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(invalidId.status, 404);
  });
});
