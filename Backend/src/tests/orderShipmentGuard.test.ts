import assert from "node:assert/strict";
import fs from "node:fs";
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

import { env } from "../config/env";
import { Order } from "../models/order.model";
import { orderService } from "../services/order.service";

const ADMIN_CTX = {
  adminId: new mongoose.Types.ObjectId().toString(),
  ip: "127.0.0.1",
};

describe("Order Status vs Shiprocket Shipment Guardrails", () => {
  const createdOrderIds: mongoose.Types.ObjectId[] = [];

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }
  });

  after(async () => {
    if (createdOrderIds.length > 0) {
      await Order.deleteMany({ _id: { $in: createdOrderIds } });
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  async function makeOrder(overrides: Record<string, unknown>) {
    const doc = await Order.create({
      orderNumber: `IC-GUARD-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      userId: new mongoose.Types.ObjectId(),
      items: [
        {
          productId: new mongoose.Types.ObjectId(),
          variantId: new mongoose.Types.ObjectId(),
          name: "Chanderi Silk",
          colour: "Ivory",
          unit: "piece",
          quantity: 1,
          unitPricePaise: 200000,
          linePaise: 200000,
        },
      ],
      subtotalPaise: 200000,
      discountPaise: 0,
      shippingPaise: 7900,
      codChargePaise: 0,
      taxPaise: 0,
      totalPaise: 207900,
      status: "paid",
      payment: { method: "upi", status: "paid", refundedPaise: 0 },
      shippingAddress: {
        fullName: "Test User",
        phone: "9811000000",
        line1: "10 Test Street",
        city: "Delhi",
        state: "Delhi",
        pincode: "110045",
        country: "India",
      },
      ...overrides,
    });
    createdOrderIds.push(doc._id);
    return doc;
  }

  it("allows manual packed update on Shiprocket order, but blocks shipped when AWB is pending", async () => {
    const ord = await makeOrder({
      shipment: {
        provider: "Shiprocket Lite",
        shiprocketOrderId: "SR-ORD-1",
        shipmentId: "SR-SHIP-1",
        awbCode: "",
        status: "NEW",
      },
    });

    const packed = await orderService.updateStatus(
      ord._id.toString(),
      { status: "packed", note: "Packed for dispatch" },
      ADMIN_CTX
    );
    assert.ok(packed);
    assert.equal(packed.status, "packed");

    await assert.rejects(
      () =>
        orderService.updateStatus(
          ord._id.toString(),
          { status: "shipped", note: "" },
          ADMIN_CTX
        ),
      (err: unknown) => (err as { code?: string }).code === "AWB_REQUIRED_FOR_DISPATCH"
    );
  });

  it("blocks shipped and delivered transitions when Shiprocket shipment is CANCELLED", async () => {
    const ord = await makeOrder({
      status: "packed",
      shipment: {
        provider: "Shiprocket Lite",
        shiprocketOrderId: "SR-ORD-2",
        shipmentId: "SR-SHIP-2",
        awbCode: "",
        status: "CANCELLED",
      },
    });

    await assert.rejects(
      () =>
        orderService.updateStatus(
          ord._id.toString(),
          { status: "shipped", note: "Trying to ship cancelled" },
          ADMIN_CTX
        ),
      (err: unknown) => (err as { code?: string }).code === "SHIPMENT_CANCELLED"
    );
  });

  it("preserves manual shipped and delivered transitions for non-Shiprocket orders", async () => {
    const ord = await makeOrder({
      status: "packed",
    });

    const shipped = await orderService.updateStatus(
      ord._id.toString(),
      { status: "shipped", note: "Manual courier dispatch" },
      ADMIN_CTX
    );
    assert.ok(shipped);
    assert.equal(shipped.status, "shipped");

    const delivered = await orderService.updateStatus(
      ord._id.toString(),
      { status: "delivered", note: "Manual delivery confirmed" },
      ADMIN_CTX
    );
    assert.ok(delivered);
    assert.equal(delivered.status, "delivered");

    await assert.rejects(
      () =>
        orderService.updateStatus(
          ord._id.toString(),
          { status: "return_requested", note: "" },
          ADMIN_CTX
        ),
      (err: unknown) => (err as { code?: string }).code === "RETURN_REQUEST_VIA_MODULE"
    );
  });
});
