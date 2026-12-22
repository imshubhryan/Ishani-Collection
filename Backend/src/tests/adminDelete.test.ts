import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-admin-delete-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";
import { couponDao } from "../dao/coupon.dao";
import { productDao } from "../dao/product.dao";
import { userDao } from "../dao/user.dao";
import { CouponUsage } from "../models/couponUsage.model";
import { Order } from "../models/order.model";
import { auditLogService } from "../services/auditLog.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

const adminHeaders = (token: string): Record<string, string> => {
  const csrf = "test-csrf-token-admin-delete";
  return {
    Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${CSRF_TOKEN_COOKIE}=${csrf}`,
    "X-CSRF-Token": csrf,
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

async function withServer(
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Admin DELETE APIs (Products, Categories, Collections, Coupons)", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    await closeRedisClients();
  });

  it("rejects unauthenticated and non-admin customer requests", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("user", userId));
    const userToken = tokenService.signAccessToken(userId, "user");
    const targetId = new mongoose.Types.ObjectId().toString();

    await withServer(async (baseUrl) => {
      for (const path of [
        `/api/admin/products/${targetId}`,
        `/api/admin/categories/${targetId}`,
        `/api/admin/collections/${targetId}`,
        `/api/admin/coupons/${targetId}`,
      ]) {
        const unauthRes = await fetch(`${baseUrl}${path}`, {
          method: "DELETE",
          headers: {
            Cookie: `${CSRF_TOKEN_COOKIE}=c`,
            "X-CSRF-Token": "c",
          },
        });
        assert.equal(unauthRes.status, 401);

        const custRes = await fetch(`${baseUrl}${path}`, {
          method: "DELETE",
          headers: adminHeaders(userToken),
        });
        assert.equal(custRes.status, 403);
      }
    });
  });

  it("enforces CSRF protection on admin DELETE mutations", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    const token = tokenService.signAccessToken(adminId, "admin");
    const targetId = new mongoose.Types.ObjectId().toString();

    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/admin/categories/${targetId}`, {
        method: "DELETE",
        headers: {
          Cookie: `${ACCESS_TOKEN_COOKIE}=${token}; ${CSRF_TOKEN_COOKIE}=expected-csrf`,
          "X-CSRF-Token": "wrong-csrf",
        },
      });
      assert.equal(res.status, 403);
    });
  });

  it("returns 400 for invalid ObjectIds and 404 for nonexistent IDs", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(productDao, "findById", async () => null);
    mock.method(categoryDao, "findById", async () => null);
    mock.method(collectionDao, "findById", async () => null);
    mock.method(couponDao, "findById", async () => null);

    const token = tokenService.signAccessToken(adminId, "admin");
    const missingId = new mongoose.Types.ObjectId().toString();

    await withServer(async (baseUrl) => {
      for (const resource of ["products", "categories", "collections", "coupons"]) {
        const badRes = await fetch(`${baseUrl}/api/admin/${resource}/not-an-id`, {
          method: "DELETE",
          headers: adminHeaders(token),
        });
        assert.equal(badRes.status, 400);

        const missingRes = await fetch(`${baseUrl}/api/admin/${resource}/${missingId}`, {
          method: "DELETE",
          headers: adminHeaders(token),
        });
        assert.equal(missingRes.status, 404);
      }
    });
  });

  it("archives products (preserving historical orders) and handles double submission", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const productId = new mongoose.Types.ObjectId().toString();
    let isArchived = false;

    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);
    mock.method(productDao, "findById", async () => ({
      _id: new mongoose.Types.ObjectId(productId),
      name: "Banarasi Silk",
      sku: "IC-BN-002",
      isActive: true,
      isArchived,
    }) as never);
    mock.method(productDao, "updateById", async () => {
      isArchived = true;
      return {
        _id: new mongoose.Types.ObjectId(productId),
        name: "Banarasi Silk",
        sku: "IC-BN-002",
        isActive: true,
        isArchived: true,
      } as never;
    });
    mock.method(Order, "countDocuments", () => ({
      exec: async () => 2,
    }) as never);

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/api/admin/products/${productId}`, {
          method: "DELETE",
          headers: adminHeaders(token),
        }),
        fetch(`${baseUrl}/api/admin/products/${productId}`, {
          method: "DELETE",
          headers: adminHeaders(token),
        }),
      ]);

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      const body1 = (await r1.json()) as { archived: boolean; orderReferenceCount: number };
      assert.equal(body1.archived, true);
      assert.equal(body1.orderReferenceCount, 2);
      assert.equal(isArchived, true);
    });
  });

  it("deletes unused categories and blocks categories referenced by products", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const catId = new mongoose.Types.ObjectId().toString();
    let refCount = 3;
    let deleted = false;

    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);
    mock.method(categoryDao, "findById", async () =>
      deleted
        ? null
        : ({
            _id: new mongoose.Types.ObjectId(catId),
            name: "Silk",
            slug: "silk",
            isActive: true,
          } as never)
    );
    mock.method(productDao, "countByCategory", async () => refCount);
    mock.method(categoryDao, "deleteById", async () => {
      deleted = true;
      return { _id: new mongoose.Types.ObjectId(catId) } as never;
    });

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      const blocked = await fetch(`${baseUrl}/api/admin/categories/${catId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(blocked.status, 409);
      const blockedBody = (await blocked.json()) as { code: string; message: string };
      assert.equal(blockedBody.code, "CATEGORY_IN_USE");
      assert.equal(deleted, false);

      refCount = 0;
      const ok = await fetch(`${baseUrl}/api/admin/categories/${catId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(ok.status, 200);
      assert.equal(deleted, true);
    });
  });

  it("deletes unused collections and blocks collections referenced by products", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const colId = new mongoose.Types.ObjectId().toString();
    let refCount = 1;
    let deleted = false;

    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);
    mock.method(collectionDao, "findById", async () =>
      deleted
        ? null
        : ({
            _id: new mongoose.Types.ObjectId(colId),
            name: "Festive Edit",
            slug: "festive-edit",
            isActive: true,
          } as never)
    );
    mock.method(productDao, "countByCollection", async () => refCount);
    mock.method(collectionDao, "deleteById", async () => {
      deleted = true;
      return { _id: new mongoose.Types.ObjectId(colId) } as never;
    });

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      const blocked = await fetch(`${baseUrl}/api/admin/collections/${colId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(blocked.status, 409);
      const blockedBody = (await blocked.json()) as { code: string };
      assert.equal(blockedBody.code, "COLLECTION_IN_USE");
      assert.equal(deleted, false);

      refCount = 0;
      const ok = await fetch(`${baseUrl}/api/admin/collections/${colId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(ok.status, 200);
      assert.equal(deleted, true);
    });
  });

  it("deletes unused coupons and disables coupons with historical usage", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const unusedCouponId = new mongoose.Types.ObjectId().toString();
    const usedCouponId = new mongoose.Types.ObjectId().toString();
    let unusedDeleted = false;
    let usedCouponActive = true;

    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);
    mock.method(couponDao, "findById", async (id: string) => {
      if (id === unusedCouponId && !unusedDeleted) {
        return {
          _id: new mongoose.Types.ObjectId(unusedCouponId),
          code: "UNUSED10",
          isActive: true,
          usedCount: 0,
          value: 10,
        } as never;
      }
      if (id === usedCouponId) {
        return {
          _id: new mongoose.Types.ObjectId(usedCouponId),
          code: "FESTIVE15",
          isActive: usedCouponActive,
          usedCount: 3,
          value: 15,
        } as never;
      }
      return null;
    });
    mock.method(CouponUsage, "countDocuments", (filter: { couponCode?: string }) => ({
      exec: async () => (filter.couponCode === "FESTIVE15" ? 3 : 0),
    }) as never);
    mock.method(Order, "countDocuments", (filter: { couponCode?: string }) => ({
      exec: async () => (filter.couponCode === "FESTIVE15" ? 3 : 0),
    }) as never);
    mock.method(couponDao, "deleteById", async () => {
      unusedDeleted = true;
      return { _id: new mongoose.Types.ObjectId(unusedCouponId) } as never;
    });
    mock.method(couponDao, "updateById", async (_id: string, updates: Record<string, unknown>) => {
      usedCouponActive = Boolean(updates.isActive);
      return {
        _id: new mongoose.Types.ObjectId(usedCouponId),
        code: "FESTIVE15",
        isActive: usedCouponActive,
        usedCount: 3,
        value: 15,
      } as never;
    });

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      const delUnused = await fetch(`${baseUrl}/api/admin/coupons/${unusedCouponId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(delUnused.status, 200);
      const body1 = (await delUnused.json()) as { action: string };
      assert.equal(body1.action, "deleted");
      assert.equal(unusedDeleted, true);

      const delUsed = await fetch(`${baseUrl}/api/admin/coupons/${usedCouponId}`, {
        method: "DELETE",
        headers: adminHeaders(token),
      });
      assert.equal(delUsed.status, 200);
      const body2 = (await delUsed.json()) as { action: string; coupon: { isActive: boolean } };
      assert.equal(body2.action, "disabled");
      assert.equal(body2.coupon.isActive, false);
      assert.equal(usedCouponActive, false);
    });
  });
});
