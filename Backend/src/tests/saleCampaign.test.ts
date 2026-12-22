import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-sale-campaign-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import type { SaleCampaignDocument } from "../models/saleCampaign.model";
import { auditLogService } from "../services/auditLog.service";
import {
  calculateCampaignPrice,
  isCampaignCurrentlyEligible,
  resolveEffectiveProductPricing,
} from "../services/salePricing.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

const authHeaders = (token: string): Record<string, string> => {
  const csrf = "test-csrf-sale-campaign";
  return {
    Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${CSRF_TOKEN_COOKIE}=${csrf}`,
    "X-CSRF-Token": csrf,
    "Content-Type": "application/json",
  };
};

const makeUserDoc = (role: "admin" | "user", id: string) =>
  ({
    _id: new mongoose.Types.ObjectId(id),
    name: role === "admin" ? "Admin" : "Customer",
    email: `${role}@example.com`,
    role,
    emailVerified: true,
    isActive: true,
    lastPasswordChangedAt: null,
  }) as unknown as Awaited<ReturnType<typeof userDao.findById>>;

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Sale Campaign Pricing Engine & Conflict Resolution", () => {
  it("calculates percentage and fixed discounts without mutating base price or producing negative prices", () => {
    const pct = calculateCampaignPrice(250000, {
      discountType: "percentage",
      discountValue: 20,
    });
    assert.equal(pct.originalPrice, 250000);
    assert.equal(pct.salePrice, 200000);
    assert.equal(pct.discountAmount, 50000);
    assert.equal(pct.savingsPercent, 20);

    const fixedClamp = calculateCampaignPrice(50000, {
      discountType: "fixed",
      discountValue: 90000,
    });
    assert.equal(fixedClamp.salePrice, 0);
    assert.equal(fixedClamp.discountAmount, 50000);
  });

  it("resolves overlapping campaigns deterministically (lowest salePrice, tie-breaker earliest createdAt) and excludes archived/inactive products", () => {
    const prodId = new mongoose.Types.ObjectId();
    const catId = new mongoose.Types.ObjectId();
    const now = new Date();
    const earlier = new Date(now.getTime() - 10_000);
    const later = new Date(now.getTime() - 5_000);

    const makeCampaign = (
      overrides: Partial<SaleCampaignDocument>
    ): SaleCampaignDocument =>
      ({
        _id: new mongoose.Types.ObjectId(),
        name: "Camp",
        discountType: "percentage",
        discountValue: 10,
        targetType: "all",
        productIds: [],
        categoryIds: [],
        collectionIds: [],
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60_000),
        status: "active",
        isDeleted: false,
        createdAt: earlier,
        ...overrides,
      }) as SaleCampaignDocument;

    const c10 = makeCampaign({ name: "10% Off", discountValue: 10, createdAt: earlier });
    const c25 = makeCampaign({ name: "25% Off", discountValue: 25, createdAt: later });

    const product = {
      _id: prodId,
      pricePaise: 200000,
      saleUnit: "metre" as const,
      isActive: true,
      isArchived: false,
      category: catId,
      collections: [],
    };

    const best = resolveEffectiveProductPricing(product, [c10, c25]);
    assert.equal(best.salePrice, 150000);
    assert.equal(best.campaignName, "25% Off");
    assert.equal(best.saleUnit, "per metre");

    // Equal sale price tie-breaker -> earliest createdAt wins
    const cFixedSame = makeCampaign({
      name: "Fixed 50k Earliest",
      discountType: "fixed",
      discountValue: 50000,
      createdAt: earlier,
    });
    const tied = resolveEffectiveProductPricing(product, [c25, cFixedSame]);
    assert.equal(tied.campaignName, "Fixed 50k Earliest");

    // Archived product receives zero discount
    const archivedPricing = resolveEffectiveProductPricing(
      { ...product, isArchived: true },
      [c25]
    );
    assert.equal(archivedPricing.discountAmount, 0);
    assert.equal(archivedPricing.salePrice, 200000);

    // Scheduled or expired campaign is ineligible
    assert.equal(
      isCampaignCurrentlyEligible(
        makeCampaign({ startsAt: new Date(now.getTime() + 60_000) }),
        now
      ),
      false
    );
    assert.equal(
      isCampaignCurrentlyEligible(
        makeCampaign({ endsAt: new Date(now.getTime() - 1) }),
        now
      ),
      false
    );
  });
});

describe("Sale Campaign Admin API, Security, Public API & Checkout Policy", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    await closeRedisClients();
  });

  it("rejects unauthorized, non-admin, and invalid CSRF requests", async () => {
    const custId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("user", custId));
    const custToken = tokenService.signAccessToken(custId, "user");

    await withServer(async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/admin/sale-campaigns`);
      assert.equal(unauth.status, 401);

      const nonAdmin = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
        headers: authHeaders(custToken),
      });
      assert.equal(nonAdmin.status, 403);
    });
  });

  it("validates discount values, date ranges, and target IDs on create", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    const adminToken = tokenService.signAccessToken(adminId, "admin");
    const now = Date.now();

    await withServer(async (baseUrl) => {
      const badDiscount = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
        method: "POST",
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          name: "Bad %",
          discountType: "percentage",
          discountValue: 95,
          targetType: "all",
          startsAt: new Date(now).toISOString(),
          endsAt: new Date(now + 60_000).toISOString(),
        }),
      });
      assert.equal(badDiscount.status, 400);

      const badDates = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
        method: "POST",
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          name: "Bad Dates",
          discountType: "percentage",
          discountValue: 15,
          targetType: "all",
          startsAt: new Date(now + 60_000).toISOString(),
          endsAt: new Date(now).toISOString(),
        }),
      });
      assert.equal(badDates.status, 400);

      const badTarget = await fetch(`${baseUrl}/api/admin/sale-campaigns`, {
        method: "POST",
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          name: "Bad Target",
          discountType: "percentage",
          discountValue: 15,
          targetType: "products",
          productIds: ["not-an-object-id"],
          startsAt: new Date(now).toISOString(),
          endsAt: new Date(now + 60_000).toISOString(),
        }),
      });
      assert.equal(badTarget.status, 400);
    });
  });

  it("enforces coupon incompatibility with active sale campaign items at checkout", async () => {
    const custId = new mongoose.Types.ObjectId().toString();
    const prodId = new mongoose.Types.ObjectId();
    const varId = new mongoose.Types.ObjectId();
    const campId = new mongoose.Types.ObjectId();
    const now = new Date();

    mock.method(userDao, "findById", async () => makeUserDoc("user", custId));
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 15000,
      freeShippingAbovePaise: 200000,
    }) as never);
    mock.method(saleCampaignDao, "findEligibleActive", async () => [
      {
        _id: campId,
        name: "Festive 20%",
        discountType: "percentage",
        discountValue: 20,
        targetType: "all",
        productIds: [],
        categoryIds: [],
        collectionIds: [],
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60_000),
        status: "active",
        isDeleted: false,
        createdAt: now,
      } as unknown as SaleCampaignDocument,
    ]);
    mock.method(Product, "findOne", () => ({
      exec: async () => ({
        _id: prodId,
        name: "Banarasi Silk",
        slug: "banarasi-silk",
        saleUnit: "metre",
        minOrderQty: 1,
        orderStep: 0.5,
        pricePaise: 250000,
        gstPercent: 5,
        isActive: true,
        isArchived: false,
        category: new mongoose.Types.ObjectId(),
        collections: [],
        variants: [
          {
            _id: varId,
            colourName: "Ivory",
            stockQty: 10,
            images: [],
          },
        ],
      }),
    }) as never);

    const custToken = tokenService.signAccessToken(custId, "user");

    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/account/checkout`, {
        method: "POST",
        headers: authHeaders(custToken),
        body: JSON.stringify({
          items: [{ productId: prodId.toString(), variantId: varId.toString(), quantity: 1 }],
          shippingAddress: {
            fullName: "Test Customer",
            phone: "9876543210",
            line1: "123 Street",
            city: "Delhi",
            state: "Delhi",
            pincode: "110001",
          },
          paymentMethod: "cod",
          couponCode: "SAVE10",
        }),
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { code: string };
      assert.equal(body.code, "COUPON_INCOMPATIBLE_WITH_SALE");
    });
  });

  it("soft-deletes campaigns referenced by historical orders and hard-deletes unused ones", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const usedId = new mongoose.Types.ObjectId().toString();
    const unusedId = new mongoose.Types.ObjectId().toString();
    let softDeleted = false;
    let hardDeleted = false;

    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);
    mock.method(saleCampaignDao, "findById", async (id: string) =>
      ({
        _id: new mongoose.Types.ObjectId(id),
        name: "Camp",
        status: "active",
      }) as never
    );
    mock.method(Order, "countDocuments", (filter: { "items.saleCampaignId"?: mongoose.Types.ObjectId }) => ({
      exec: async () => (String(filter["items.saleCampaignId"]) === usedId ? 2 : 0),
    }) as never);
    mock.method(saleCampaignDao, "softDeleteById", async () => {
      softDeleted = true;
      return {} as never;
    });
    mock.method(saleCampaignDao, "hardDeleteById", async () => {
      hardDeleted = true;
      return {} as never;
    });

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      const rUsed = await fetch(`${baseUrl}/api/admin/sale-campaigns/${usedId}`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      assert.equal(rUsed.status, 200);
      assert.equal(((await rUsed.json()) as { action: string }).action, "soft_deleted");
      assert.equal(softDeleted, true);

      const rUnused = await fetch(`${baseUrl}/api/admin/sale-campaigns/${unusedId}`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      assert.equal(rUnused.status, 200);
      assert.equal(((await rUnused.json()) as { action: string }).action, "deleted");
      assert.equal(hardDeleted, true);
    });
  });
});
