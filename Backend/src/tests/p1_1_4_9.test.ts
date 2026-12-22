import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-p1-1-4-9-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import { bannerDao } from "../dao/banner.dao";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";
import { orderDao } from "../dao/order.dao";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { Banner } from "../models/banner.model";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Coupon } from "../models/coupon.model";
import { CouponUsage } from "../models/couponUsage.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { auditLogService } from "../services/auditLog.service";
import { catalogueService } from "../services/catalogue.service";
import { checkoutService, restockOrderItems } from "../services/checkout.service";
import { cloudinaryService } from "../services/cloudinary.service";
import { marketingService } from "../services/marketing.service";
import { notificationService } from "../services/notification.service";
import { orderService } from "../services/order.service";
import { paymentGateway } from "../services/paymentGateway.service";

beforeEach(() => {
  mock.method(saleCampaignDao, "findEligibleActive", async () => []);
});

afterEach(() => {
  mock.restoreAll();
});

const mockStockProduct = (productId: mongoose.Types.ObjectId, variantId: mongoose.Types.ObjectId) => ({
  _id: productId,
  slug: "chanderi-silk",
  name: "Chanderi Silk",
  saleUnit: "metre",
  minOrderQty: 1,
  orderStep: 0.5,
  pricePaise: 200000,
  isActive: true,
  isArchived: false,
  variants: [
    {
      _id: variantId,
      colourName: "Ivory",
      stockQty: 20,
      images: [{ url: "https://cdn.example.com/1.webp" }],
    },
  ],
});

describe("P1-1: Coupon perUserLimit & global usageLimit concurrency + rollback", () => {
  it("prevents two simultaneous checkouts from exceeding perUserLimit = 1", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    const dbProduct = mockStockProduct(productId, variantId);

    mock.method(userDao, "findById", async () => ({
      _id: new mongoose.Types.ObjectId(userId),
      name: "Asha",
      email: "asha@example.com",
      isActive: true,
    }) as never);
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 0,
      freeShippingAbovePaise: 0,
    }) as never);
    mock.method(Product, "findOne", () => ({ exec: async () => dbProduct }) as never);
    mock.method(Coupon, "findOne", () => ({
      exec: async () => ({
        _id: new mongoose.Types.ObjectId(),
        code: "ONCEONLY",
        type: "flat",
        value: 10000,
        isActive: true,
        usageLimit: 100,
        perUserLimit: 1,
        usedCount: 0,
        minOrderPaise: 0,
      }),
    }) as never);
    mock.method(Order, "countDocuments", () => ({
      session: () => ({ exec: async () => 0 }),
      exec: async () => 0,
    }) as never);

    let usageRowExists = false;
    let usageRowCount = 0;
    mock.method(CouponUsage, "updateOne", () => ({
      exec: async () => {
        if (usageRowExists && usageRowCount < 1) {
          usageRowCount += 1;
          return { matchedCount: 1, modifiedCount: 1 };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      },
    }) as never);
    mock.method(CouponUsage, "findOne", () => ({
      session: () => ({
        exec: async () => (usageRowExists ? { usedCount: usageRowCount } : null),
      }),
    }) as never);
    mock.method(CouponUsage, "create", async () => {
      if (usageRowExists) {
        throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      }
      usageRowExists = true;
      usageRowCount = 1;
      return [{ userId, couponCode: "ONCEONLY", usedCount: 1 }] as never;
    });

    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }) as never);
    mock.method(Product, "findOneAndUpdate", () => ({ exec: async () => dbProduct }) as never);
    mock.method(Coupon, "findOneAndUpdate", () => ({ exec: async () => ({ code: "ONCEONLY" }) }) as never);
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ] as never);
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);

    const payload = {
      items: [{ productId: productId.toString(), variantId: variantId.toString(), quantity: 1 }],
      shippingAddress: {
        fullName: "Asha",
        phone: "9876543210",
        line1: "12 Silk St",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      paymentMethod: "cod" as const,
      couponCode: "ONCEONLY",
    };

    const results = await Promise.allSettled([
      checkoutService.createCheckoutOrder(userId, payload),
      checkoutService.createCheckoutOrder(userId, payload),
    ]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  });

  it("enforces global usageLimit under concurrency", async () => {
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    const dbProduct = mockStockProduct(productId, variantId);

    mock.method(userDao, "findById", async (id: string) => ({
      _id: new mongoose.Types.ObjectId(id),
      name: "User",
      email: "user@example.com",
      isActive: true,
    }) as never);
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 0,
      freeShippingAbovePaise: 0,
    }) as never);
    mock.method(Product, "findOne", () => ({ exec: async () => dbProduct }) as never);
    mock.method(Coupon, "findOne", () => ({
      exec: async () => ({
        _id: new mongoose.Types.ObjectId(),
        code: "GLOBAL1",
        type: "flat",
        value: 10000,
        isActive: true,
        usageLimit: 1,
        perUserLimit: null,
        usedCount: 0,
        minOrderPaise: 0,
      }),
    }) as never);
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }) as never);
    mock.method(Product, "findOneAndUpdate", () => ({ exec: async () => dbProduct }) as never);

    let globalUsed = 0;
    mock.method(Coupon, "findOneAndUpdate", () => ({
      exec: async () => {
        if (globalUsed >= 1) return null;
        globalUsed += 1;
        return { code: "GLOBAL1", usedCount: globalUsed };
      },
    }) as never);
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ] as never);
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);

    const makeBody = () => ({
      items: [{ productId: productId.toString(), variantId: variantId.toString(), quantity: 1 }],
      shippingAddress: {
        fullName: "Asha",
        phone: "9876543210",
        line1: "12 Silk St",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      paymentMethod: "cod" as const,
      couponCode: "GLOBAL1",
    });

    const results = await Promise.allSettled([
      checkoutService.createCheckoutOrder(new mongoose.Types.ObjectId().toString(), makeBody()),
      checkoutService.createCheckoutOrder(new mongoose.Types.ObjectId().toString(), makeBody()),
    ]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.filter((r) => r.status === "rejected").length, 1);
    assert.equal(globalUsed, 1);
  });

  it("rolls back Coupon and CouponUsage exactly once on cancellation and prevents duplicate cancellation", async () => {
    const orderId = new mongoose.Types.ObjectId().toString();
    const userId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    const orderDoc = {
      _id: orderId,
      orderNumber: "IC-CNCL-1",
      userId,
      status: "created" as "created" | "cancelled",
      couponCode: "SAVE10",
      payment: { method: "cod", status: "pending" },
      totalPaise: 100000,
      items: [],
      statusHistory: [{ status: "created", at: new Date() }],
    };

    mock.method(orderDao, "findById", async () => ({ ...orderDoc }) as never);
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }) as never);
    mock.method(Order, "findOneAndUpdate", async () => {
      orderDoc.status = "cancelled";
      return { ...orderDoc } as never;
    });
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(notificationService, "notifyOrderStatusChanged", async () => undefined);

    let couponDec = 0;
    let usageDec = 0;
    mock.method(Coupon, "updateOne", async () => {
      couponDec += 1;
      return { modifiedCount: 1 } as never;
    });
    mock.method(CouponUsage, "updateOne", async () => {
      usageDec += 1;
      return { modifiedCount: 1 } as never;
    });

    await orderService.updateStatus(orderId, { status: "cancelled", note: "User asked" }, { adminId, ip: "127.0.0.1" });
    assert.equal(couponDec, 1);
    assert.equal(usageDec, 1);

    // Duplicate cancellation attempt rejected
    await assert.rejects(
      () => orderService.updateStatus(orderId, { status: "cancelled", note: "Again" }, { adminId, ip: "127.0.0.1" }),
      (err: unknown) => (err as { code?: string }).code === "INVALID_STATUS_TRANSITION"
    );
    assert.equal(couponDec, 1);
    assert.equal(usageDec, 1);
  });
});

describe("P1-4: Stock restoration & Razorpay rollback error safety", () => {
  it("tracks restoredCount and missing/unmodified variants in restockOrderItems", async () => {
    const p1 = new mongoose.Types.ObjectId();
    const v1 = new mongoose.Types.ObjectId();
    const p2 = new mongoose.Types.ObjectId();
    const v2 = new mongoose.Types.ObjectId();

    let call = 0;
    mock.method(Product, "updateOne", () => ({
      exec: async () => {
        call += 1;
        return call === 1
          ? { matchedCount: 1, modifiedCount: 1 }
          : { matchedCount: 0, modifiedCount: 0 };
      },
    }) as never);

    const res = await restockOrderItems({
      orderNumber: "IC-RST-1",
      items: [
        { productId: p1, variantId: v1, quantity: 2 } as never,
        { productId: p2, variantId: v2, quantity: 1.5 } as never,
      ],
    });

    assert.equal(res.restoredCount, 1);
    assert.equal(res.missingVariants.length, 1);
    assert.equal(res.missingVariants[0]?.productId, p2.toString());
  });

  it("preserves original Razorpay gateway error even when rollback fails", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    const dbProduct = mockStockProduct(productId, variantId);

    mock.method(userDao, "findById", async () => ({
      _id: new mongoose.Types.ObjectId(userId),
      name: "Asha",
      email: "asha@example.com",
      isActive: true,
    }) as never);
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 0,
      freeShippingAbovePaise: 0,
    }) as never);
    mock.method(Product, "findOne", () => ({ exec: async () => dbProduct }) as never);
    mock.method(paymentGateway, "isConfigured", () => true);

    let sessionCall = 0;
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => {
        sessionCall += 1;
        if (sessionCall === 2) {
          throw new Error("Rollback DB failure");
        }
        await fn();
      },
      endSession: async () => undefined,
    }) as never);
    mock.method(Product, "findOneAndUpdate", () => ({ exec: async () => dbProduct }) as never);
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => [
      { ...docs[0], _id: new mongoose.Types.ObjectId() },
    ] as never);
    mock.method(paymentGateway, "createRazorpayOrder", async () => {
      throw new Error("RAZORPAY_UPSTREAM_503");
    });

    await assert.rejects(
      () =>
        checkoutService.createCheckoutOrder(userId, {
          items: [{ productId: productId.toString(), variantId: variantId.toString(), quantity: 1 }],
          shippingAddress: {
            fullName: "Asha",
            phone: "9876543210",
            line1: "12 Silk St",
            line2: "",
            city: "Jaipur",
            state: "Rajasthan",
            pincode: "302001",
            country: "India",
          },
          paymentMethod: "razorpay",
        }),
      (err: unknown) => err instanceof Error && err.message === "RAZORPAY_UPSTREAM_503"
    );
  });
});

describe("P1-9: Cloudinary cleanup order & shared image reference protection", () => {
  it("preserves old Cloudinary asset when DB update fails, and skips deletion when shared", async () => {
    const catId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    mock.method(categoryDao, "findById", async () => ({
      _id: catId,
      name: "Silk",
      slug: "silk",
      isActive: true,
      image: { url: "https://cdn/old.webp", publicId: "old_cat_pid" },
    }) as never);
    mock.method(categoryDao, "updateById", async () => {
      throw new Error("DB write failed");
    });
    const deleteStrictMock = mock.method(cloudinaryService, "deleteImageStrict", async () => undefined);

    await assert.rejects(
      () =>
        catalogueService.updateCategory(
          catId.toString(),
          { image: { url: "https://cdn/new.webp", publicId: "new_cat_pid" } },
          { adminId, ip: "127.0.0.1" }
        ),
      /DB write failed/
    );
    assert.equal(deleteStrictMock.mock.callCount(), 0);

    // Shared reference protection on banner update
    mock.restoreAll();
    const bannerId = new mongoose.Types.ObjectId();
    mock.method(bannerDao, "findById", async () => ({
      _id: bannerId,
      title: "Hero",
      isActive: true,
      image: { url: "https://cdn/shared.webp", publicId: "shared_pid" },
    }) as never);
    mock.method(bannerDao, "updateById", async () => ({
      _id: bannerId,
      title: "Hero",
      isActive: true,
      image: { url: "https://cdn/next.webp", publicId: "next_pid" },
    }) as never);
    mock.method(Product, "exists", async () => ({ _id: new mongoose.Types.ObjectId() }) as never);
    mock.method(Category, "exists", async () => null);
    mock.method(CollectionModel, "exists", async () => null);
    mock.method(Banner, "exists", async () => null);
    const deleteBannerMock = mock.method(cloudinaryService, "deleteBannerImage", async () => undefined);
    mock.method(auditLogService, "record", async () => undefined);

    await marketingService.updateBanner(
      bannerId.toString(),
      { image: { url: "https://cdn/next.webp", publicId: "next_pid" } },
      { adminId, ip: "127.0.0.1" }
    );
    assert.equal(deleteBannerMock.mock.callCount(), 0);

    // Collection replacement cleanup failure does not corrupt saved DB update
    mock.restoreAll();
    const colId = new mongoose.Types.ObjectId();
    mock.method(collectionDao, "findById", async () => ({
      _id: colId,
      name: "Festive",
      slug: "festive",
      isActive: true,
      banner: { url: "https://cdn/old-col.webp", publicId: "old_col_pid" },
    }) as never);
    mock.method(collectionDao, "updateById", async () => ({
      _id: colId,
      name: "Festive",
      slug: "festive",
      isActive: true,
      banner: { url: "https://cdn/new-col.webp", publicId: "new_col_pid" },
    }) as never);
    mock.method(Product, "exists", async () => null);
    mock.method(Category, "exists", async () => null);
    mock.method(CollectionModel, "exists", async () => null);
    mock.method(Banner, "exists", async () => null);
    mock.method(cloudinaryService, "deleteImageStrict", async () => {
      throw new Error("Cloudinary 500");
    });
    mock.method(auditLogService, "record", async () => undefined);

    const updatedCol = await catalogueService.updateCollection(
      colId.toString(),
      { banner: { url: "https://cdn/new-col.webp", publicId: "new_col_pid" } },
      { adminId, ip: "127.0.0.1" }
    );
    assert.equal(updatedCol.banner?.publicId, "new_col_pid");
  });
});
