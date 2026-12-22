import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it, mock } from "node:test";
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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

import http from "node:http";
import type { AddressInfo } from "node:net";
import app from "../app";
import { env } from "../config/env";
import { closeRedisClients } from "../config/redis";
import { AppError } from "../types/common";
import { AuditLog } from "../models/auditLog.model";
import { Category } from "../models/category.model";
import { Coupon } from "../models/coupon.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { Settings } from "../models/settings.model";
import { UserModel } from "../models/user.model";
import { auditLogService } from "../services/auditLog.service";
import { checkoutService } from "../services/checkout.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import {
  calculateShippingBreakdown,
  DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
  DEFAULT_SHIPPING_FLAT_RATE_PAISE,
  PLATFORM_FEE_PAISE,
} from "../services/shipping.service";
import {
  defaultShiprocketClient,
  resetShiprocketServiceabilityCacheForTests,
  setShiprocketReconcileDelayForTests,
  shiprocketService,
  type ShiprocketClient,
} from "../services/shiprocket.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const createdOrderIds: mongoose.Types.ObjectId[] = [];
const createdProductIds: mongoose.Types.ObjectId[] = [];
const createdCategoryIds: mongoose.Types.ObjectId[] = [];
const createdUserIds: mongoose.Types.ObjectId[] = [];

describe("Shipping Calculation (Pure Unit Tests)", () => {
  it("calculates exact shipping and platform fee across all required subtotal thresholds", () => {
    const cases = [
      { rupees: 0, expectedShippingPaise: 0, expectedRemainingPaise: 250000, expectedFree: false },
      { rupees: 999, expectedShippingPaise: 7900, expectedRemainingPaise: 150100, expectedFree: false },
      { rupees: 2000, expectedShippingPaise: 7900, expectedRemainingPaise: 50000, expectedFree: false },
      { rupees: 2499, expectedShippingPaise: 7900, expectedRemainingPaise: 100, expectedFree: false },
      { rupees: 2500, expectedShippingPaise: 0, expectedRemainingPaise: 0, expectedFree: true },
      { rupees: 3000, expectedShippingPaise: 0, expectedRemainingPaise: 0, expectedFree: true },
    ];

    for (const c of cases) {
      const result = calculateShippingBreakdown({
        merchandiseSubtotalPaise: c.rupees * 100,
        shippingFlatRatePaise: DEFAULT_SHIPPING_FLAT_RATE_PAISE,
        freeShippingAbovePaise: DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
        shippingProvider: "Shiprocket Lite",
      });

      assert.equal(result.shippingChargePaise, c.expectedShippingPaise, `₹${c.rupees} shipping`);
      assert.equal(result.platformFeePaise, PLATFORM_FEE_PAISE, `₹${c.rupees} platform fee`);
      assert.equal(result.remainingForFreeShippingPaise, c.expectedRemainingPaise, `₹${c.rupees} remaining`);
      assert.equal(result.isFreeShipping, c.expectedFree, `₹${c.rupees} isFreeShipping`);
      assert.equal(result.shippingProvider, "Shiprocket Lite");
    }
  });

  it("calculates 3% COD surcharge on (product subtotal + shipping) non-recursively and ₹0 for prepaid", () => {
    // Example A: ₹900 COD -> shipping ₹79, COD base ₹979, COD fee ₹29.37 (2937 paise), total ₹1,008.37 (100837 paise)
    const cod900 = calculateShippingBreakdown({
      merchandiseSubtotalPaise: 90000,
      shippingFlatRatePaise: DEFAULT_SHIPPING_FLAT_RATE_PAISE,
      freeShippingAbovePaise: DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
      paymentMethod: "cod",
    });
    assert.equal(cod900.shippingChargePaise, 7900);
    assert.equal(cod900.codCalculationBasePaise, 97900);
    assert.equal(cod900.codChargePaise, 2937);
    assert.equal(cod900.platformFeePaise, 0);
    assert.equal(cod900.merchandiseSubtotalPaise + cod900.shippingChargePaise + cod900.codChargePaise, 100837);

    // Example B: ₹2,500 COD -> shipping ₹0, COD base ₹2,500, COD fee ₹75 (7500 paise), total ₹2,575 (257500 paise)
    const cod2500 = calculateShippingBreakdown({
      merchandiseSubtotalPaise: 250000,
      shippingFlatRatePaise: DEFAULT_SHIPPING_FLAT_RATE_PAISE,
      freeShippingAbovePaise: DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
      paymentMethod: "cod",
    });
    assert.equal(cod2500.shippingChargePaise, 0);
    assert.equal(cod2500.codCalculationBasePaise, 250000);
    assert.equal(cod2500.codChargePaise, 7500);
    assert.equal(cod2500.merchandiseSubtotalPaise + cod2500.shippingChargePaise + cod2500.codChargePaise, 257500);

    // Example C: ₹900 Prepaid -> shipping ₹79, COD fee ₹0, total ₹979 (97900 paise)
    const prepaid900 = calculateShippingBreakdown({
      merchandiseSubtotalPaise: 90000,
      shippingFlatRatePaise: DEFAULT_SHIPPING_FLAT_RATE_PAISE,
      freeShippingAbovePaise: DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
      paymentMethod: "razorpay",
    });
    assert.equal(prepaid900.shippingChargePaise, 7900);
    assert.equal(prepaid900.codCalculationBasePaise, 0);
    assert.equal(prepaid900.codChargePaise, 0);
    assert.equal(prepaid900.merchandiseSubtotalPaise + prepaid900.shippingChargePaise + prepaid900.codChargePaise, 97900);

    // Boundary: ₹2,499.99 (249999 paise) vs ₹2,500 (250000 paise)
    const belowThreshold = calculateShippingBreakdown({
      merchandiseSubtotalPaise: 249999,
      shippingFlatRatePaise: DEFAULT_SHIPPING_FLAT_RATE_PAISE,
      freeShippingAbovePaise: DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE,
      paymentMethod: "cod",
    });
    assert.equal(belowThreshold.isFreeShipping, false);
    assert.equal(belowThreshold.shippingChargePaise, 7900);
    assert.equal(belowThreshold.codCalculationBasePaise, 257899);
    assert.equal(belowThreshold.codChargePaise, 7737);
  });
});

describe("Shipping & Shiprocket Lite Integration (Isolated MongoDB)", () => {
  let testUserId: string;
  let testAdminId: string;
  let testProductId: string;
  let testVariantId: string;
  let prevSettingsSnapshot: Record<string, unknown> | null = null;
  let prevWebhookToken = "";

  before(async () => {
    await mongoose.connect(env.MONGO_URI, { dbName: TEST_DB_NAME });

    const existingSettings = await Settings.findOne().lean().exec();
    if (existingSettings) {
      prevSettingsSnapshot = { ...existingSettings };
    }

    await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          shippingProvider: "Shiprocket Lite",
          baseCourierCostPaise: 5000,
          shippingFlatRatePaise: 7900,
          freeShippingAbovePaise: 250000,
          platformFeePaise: 0,
          codChargesStatus: "pending_verification",
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    ).exec();

    const suffix = Date.now();
    const customer = await UserModel.create({
      name: "Shipping Test Customer",
      email: `ship-customer-${suffix}@test.local`,
      passwordHash: "hashed-test-password-placeholder",
      role: "user",
      emailVerified: true,
    });
    createdUserIds.push(customer._id);
    testUserId = customer._id.toString();

    const admin = await UserModel.create({
      name: "Shipping Test Admin",
      email: `ship-admin-${suffix}@test.local`,
      passwordHash: "hashed-test-password-placeholder",
      role: "admin",
      emailVerified: true,
    });
    createdUserIds.push(admin._id);
    testAdminId = admin._id.toString();

    const category = await Category.create({
      name: `Shipping Test Cat ${suffix}`,
      slug: `shipping-test-cat-${suffix}`,
      isActive: true,
    });
    createdCategoryIds.push(category._id);

    const product = await Product.create({
      name: `Test Chanderi Weave ${suffix}`,
      slug: `test-chanderi-weave-${suffix}`,
      sku: `TEST-SHIP-${suffix}`,
      description: "Test silk fabric for shipping integration audit.",
      category: category._id,
      workType: "Woven",
      composition: "Silk",
      width: "44 inches",
      pricePaise: 100000, // ₹1,000 per metre
      saleUnit: "metre",
      minOrderQty: 0.5,
      orderStep: 0.5,
      isActive: true,
      isArchived: false,
      variants: [
        {
          colourName: "Ivory",
          colourHex: "#F5F1E8",
          sku: `TEST-SHIP-IV-${suffix}`,
          stockQty: 50,
          images: [{ url: "https://example.com/ivory.webp", publicId: `pub_ship_${suffix}` }],
        },
      ],
    });
    createdProductIds.push(product._id);
    testProductId = product._id.toString();
    testVariantId = product.variants[0]!._id!.toString();

    prevWebhookToken = env.SHIPROCKET_WEBHOOK_TOKEN;
    (env as { SHIPROCKET_WEBHOOK_TOKEN: string }).SHIPROCKET_WEBHOOK_TOKEN =
      "test-shiprocket-webhook-secret";
    setShiprocketReconcileDelayForTests(15);
  });

  after(async () => {
    try {
      setShiprocketReconcileDelayForTests(2000);
      mock.restoreAll();
      (env as { SHIPROCKET_WEBHOOK_TOKEN: string }).SHIPROCKET_WEBHOOK_TOKEN =
        prevWebhookToken;

      if (createdOrderIds.length > 0) {
        await Order.deleteMany({ _id: { $in: createdOrderIds } }).exec();
      }
      if (createdProductIds.length > 0) {
        await Product.deleteMany({ _id: { $in: createdProductIds } }).exec();
      }
      if (createdCategoryIds.length > 0) {
        await Category.deleteMany({ _id: { $in: createdCategoryIds } }).exec();
      }
      if (createdUserIds.length > 0) {
        await UserModel.deleteMany({ _id: { $in: createdUserIds } }).exec();
      }
      if (prevSettingsSnapshot) {
        await Settings.findOneAndUpdate({}, { $set: prevSettingsSnapshot }).exec();
      } else {
        await Settings.deleteMany({}).exec();
      }
    } finally {
      await closeRedisClients();
      await mongoose.disconnect();
    }
  });

  it("charges ₹79 shipping when order subtotal is ₹2,000 (< ₹2,500) and persists platformFeePaise = 0", async () => {
    const res = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [
        {
          productId: testProductId,
          variantId: testVariantId,
          quantity: 2, // 2 * ₹1,000 = ₹2,000 (200000 paise)
        },
      ],
      shippingAddress: {
        fullName: "Asha Devi",
        phone: "9876543210",
        line1: "14 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      couponCode: "",
    });

    const createdOrder = res.order as unknown as {
      _id: mongoose.Types.ObjectId;
      subtotalPaise: number;
      shippingPaise: number;
      platformFeePaise: number;
      shippingProvider: string;
      totalPaise: number;
    };
    createdOrderIds.push(createdOrder._id);
    assert.equal(createdOrder.subtotalPaise, 200000);
    assert.equal(createdOrder.shippingPaise, 7900);
    assert.equal(createdOrder.platformFeePaise, 0);
    assert.equal(createdOrder.shippingProvider, "Shiprocket Lite");
    // 200000 + 7900 = 207900; + 3% COD surcharge (6237) = 214137 paise
    assert.equal(createdOrder.totalPaise, 214137);
  });

  it("applies FREE shipping when order subtotal is ₹3,000 (>= ₹2,500)", async () => {
    const res = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [
        {
          productId: testProductId,
          variantId: testVariantId,
          quantity: 3, // 3 * ₹1,000 = ₹3,000 (300000 paise)
        },
      ],
      shippingAddress: {
        fullName: "Asha Devi",
        phone: "9876543210",
        line1: "14 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      couponCode: "",
    });

    const createdOrder = res.order as unknown as {
      _id: mongoose.Types.ObjectId;
      subtotalPaise: number;
      shippingPaise: number;
      platformFeePaise: number;
      totalPaise: number;
    };
    createdOrderIds.push(createdOrder._id);
    assert.equal(createdOrder.subtotalPaise, 300000);
    assert.equal(createdOrder.shippingPaise, 0);
    assert.equal(createdOrder.platformFeePaise, 0);
    // 300000 + 0 = 300000; + 3% COD surcharge (9000) = 309000 paise
    assert.equal(createdOrder.totalPaise, 309000);
  });

  it("applies FREE shipping when order subtotal is exactly ₹2,500 (== ₹2,500 threshold)", async () => {
    const res = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [
        {
          productId: testProductId,
          variantId: testVariantId,
          quantity: 2.5, // 2.5 * ₹1,000 = ₹2,500 (250000 paise)
        },
      ],
      shippingAddress: {
        fullName: "Asha Devi",
        phone: "9876543210",
        line1: "14 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      couponCode: "",
    });

    const createdOrder = res.order as unknown as {
      _id: mongoose.Types.ObjectId;
      subtotalPaise: number;
      shippingPaise: number;
      platformFeePaise: number;
      totalPaise: number;
    };
    createdOrderIds.push(createdOrder._id);
    assert.equal(createdOrder.subtotalPaise, 250000);
    assert.equal(createdOrder.shippingPaise, 0);
    assert.equal(createdOrder.platformFeePaise, 0);
    // 250000 + 0 = 250000; + 3% COD surcharge (7500) = 257500 paise
    assert.equal(createdOrder.totalPaise, 257500);
  });

  it("creates Shiprocket Lite shipment idempotently and handles authenticated webhook updates", async () => {
    const orderId = createdOrderIds[0]!.toString();
    const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const testAwb = `SRTESTAWB_${uniqueSuffix}`;
    const testSrOrderId = `901${uniqueSuffix.slice(-6)}`;
    const testShipmentId = `801${uniqueSuffix.slice(-6)}`;
    let createCalls = 0;

    const mockClient: ShiprocketClient = {
      async authenticate() {
        return "mock-sr-token";
      },
      async createAdhocOrder() {
        createCalls += 1;
        return {
          order_id: testSrOrderId,
          shipment_id: testShipmentId,
          awb_code: testAwb,
          courier_name: "Delhivery Surface",
          status: "NEW",
        };
      },
      async trackByAwbOrShipment() {
        return {
          currentStatus: "In Transit",
          courierName: "Delhivery Surface",
          awbCode: testAwb,
          trackingUrl: `https://shiprocket.co/tracking/${testAwb}`,
        };
      },
    };

    const first = await shiprocketService.createShipmentForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      mockClient
    );
    assert.equal(first.created, true);
    assert.equal(createCalls, 1);
    assert.equal(first.order?.shipment?.shipmentId, testShipmentId);
    assert.equal(first.order?.shipment?.awbCode, testAwb);

    // Second call must be idempotent and not call Shiprocket API again
    const second = await shiprocketService.createShipmentForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      mockClient
    );
    assert.equal(second.created, false);
    assert.equal(createCalls, 1);

    // Invalid webhook token must fail
    await assert.rejects(
      () =>
        shiprocketService.handleWebhook("wrong-token", {
          awb: testAwb,
          current_status: "In Transit",
        }),
      (err: unknown) => err instanceof Error && /Invalid Shiprocket webhook token/i.test(err.message)
    );

    // Move order to packed so webhook can transition it to shipped
    await Order.updateOne({ _id: orderId }, { $set: { status: "packed" } }).exec();

    const webhookResult = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb: testAwb,
        courier_name: "Delhivery Surface",
        current_status: "In Transit",
      }
    );
    assert.equal(webhookResult.matched, true);
    assert.equal(webhookResult.updated, true);

    const updated = await Order.findById(orderId).lean().exec();
    assert.equal(updated?.status, "shipped");
    assert.equal(updated?.shipment?.status, "In Transit");

    // Out-of-order protection: once delivered, an In Transit webhook must not regress status
    const deliveredWebhook = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb: testAwb,
        current_status: "Delivered",
      }
    );
    assert.equal(deliveredWebhook.updated, true);

    const staleWebhook = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb: testAwb,
        current_status: "In Transit",
      }
    );
    assert.equal(staleWebhook.matched, true);
    assert.equal(staleWebhook.updated, false);

    // Delivered order shipment cannot be cancelled
    await assert.rejects(
      () =>
        shiprocketService.cancelShipmentForOrder(
          orderId,
          { adminId: testAdminId, ip: "127.0.0.1" },
          mockClient
        ),
      (err: unknown) => err instanceof Error && /already delivered/i.test(err.message)
    );
  });

  it("supports serviceability check, AWB assignment, label, manifest, and shipment cancellation with idempotency", async () => {
    const orderRes = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [
        {
          productId: testProductId,
          variantId: testVariantId,
          quantity: 1,
        },
      ],
      shippingAddress: {
        fullName: "Shiprocket Full Lifecycle",
        phone: "9876543210",
        line1: "22 Silk Street",
        line2: "",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400001",
        country: "India",
      },
      couponCode: "",
    });

    const createdOrder = orderRes.order as unknown as { _id: mongoose.Types.ObjectId };
    const orderId = String(createdOrder._id);
    createdOrderIds.push(createdOrder._id);

    let awbCalls = 0;
    let labelCalls = 0;
    let manifestCalls = 0;
    let cancelCalls = 0;

    const lifecycleClient: ShiprocketClient = {
      async authenticate() {
        return "mock-sr-token";
      },
      async checkServiceability(_token, params) {
        return {
          serviceable: params.deliveryPostcode === "400001",
          recommendedCourierId: 24,
          couriers: [
            {
              courierCompanyId: 24,
              courierName: "Blue Dart Surface",
              rate: 62,
              etd: "2026-12-20",
              estimatedDeliveryDays: "4",
              codAvailable: true,
            },
          ],
        };
      },
      async createAdhocOrder() {
        return {
          order_id: 991001,
          shipment_id: 881001,
          status: "NEW",
        };
      },
      async assignAwb() {
        awbCalls += 1;
        return {
          awbCode: "AWB991001",
          courierCompanyId: "24",
          courierName: "Blue Dart Surface",
          status: "AWB_ASSIGNED",
        };
      },
      async generateLabel() {
        labelCalls += 1;
        return { labelUrl: "https://shiprocket.test/labels/881001.pdf" };
      },
      async generateManifest() {
        manifestCalls += 1;
        return { manifestUrl: "https://shiprocket.test/manifests/881001.pdf", status: "GENERATED" };
      },
      async cancelShipment() {
        cancelCalls += 1;
        return { cancelled: true, message: "Cancelled" };
      },
      async trackByAwbOrShipment() {
        return { currentStatus: "AWB Assigned" };
      },
    };

    // Invalid pincode rejected
    await assert.rejects(
      () => shiprocketService.checkPincodeServiceability({ deliveryPostcode: "00012", pickupPostcode: "302001" }, lifecycleClient),
      (err: unknown) => err instanceof Error && /valid 6-digit/i.test(err.message)
    );

    // Valid serviceability check
    const svc = await shiprocketService.checkPincodeServiceability(
      { deliveryPostcode: "400001", pickupPostcode: "302001", cod: true },
      lifecycleClient
    );
    assert.equal(svc.serviceable, true);
    assert.equal(svc.couriers[0]?.courierName, "Blue Dart Surface");

    // 1. Create order in Shiprocket without AWB
    await shiprocketService.createShipmentForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );

    // 2. Assign AWB + verify idempotency
    const awb1 = await shiprocketService.assignAwbForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      {},
      lifecycleClient
    );
    assert.equal(awb1.created, true);
    assert.equal(awb1.order?.shipment?.awbCode, "AWB991001");
    const awb2 = await shiprocketService.assignAwbForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      {},
      lifecycleClient
    );
    assert.equal(awb2.created, false);
    assert.equal(awbCalls, 1);

    // 3. Generate Label + verify idempotency
    const lbl1 = await shiprocketService.generateLabelForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(lbl1.created, true);
    assert.equal(lbl1.labelUrl, "https://shiprocket.test/labels/881001.pdf");
    const lbl2 = await shiprocketService.generateLabelForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(lbl2.created, false);
    assert.equal(labelCalls, 1);

    // 4. Generate Manifest + verify idempotency
    const man1 = await shiprocketService.generateManifestForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(man1.created, true);
    assert.equal(man1.manifestUrl, "https://shiprocket.test/manifests/881001.pdf");
    const man2 = await shiprocketService.generateManifestForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(man2.created, false);
    assert.equal(manifestCalls, 1);

    // 5. Cancel Shipment + verify idempotency
    const can1 = await shiprocketService.cancelShipmentForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(can1.cancelled, true);
    assert.equal(can1.order?.shipment?.status, "CANCELLED");
    const can2 = await shiprocketService.cancelShipmentForOrder(
      orderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      lifecycleClient
    );
    assert.equal(can2.cancelled, false);
    assert.equal(cancelCalls, 1);
  });

  it("enforces prepaid payment verification, caches serviceability, rate-limits customer tracking refresh, lists admin shipments, and preserves inventory", async () => {
    resetShiprocketServiceabilityCacheForTests();
    const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const rtoAwb = `AWB777_${uniqueSuffix}`;
    const rtoSrOrderId = `777${uniqueSuffix.slice(-6)}`;
    const rtoShipmentId = `666${uniqueSuffix.slice(-6)}`;
    let svcCalls = 0;
    const client: ShiprocketClient = {
      async authenticate() {
        return "mock-sr-token";
      },
      async checkServiceability() {
        svcCalls += 1;
        return {
          serviceable: true,
          recommendedCourierId: 10,
          couriers: [
            {
              courierCompanyId: 10,
              courierName: "Delhivery Air",
              rate: 120,
              etd: "Dec 22, 2026",
              estimatedDeliveryDays: "4",
              codAvailable: true,
            },
          ],
        };
      },
      async createAdhocOrder() {
        return {
          order_id: rtoSrOrderId,
          shipment_id: rtoShipmentId,
          awb_code: rtoAwb,
          courier_name: "Delhivery Air",
          status: "NEW",
        };
      },
      async trackByAwbOrShipment() {
        return {
          currentStatus: "In Transit",
          courierName: "Delhivery Air",
          awbCode: rtoAwb,
          trackingUrl: `https://shiprocket.co/tracking/${rtoAwb}`,
        };
      },
    };

    // 1. Serviceability TTL cache
    await shiprocketService.checkPincodeServiceability(
      { deliveryPostcode: "560001", pickupPostcode: "110045", cod: true },
      client
    );
    await shiprocketService.checkPincodeServiceability(
      { deliveryPostcode: "560001", pickupPostcode: "110045", cod: true },
      client
    );
    assert.equal(svcCalls, 1);

    // 2. Prepaid order payment guard
    const prepaidRes = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "razorpay",
      items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
      shippingAddress: {
        fullName: "Prepaid Customer",
        phone: "9876543210",
        line1: "100 MG Road",
        line2: "",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        country: "India",
      },
      couponCode: "",
    });
    const prepaidOrderId = String((prepaidRes.order as unknown as { _id: mongoose.Types.ObjectId })._id);
    createdOrderIds.push(new mongoose.Types.ObjectId(prepaidOrderId));

    await assert.rejects(
      () =>
        shiprocketService.createShipmentForOrder(
          prepaidOrderId,
          { adminId: testAdminId, ip: "127.0.0.1" },
          client
        ),
      (err: unknown) =>
        err instanceof Error && /Prepaid order payment must be verified/i.test(err.message)
    );

    // Mark prepaid order paid, record stock before shipment + webhook
    await Order.updateOne(
      { _id: prepaidOrderId },
      { $set: { "payment.status": "paid", status: "paid" } }
    ).exec();

    const prodBefore = await Product.findById(testProductId).lean().exec();
    const stockBefore = prodBefore?.variants[0]?.stockQty;

    await shiprocketService.createShipmentForOrder(
      prepaidOrderId,
      { adminId: testAdminId, ip: "127.0.0.1" },
      client
    );

    // 3. Customer tracking refresh: wrong user gets 404, owner hits 60s cooldown on immediate 2nd refresh
    await assert.rejects(
      () => shiprocketService.syncOrderTrackingForCustomer(testAdminId, prepaidOrderId, client),
      (err: unknown) => err instanceof Error && /Order not found/i.test(err.message)
    );
    await assert.rejects(
      () => shiprocketService.syncOrderTrackingForCustomer(testUserId, prepaidOrderId, client),
      (err: unknown) => err instanceof Error && /recently refreshed/i.test(err.message)
    );

    // Move order back >61s and verify customer refresh succeeds
    await Order.updateOne(
      { _id: prepaidOrderId },
      { $set: { "shipment.lastSyncedAt": new Date(Date.now() - 65_000), status: "packed" } }
    ).exec();
    const refreshed = await shiprocketService.syncOrderTrackingForCustomer(
      testUserId,
      prepaidOrderId,
      client
    );
    assert.equal(refreshed?.shipment?.status, "In Transit");

    // 4. RTO webhook + inventory untouched
    await shiprocketService.handleWebhook("test-shiprocket-webhook-secret", {
      awb: rtoAwb,
      current_status: "RTO Initiated",
      etd: "Dec 24, 2026",
    });
    const prodAfter = await Product.findById(testProductId).lean().exec();
    assert.equal(prodAfter?.variants[0]?.stockQty, stockBefore);

    // 5. Admin shipments list filters RTO
    const rtoList = await shiprocketService.listAdminShipments({ bucket: "rto", awb: rtoAwb });
    assert.ok(rtoList.items.some((item) => String(item._id) === prepaidOrderId));
  });

  it("persists exact COD 3% surcharge, coupon-discounted COD base, and Razorpay prepaid totals in MongoDB", async () => {
    // 1. COD ₹2,500 order -> ₹0 shipping, ₹75 COD fee, ₹2,575 total
    const cod2500Res = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [{ productId: testProductId, variantId: testVariantId, quantity: 2.5 }],
      shippingAddress: {
        fullName: "COD 2500 Customer",
        phone: "9876543210",
        line1: "14 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      couponCode: "",
    });
    const cod2500Order = cod2500Res.order as unknown as {
      _id: mongoose.Types.ObjectId;
      subtotalPaise: number;
      shippingPaise: number;
      codCalculationBasePaise: number;
      codChargePaise: number;
      platformFeePaise: number;
      totalPaise: number;
    };
    createdOrderIds.push(cod2500Order._id);
    assert.equal(cod2500Order.subtotalPaise, 250000);
    assert.equal(cod2500Order.shippingPaise, 0);
    assert.equal(cod2500Order.codCalculationBasePaise, 250000);
    assert.equal(cod2500Order.codChargePaise, 7500);
    assert.equal(cod2500Order.platformFeePaise, 0);
    assert.equal(cod2500Order.totalPaise, 257500);

    // 2. Coupon + COD ₹900 effective subtotal (₹1,000 item - ₹100 coupon) -> ₹79 shipping, ₹29.37 COD fee, ₹1,008.37 total
    const couponCode = `CODTEST${Date.now().toString().slice(-6)}`;
    const coupon = await Coupon.create({
      code: couponCode,
      type: "flat",
      value: 10000,
      minOrderPaise: 50000,
      isActive: true,
    });

    try {
      const cod900Res = await checkoutService.createCheckoutOrder(testUserId, {
        paymentMethod: "cod",
        items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
        shippingAddress: {
          fullName: "COD 900 Customer",
          phone: "9876543210",
          line1: "14 Loom Street",
          line2: "",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          country: "India",
        },
        couponCode,
      });
      const cod900Order = cod900Res.order as unknown as {
        _id: mongoose.Types.ObjectId;
        subtotalPaise: number;
        discountPaise: number;
        shippingPaise: number;
        codCalculationBasePaise: number;
        codChargePaise: number;
        totalPaise: number;
      };
      createdOrderIds.push(cod900Order._id);
      assert.equal(cod900Order.subtotalPaise, 100000);
      assert.equal(cod900Order.discountPaise, 10000);
      assert.equal(cod900Order.shippingPaise, 7900);
      assert.equal(cod900Order.codCalculationBasePaise, 97900);
      assert.equal(cod900Order.codChargePaise, 2937);
      assert.equal(cod900Order.totalPaise, 100837);
    } finally {
      await Coupon.deleteOne({ _id: coupon._id }).exec();
    }

    // 3. Prepaid ₹1,000 order -> ₹79 shipping, ₹0 COD fee, ₹1,079 total (Razorpay amount matches totalPaise)
    const prepaidRes = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "upi",
      items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
      shippingAddress: {
        fullName: "Prepaid Customer",
        phone: "9876543210",
        line1: "14 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      couponCode: "",
    });
    const prepaidOrder = prepaidRes.order as unknown as {
      _id: mongoose.Types.ObjectId;
      shippingPaise: number;
      codChargePaise: number;
      totalPaise: number;
    };
    createdOrderIds.push(prepaidOrder._id);
    assert.equal(prepaidOrder.shippingPaise, 7900);
    assert.equal(prepaidOrder.codChargePaise, 0);
    assert.equal(prepaidOrder.totalPaise, 107900);
    if (prepaidRes.razorpay) {
      assert.equal(prepaidRes.razorpay.amountPaise, prepaidOrder.totalPaise);
    }
  });

  it("prevents concurrent duplicate shipment creation and escapes regex in listAdminShipments", async () => {
    const orderRes = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
      shippingAddress: {
        fullName: "Concurrent Shipment User",
        phone: "9876543210",
        line1: "22 Silk Street",
        line2: "",
        city: "New Delhi",
        state: "Delhi",
        pincode: "110045",
        country: "India",
      },
      couponCode: "",
    });
    const orderId = (orderRes.order as unknown as { _id: mongoose.Types.ObjectId })._id.toString();
    createdOrderIds.push(new mongoose.Types.ObjectId(orderId));

    let adhocCalls = 0;
    const slowClient: ShiprocketClient = {
      authenticate: async () => "mock-token",
      checkServiceability: async () => ({
        serviceable: true,
        codAvailable: true,
        estimatedDays: null,
        recommendedCourierId: null,
        couriers: [],
      }),
      createAdhocOrder: async () => {
        adhocCalls += 1;
        await new Promise((r) => setTimeout(r, 80));
        return {
          order_id: 778801,
          shipment_id: 778802,
          awb_code: `AWB-LOCK-${Date.now()}`,
          courier_name: "Delhivery",
          status: "NEW",
        };
      },
      assignAwb: async () => ({ awbCode: "", courierName: "" }),
      generateLabel: async () => ({ labelUrl: "" }),
      generateManifest: async () => ({ manifestUrl: "" }),
      trackByAwbOrShipment: async () => ({ scans: [] }),
    };

    const results = await Promise.allSettled([
      shiprocketService.createShipmentForOrder(
        orderId,
        { adminId: testAdminId, ip: "127.0.0.1" },
        slowClient
      ),
      shiprocketService.createShipmentForOrder(
        orderId,
        { adminId: testAdminId, ip: "127.0.0.1" },
        slowClient
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(adhocCalls, 1);

    // Special regex characters in listAdminShipments must not throw
    const regexResult = await shiprocketService.listAdminShipments({
      orderNumber: "IC-[.*+?^${}()|\\",
      awb: "(test)[",
      courier: "Delhivery.*",
      status: "NEW(",
      page: 1,
      limit: 10,
    });
    assert.ok(Array.isArray(regexResult.items));
  });

  it("B3: marks timed-out shipment creation PENDING_RECONCILIATION and deduplicates webhooks without dropping repeated scans", async () => {
    const checkoutResult = await checkoutService.createCheckoutOrder(testUserId, {
      paymentMethod: "cod",
      items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
      shippingAddress: {
        fullName: "Timeout Dedup Customer",
        phone: "9876543210",
        line1: "21 Silk Lane",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
    });
    const order = checkoutResult.order as unknown as {
      _id: mongoose.Types.ObjectId;
      orderNumber: string;
    };
    createdOrderIds.push(order._id);
    const orderId = order._id.toString();

    let adhocCalls = 0;
    const timeoutClient: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => {
        adhocCalls += 1;
        throw new AppError(504, "Shiprocket request timed out", "SHIPROCKET_TIMEOUT");
      },
      assignAwb: async () => ({ awbCode: "", courierName: "" }),
      generateLabel: async () => ({ labelUrl: "" }),
      generateManifest: async () => ({ manifestUrl: "" }),
      trackByAwbOrShipment: async () => ({ scans: [] }),
    };

    await assert.rejects(
      () =>
        shiprocketService.createShipmentForOrder(
          orderId,
          { adminId: testAdminId, ip: "127.0.0.1" },
          timeoutClient
        ),
      (err: unknown) =>
        err instanceof AppError && err.code === "SHIPROCKET_TIMEOUT"
    );

    const afterTimeout = await Order.findById(order._id).exec();
    assert.equal(afterTimeout?.shipment?.status, "PENDING_RECONCILIATION");

    // Subsequent retry must be blocked instead of creating a duplicate Shiprocket order
    await assert.rejects(
      () =>
        shiprocketService.createShipmentForOrder(
          orderId,
          { adminId: testAdminId, ip: "127.0.0.1" },
          timeoutClient
        ),
      (err: unknown) =>
        err instanceof AppError && err.code === "SHIPMENT_PENDING_RECONCILIATION"
    );
    assert.equal(adhocCalls, 1);

    // Webhook deduplication: identical payload is deduplicated, but repeated scan with new timestamp is processed
    const awb = `AWB-DEDUP-${Date.now()}`;
    await Order.updateOne(
      { _id: order._id },
      { $set: { "shipment.awbCode": awb, "shipment.status": "SHIPPED" } }
    ).exec();

    const firstScan = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb,
        order_id: order.orderNumber,
        current_status: "IN TRANSIT",
        current_timestamp: "2026-12-22 10:00:00",
        scans: [{ date: "2026-12-22 10:00:00", activity: "Arrived at Jaipur Hub" }],
      }
    );
    assert.equal(firstScan.matched, true);
    assert.equal(firstScan.updated, true);

    const duplicateScan = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb,
        order_id: order.orderNumber,
        current_status: "IN TRANSIT",
        current_timestamp: "2026-12-22 10:00:00",
        scans: [{ date: "2026-12-22 10:00:00", activity: "Arrived at Jaipur Hub" }],
      }
    );
    assert.equal((duplicateScan as { duplicate?: boolean }).duplicate, true);
    assert.equal(duplicateScan.updated, false);

    // Legitimate repeated status at a later scan timestamp is NOT discarded
    const secondHubScan = await shiprocketService.handleWebhook(
      "test-shiprocket-webhook-secret",
      {
        awb,
        order_id: order.orderNumber,
        current_status: "IN TRANSIT",
        current_timestamp: "2026-12-22 16:00:00",
        scans: [{ date: "2026-12-22 16:00:00", activity: "Arrived at Delhi Hub" }],
      }
    );
    assert.equal(secondHubScan.matched, true);
    assert.equal(secondHubScan.updated, true);
  });

  it("P1 Reconciliation: handles Shiprocket order found, not found reset, inconclusive timeout, stale CREATING, concurrency, and RBAC", async () => {
    const mkOrder = async () => {
      const res = await checkoutService.createCheckoutOrder(testUserId, {
        paymentMethod: "cod",
        items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
        shippingAddress: {
          fullName: "Reconcile Customer",
          phone: "9876543210",
          line1: "45 Loom Enclave",
          line2: "",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          country: "India",
        },
      });
      const o = res.order as unknown as {
        _id: mongoose.Types.ObjectId;
        orderNumber: string;
      };
      createdOrderIds.push(o._id);
      return o;
    };

    const timeoutCreateClient: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => {
        throw new AppError(504, "Shiprocket create timed out", "SHIPROCKET_TIMEOUT");
      },
      assignAwb: async () => ({ awbCode: "", courierName: "" }),
      generateLabel: async () => ({ labelUrl: "" }),
      generateManifest: async () => ({ manifestUrl: "" }),
      trackByAwbOrShipment: async () => ({ scans: [] }),
    };

    // 1. Timeout followed by Shiprocket order FOUND -> reconciles identifiers and blocks duplicate create
    const orderFound = await mkOrder();
    await assert.rejects(
      () =>
        shiprocketService.createShipmentForOrder(
          orderFound._id.toString(),
          { adminId: testAdminId, ip: "127.0.0.1" },
          timeoutCreateClient
        ),
      (err: unknown) => err instanceof AppError && err.code === "SHIPROCKET_TIMEOUT"
    );

    let adhocCallsAfterFound = 0;
    const foundClient: ShiprocketClient = {
      ...timeoutCreateClient,
      createAdhocOrder: async () => {
        adhocCallsAfterFound += 1;
        return { order_id: 999, shipment_id: 888 };
      },
      findOrderByChannelOrderId: async () => ({
        found: true,
        shiprocketOrderId: "SR-ORD-701",
        shipmentId: "SR-SHP-701",
        awbCode: "AWB-REC-701",
        courierName: "BlueDart",
        status: "NEW",
      }),
    };

    const recFound = await shiprocketService.reconcileOrderShipment(
      orderFound._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      foundClient
    );
    assert.equal(recFound.outcome, "reconciled_existing");
    assert.equal(recFound.canRetryCreate, false);

    const dbFound = await Order.findById(orderFound._id).exec();
    assert.equal(dbFound?.shipment?.shiprocketOrderId, "SR-ORD-701");
    assert.equal(dbFound?.shipment?.shipmentId, "SR-SHP-701");
    assert.equal(dbFound?.shipment?.awbCode, "AWB-REC-701");

    // Calling createShipmentForOrder now returns existing shipment without calling createAdhocOrder
    const noDupCreate = await shiprocketService.createShipmentForOrder(
      orderFound._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      foundClient
    );
    assert.equal(noDupCreate.created, false);
    assert.equal(adhocCallsAfterFound, 0);

    // 2. Timeout followed by DEFINITIVELY NOT FOUND -> resets status to "" and allows safe retry
    const orderNotFound = await mkOrder();
    await assert.rejects(
      () =>
        shiprocketService.createShipmentForOrder(
          orderNotFound._id.toString(),
          { adminId: testAdminId, ip: "127.0.0.1" },
          timeoutCreateClient
        ),
      (err: unknown) => err instanceof AppError && err.code === "SHIPROCKET_TIMEOUT"
    );

    const notFoundClient: ShiprocketClient = {
      ...timeoutCreateClient,
      createAdhocOrder: async () => ({
        order_id: "SR-ORD-702",
        shipment_id: "SR-SHP-702",
        awb_code: "AWB-REC-702",
        courier_name: "Delhivery",
        status: "NEW",
      }),
      findOrderByChannelOrderId: async () => ({ found: false }),
    };

    const recReset = await shiprocketService.reconcileOrderShipment(
      orderNotFound._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      notFoundClient
    );
    assert.equal(recReset.outcome, "not_found_reset");
    assert.equal(recReset.canRetryCreate, true);

    const retryRes = await shiprocketService.createShipmentForOrder(
      orderNotFound._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      notFoundClient
    );
    assert.equal(retryRes.created, true);

    // 3. Lookup timeout / inconclusive -> retains PENDING_RECONCILIATION (no blind reset)
    const orderInconclusive = await mkOrder();
    await Order.updateOne(
      { _id: orderInconclusive._id },
      { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
    ).exec();

    const inconclusiveClient: ShiprocketClient = {
      ...timeoutCreateClient,
      findOrderByChannelOrderId: async () => {
        throw new AppError(504, "Lookup timed out", "SHIPROCKET_TIMEOUT");
      },
    };

    await assert.rejects(
      () =>
        shiprocketService.reconcileOrderShipment(
          orderInconclusive._id.toString(),
          { adminId: testAdminId, ip: "127.0.0.1" },
          inconclusiveClient
        ),
      (err: unknown) => err instanceof AppError && err.code === "SHIPROCKET_TIMEOUT"
    );
    const dbInconclusive = await Order.findById(orderInconclusive._id).exec();
    assert.equal(dbInconclusive?.shipment?.status, "PENDING_RECONCILIATION");

    const auditRecord = await AuditLog.findOne({
      entityId: orderFound._id.toString(),
      action: "ORDER_SHIPROCKET_RECONCILE",
    }).exec();
    assert.ok(auditRecord);

    // 4. Stale CREATING recovery (> 2 minutes old) vs active CREATING (< 2 minutes old)
    const orderFreshCreating = await mkOrder();
    await Order.updateOne(
      { _id: orderFreshCreating._id },
      { $set: { "shipment.status": "CREATING" } }
    ).exec();
    await assert.rejects(
      () =>
        shiprocketService.reconcileOrderShipment(
          orderFreshCreating._id.toString(),
          { adminId: testAdminId, ip: "127.0.0.1" },
          notFoundClient
        ),
      (err: unknown) => err instanceof AppError && err.code === "SHIPMENT_CREATION_IN_PROGRESS"
    );

    const orderStaleCreating = await mkOrder();
    const staleTime = new Date(Date.now() - 5 * 60 * 1000);
    await Order.collection.updateOne(
      { _id: orderStaleCreating._id },
      { $set: { "shipment.status": "CREATING", updatedAt: staleTime } }
    );
    const recStale = await shiprocketService.reconcileOrderShipment(
      orderStaleCreating._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      notFoundClient
    );
    assert.equal(recStale.outcome, "not_found_reset");

    // 5. Concurrent reconciliation requests -> only 1 lookup executes, no duplicate shipment
    const orderConcurrent = await mkOrder();
    await Order.updateOne(
      { _id: orderConcurrent._id },
      { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
    ).exec();

    let lookupCalls = 0;
    const slowLookupClient: ShiprocketClient = {
      ...timeoutCreateClient,
      findOrderByChannelOrderId: async () => {
        lookupCalls += 1;
        await new Promise((r) => setTimeout(r, 80));
        return {
          found: true,
          shiprocketOrderId: "SR-CONC-1",
          shipmentId: "SHP-CONC-1",
          awbCode: "AWB-CONC-1",
          courierName: "Delhivery",
          status: "NEW",
        };
      },
    };

    const concResults = await Promise.allSettled([
      shiprocketService.reconcileOrderShipment(
        orderConcurrent._id.toString(),
        { adminId: testAdminId, ip: "127.0.0.1" },
        slowLookupClient
      ),
      shiprocketService.reconcileOrderShipment(
        orderConcurrent._id.toString(),
        { adminId: testAdminId, ip: "127.0.0.1" },
        slowLookupClient
      ),
    ]);
    assert.equal(lookupCalls, 1);
    assert.equal(concResults.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(concResults.filter((r) => r.status === "rejected").length, 1);

    // 6. Unauthorized admin route access -> 401 unauthenticated, 403 non-admin customer
    const httpServer = http.createServer(app);
    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = httpServer.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}/api/admin/orders/${orderFound._id.toString()}/shiprocket/reconcile`;
    try {
      const unauthRes = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": "test-csrf",
          Cookie: `${CSRF_TOKEN_COOKIE}=test-csrf`,
        },
      });
      assert.equal(unauthRes.status, 401);

      const userToken = tokenService.signAccessToken(testUserId, "user");
      const forbiddenRes = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": "test-csrf",
          Cookie: `${ACCESS_TOKEN_COOKIE}=${userToken}; ${CSRF_TOKEN_COOKIE}=test-csrf`,
        },
      });
      assert.equal(forbiddenRes.status, 403);
    } finally {
      await new Promise<void>((resolve, reject) =>
        httpServer.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it("P2 Reconciliation Reliability: isolates AuditLog failures, enforces repeated lookup & pagination, and preserves guards", async () => {
    const mkOrder = async () => {
      const res = await checkoutService.createCheckoutOrder(testUserId, {
        paymentMethod: "cod",
        items: [{ productId: testProductId, variantId: testVariantId, quantity: 1 }],
        shippingAddress: {
          fullName: "P2 Reconcile Customer",
          phone: "9876543210",
          line1: "99 Zari Lane",
          line2: "",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          country: "India",
        },
      });
      const o = res.order as unknown as {
        _id: mongoose.Types.ObjectId;
        orderNumber: string;
      };
      createdOrderIds.push(o._id);
      return o;
    };

    const baseClient: ShiprocketClient = {
      authenticate: async () => "mock-token",
      createAdhocOrder: async () => ({ order_id: 1, shipment_id: 1 }),
      assignAwb: async () => ({ awbCode: "", courierName: "" }),
      generateLabel: async () => ({ labelUrl: "" }),
      generateManifest: async () => ({ manifestUrl: "" }),
      trackByAwbOrShipment: async () => ({ scans: [] }),
    };

    // 1. AuditLog failure after reconciled_existing commit -> returns reconciled_existing, NO inconclusive audit
    const orderAuditFound = await mkOrder();
    await Order.updateOne(
      { _id: orderAuditFound._id },
      { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
    ).exec();

    const auditCallsFound: Array<string> = [];
    mock.method(auditLogService, "record", async (input: { after?: { outcome?: string } }) => {
      auditCallsFound.push(String(input.after?.outcome ?? ""));
      throw new Error("Simulated AuditLog write failure");
    });

    const recAuditFound = await shiprocketService.reconcileOrderShipment(
      orderAuditFound._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      {
        ...baseClient,
        findOrderByChannelOrderId: async () => ({
          found: true,
          shiprocketOrderId: "SR-AUD-1",
          shipmentId: "SHP-AUD-1",
          awbCode: "AWB-AUD-1",
          courierName: "Delhivery",
          status: "NEW",
        }),
      }
    );
    assert.equal(recAuditFound.outcome, "reconciled_existing");
    assert.deepEqual(auditCallsFound, ["reconciled_existing"]);
    const dbAuditFound = await Order.findById(orderAuditFound._id).exec();
    assert.equal(dbAuditFound?.shipment?.shipmentId, "SHP-AUD-1");
    mock.restoreAll();

    // 2. AuditLog failure after not_found_reset commit -> returns not_found_reset, NO inconclusive audit
    const orderAuditReset = await mkOrder();
    await Order.updateOne(
      { _id: orderAuditReset._id },
      { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
    ).exec();

    const auditCallsReset: Array<string> = [];
    mock.method(auditLogService, "record", async (input: { after?: { outcome?: string } }) => {
      auditCallsReset.push(String(input.after?.outcome ?? ""));
      throw new Error("Simulated AuditLog write failure");
    });

    const recAuditReset = await shiprocketService.reconcileOrderShipment(
      orderAuditReset._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      {
        ...baseClient,
        findOrderByChannelOrderId: async () => ({ found: false }),
      }
    );
    assert.equal(recAuditReset.outcome, "not_found_reset");
    assert.equal(recAuditReset.canRetryCreate, true);
    assert.deepEqual(auditCallsReset, ["not_found_reset"]);
    mock.restoreAll();

    // 3. Empty first lookup followed by matching order on second lookup after cooldown -> reconciled_existing
    const orderEventual = await mkOrder();
    await Order.updateOne(
      { _id: orderEventual._id },
      { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
    ).exec();

    let lookupAttempt = 0;
    const recEventual = await shiprocketService.reconcileOrderShipment(
      orderEventual._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      {
        ...baseClient,
        findOrderByChannelOrderId: async () => {
          lookupAttempt += 1;
          if (lookupAttempt === 1) return { found: false };
          return {
            found: true,
            shiprocketOrderId: "SR-LAG-1",
            shipmentId: "SHP-LAG-1",
            awbCode: "AWB-LAG-1",
            courierName: "BlueDart",
            status: "NEW",
          };
        },
      }
    );
    assert.equal(lookupAttempt, 2);
    assert.equal(recEventual.outcome, "reconciled_existing");

    // 4. Existing idempotency (already_linked) & non-pending guard (409)
    const recAlready = await shiprocketService.reconcileOrderShipment(
      orderEventual._id.toString(),
      { adminId: testAdminId, ip: "127.0.0.1" },
      baseClient
    );
    assert.equal(recAlready.outcome, "already_linked");

    const orderNotPending = await mkOrder();
    await assert.rejects(
      () =>
        shiprocketService.reconcileOrderShipment(
          orderNotPending._id.toString(),
          { adminId: testAdminId, ip: "127.0.0.1" },
          baseClient
        ),
      (err: unknown) =>
        err instanceof AppError && err.code === "SHIPMENT_NOT_PENDING_RECONCILIATION"
    );

    // 5. defaultShiprocketClient.findOrderByChannelOrderId pagination, malformed meta, and HTTP 500
    const origFetch = globalThis.fetch;
    try {
      // 5a. Exact match on page 2
      let fetchCalls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        fetchCalls += 1;
        const url = String(input);
        if (url.includes("page=1")) {
          return new Response(
            JSON.stringify({
              data: [{ id: 10, channel_order_id: "OTHER-1", shipments: [] }],
              meta: { pagination: { current_page: 1, total_pages: 2 } },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 777,
                channel_order_id: orderNotPending.orderNumber,
                status: "NEW",
                shipments: [{ id: 888, awb: "AWB-PG2", courier: "Xpressbees", status: "NEW" }],
              },
            ],
            meta: { pagination: { current_page: 2, total_pages: 2 } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      const page2Res = await defaultShiprocketClient.findOrderByChannelOrderId!(
        "mock-token",
        orderNotPending.orderNumber
      );
      assert.equal(fetchCalls, 2);
      assert.equal(page2Res.found, true);
      if (page2Res.found) {
        assert.equal(page2Res.shiprocketOrderId, "777");
        assert.equal(page2Res.shipmentId, "888");
        assert.equal(page2Res.awbCode, "AWB-PG2");
      }

      // 5b. Malformed pagination metadata -> inconclusive
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ data: [], meta: { pagination: { current_page: 1, total_pages: "bad" } } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )) as typeof fetch;

      await assert.rejects(
        () => defaultShiprocketClient.findOrderByChannelOrderId!("mock-token", orderNotPending.orderNumber),
        (err: unknown) =>
          err instanceof AppError && err.code === "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
      );

      // 5c. HTTP 500 -> inconclusive
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ message: "Shiprocket error" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch;

      await assert.rejects(
        () => defaultShiprocketClient.findOrderByChannelOrderId!("mock-token", orderNotPending.orderNumber),
        (err: unknown) =>
          err instanceof AppError && err.code === "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
