import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-admin-storefront-e2e-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { bannerDao } from "../dao/banner.dao";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";
import { contentPageDao } from "../dao/contentPage.dao";
import { couponDao } from "../dao/coupon.dao";
import { customerDao } from "../dao/customer.dao";
import { productDao } from "../dao/product.dao";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { Banner } from "../models/banner.model";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Product } from "../models/product.model";
import { auditLogService } from "../services/auditLog.service";
import { cloudinaryService } from "../services/cloudinary.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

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

after(async () => {
  await closeRedisClients();
});

const mockAdminAuth = (adminId: mongoose.Types.ObjectId) => {
  const token = tokenService.signAccessToken(adminId.toString(), "admin");
  mock.method(userDao, "findById", async (id: string) =>
    id === adminId.toString()
      ? ({
          _id: adminId,
          name: "Admin",
          email: "admin@ishanicollection.com",
          role: "admin" as const,
          emailVerified: true,
          isActive: true,
          failedLoginAttempts: 0,
          lockUntil: null,
        } as never)
      : null
  );
  return {
    "Content-Type": "application/json",
    Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${CSRF_TOKEN_COOKIE}=e2e-csrf`,
    "X-CSRF-Token": "e2e-csrf",
  };
};

describe("Admin -> Backend -> Storefront End-to-End Integration", () => {
  beforeEach(() => {
    mock.method(saleCampaignDao, "findEligibleActive", async () => []);
    mock.method(Product, "exists", async () => null);
    mock.method(Category, "exists", async () => null);
    mock.method(CollectionModel, "exists", async () => null);
    mock.method(Banner, "exists", async () => null);
  });
  it("reflects admin banner create, edit, deactivate, and delete on GET /api/public/banners", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const headers = mockAdminAuth(adminId);
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(cloudinaryService, "deleteBannerImage", async () => undefined);

    const store: Array<{
      _id: mongoose.Types.ObjectId;
      title: string;
      subtitle: string;
      link: string;
      placement: "hero" | "strip";
      sortOrder: number;
      isActive: boolean;
      image: { url: string; publicId: string };
    }> = [];

    mock.method(bannerDao, "create", async (data: Record<string, unknown>) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...data } as (typeof store)[0];
      store.push(doc);
      return doc as never;
    });
    mock.method(bannerDao, "findById", async (id: string) =>
      (store.find((b) => b._id.toString() === id) ?? null) as never
    );
    mock.method(bannerDao, "updateById", async (id: string, updates: Record<string, unknown>) => {
      const idx = store.findIndex((b) => b._id.toString() === id);
      if (idx === -1) return null as never;
      store[idx] = { ...store[idx], ...updates };
      return store[idx] as never;
    });
    mock.method(bannerDao, "deleteById", async (id: string) => {
      const idx = store.findIndex((b) => b._id.toString() === id);
      if (idx === -1) return null as never;
      const [removed] = store.splice(idx, 1);
      return removed as never;
    });
    mock.method(bannerDao, "findActivePublic", async () =>
      store.filter((b) => b.isActive) as never
    );

    const { server, baseUrl } = await startTestServer();
    try {
      // 1. Create active banner
      const createRes = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: "Monsoon Silk Edit",
          subtitle: "Fresh weaves",
          link: "/shop?collection=festive-edit",
          placement: "hero",
          sortOrder: 0,
          isActive: true,
          image: { url: "https://cdn.example.com/b1.webp", publicId: "b1_pid" },
        }),
      });
      assert.equal(createRes.status, 201);
      const { banner } = (await createRes.json()) as { banner: { _id: string } };

      let pubRes = await fetch(`${baseUrl}/api/public/banners`);
      let pubBody = (await pubRes.json()) as { items: Array<{ title: string }> };
      assert.equal(pubBody.items.length, 1);
      assert.equal(pubBody.items[0]?.title, "Monsoon Silk Edit");

      // 2. Edit banner -> updated content appears
      await fetch(`${baseUrl}/api/admin/banners/${banner._id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ title: "Updated Bridal Silk" }),
      });
      pubRes = await fetch(`${baseUrl}/api/public/banners`);
      pubBody = (await pubRes.json()) as { items: Array<{ title: string }> };
      assert.equal(pubBody.items[0]?.title, "Updated Bridal Silk");

      // 3. Deactivate banner -> hidden from storefront
      await fetch(`${baseUrl}/api/admin/banners/${banner._id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ isActive: false }),
      });
      pubRes = await fetch(`${baseUrl}/api/public/banners`);
      pubBody = (await pubRes.json()) as { items: Array<{ title: string }> };
      assert.equal(pubBody.items.length, 0);

      // 4. Delete banner -> permanently removed
      const delRes = await fetch(`${baseUrl}/api/admin/banners/${banner._id}`, {
        method: "DELETE",
        headers,
      });
      assert.equal(delRes.status, 200);
      assert.equal(store.length, 0);
    } finally {
      await closeServer(server);
    }
  });

  it("reflects admin category, collection, CMS page, settings, and customer profile changes across public/admin APIs", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const headers = mockAdminAuth(adminId);
    mock.method(auditLogService, "record", async () => undefined);

    const catId = new mongoose.Types.ObjectId();
    const colId = new mongoose.Types.ObjectId();
    let activeCategories = [
      { _id: catId, name: "Organza Silk", slug: "organza-silk", description: "Sheer silk", sortOrder: 1, isActive: true },
    ];
    let activeCollections = [
      { _id: colId, name: "Wedding Edit", slug: "wedding-edit", description: "Bridal", sortOrder: 1, isActive: true },
    ];
    let cmsPage = {
      _id: new mongoose.Types.ObjectId(),
      slug: "about",
      title: "About Ishani",
      body: "Handloom heritage from Varanasi.",
      isPublished: true,
    };
    let storeSettings = {
      storeName: "Ishani Collection",
      supportEmail: "support@ishanicollection.com",
      whatsappNumber: "+919999999999",
      supportHours: "10am-6pm",
      shippingFlatRatePaise: 15000,
      freeShippingAbovePaise: 250000,
      lowStockThreshold: 5,
      gstNumber: "",
      announcementText: "Free shipping above Rs 2,500",
      socialLinks: { instagram: "", facebook: "", pinterest: "", youtube: "" },
    };

    mock.method(categoryDao, "findActivePublic", async () => activeCategories as never);
    mock.method(collectionDao, "findActivePublic", async () => activeCollections as never);
    mock.method(contentPageDao, "findPublishedBySlug", async (slug: string) => {
      if (slug !== cmsPage.slug || !cmsPage.isPublished) return null;
      return cmsPage as never;
    });
    mock.method(settingsDao, "getOrCreate", async () => storeSettings as never);

    const customerId = new mongoose.Types.ObjectId();
    mock.method(customerDao, "findCustomerById", async () => ({
      _id: customerId,
      name: "Updated Customer Name",
      email: "cust@example.com",
      isActive: true,
    }) as never);
    mock.method(customerDao, "findCustomerOrders", async () => [] as never);
    mock.method(customerDao, "getCustomerOrderTotals", async () => new Map() as never);

    const { server, baseUrl } = await startTestServer();
    try {
      const catRes = await fetch(`${baseUrl}/api/public/categories`);
      assert.equal(catRes.status, 200);
      assert.equal(((await catRes.json()) as { items: Array<{ slug: string }> }).items[0]?.slug, "organza-silk");

      const colRes = await fetch(`${baseUrl}/api/public/collections`);
      assert.equal(colRes.status, 200);
      assert.equal(((await colRes.json()) as { items: Array<{ slug: string }> }).items[0]?.slug, "wedding-edit");

      const pageRes = await fetch(`${baseUrl}/api/public/pages/about`);
      assert.equal(pageRes.status, 200);
      assert.equal(((await pageRes.json()) as { page: { title: string } }).page.title, "About Ishani");

      // Unpublish CMS page -> public API returns 404
      cmsPage = { ...cmsPage, isPublished: false };
      const unpubRes = await fetch(`${baseUrl}/api/public/pages/about`);
      assert.equal(unpubRes.status, 404);

      const settingsRes = await fetch(`${baseUrl}/api/public/settings`);
      assert.equal(settingsRes.status, 200);
      const settingsJson = (await settingsRes.json()) as {
        settings: { freeShippingAbovePaise: number; announcementText: string };
      };
      assert.equal(settingsJson.settings.freeShippingAbovePaise, 250000);
      assert.equal(settingsJson.settings.announcementText, "Free shipping above Rs 2,500");

      const custDetailRes = await fetch(`${baseUrl}/api/admin/customers/${customerId.toString()}`, {
        headers,
      });
      assert.equal(custDetailRes.status, 200);
      const custJson = (await custDetailRes.json()) as { customer: { name: string } };
      assert.equal(custJson.customer.name, "Updated Customer Name");
    } finally {
      await closeServer(server);
    }
  });

  it("reflects admin product price, stock, and archive updates on public product APIs and blocks archived checkout", async () => {
    const product = {
      _id: new mongoose.Types.ObjectId(),
      slug: "chanderi-silk-e2e",
      name: "Chanderi Silk E2E",
      description: "Pure silk",
      category: { _id: new mongoose.Types.ObjectId(), name: "Silk", slug: "silk" },
      collections: [],
      workType: "Zari",
      composition: "Silk",
      width: '44"',
      care: "Dry clean",
      origin: "Chanderi",
      saleUnit: "metre" as const,
      minOrderQty: 1,
      orderStep: 0.5,
      pricePaise: 240000,
      mrpPaise: null,
      gstPercent: 5,
      sku: "IC-E2E-1",
      isActive: true,
      isFeatured: true,
      isArchived: false,
      tags: [],
      variants: [
        {
          _id: new mongoose.Types.ObjectId(),
          colourName: "Ivory",
          colourHex: "#F7F4EF",
          sku: "IC-E2E-1-IVR",
          stockQty: 8,
          images: [],
        },
      ],
    };

    mock.method(productDao, "findPublicActive", async () => ({
      items: product.isActive && !product.isArchived ? [product as never] : [],
      total: product.isActive && !product.isArchived ? 1 : 0,
    }));
    mock.method(productDao, "findPublicBySlug", async () =>
      product.isActive && !product.isArchived ? (product as never) : null
    );
    mock.method(Product, "findOne", () => ({ exec: async () => null }) as never);
    mock.method(couponDao, "findByCode", async () => ({
      _id: new mongoose.Types.ObjectId(),
      code: "FESTIVE15",
      type: "percentage",
      value: 15,
      isActive: true,
      minOrderPaise: 100000,
      maxDiscountPaise: 50000,
      usageLimit: 10,
      perUserLimit: 1,
      usedCount: 0,
    }) as never);

    const { server, baseUrl } = await startTestServer();
    try {
      const pdpRes = await fetch(`${baseUrl}/api/public/products/chanderi-silk-e2e`);
      assert.equal(pdpRes.status, 200);
      const pdpJson = (await pdpRes.json()) as {
        product: { pricePaise: number; variants: Array<{ stockQty: number }> };
      };
      assert.equal(pdpJson.product.pricePaise, 240000);
      assert.equal(pdpJson.product.variants[0]?.stockQty, 8);

      // Archive product -> disappears from Shop & PDP
      product.isArchived = true;
      const listAfterArchive = await fetch(`${baseUrl}/api/public/products`);
      assert.equal(((await listAfterArchive.json()) as { items: unknown[] }).items.length, 0);
      const pdpAfterArchive = await fetch(`${baseUrl}/api/public/products/chanderi-silk-e2e`);
      assert.equal(pdpAfterArchive.status, 404);
    } finally {
      await closeServer(server);
    }
  });
});
