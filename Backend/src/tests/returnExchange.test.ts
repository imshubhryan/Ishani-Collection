import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";
import { closeRedisClients } from "../config/redis";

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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

import app from "../app";
import { env } from "../config/env";
import { Category } from "../models/category.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { ReturnExchangePolicy } from "../models/returnExchangePolicy.model";
import { ReturnExchangeRequest } from "../models/returnExchangeRequest.model";
import { UserModel } from "../models/user.model";
import type { IPaymentGateway } from "../services/paymentGateway.service";
import {
  isReturnExchangeTransitionAllowed,
  returnExchangeService,
} from "../services/returnExchange.service";
import type { ShiprocketClient } from "../services/shiprocket.service";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const createdOrderIds: mongoose.Types.ObjectId[] = [];
const createdProductIds: mongoose.Types.ObjectId[] = [];
const createdCategoryIds: mongoose.Types.ObjectId[] = [];
const createdUserIds: mongoose.Types.ObjectId[] = [];
const createdRequestIds: mongoose.Types.ObjectId[] = [];

describe("Return & Exchange + Shiprocket + Razorpay Integration (Isolated MongoDB)", () => {
  let server: http.Server;
  let baseUrl = "";
  let customerAId = "";
  let customerBId = "";
  let adminId = "";
  let customerAToken = "";
  let customerBToken = "";
  let productId = "";
  let variant1Id = "";
  let variant2Id = "";
  let deliveredOrderId = "";
  let pendingOrderId = "";
  let codOrderId = "";

  before(async () => {
    await mongoose.connect(env.MONGO_URI, { dbName: TEST_DB_NAME });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const ts = Date.now();
    const [custA, custB, admin] = await Promise.all([
      UserModel.create({
        name: "Test Customer A",
        email: `re_cust_a_${ts}@example.com`,
        role: "user",
        emailVerified: true,
        passwordHash: "hash",
      }),
      UserModel.create({
        name: "Test Customer B",
        email: `re_cust_b_${ts}@example.com`,
        role: "user",
        emailVerified: true,
        passwordHash: "hash",
      }),
      UserModel.create({
        name: "Test Admin",
        email: `re_admin_${ts}@example.com`,
        role: "admin",
        emailVerified: true,
        passwordHash: "hash",
      }),
    ]);

    customerAId = custA._id.toString();
    customerBId = custB._id.toString();
    adminId = admin._id.toString();
    createdUserIds.push(custA._id, custB._id, admin._id);

    customerAToken = tokenService.signAccessToken(customerAId, "user");
    customerBToken = tokenService.signAccessToken(customerBId, "user");

    const cat = await Category.create({
      name: `RE Silk ${ts}`,
      slug: `re-silk-${ts}`,
      isActive: true,
    });
    createdCategoryIds.push(cat._id);

    const prod = await Product.create({
      name: `RE Chanderi Silk ${ts}`,
      slug: `re-chanderi-silk-${ts}`,
      sku: `SKU-RE-${ts}`,
      width: "44 inches",
      composition: "100% Pure Silk",
      workType: "Woven",
      category: cat._id,
      pricePaise: 240000,
      saleUnit: "metre",
      minOrderQty: 1,
      orderStep: 0.5,
      isActive: true,
      variants: [
        { colourName: "Ivory Gold", colourHex: "#E8DFC8", sku: `SKU-RE-1-${ts}`, stockQty: 10 },
        { colourName: "Deep Plum", colourHex: "#48243E", sku: `SKU-RE-2-${ts}`, stockQty: 8 },
      ],
    });
    productId = prod._id.toString();
    variant1Id = prod.variants[0]._id.toString();
    variant2Id = prod.variants[1]._id.toString();
    createdProductIds.push(prod._id);

    const commonAddr = {
      fullName: "Test Customer A",
      phone: "9876543210",
      line1: "42 Heritage Lane",
      city: "Jaipur",
      state: "Rajasthan",
      pincode: "302001",
      country: "India",
    };

    const [ordDel, ordPending, ordCod] = await Promise.all([
      Order.create({
        orderNumber: `IC-RE-DEL-${ts}`,
        userId: custA._id,
        items: [
          {
            productId: prod._id,
            variantId: prod.variants[0]._id,
            name: prod.name,
            colour: "Ivory Gold",
            image: "",
            unit: "metre",
            quantity: 2,
            unitPricePaise: 240000,
            linePaise: 480000,
          },
        ],
        shippingAddress: commonAddr,
        subtotalPaise: 480000,
        shippingPaise: 0,
        platformFeePaise: 0,
        shippingProvider: "Shiprocket Lite",
        discountPaise: 0,
        totalPaise: 480000,
        status: "delivered",
        statusHistory: [{ status: "delivered", note: "Delivered", at: new Date() }],
        payment: {
          method: "upi",
          status: "paid",
          gatewayPaymentId: `pay_test_${ts}`,
          refundedPaise: 0,
        },
      }),
      Order.create({
        orderNumber: `IC-RE-PEN-${ts}`,
        userId: custA._id,
        items: [
          {
            productId: prod._id,
            variantId: prod.variants[0]._id,
            name: prod.name,
            colour: "Ivory Gold",
            image: "",
            unit: "metre",
            quantity: 1,
            unitPricePaise: 240000,
            linePaise: 240000,
          },
        ],
        shippingAddress: commonAddr,
        subtotalPaise: 240000,
        shippingPaise: 7900,
        platformFeePaise: 0,
        shippingProvider: "Shiprocket Lite",
        discountPaise: 0,
        totalPaise: 247900,
        status: "shipped",
        payment: { method: "upi", status: "paid", gatewayPaymentId: `pay_pen_${ts}`, refundedPaise: 0 },
      }),
      Order.create({
        orderNumber: `IC-RE-COD-${ts}`,
        userId: custA._id,
        items: [
          {
            productId: prod._id,
            variantId: prod.variants[0]._id,
            name: prod.name,
            colour: "Ivory Gold",
            image: "",
            unit: "metre",
            quantity: 1,
            unitPricePaise: 240000,
            linePaise: 240000,
          },
        ],
        shippingAddress: commonAddr,
        subtotalPaise: 240000,
        shippingPaise: 7900,
        platformFeePaise: 0,
        shippingProvider: "Shiprocket Lite",
        discountPaise: 0,
        totalPaise: 247900,
        status: "delivered",
        statusHistory: [{ status: "delivered", note: "Delivered", at: new Date() }],
        payment: { method: "cod", status: "paid", refundedPaise: 0 },
      }),
    ]);

    deliveredOrderId = ordDel._id.toString();
    pendingOrderId = ordPending._id.toString();
    codOrderId = ordCod._id.toString();
    createdOrderIds.push(ordDel._id, ordPending._id, ordCod._id);

    await ReturnExchangePolicy.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          isPublished: true,
          returnWindowDays: 7,
          exchangeWindowDays: 7,
          returnWarehouse: {
            name: "Ishani Atelier Warehouse",
            phone: "9811111111",
            email: "atelier@ishanicollection.com",
            addressLine1: "14 Loom Street",
            city: "New Delhi",
            state: "Delhi",
            pincode: "110001",
            country: "India",
          },
        },
      },
      { upsert: true }
    );
  });

  after(async () => {
    await ReturnExchangeRequest.deleteMany({ _id: { $in: createdRequestIds } });
    await Order.deleteMany({ _id: { $in: createdOrderIds } });
    await Product.deleteMany({ _id: { $in: createdProductIds } });
    await Category.deleteMany({ _id: { $in: createdCategoryIds } });
    await UserModel.deleteMany({ _id: { $in: createdUserIds } });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeRedisClients();
    await mongoose.disconnect();
  });

  it("enforces authentication, customer RBAC, and IDOR isolation", async () => {
    const unauth = await fetch(`${baseUrl}/api/return-exchange/requests`);
    assert.equal(unauth.status, 401);

    const nonAdmin = await fetch(`${baseUrl}/api/admin/return-exchange/requests`, {
      headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${customerAToken}` },
    });
    assert.equal(nonAdmin.status, 403);
  });

  it("rejects non-delivered orders, invalid transitions, and duplicate/over-quantity requests", async () => {
    await assert.rejects(
      () =>
        returnExchangeService.createCustomerRequest(customerAId, {
          orderId: pendingOrderId,
          requestType: "RETURN",
          items: [{ productId, variantId: variant1Id, quantity: 1 }],
          reason: "Damaged fabric",
        }),
      (err: Error & { code?: string }) => err.code === "ORDER_NOT_DELIVERED"
    );

    assert.equal(isReturnExchangeTransitionAllowed("REQUESTED", "REFUNDED"), false);
    assert.equal(isReturnExchangeTransitionAllowed("REQUESTED", "APPROVED"), true);

    const r1 = await returnExchangeService.createCustomerRequest(customerAId, {
      orderId: deliveredOrderId,
      requestType: "RETURN",
      items: [{ productId, variantId: variant1Id, quantity: 1 }],
      reason: "Weave defect",
    });
    createdRequestIds.push(r1._id);
    assert.ok(r1.requestId.startsWith("RET-"));

    // Customer B cannot read Customer A's request
    const idorRes = await fetch(`${baseUrl}/api/return-exchange/requests/${r1._id.toString()}`, {
      headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${customerBToken}` },
    });
    assert.equal(idorRes.status, 404);

    // Requesting 1.5 m when only 1 m remains fails
    await assert.rejects(
      () =>
        returnExchangeService.createCustomerRequest(customerAId, {
          orderId: deliveredOrderId,
          requestType: "RETURN",
          items: [{ productId, variantId: variant1Id, quantity: 1.5 }],
          reason: "Duplicate",
        }),
      (err: Error & { code?: string }) => err.code === "QUANTITY_EXCEEDS_ELIGIBLE"
    );
  });

  it("handles Shiprocket reverse pickup, failure/retry, webhook sync, and Razorpay refund lifecycle", async () => {
    const reqDoc = await ReturnExchangeRequest.findOne({ _id: createdRequestIds[0] });
    assert.ok(reqDoc);

    const adminCtx = { adminId, ip: "127.0.0.1" };
    await returnExchangeService.updateAdminStatus(
      reqDoc._id.toString(),
      { status: "APPROVED" },
      adminCtx
    );

    // 1. Shiprocket failure sets PENDING_RETRY and stores error safely
    const failingShiprocket: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => ({}),
      createReturnShipment: async () => {
        throw new Error("Shiprocket courier unserviceable");
      },
      trackByAwbOrShipment: async () => ({}),
    };

    await assert.rejects(() =>
      returnExchangeService.createOrRetryReversePickup(reqDoc._id.toString(), adminCtx, failingShiprocket)
    );
    const afterFail = await ReturnExchangeRequest.findById(reqDoc._id);
    assert.equal(afterFail?.shipmentStatus, "PENDING_RETRY");
    assert.equal(afterFail?.retryCount, 1);

    // 2. Retry succeeds and is idempotent
    let returnCallCount = 0;
    const mockShiprocket: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => ({
        order_id: 9002,
        shipment_id: 9102,
        awb_code: "AWB-EXC-9102",
        courier_name: "BlueDart",
      }),
      createReturnShipment: async () => {
        returnCallCount += 1;
        return {
          order_id: 8001,
          shipment_id: 8101,
          awb_code: "AWB-RET-8101",
          courier_name: "Delhivery Reverse",
        };
      },
      trackByAwbOrShipment: async () => ({}),
    };

    const booked = await returnExchangeService.createOrRetryReversePickup(
      reqDoc._id.toString(),
      adminCtx,
      mockShiprocket
    );
    assert.equal(booked.alreadyBooked, false);
    assert.equal(booked.request.returnAwb, "AWB-RET-8101");

    const retriedIdempotent = await returnExchangeService.createOrRetryReversePickup(
      reqDoc._id.toString(),
      adminCtx,
      mockShiprocket
    );
    assert.equal(retriedIdempotent.alreadyBooked, true);
    assert.equal(returnCallCount, 1);

    // 3. Shiprocket webhook sync advances to RECEIVED_AT_WAREHOUSE
    await returnExchangeService.handleShiprocketWebhook({
      awb: "AWB-RET-8101",
      current_status: "Delivered",
    });
    const receivedDoc = await ReturnExchangeRequest.findById(reqDoc._id);
    assert.equal(receivedDoc?.internalStatus, "RECEIVED_AT_WAREHOUSE");

    // 4. Quality inspection -> REFUND_PENDING -> Razorpay Refund -> Webhook confirmation
    await returnExchangeService.updateAdminStatus(reqDoc._id.toString(), { status: "QUALITY_CHECK" }, adminCtx);
    await returnExchangeService.updateAdminStatus(
      reqDoc._id.toString(),
      { status: "REFUND_PENDING", inspectionStatus: "PASSED", inspectionNotes: "Fabric intact" },
      adminCtx
    );

    const mockGateway: IPaymentGateway = {
      isConfigured: () => true,
      createRazorpayOrder: async () => ({ id: "o1", amount: 100, currency: "INR", receipt: "r1", status: "created" }),
      verifyPaymentSignature: () => true,
      verifyWebhookSignature: () => true,
      fetchPaymentStatus: async () => ({ id: "p1", order_id: "o1", amount: 100, currency: "INR", status: "captured" }),
      refund: async () => ({ refundId: "rfnd_test_8101", status: "processed", isPlaceholder: false }),
    };

    const refundedInit = await returnExchangeService.initiateRefund(
      reqDoc._id.toString(),
      adminCtx,
      mockGateway
    );
    assert.equal(refundedInit.internalStatus, "REFUND_INITIATED");
    assert.equal(refundedInit.razorpayRefundId, "rfnd_test_8101");

    // Duplicate refund rejected
    await assert.rejects(
      () => returnExchangeService.initiateRefund(reqDoc._id.toString(), adminCtx, mockGateway),
      (err: Error & { code?: string }) => err.code === "INVALID_REFUND_STATE" || err.code === "DUPLICATE_REFUND"
    );

    // Razorpay webhook confirms refund
    await returnExchangeService.handleRazorpayRefundWebhook("refund.processed", { id: "rfnd_test_8101" });
    const confirmed = await ReturnExchangeRequest.findById(reqDoc._id);
    assert.equal(confirmed?.internalStatus, "REFUNDED");
    assert.equal(confirmed?.refundStatus, "CONFIRMED");
  });

  it("blocks Razorpay refund on COD orders and handles Exchange forward shipment", async () => {
    const adminCtx = { adminId, ip: "127.0.0.1" };
    const codReq = await returnExchangeService.createCustomerRequest(customerAId, {
      orderId: codOrderId,
      requestType: "RETURN",
      items: [{ productId, variantId: variant1Id, quantity: 1 }],
      reason: "Colour mismatch",
    });
    createdRequestIds.push(codReq._id);
    await returnExchangeService.updateAdminStatus(codReq._id.toString(), { status: "APPROVED" }, adminCtx);
    await returnExchangeService.updateAdminStatus(codReq._id.toString(), { status: "REVERSE_PICKUP_PENDING" }, adminCtx);
    await returnExchangeService.updateAdminStatus(codReq._id.toString(), { status: "PICKED_UP" }, adminCtx);
    await returnExchangeService.updateAdminStatus(codReq._id.toString(), { status: "RECEIVED_AT_WAREHOUSE" }, adminCtx);
    await returnExchangeService.updateAdminStatus(codReq._id.toString(), { status: "QUALITY_CHECK" }, adminCtx);
    await returnExchangeService.updateAdminStatus(
      codReq._id.toString(),
      { status: "REFUND_PENDING", inspectionStatus: "PASSED" },
      adminCtx
    );
    await assert.rejects(
      () => returnExchangeService.initiateRefund(codReq._id.toString(), adminCtx),
      (err: Error & { code?: string }) => err.code === "COD_RAZORPAY_BLOCKED"
    );

    // Exchange lifecycle on remaining 1m of deliveredOrderId
    const excReq = await returnExchangeService.createCustomerRequest(customerAId, {
      orderId: deliveredOrderId,
      requestType: "EXCHANGE",
      items: [{ productId, variantId: variant1Id, quantity: 1 }],
      reason: "Prefer Deep Plum colourway",
      exchangeVariantId: variant2Id,
    });
    createdRequestIds.push(excReq._id);
    assert.ok(excReq.requestId.startsWith("EXC-"));

    await returnExchangeService.updateAdminStatus(excReq._id.toString(), { status: "APPROVED" }, adminCtx);
    await returnExchangeService.updateAdminStatus(excReq._id.toString(), { status: "REVERSE_PICKUP_PENDING" }, adminCtx);
    await returnExchangeService.updateAdminStatus(excReq._id.toString(), { status: "PICKED_UP" }, adminCtx);
    await returnExchangeService.updateAdminStatus(excReq._id.toString(), { status: "RECEIVED_AT_WAREHOUSE" }, adminCtx);
    await returnExchangeService.updateAdminStatus(excReq._id.toString(), { status: "QUALITY_CHECK" }, adminCtx);
    await returnExchangeService.updateAdminStatus(
      excReq._id.toString(),
      { status: "EXCHANGE_APPROVED", inspectionStatus: "PASSED" },
      adminCtx
    );

    const mockExchangeShiprocket: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => ({
        order_id: 9901,
        shipment_id: 9902,
        awb_code: "AWB-EXC-9902",
        courier_name: "BlueDart",
      }),
      trackByAwbOrShipment: async () => ({}),
    };

    const shipped = await returnExchangeService.createOrRetryExchangeShipment(
      excReq._id.toString(),
      adminCtx,
      mockExchangeShiprocket
    );
    assert.equal(shipped.request.internalStatus, "EXCHANGE_SHIPPED");
    assert.equal(shipped.request.exchangeAwb, "AWB-EXC-9902");

    await returnExchangeService.handleShiprocketWebhook({
      awb: "AWB-EXC-9902",
      current_status: "Delivered",
    });
    const deliveredExc = await ReturnExchangeRequest.findById(excReq._id);
    assert.equal(deliveredExc?.internalStatus, "EXCHANGE_DELIVERED");
  });

  it("prevents concurrent duplicate Razorpay refunds with atomic lock", async () => {
    const reqDoc = await ReturnExchangeRequest.create({
      requestId: `RET-LOCK-${Date.now()}`,
      customer: new mongoose.Types.ObjectId(customerAId),
      originalOrder: new mongoose.Types.ObjectId(deliveredOrderId),
      items: [
        {
          productId: new mongoose.Types.ObjectId(productId),
          variantId: new mongoose.Types.ObjectId(variant1Id),
          name: "Test Chanderi Silk",
          colour: "Ivory",
          unit: "metre",
          quantity: 1,
          unitPricePaise: 100000,
          linePaise: 100000,
          image: "",
        },
      ],
      requestType: "RETURN",
      reason: "Damaged",
      internalStatus: "REFUND_PENDING",
      shipmentStatus: "DELIVERED",
      refundStatus: "ELIGIBLE",
      inspectionStatus: "PASSED",
    });
    createdRequestIds.push(reqDoc._id);

    let gatewayCalls = 0;
    const slowGateway: IPaymentGateway = {
      isConfigured: () => true,
      createRazorpayOrder: async () => ({ id: "o1", amount: 100, currency: "INR", receipt: "r1", status: "created" }),
      verifyPaymentSignature: () => true,
      verifyWebhookSignature: () => true,
      fetchPaymentStatus: async () => ({ id: "p1", order_id: "o1", amount: 100, currency: "INR", status: "captured" }),
      refund: async () => {
        gatewayCalls += 1;
        await new Promise((r) => setTimeout(r, 80));
        return { refundId: `rfnd_lock_${Date.now()}`, status: "processed", isPlaceholder: false };
      },
    };

    const localAdminCtx = { adminId: adminId, ip: "127.0.0.1" };
    const results = await Promise.allSettled([
      returnExchangeService.initiateRefund(reqDoc._id.toString(), localAdminCtx, slowGateway),
      returnExchangeService.initiateRefund(reqDoc._id.toString(), localAdminCtx, slowGateway),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(gatewayCalls, 1);
    const err = (rejected[0] as PromiseRejectedResult).reason as { code?: string };
    assert.equal(err.code, "DUPLICATE_REFUND");
  });

  it("serializes concurrent createCustomerRequest calls and reserves/restores exchange stock", async () => {
    const prodBefore = await Product.findById(productId);
    const variant2Before = prodBefore?.variants.find((v) => v._id.toString() === variant2Id);
    const initialStock = variant2Before?.stockQty ?? 0;
    assert.ok(initialStock >= 1);

    // 1. Create a fresh delivered order with 1 unit to test concurrent over-request prevention
    const freshOrder = await Order.create({
      orderNumber: `IC-RECONC-${Date.now()}`,
      userId: new mongoose.Types.ObjectId(customerAId),
      items: [
        {
          productId: new mongoose.Types.ObjectId(productId),
          variantId: new mongoose.Types.ObjectId(variant1Id),
          name: "Test Chanderi Silk",
          colour: "Ivory",
          image: "",
          unit: "metre",
          quantity: 1,
          unitPricePaise: 100000,
          linePaise: 100000,
        },
      ],
      shippingAddress: {
        fullName: "Customer A",
        phone: "9811111111",
        line1: "12 Rose Lane",
        city: "New Delhi",
        state: "Delhi",
        pincode: "110001",
        country: "India",
      },
      subtotalPaise: 100000,
      shippingPaise: 0,
      discountPaise: 0,
      taxPaise: 5000,
      totalPaise: 100000,
      payment: { method: "razorpay", status: "paid", gatewayPaymentId: "pay_reconc_1", refundedPaise: 0 },
      status: "delivered",
    });
    createdOrderIds.push(freshOrder._id);

    const reqResults = await Promise.allSettled([
      returnExchangeService.createCustomerRequest(customerAId, {
        orderId: freshOrder._id.toString(),
        requestType: "EXCHANGE",
        items: [{ productId, variantId: variant1Id, quantity: 1 }],
        reason: "Colour swap",
        exchangeVariantId: variant2Id,
      }),
      returnExchangeService.createCustomerRequest(customerAId, {
        orderId: freshOrder._id.toString(),
        requestType: "EXCHANGE",
        items: [{ productId, variantId: variant1Id, quantity: 1 }],
        reason: "Colour swap",
        exchangeVariantId: variant2Id,
      }),
    ]);

    const okReqs = reqResults.filter((r) => r.status === "fulfilled");
    const failReqs = reqResults.filter((r) => r.status === "rejected");
    assert.equal(okReqs.length, 1);
    assert.equal(failReqs.length, 1);
    const createdExc = (okReqs[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof returnExchangeService.createCustomerRequest>>>).value;
    createdRequestIds.push(createdExc._id);

    // 2. Move exchange to EXCHANGE_APPROVED, simulate Shiprocket failure -> stock must be restored
    await ReturnExchangeRequest.updateOne(
      { _id: createdExc._id },
      { $set: { internalStatus: "EXCHANGE_APPROVED", inspectionStatus: "PASSED" } }
    );

    const failingShiprocket: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => {
        throw new Error("Simulated Shiprocket failure");
      },
      trackByAwbOrShipment: async () => ({}),
    };

    const localAdminCtx = { adminId: adminId, ip: "127.0.0.1" };
    await assert.rejects(() =>
      returnExchangeService.createOrRetryExchangeShipment(
        createdExc._id.toString(),
        localAdminCtx,
        failingShiprocket
      )
    );
    const prodAfterFail = await Product.findById(productId);
    const variant2AfterFail = prodAfterFail?.variants.find((v) => v._id.toString() === variant2Id);
    assert.equal(variant2AfterFail?.stockQty, initialStock);

    // 3. Succeeding Shiprocket call decrements replacement stock by 1
    const okShiprocket: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => ({
        order_id: 9911,
        shipment_id: 9912,
        awb_code: `AWB-EXC-${Date.now()}`,
        courier_name: "BlueDart",
      }),
      trackByAwbOrShipment: async () => ({}),
    };
    await returnExchangeService.createOrRetryExchangeShipment(
      createdExc._id.toString(),
      localAdminCtx,
      okShiprocket
    );
    const prodAfterSuccess = await Product.findById(productId);
    const variant2AfterSuccess = prodAfterSuccess?.variants.find((v) => v._id.toString() === variant2Id);
    assert.equal(variant2AfterSuccess?.stockQty, initialStock - 1);
  });
});
