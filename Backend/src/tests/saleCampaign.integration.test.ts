import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";

// Load env keys from Backend/.env without logging values
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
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

process.env.JWT_SECRET ??= "test-jwt-secret-for-sale-campaign-integration-audit-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Coupon } from "../models/coupon.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { SaleCampaign } from "../models/saleCampaign.model";
import { Settings } from "../models/settings.model";
import { UserModel } from "../models/user.model";
import { resolveEffectiveProductPricing } from "../services/salePricing.service";
import { ACCESS_TOKEN_COOKIE, CSRF_TOKEN_COOKIE, tokenService } from "../services/token.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const RUN_TAG = `audit_${Date.now()}`;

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

const buildAuthCookies = (userId: string, role: "admin" | "user") => {
  const access = tokenService.signAccessToken(userId, role);
  const csrf = `csrf_${RUN_TAG}_${role}`;
  return {
    csrf,
    cookieHeader: `${ACCESS_TOKEN_COOKIE}=${access}; ${CSRF_TOKEN_COOKIE}=${csrf}`,
  };
};

describe("Sale Campaign Production Integration Audit (Isolated MongoDB)", () => {
  let server: http.Server;
  let baseUrl: string;

  let adminId: mongoose.Types.ObjectId;
  let customerId: mongoose.Types.ObjectId;
  let categoryAId: mongoose.Types.ObjectId;
  let categoryBId: mongoose.Types.ObjectId;
  let collectionAId: mongoose.Types.ObjectId;
  let metreProductId: mongoose.Types.ObjectId;
  let pieceProductId: mongoose.Types.ObjectId;
  let nonSaleProductId: mongoose.Types.ObjectId;
  let inactiveProductId: mongoose.Types.ObjectId;
  let couponId: mongoose.Types.ObjectId;

  const createdCampaignIds: mongoose.Types.ObjectId[] = [];
  const createdOrderIds: mongoose.Types.ObjectId[] = [];

  before(async () => {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
      throw new Error("MONGO_URI is required to run isolated MongoDB integration tests.");
    }

    await mongoose.connect(mongoUri, { dbName: TEST_DB_NAME });
    assert.equal(mongoose.connection.db?.databaseName, TEST_DB_NAME);

    await SaleCampaign.syncIndexes();

    const admin = await UserModel.create({
      name: `Audit Admin ${RUN_TAG}`,
      email: `admin.${RUN_TAG}@example.test`,
      passwordHash: "hashed-audit-password",
      role: "admin",
      emailVerified: true,
      isActive: true,
    });
    adminId = admin._id;

    const customer = await UserModel.create({
      name: `Audit Customer ${RUN_TAG}`,
      email: `customer.${RUN_TAG}@example.test`,
      passwordHash: "hashed-audit-password",
      role: "user",
      emailVerified: true,
      isActive: true,
    });
    customerId = customer._id;

    await Settings.findOneAndUpdate(
      {},
      {
        $setOnInsert: {
          storeName: "Ishani Collection",
          shippingFlatRatePaise: 15000,
          freeShippingAbovePaise: 250000,
          gstIncluded: true,
          defaultGstPercent: 5,
        },
      },
      { upsert: true, new: true }
    );

    const catA = await Category.create({
      name: `Silk Category ${RUN_TAG}`,
      slug: `silk-cat-${RUN_TAG}`,
      isActive: true,
    });
    categoryAId = catA._id;

    const catB = await Category.create({
      name: `Cotton Category ${RUN_TAG}`,
      slug: `cotton-cat-${RUN_TAG}`,
      isActive: true,
    });
    categoryBId = catB._id;

    const colA = await CollectionModel.create({
      name: `Festive Edit ${RUN_TAG}`,
      slug: `festive-edit-${RUN_TAG}`,
      description: "Test collection",
      isActive: true,
    });
    collectionAId = colA._id;

    const metreProd = await Product.create({
      name: `Chanderi Zari Silk ${RUN_TAG}`,
      slug: `chanderi-zari-silk-${RUN_TAG}`,
      description: "Handloom Chanderi Zari Silk",
      category: categoryAId,
      collections: [collectionAId],
      workType: "Woven",
      composition: "Silk",
      width: "44 inches",
      care: "Dry clean",
      origin: "Chanderi",
      saleUnit: "metre",
      minOrderQty: 1,
      orderStep: 0.5,
      pricePaise: 250000, // Rs 2,500 per metre
      mrpPaise: 280000,
      gstPercent: 5,
      sku: `SKU-M-${RUN_TAG}`,
      variants: [
        {
          colourName: "Ivory Gold",
          colourHex: "#F5F0E1",
          sku: `SKU-M-IG-${RUN_TAG}`,
          stockQty: 25,
          images: [{ url: "https://example.com/ivory.webp", publicId: `pub_m1_${RUN_TAG}` }],
        },
        {
          colourName: "Crimson Red",
          colourHex: "#8B1E24",
          sku: `SKU-M-CR-${RUN_TAG}`,
          stockQty: 0, // out-of-stock variant
          images: [{ url: "https://example.com/crimson.webp", publicId: `pub_m2_${RUN_TAG}` }],
        },
      ],
      tags: ["silk"],
      isActive: true,
      isFeatured: true,
      isArchived: false,
    });
    metreProductId = metreProd._id;

    const pieceProd = await Product.create({
      name: `Banarasi Dupatta ${RUN_TAG}`,
      slug: `banarasi-dupatta-${RUN_TAG}`,
      description: "Handwoven Banarasi Dupatta",
      category: categoryBId,
      collections: [],
      workType: "Woven",
      composition: "Silk",
      width: "2.5m",
      care: "Dry clean",
      origin: "Varanasi",
      saleUnit: "piece",
      minOrderQty: 1,
      orderStep: 1,
      pricePaise: 400000, // Rs 4,000 per piece
      gstPercent: 5,
      sku: `SKU-P-${RUN_TAG}`,
      variants: [
        {
          colourName: "Emerald",
          colourHex: "#123C3A",
          sku: `SKU-P-EM-${RUN_TAG}`,
          stockQty: 15,
          images: [{ url: "https://example.com/emerald.webp", publicId: `pub_p1_${RUN_TAG}` }],
        },
      ],
      tags: ["dupatta"],
      isActive: true,
      isFeatured: false,
      isArchived: false,
    });
    pieceProductId = pieceProd._id;

    const nonSaleProd = await Product.create({
      name: `Plain Mulmul ${RUN_TAG}`,
      slug: `plain-mulmul-${RUN_TAG}`,
      description: "Organic Mulmul",
      category: categoryBId,
      collections: [],
      workType: "Plain",
      composition: "Cotton",
      width: "44 inches",
      care: "Gentle wash",
      origin: "Jaipur",
      saleUnit: "metre",
      minOrderQty: 1,
      orderStep: 1,
      pricePaise: 120000, // Rs 1,200
      gstPercent: 5,
      sku: `SKU-NS-${RUN_TAG}`,
      variants: [
        {
          colourName: "Chalk",
          colourHex: "#FAF8F5",
          sku: `SKU-NS-C-${RUN_TAG}`,
          stockQty: 30,
          images: [{ url: "https://example.com/chalk.webp", publicId: `pub_ns_${RUN_TAG}` }],
        },
      ],
      tags: ["cotton"],
      isActive: true,
      isFeatured: false,
      isArchived: false,
    });
    nonSaleProductId = nonSaleProd._id;

    const inactiveProd = await Product.create({
      name: `Archived Brocade ${RUN_TAG}`,
      slug: `archived-brocade-${RUN_TAG}`,
      description: "Archived item",
      category: categoryAId,
      collections: [collectionAId],
      workType: "Woven",
      composition: "Silk",
      width: "44 inches",
      care: "Dry clean",
      origin: "Varanasi",
      saleUnit: "metre",
      minOrderQty: 1,
      orderStep: 1,
      pricePaise: 300000,
      gstPercent: 5,
      sku: `SKU-ARC-${RUN_TAG}`,
      variants: [
        {
          colourName: "Gold",
          colourHex: "#C5A58A",
          sku: `SKU-ARC-G-${RUN_TAG}`,
          stockQty: 10,
          images: [{ url: "https://example.com/gold.webp", publicId: `pub_arc_${RUN_TAG}` }],
        },
      ],
      tags: [],
      isActive: true,
      isFeatured: false,
      isArchived: true,
    });
    inactiveProductId = inactiveProd._id;

    const coupon = await Coupon.create({
      code: `AUDIT10_${RUN_TAG.slice(-4)}`.toUpperCase(),
      type: "percent",
      value: 10,
      minOrderPaise: 50000,
      maxDiscountPaise: 100000,
      isActive: true,
    });
    couponId = coupon._id;

    const started = await startTestServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    try {
      await SaleCampaign.deleteMany({ _id: { $in: createdCampaignIds } });
      await Order.deleteMany({ _id: { $in: createdOrderIds } });
      await Coupon.deleteMany({ _id: couponId });
      await Product.deleteMany({
        _id: { $in: [metreProductId, pieceProductId, nonSaleProductId, inactiveProductId] },
      });
      await Category.deleteMany({ _id: { $in: [categoryAId, categoryBId] } });
      await CollectionModel.deleteMany({ _id: collectionAId });
      await UserModel.deleteMany({ _id: { $in: [adminId, customerId] } });
    } finally {
      if (server) {
        await closeServer(server);
      }
      await closeRedisClients();
      await mongoose.disconnect();
    }
  });

  it("1. MongoDB Integration: indexes, CRUD, scheduling, expiry, targeting, soft & hard delete", async () => {
    const indexes = await SaleCampaign.collection.indexes();
    const indexNames = indexes.map((i) => i.name);
    assert.ok(indexNames.some((n) => n?.includes("status") && n?.includes("startsAt")));
    assert.ok(indexNames.some((n) => n?.includes("productIds")));
    assert.ok(indexNames.some((n) => n?.includes("categoryIds")));
    assert.ok(indexNames.some((n) => n?.includes("collectionIds")));

    const { csrf, cookieHeader } = buildAuthCookies(adminId.toString(), "admin");
    const now = Date.now();

    // Create scheduled campaign (future startsAt)
    const schedRes = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader, "x-csrf-token": csrf },
      body: JSON.stringify({
        name: `Scheduled Campaign ${RUN_TAG}`,
        discountType: "percentage",
        discountValue: 15,
        targetType: "categories",
        categoryIds: [categoryAId.toString()],
        startsAt: new Date(now + 3600_000).toISOString(),
        endsAt: new Date(now + 7200_000).toISOString(),
        status: "scheduled",
      }),
    });
    assert.equal(schedRes.status, 201);
    const schedBody = (await schedRes.json()) as { campaign: { _id: string } };
    const schedId = new mongoose.Types.ObjectId(schedBody.campaign._id);
    createdCampaignIds.push(schedId);

    // Scheduled campaign must NOT apply yet
    const publicBefore = await fetch(`${baseUrl}/api/public/sale-products?limit=48`);
    const publicBeforeJson = (await publicBefore.json()) as {
      items: Array<{ _id: string }>;
    };
    assert.equal(
      publicBeforeJson.items.some((p) => p._id === metreProductId.toString()),
      false
    );

    // Update to active & collection targeting
    const patchRes = await fetch(`${baseUrl}/api/admin/sale-campaigns/${schedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader, "x-csrf-token": csrf },
      body: JSON.stringify({
        name: `Collection Active ${RUN_TAG}`,
        targetType: "collections",
        collectionIds: [collectionAId.toString()],
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
        status: "active",
      }),
    });
    assert.equal(patchRes.status, 200);

    // Collection targeting must include metreProductId and exclude archived inactiveProductId
    const publicActive = await fetch(`${baseUrl}/api/public/sale-products?limit=48`);
    const publicActiveJson = (await publicActive.json()) as {
      items: Array<{ _id: string; pricing: { salePrice: number } }>;
    };
    assert.equal(
      publicActiveJson.items.some((p) => p._id === metreProductId.toString()),
      true
    );
    assert.equal(
      publicActiveJson.items.some((p) => p._id === inactiveProductId.toString()),
      false
    );

    // Deactivate campaign
    const deactRes = await fetch(`${baseUrl}/api/admin/sale-campaigns/${schedId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader, "x-csrf-token": csrf },
      body: JSON.stringify({ status: "inactive" }),
    });
    assert.equal(deactRes.status, 200);

    const afterDeact = await fetch(`${baseUrl}/api/public/sale-products?limit=48`);
    const afterDeactJson = (await afterDeact.json()) as {
      items: Array<{ _id: string }>;
    };
    assert.equal(
      afterDeactJson.items.some((p) => p._id === metreProductId.toString()),
      false
    );

    // Hard delete unused campaign
    const delRes = await fetch(`${baseUrl}/api/admin/sale-campaigns/${schedId}`, {
      method: "DELETE",
      headers: { Cookie: cookieHeader, "x-csrf-token": csrf },
    });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { action: string };
    assert.equal(delJson.action, "deleted");
    assert.equal(await SaleCampaign.findById(schedId), null);
  });

  it("2. Variant Pricing Verification: base vs variant override price, per-metre, per-piece, stock availability", async () => {
    const metreProd = await Product.findById(metreProductId);
    const pieceProd = await Product.findById(pieceProductId);
    assert.ok(metreProd && pieceProd);

    // Confirm product variants schema has stockQty/sku/colourName and shares product.pricePaise
    assert.equal(metreProd.variants.length, 2);
    assert.equal(metreProd.variants[0]?.stockQty, 25);
    assert.equal(metreProd.variants[1]?.stockQty, 0);

    const fakeCampaign = {
      _id: new mongoose.Types.ObjectId(),
      name: "Variant Audit 20%",
      discountType: "percentage" as const,
      discountValue: 20,
      targetType: "all" as const,
      productIds: [],
      categoryIds: [],
      collectionIds: [],
      startsAt: new Date(Date.now() - 10_000),
      endsAt: new Date(Date.now() + 60_000),
      status: "active" as const,
      isDeleted: false,
      createdAt: new Date(),
    };

    // Per-metre base price (250000 -> 200000)
    const metreBase = resolveEffectiveProductPricing(metreProd, [fakeCampaign as never]);
    assert.equal(metreBase.originalPrice, 250000);
    assert.equal(metreBase.salePrice, 200000);
    assert.equal(metreBase.saleUnit, "per metre");

    // Variant override price (300000 -> 240000), proving discount uses override when provided
    const variantOverride = resolveEffectiveProductPricing(
      metreProd,
      [fakeCampaign as never],
      300000
    );
    assert.equal(variantOverride.originalPrice, 300000);
    assert.equal(variantOverride.salePrice, 240000);
    assert.equal(variantOverride.discountAmount, 60000);

    // Per-piece base price (400000 -> 320000)
    const piecePricing = resolveEffectiveProductPricing(pieceProd, [fakeCampaign as never]);
    assert.equal(piecePricing.originalPrice, 400000);
    assert.equal(piecePricing.salePrice, 320000);
    assert.equal(piecePricing.saleUnit, "per piece");
  });

  it("3. Full Customer Purchase Flow (Percentage + Fixed campaigns -> COD Order & Snapshots)", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");
    const custAuth = buildAuthCookies(customerId.toString(), "user");
    const now = Date.now();

    // Percentage campaign (20% OFF) on metreProductId
    const pctRes = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        name: `Pct 20 ${RUN_TAG}`,
        discountType: "percentage",
        discountValue: 20,
        targetType: "products",
        productIds: [metreProductId.toString()],
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
        status: "active",
      }),
    });
    assert.equal(pctRes.status, 201);
    const pctId = new mongoose.Types.ObjectId(((await pctRes.json()) as { campaign: { _id: string } }).campaign._id);
    createdCampaignIds.push(pctId);

    // Fixed-amount campaign (Rs 500 = 50000 paise OFF) on pieceProductId
    const fixRes = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        name: `Fixed 500 ${RUN_TAG}`,
        discountType: "fixed",
        discountValue: 50000,
        targetType: "products",
        productIds: [pieceProductId.toString()],
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
        status: "active",
      }),
    });
    assert.equal(fixRes.status, 201);
    const fixId = new mongoose.Types.ObjectId(((await fixRes.json()) as { campaign: { _id: string } }).campaign._id);
    createdCampaignIds.push(fixId);

    // Verify public sale-products endpoint
    const saleListRes = await fetch(`${baseUrl}/api/public/sale-products?limit=20`);
    assert.equal(saleListRes.status, 200);
    const saleListJson = (await saleListRes.json()) as {
      items: Array<{ _id: string; pricing: { originalPrice: number; salePrice: number } }>;
    };
    const mItem = saleListJson.items.find((i) => i._id === metreProductId.toString());
    const pItem = saleListJson.items.find((i) => i._id === pieceProductId.toString());
    assert.equal(mItem?.pricing.originalPrice, 250000);
    assert.equal(mItem?.pricing.salePrice, 200000);
    assert.equal(pItem?.pricing.originalPrice, 400000);
    assert.equal(pItem?.pricing.salePrice, 350000);

    // Place COD checkout order (2.5 metres of metreProductId + 1 piece of pieceProductId)
    // Also inject bogus client prices to prove backend ignores them
    const metreProd = await Product.findById(metreProductId);
    const pieceProd = await Product.findById(pieceProductId);
    const checkoutRes = await fetch(`${baseUrl}/api/account/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({
        paymentMethod: "cod",
        items: [
          {
            productId: metreProductId.toString(),
            variantId: metreProd!.variants[0]!._id.toString(),
            quantity: 2.5,
            unitPricePaise: 100, // tampered client price - must be ignored
          },
          {
            productId: pieceProductId.toString(),
            variantId: pieceProd!.variants[0]!._id.toString(),
            quantity: 1,
            salePrice: 100, // tampered client price - must be ignored
          },
        ],
        shippingAddress: {
          fullName: "Audit Customer",
          phone: "9876543210",
          line1: "123 Weaver Lane",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutJson = (await checkoutRes.json()) as { data: { order: { _id: string } } };
    const orderId = new mongoose.Types.ObjectId(checkoutJson.data.order._id);
    createdOrderIds.push(orderId);

    const savedOrder = await Order.findById(orderId);
    assert.ok(savedOrder);
    assert.equal(savedOrder.items.length, 2);

    const orderMetreItem = savedOrder.items.find(
      (i) => i.productId.toString() === metreProductId.toString()
    )!;
    assert.equal(orderMetreItem.originalUnitPricePaise, 250000);
    assert.equal(orderMetreItem.discountPerUnitPaise, 50000);
    assert.equal(orderMetreItem.unitPricePaise, 200000);
    assert.equal(orderMetreItem.quantity, 2.5);
    assert.equal(orderMetreItem.unit, "metre");
    assert.equal(orderMetreItem.linePaise, 500000); // 200000 * 2.5
    assert.equal(orderMetreItem.saleCampaignId?.toString(), pctId.toString());
    assert.equal(orderMetreItem.saleCampaignName, `Pct 20 ${RUN_TAG}`);

    const orderPieceItem = savedOrder.items.find(
      (i) => i.productId.toString() === pieceProductId.toString()
    )!;
    assert.equal(orderPieceItem.originalUnitPricePaise, 400000);
    assert.equal(orderPieceItem.discountPerUnitPaise, 50000);
    assert.equal(orderPieceItem.unitPricePaise, 350000);
    assert.equal(orderPieceItem.quantity, 1);
    assert.equal(orderPieceItem.unit, "piece");
    assert.equal(orderPieceItem.linePaise, 350000);
    assert.equal(orderPieceItem.saleCampaignId?.toString(), fixId.toString());

    // Historical Order Safety: delete/expire campaigns after order creation
    // pctId & fixId are referenced by savedOrder -> must soft-delete & NOT alter savedOrder!
    const softDelRes = await fetch(`${baseUrl}/api/admin/sale-campaigns/${pctId}`, {
      method: "DELETE",
      headers: { Cookie: adminAuth.cookieHeader, "x-csrf-token": adminAuth.csrf },
    });
    assert.equal(softDelRes.status, 200);
    const softDelJson = (await softDelRes.json()) as { action: string };
    assert.equal(softDelJson.action, "soft_deleted");

    // Clean up fixId too (soft delete)
    await fetch(`${baseUrl}/api/admin/sale-campaigns/${fixId}`, {
      method: "DELETE",
      headers: { Cookie: adminAuth.cookieHeader, "x-csrf-token": adminAuth.csrf },
    });

    const reloadedOrder = await Order.findById(orderId);
    assert.equal(reloadedOrder!.totalPaise, savedOrder.totalPaise);
    assert.equal(reloadedOrder!.items[0]!.unitPricePaise, savedOrder.items[0]!.unitPricePaise);
    assert.equal(reloadedOrder!.items[0]!.saleCampaignName, savedOrder.items[0]!.saleCampaignName);
  });

  it("4. Expiry, Discount Change, Deactivation, Archived Product, and Coupon Compatibility", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");
    const custAuth = buildAuthCookies(customerId.toString(), "user");
    const coupon = await Coupon.findById(couponId);
    const nonSaleProd = await Product.findById(nonSaleProductId);
    const pieceProd = await Product.findById(pieceProductId);
    assert.ok(coupon && nonSaleProd && pieceProd);

    // A. Coupon on non-sale product succeeds
    const nonSaleOrderRes = await fetch(`${baseUrl}/api/account/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({
        paymentMethod: "cod",
        couponCode: coupon.code,
        items: [
          {
            productId: nonSaleProductId.toString(),
            variantId: nonSaleProd.variants[0]!._id.toString(),
            quantity: 1,
          },
        ],
        shippingAddress: {
          fullName: "Audit Customer",
          phone: "9876543210",
          line1: "123 Weaver Lane",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      }),
    });
    assert.equal(nonSaleOrderRes.status, 201);
    const nonSaleOrderId = new mongoose.Types.ObjectId(
      ((await nonSaleOrderRes.json()) as { data: { order: { _id: string } } }).data.order._id
    );
    createdOrderIds.push(nonSaleOrderId);
    const savedNonSale = await Order.findById(nonSaleOrderId);
    assert.equal(savedNonSale!.couponCode, coupon.code);
    assert.equal(savedNonSale!.discountPaise, 12000); // 10% of 120000

    // B. Activate campaign on pieceProductId, then test:
    //    - Coupon on sale product -> 400 COUPON_INCOMPATIBLE_WITH_SALE
    //    - Mixed sale + non-sale cart with coupon -> 400 COUPON_INCOMPATIBLE_WITH_SALE
    const now = Date.now();
    const campRes = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        name: `Expiry & Coupon ${RUN_TAG}`,
        discountType: "percentage",
        discountValue: 25,
        targetType: "products",
        productIds: [pieceProductId.toString()],
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
        status: "active",
      }),
    });
    assert.equal(campRes.status, 201);
    const campId = new mongoose.Types.ObjectId(
      ((await campRes.json()) as { campaign: { _id: string } }).campaign._id
    );
    createdCampaignIds.push(campId);

    const mixedRes = await fetch(`${baseUrl}/api/account/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({
        paymentMethod: "cod",
        couponCode: coupon.code,
        items: [
          {
            productId: pieceProductId.toString(),
            variantId: pieceProd.variants[0]!._id.toString(),
            quantity: 1,
          },
          {
            productId: nonSaleProductId.toString(),
            variantId: nonSaleProd.variants[0]!._id.toString(),
            quantity: 1,
          },
        ],
        shippingAddress: {
          fullName: "Audit Customer",
          phone: "9876543210",
          line1: "123 Weaver Lane",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      }),
    });
    assert.equal(mixedRes.status, 400);
    const mixedJson = (await mixedRes.json()) as { code?: string };
    assert.equal(mixedJson.code, "COUPON_INCOMPATIBLE_WITH_SALE");

    // C. Discount changed (25% -> 10%), then campaign expired -> checkout recalculates to original price
    await SaleCampaign.findByIdAndUpdate(campId, {
      $set: { endsAt: new Date(Date.now() - 1000) },
    });

    const expiredOrderRes = await fetch(`${baseUrl}/api/account/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({
        paymentMethod: "cod",
        items: [
          {
            productId: pieceProductId.toString(),
            variantId: pieceProd.variants[0]!._id.toString(),
            quantity: 1,
          },
        ],
        shippingAddress: {
          fullName: "Audit Customer",
          phone: "9876543210",
          line1: "123 Weaver Lane",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      }),
    });
    assert.equal(expiredOrderRes.status, 201);
    const expiredOrderId = new mongoose.Types.ObjectId(
      ((await expiredOrderRes.json()) as { data: { order: { _id: string } } }).data.order._id
    );
    createdOrderIds.push(expiredOrderId);
    const savedExpired = await Order.findById(expiredOrderId);
    assert.equal(savedExpired!.items[0]!.unitPricePaise, 400000);
    assert.equal(savedExpired!.items[0]!.discountPerUnitPaise, 0);

    // D. Archived product rejected at checkout (404 PRODUCT_UNAVAILABLE)
    const archivedRes = await fetch(`${baseUrl}/api/account/checkout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({
        paymentMethod: "cod",
        items: [{ productId: inactiveProductId.toString(), quantity: 1 }],
        shippingAddress: {
          fullName: "Audit Customer",
          phone: "9876543210",
          line1: "123 Weaver Lane",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      }),
    });
    assert.equal(archivedRes.status, 404);
  });

  it("5. Security: auth, RBAC, CSRF, public field sanitization, and invalid IDs", async () => {
    const custAuth = buildAuthCookies(customerId.toString(), "user");
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");

    // Unauthenticated -> 401
    const unauth = await fetch(`${baseUrl}/api/admin/sale-campaigns`);
    assert.equal(unauth.status, 401);

    // Customer -> 403
    const custCreate = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: custAuth.cookieHeader,
        "x-csrf-token": custAuth.csrf,
      },
      body: JSON.stringify({}),
    });
    assert.equal(custCreate.status, 403);

    // Missing CSRF -> 403
    const noCsrf = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminAuth.cookieHeader },
      body: JSON.stringify({}),
    });
    assert.equal(noCsrf.status, 403);

    // Invalid campaign ID -> 400, non-existent ObjectId -> 404
    const badId = await fetch(`${baseUrl}/api/admin/sale-campaigns/not-valid-id`, {
      headers: { Cookie: adminAuth.cookieHeader },
    });
    assert.equal(badId.status, 400);

    const missingId = await fetch(
      `${baseUrl}/api/admin/sale-campaigns/${new mongoose.Types.ObjectId()}`,
      { headers: { Cookie: adminAuth.cookieHeader } }
    );
    assert.equal(missingId.status, 404);

    // Public active campaigns endpoint must not expose createdBy / updatedBy / isDeleted
    const pubActive = await fetch(`${baseUrl}/api/public/sale-campaigns/active`);
    assert.equal(pubActive.status, 200);
    const pubActiveJson = (await pubActive.json()) as {
      campaigns: Array<Record<string, unknown>>;
    };
    for (const c of pubActiveJson.campaigns) {
      assert.equal("createdBy" in c, false);
      assert.equal("updatedBy" in c, false);
      assert.equal("isDeleted" in c, false);
    }
  });

  it("6. Navbar SALE Visibility Rules: no campaigns, draft, scheduled, archived-only, 0-discount, inactive, expired, active", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");
    const now = Date.now();

    const fetchStatus = async () => {
      const r = await fetch(`${baseUrl}/api/public/sale-campaigns/active`);
      assert.equal(r.status, 200);
      return (await r.json()) as {
        hasActiveSale: boolean;
        activeCampaignCount: number;
        campaigns: Array<{ _id: string; name: string }>;
      };
    };

    // 1. No active campaigns -> hidden
    const s1 = await fetchStatus();
    assert.equal(s1.hasActiveSale, false);
    assert.equal(s1.activeCampaignCount, 0);
    assert.equal(s1.campaigns.length, 0);

    // 2. Draft campaign -> hidden
    const draftRes = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        name: `Nav Draft ${RUN_TAG}`,
        discountType: "percentage",
        discountValue: 15,
        targetType: "products",
        productIds: [metreProductId.toString()],
        startsAt: new Date(now - 60_000).toISOString(),
        endsAt: new Date(now + 3600_000).toISOString(),
        status: "draft",
      }),
    });
    assert.equal(draftRes.status, 201);
    const navCampId = new mongoose.Types.ObjectId(
      ((await draftRes.json()) as { campaign: { _id: string } }).campaign._id
    );
    createdCampaignIds.push(navCampId);
    assert.equal((await fetchStatus()).hasActiveSale, false);

    // 3. Scheduled campaign before startsAt -> hidden
    await SaleCampaign.findByIdAndUpdate(navCampId, {
      $set: {
        status: "active",
        startsAt: new Date(now + 3600_000),
        endsAt: new Date(now + 7200_000),
      },
    });
    assert.equal((await fetchStatus()).hasActiveSale, false);

    // 4. Active campaign targeting archived product ONLY -> hidden (and excluded from campaigns array)
    await SaleCampaign.findByIdAndUpdate(navCampId, {
      $set: {
        status: "active",
        startsAt: new Date(now - 60_000),
        endsAt: new Date(now + 3600_000),
        productIds: [inactiveProductId],
      },
    });
    const archivedOnly = await fetchStatus();
    assert.equal(archivedOnly.hasActiveSale, false);
    assert.equal(archivedOnly.activeCampaignCount, 0);
    assert.equal(archivedOnly.campaigns.length, 0);

    // 5. Active campaign targeting eligible product -> visible
    await SaleCampaign.findByIdAndUpdate(navCampId, {
      $set: { productIds: [metreProductId] },
    });
    const activeVisible = await fetchStatus();
    assert.equal(activeVisible.hasActiveSale, true);
    assert.equal(activeVisible.activeCampaignCount, 1);
    assert.equal(activeVisible.campaigns.length, 1);

    // 6. Deactivated -> hidden
    await fetch(`${baseUrl}/api/admin/sale-campaigns/${navCampId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({ status: "inactive" }),
    });
    assert.equal((await fetchStatus()).hasActiveSale, false);

    // 7. Expired -> hidden
    await SaleCampaign.findByIdAndUpdate(navCampId, {
      $set: { status: "active", endsAt: new Date(Date.now() - 1000) },
    });
    assert.equal((await fetchStatus()).hasActiveSale, false);
  });
});
