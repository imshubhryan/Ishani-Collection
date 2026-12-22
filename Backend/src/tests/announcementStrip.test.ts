import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-announcement-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { bannerDao } from "../dao/banner.dao";
import { userDao } from "../dao/user.dao";
import { Banner } from "../models/banner.model";
import { auditLogService } from "../services/auditLog.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

const authHeaders = (token: string): Record<string, string> => {
  const csrf = "test-csrf-announcement";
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

describe("Announcement Strip Lifecycle & Security", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  after(async () => {
    await closeRedisClients();
  });

  it("blocks unauthenticated (401) and non-admin (403) users from managing announcements", async () => {
    const custId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("user", custId));
    const custToken = tokenService.signAccessToken(custId, "user");

    await withServer(async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: {
          Cookie: `${CSRF_TOKEN_COOKIE}=c`,
          "X-CSRF-Token": "c",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Sale", placement: "strip", isActive: true }),
      });
      assert.equal(unauth.status, 401);

      const nonAdmin = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(custToken),
        body: JSON.stringify({ title: "Sale", placement: "strip", isActive: true }),
      });
      assert.equal(nonAdmin.status, 403);
    });
  });

  it("supports create (no image), edit, single-active enforcement, deactivate, reactivate, delete, and public filtering", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    mock.method(userDao, "findById", async () => makeUserDoc("admin", adminId));
    mock.method(auditLogService, "record", async () => ({}) as never);

    const store: Array<{
      _id: mongoose.Types.ObjectId;
      title: string;
      subtitle: string;
      link: string;
      placement: "hero" | "strip";
      sortOrder: number;
      isActive: boolean;
      startsAt: Date | null;
      endsAt: Date | null;
      image: null;
    }> = [];

    mock.method(Banner, "updateMany", (filter: Record<string, unknown>, update: { $set: { isActive: boolean } }) => ({
      exec: async () => {
        for (const doc of store) {
          if (doc.placement === "strip" && doc.isActive) {
            const neId = (filter._id as { $ne?: mongoose.Types.ObjectId } | undefined)?.$ne;
            if (!neId || !doc._id.equals(neId)) {
              doc.isActive = update.$set.isActive;
            }
          }
        }
        return { modifiedCount: 1 };
      },
    }) as never);

    mock.method(bannerDao, "create", async (data: Record<string, unknown>) => {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        title: String(data.title),
        subtitle: String(data.subtitle ?? ""),
        link: String(data.link ?? ""),
        placement: (data.placement as "hero" | "strip") ?? "strip",
        sortOrder: Number(data.sortOrder ?? 0),
        isActive: Boolean(data.isActive ?? true),
        startsAt: (data.startsAt as Date | null | undefined) ?? null,
        endsAt: (data.endsAt as Date | null | undefined) ?? null,
        image: null,
      };
      store.push(doc);
      return doc as never;
    });

    mock.method(bannerDao, "findById", async (id: string) => {
      return (store.find((d) => d._id.toString() === id) ?? null) as never;
    });

    mock.method(bannerDao, "updateById", async (id: string, updates: Record<string, unknown>) => {
      const doc = store.find((d) => d._id.toString() === id);
      if (!doc) return null;
      Object.assign(doc, updates);
      return doc as never;
    });

    mock.method(bannerDao, "deleteById", async (id: string) => {
      const idx = store.findIndex((d) => d._id.toString() === id);
      if (idx === -1) return null;
      const [removed] = store.splice(idx, 1);
      return removed as never;
    });

    mock.method(bannerDao, "findActivePublic", async (now: Date) => {
      return store.filter(
        (d) =>
          d.isActive &&
          (!d.startsAt || d.startsAt <= now) &&
          (!d.endsAt || d.endsAt > now)
      ) as never;
    });

    const token = tokenService.signAccessToken(adminId, "admin");

    await withServer(async (baseUrl) => {
      // 1. No announcement exists -> empty
      const pub0 = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: unknown[] };
      assert.equal(pub0.items.length, 0);

      // 2. Create active strip announcement without image
      const createRes = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({
          title: "THE SEASONAL EDIT",
          subtitle: "SELECTED STYLES ON SALE",
          link: "/shop",
          placement: "strip",
          sortOrder: 1,
          isActive: true,
        }),
      });
      assert.equal(createRes.status, 201);
      const { banner: created } = (await createRes.json()) as { banner: { _id: string } };

      const pub1 = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: Array<{ title: string }> };
      assert.equal(pub1.items.length, 1);
      assert.equal(pub1.items[0].title, "THE SEASONAL EDIT");

      // 3. Edit title/subtitle -> public reflects update
      const editRes = await fetch(`${baseUrl}/api/admin/banners/${created._id}`, {
        method: "PATCH",
        headers: authHeaders(token),
        body: JSON.stringify({ title: "FESTIVE WEAVES", subtitle: "EXPLORE NOW" }),
      });
      assert.equal(editRes.status, 200);
      const pub2 = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: Array<{ title: string; subtitle: string }> };
      assert.equal(pub2.items[0].title, "FESTIVE WEAVES");
      assert.equal(pub2.items[0].subtitle, "EXPLORE NOW");

      // 4. Creating a second active strip deactivates the first (only 1 active)
      const create2 = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({
          title: "SECOND STRIP",
          placement: "strip",
          isActive: true,
        }),
      });
      assert.equal(create2.status, 201);
      const pubAfterSecond = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: Array<{ title: string }> };
      assert.equal(pubAfterSecond.items.length, 1);
      assert.equal(pubAfterSecond.items[0].title, "SECOND STRIP");

      // 5. Deactivate -> hidden from public
      const { banner: secondBanner } = (await create2.json()) as { banner: { _id: string } };
      await fetch(`${baseUrl}/api/admin/banners/${secondBanner._id}`, {
        method: "PATCH",
        headers: authHeaders(token),
        body: JSON.stringify({ isActive: false }),
      });
      const pubInactive = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: unknown[] };
      assert.equal(pubInactive.items.length, 0);

      // 6. Reactivate first -> reappears
      await fetch(`${baseUrl}/api/admin/banners/${created._id}`, {
        method: "PATCH",
        headers: authHeaders(token),
        body: JSON.stringify({ isActive: true }),
      });
      const pubReactivated = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: Array<{ title: string }> };
      assert.equal(pubReactivated.items.length, 1);
      assert.equal(pubReactivated.items[0].title, "FESTIVE WEAVES");

      // 7. Delete -> disappears
      const delRes = await fetch(`${baseUrl}/api/admin/banners/${created._id}`, {
        method: "DELETE",
        headers: authHeaders(token),
      });
      assert.equal(delRes.status, 200);
      const pubDeleted = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: unknown[] };
      assert.equal(pubDeleted.items.length, 0);

      // 8. Invalid schedule (endsAt <= startsAt) -> rejected 400
      const nowMs = Date.now();
      const badSched = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({
          title: "BAD SCHEDULE",
          placement: "strip",
          isActive: true,
          startsAt: new Date(nowMs + 60_000).toISOString(),
          endsAt: new Date(nowMs + 30_000).toISOString(),
        }),
      });
      assert.equal(badSched.status, 400);

      // 9. Future start time -> hidden until start time
      const futureStart = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({
          title: "SCHEDULED STRIP",
          placement: "strip",
          isActive: true,
          startsAt: new Date(nowMs + 60_000).toISOString(),
          endsAt: new Date(nowMs + 120_000).toISOString(),
        }),
      });
      assert.equal(futureStart.status, 201);
      const pubSched = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: unknown[] };
      assert.equal(pubSched.items.length, 0);

      // 10. Expired announcement (even if active/reactivated) -> remains hidden
      const expiredCreate = await fetch(`${baseUrl}/api/admin/banners`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify({
          title: "EXPIRED STRIP",
          placement: "strip",
          isActive: true,
          startsAt: new Date(nowMs - 120_000).toISOString(),
          endsAt: new Date(nowMs - 1_000).toISOString(),
        }),
      });
      assert.equal(expiredCreate.status, 201);
      const pubExpired = (await (await fetch(`${baseUrl}/api/public/banners`)).json()) as { items: unknown[] };
      assert.equal(pubExpired.items.length, 0);
    });
  });
});
