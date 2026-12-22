import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-public-products-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { categoryDao } from "../dao/category.dao";
import { productDao } from "../dao/product.dao";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { auditLogService } from "../services/auditLog.service";
import { catalogueService } from "../services/catalogue.service";
import { checkoutService } from "../services/checkout.service";
import { notificationService } from "../services/notification.service";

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

afterEach(() => {
  mock.restoreAll();
});

const makeSampleProduct = (overrides?: Partial<Record<string, unknown>>) => {
  const productId = new mongoose.Types.ObjectId();
  const variantId = new mongoose.Types.ObjectId();
  return {
    _id: productId,
    slug: "chanderi-zari-striped-silk",
    name: "Chanderi Zari Striped Silk",
    description: "Handwoven Chanderi silk-cotton with subtle zari stripes.",
    category: { _id: new mongoose.Types.ObjectId(), name: "Silk", slug: "silk" },
    collections: [{ _id: new mongoose.Types.ObjectId(), name: "Festive Edit", slug: "festive-edit" }],
    workType: "Zari",
    composition: "70% Mulberry Silk, 30% Mercerised Cotton",
    width: '44"',
    care: "Dry clean recommended",
    origin: "Chanderi, Madhya Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 185000,
    mrpPaise: 220000,
    gstPercent: 5,
    sku: "IC-CH-001",
    isActive: true,
    isFeatured: true,
    isArchived: false,
    tags: ["chanderi", "silk"],
    variants: [
      {
        _id: variantId,
        colourName: "Alabaster Ivory",
        colourHex: "#F4EFE6",
        sku: "IC-CH-001-IVR",
        stockQty: 18,
        images: [
          {
            url: "https://cdn.example.com/chanderi.webp",
            publicId: "internal-secret-public-id",
            alt: "Chanderi Silk",
            sortOrder: 0,
          },
        ],
      },
    ],
    ...overrides,
  };
};

describe("Public Product APIs, Storefront Checkout & Admin CRUD (P0-1)", () => {
  beforeEach(() => {
    mock.method(saleCampaignDao, "findEligibleActive", async () => []);
  });
  it("lists active non-archived products with pagination, search, filters, sorting, and strips internal fields", async () => {
    const sample = makeSampleProduct();
    let capturedOpts: Record<string, unknown> | undefined;

    mock.method(productDao, "findPublicActive", async (opts: unknown) => {
      capturedOpts = opts as Record<string, unknown>;
      return { items: [sample as never], total: 12 };
    });

    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(
        `${baseUrl}/api/public/products?page=2&limit=5&search=chanderi&category=silk&collection=festive-edit&minPricePaise=100000&maxPricePaise=300000&sort=price-asc`
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        items: Array<Record<string, unknown> & { variants: Array<{ images: Array<Record<string, unknown>> }> }>;
        pagination: { page: number; limit: number; total: number; totalPages: number };
      };

      assert.equal(body.items.length, 1);
      assert.equal(body.items[0]?.slug, "chanderi-zari-striped-silk");
      assert.equal("isArchived" in body.items[0]!, false);
      assert.equal("publicId" in body.items[0]!.variants[0]!.images[0]!, false);
      assert.deepEqual(body.pagination, {
        page: 2,
        limit: 5,
        total: 12,
        totalPages: 3,
      });

      assert.equal(capturedOpts?.page, 2);
      assert.equal(capturedOpts?.limit, 5);
      assert.equal(capturedOpts?.search, "chanderi");
      assert.equal(capturedOpts?.category, "silk");
      assert.equal(capturedOpts?.collection, "festive-edit");
      assert.equal(capturedOpts?.minPricePaise, 100000);
      assert.equal(capturedOpts?.maxPricePaise, 300000);
      assert.equal(capturedOpts?.sort, "price-asc");

      // Invalid sort query is rejected by Zod validation
      const badRes = await fetch(`${baseUrl}/api/public/products?sort=invalid`);
      assert.equal(badRes.status, 400);
    } finally {
      await closeServer(server);
    }
  });

  it("resolves product detail by slug and returns 404 for missing, invalid, inactive, or archived slugs", async () => {
    const sample = makeSampleProduct();
    mock.method(productDao, "findPublicBySlug", async (slug: string) =>
      slug === "chanderi-zari-striped-silk" ? (sample as never) : null
    );

    const { server, baseUrl } = await startTestServer();
    try {
      const okRes = await fetch(`${baseUrl}/api/public/products/chanderi-zari-striped-silk`);
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as { product: { slug: string; variants: Array<{ _id: string }> } };
      assert.equal(okJson.product.slug, "chanderi-zari-striped-silk");
      assert.ok(okJson.product.variants[0]?._id);

      const missingRes = await fetch(`${baseUrl}/api/public/products/non-existent-fabric`);
      assert.equal(missingRes.status, 404);

      const invalidRes = await fetch(`${baseUrl}/api/public/products/bad$slug!`);
      assert.equal(invalidRes.status, 404);
    } finally {
      await closeServer(server);
    }
  });

  it("excludes inactive and archived products in productDao.findPublicActive and findPublicBySlug", async () => {
    let capturedListQuery: Record<string, unknown> | undefined;
    let capturedSlugQuery: Record<string, unknown> | undefined;

    mock.method(Product, "find", (query: Record<string, unknown>) => {
      capturedListQuery = query;
      const chain = {
        sort: () => chain,
        skip: () => chain,
        limit: () => chain,
        populate: () => chain,
        then: (resolve: (v: unknown) => void) => resolve([]),
      };
      return chain as never;
    });
    mock.method(Product, "countDocuments", async () => 0);
    mock.method(Product, "findOne", (query: Record<string, unknown>) => {
      capturedSlugQuery = query;
      const chain = {
        populate: () => chain,
        then: (resolve: (v: unknown) => void) => resolve(null),
      };
      return chain as never;
    });

    await productDao.findPublicActive({});
    assert.equal(capturedListQuery?.isActive, true);
    assert.deepEqual(capturedListQuery?.isArchived, { $ne: true });

    await productDao.findPublicBySlug("hidden-fabric");
    assert.equal(capturedSlugQuery?.isActive, true);
    assert.deepEqual(capturedSlugQuery?.isArchived, { $ne: true });
    assert.equal(capturedSlugQuery?.slug, "hidden-fabric");
  });

  it("resolves live MongoDB product & variant pricing at checkout and rejects unavailable products", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();

    const dbProduct = {
      _id: productId,
      slug: "chanderi-zari-striped-silk",
      name: "Chanderi Zari Striped Silk",
      saleUnit: "metre",
      minOrderQty: 1,
      orderStep: 0.5,
      pricePaise: 185000,
      isActive: true,
      isArchived: false,
      variants: [
        {
          _id: variantId,
          colourName: "Alabaster Ivory",
          stockQty: 18,
          images: [{ url: "https://cdn.example.com/chanderi.webp" }],
        },
      ],
    };

    // 1. Unavailable / static product rejected with 404 PRODUCT_UNAVAILABLE
    mock.method(userDao, "findById", async () => ({
      _id: new mongoose.Types.ObjectId(userId),
      name: "Asha",
      email: "asha@example.com",
      isActive: true,
    }) as never);
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 15000,
      freeShippingAbovePaise: 500000,
    }) as never);
    mock.method(Product, "findOne", () => ({ exec: async () => null }) as never);
    await assert.rejects(
      () =>
        checkoutService.createCheckoutOrder(userId, {
          items: [{ slug: "ic-chanderi-01", quantity: 2 }],
          shippingAddress: {
            fullName: "Asha",
            phone: "9876543210",
            line1: "12 Silk Lane",
            line2: "",
            city: "Jaipur",
            state: "Rajasthan",
            pincode: "302001",
            country: "India",
          },
          paymentMethod: "cod",
        }),
      (err: unknown) =>
        typeof err === "object" &&
        err !== null &&
        (err as { statusCode?: number; code?: string }).statusCode === 404 &&
        (err as { code?: string }).code === "PRODUCT_UNAVAILABLE"
    );

    // 2. Live MongoDB product + variant ID computes total from DB pricePaise
    mock.restoreAll();
    mock.method(saleCampaignDao, "findEligibleActive", async () => []);
    mock.method(userDao, "findById", async () => ({
      _id: new mongoose.Types.ObjectId(userId),
      name: "Asha",
      email: "asha@example.com",
      isActive: true,
    }) as never);
    mock.method(settingsDao, "getOrCreate", async () => ({
      shippingFlatRatePaise: 15000,
      freeShippingAbovePaise: 500000,
    }) as never);
    mock.method(Product, "findOne", () => ({ exec: async () => dbProduct }) as never);
    mock.method(mongoose, "startSession", async () =>
      ({
        withTransaction: async (fn: () => Promise<void>) => fn(),
        endSession: async () => undefined,
      }) as never
    );
    mock.method(Product, "findOneAndUpdate", () => ({ exec: async () => dbProduct }) as never);
    let createdOrderPayload: Record<string, unknown> | undefined;
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => {
      createdOrderPayload = docs[0];
      return [{ ...docs[0], _id: new mongoose.Types.ObjectId() }] as never;
    });
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);

    const result = await checkoutService.createCheckoutOrder(userId, {
      items: [
        {
          productId: productId.toString(),
          slug: dbProduct.slug,
          variantId: variantId.toString(),
          colour: "Alabaster Ivory",
          quantity: 2,
        },
      ],
      shippingAddress: {
        fullName: "Asha",
        phone: "9876543210",
        line1: "12 Silk Lane",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      paymentMethod: "cod",
    });

    assert.equal(result.paymentRequired, false);
    assert.equal(createdOrderPayload?.subtotalPaise, 370000);
    assert.equal(createdOrderPayload?.shippingPaise, 15000);
    // 370000 + 15000 = 385000; + 3% COD surcharge (11550) = 396550 paise
    assert.equal(createdOrderPayload?.totalPaise, 396550);
  });

  it("preserves admin product creation workflow", async () => {
    const categoryId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId().toString();

    const createdDocId = new mongoose.Types.ObjectId();
    mock.method(categoryDao, "findById", async () => ({ _id: categoryId, name: "Silk" }) as never);
    mock.method(productDao, "findBySlug", async () => null);
    mock.method(Product, "findOne", () => ({ exec: async () => null }) as never);
    mock.method(productDao, "create", async (payload: Record<string, unknown>) =>
      ({ ...payload, _id: createdDocId }) as never
    );
    mock.method(productDao, "findById", async () =>
      ({
        _id: createdDocId,
        slug: "tussar-handloom-silk",
        pricePaise: 195000,
      }) as never
    );
    mock.method(auditLogService, "record", async () => undefined);

    const created = await catalogueService.createProduct(
      {
        name: "Tussar Handloom Silk",
        slug: "tussar-handloom-silk",
        description: "Natural wild silk",
        category: categoryId.toString(),
        collections: [],
        workType: "Plain",
        composition: "100% Tussar Silk",
        width: '44"',
        care: "Dry clean",
        origin: "Bhagalpur",
        saleUnit: "metre",
        minOrderQty: 1,
        orderStep: 0.5,
        pricePaise: 195000,
        mrpPaise: null,
        gstPercent: 5,
        sku: "IC-TS-099",
        variants: [
          {
            colourName: "Natural Gold",
            colourHex: "#C9A86A",
            sku: "IC-TS-099-GLD",
            stockQty: 15,
            images: [],
          },
        ],
        tags: ["tussar"],
        isActive: true,
        isFeatured: false,
      },
      { adminId, ip: "127.0.0.1" }
    );

    assert.ok(created);
    assert.equal(created.slug, "tussar-handloom-silk");
    assert.equal(created.pricePaise, 195000);
  });
});
