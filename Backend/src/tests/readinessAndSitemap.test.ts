import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-readiness-sitemap-1234";
process.env.CLIENT_URL = "https://ishanicollection.com";
process.env.REDIS_URL = "";

import app from "../app";
import { env, envSchema } from "../config/env";
import { closeRedisClients } from "../config/redis";
import { Product } from "../models/product.model";
import { renderSitemapXml } from "../services/publicProduct.service";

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

describe("Health Readiness Endpoint (/api/health & /api/health/ready)", () => {
  it("returns 200 on /api/health and 503 / 200 on /api/health/ready based on MongoDB readyState without leaking secrets", async () => {
    const { server, baseUrl } = await startTestServer();
    const originalDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");
    const prevRedisUrl = env.REDIS_URL;
    env.REDIS_URL = "";

    try {
      const livenessRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(livenessRes.status, 200);
      assert.deepEqual(await livenessRes.json(), { status: "ok" });

      // Disconnected state -> 503
      Object.defineProperty(mongoose.connection, "readyState", {
        configurable: true,
        get: () => 0,
      });
      const notReadyRes = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(notReadyRes.status, 503);
      const notReadyBody = (await notReadyRes.json()) as {
        status: string;
        database: string;
        redis: { configured: boolean; adapterAttached: boolean };
      };
      assert.equal(notReadyBody.status, "not_ready");
      assert.equal(notReadyBody.database, "disconnected");
      assert.equal(JSON.stringify(notReadyBody).includes("mongodb"), false);

      // Connected state -> 200
      Object.defineProperty(mongoose.connection, "readyState", {
        configurable: true,
        get: () => 1,
      });
      const readyRes = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(readyRes.status, 200);
      const readyBody = (await readyRes.json()) as {
        status: string;
        database: string;
      };
      assert.equal(readyBody.status, "ready");
      assert.equal(readyBody.database, "connected");

      // Configured Redis but unreachable -> 503 not_ready
      env.REDIS_URL = "redis://127.0.0.1:6399";
      const redisDownRes = await fetch(`${baseUrl}/api/health/ready`);
      assert.equal(redisDownRes.status, 503);
      const redisDownBody = (await redisDownRes.json()) as {
        status: string;
        redis: { configured: boolean; ready: boolean };
      };
      assert.equal(redisDownBody.status, "not_ready");
      assert.equal(redisDownBody.redis.configured, true);
      assert.equal(redisDownBody.redis.ready, false);
    } finally {
      env.REDIS_URL = prevRedisUrl;
      await closeRedisClients();
      if (originalDescriptor) {
        Object.defineProperty(mongoose.connection, "readyState", originalDescriptor);
      }
      await closeServer(server);
    }
  });

  it("enforces required production environment variables in envSchema", () => {
    const invalidProd = envSchema.safeParse({
      NODE_ENV: "production",
      JWT_SECRET: "a".repeat(32),
      MONGO_URI: "",
      REDIS_URL: "",
      RAZORPAY_WEBHOOK_SECRET: "",
      CLIENT_URL: "http://localhost:5173",
    });
    assert.equal(invalidProd.success, false);
    const paths = invalidProd.error.issues.map((i) => i.path.join("."));
    assert.ok(paths.includes("MONGO_URI"));
    assert.ok(paths.includes("REDIS_URL"));
    assert.ok(paths.includes("RAZORPAY_WEBHOOK_SECRET"));
    assert.ok(paths.includes("CLIENT_URL"));

    const validProd = envSchema.safeParse({
      NODE_ENV: "production",
      JWT_SECRET: "a".repeat(32),
      MONGO_URI: "mongodb+srv://cluster.example.net/ishani",
      REDIS_URL: "redis://redis.example.net:6379",
      RAZORPAY_WEBHOOK_SECRET: "whsec_live_123456",
      CLIENT_URL: "https://ishanicollection.com",
    });
    assert.equal(validProd.success, true);
  });
});

describe("Dynamic Product Sitemap (/sitemap.xml & /api/public/sitemap.xml)", () => {
  it("queries only active non-archived products and renders deduplicated canonical URLs", async () => {
    let capturedQuery: Record<string, unknown> | undefined;
    mock.method(Product, "find", (query: Record<string, unknown>) => {
      capturedQuery = query;
      const chain = {
        select: () => chain,
        sort: () => chain,
        lean: () => chain,
        exec: async () => [
          { slug: "chanderi-zari-striped-silk", updatedAt: new Date("2026-12-01T00:00:00Z") },
          { slug: "chanderi-zari-striped-silk", updatedAt: new Date("2026-12-01T00:00:00Z") },
          { slug: "banarasi-katan-floral-brocade", updatedAt: new Date("2026-12-02T00:00:00Z") },
        ],
      };
      return chain as never;
    });

    const prevClientUrl = env.CLIENT_URL;
    env.CLIENT_URL = "https://ishanicollection.com";
    const { server, baseUrl } = await startTestServer();
    try {
      const res = await fetch(`${baseUrl}/sitemap.xml`);
      assert.equal(res.status, 200);
      assert.ok(res.headers.get("content-type")?.includes("application/xml"));
      const xml = await res.text();

      assert.equal(capturedQuery?.isActive, true);
      assert.deepEqual(capturedQuery?.isArchived, { $ne: true });
      assert.ok(xml.includes("<loc>https://ishanicollection.com/</loc>"));
      assert.ok(xml.includes("<loc>https://ishanicollection.com/shop</loc>"));
      assert.ok(
        xml.includes("<loc>https://ishanicollection.com/products/chanderi-zari-striped-silk</loc>")
      );
      assert.ok(
        xml.includes("<loc>https://ishanicollection.com/products/banarasi-katan-floral-brocade</loc>")
      );
      // Duplicate slug appears only once
      const occurrences =
        xml.split("<loc>https://ishanicollection.com/products/chanderi-zari-striped-silk</loc>")
          .length - 1;
      assert.equal(occurrences, 1);

      // Private routes excluded
      assert.equal(xml.includes("/admin"), false);
      assert.equal(xml.includes("/login"), false);
      assert.equal(xml.includes("/account"), false);
      assert.equal(xml.includes("/cart"), false);
      assert.equal(xml.includes("/checkout"), false);
    } finally {
      env.CLIENT_URL = prevClientUrl;
      await closeServer(server);
    }

    const customXml = renderSitemapXml("https://shop.ishanicollection.com/", [
      { slug: "organic-mulmul", updatedAt: "2026-12-05T10:00:00Z" },
    ]);
    assert.ok(customXml.includes("<loc>https://shop.ishanicollection.com/products/organic-mulmul</loc>"));
    assert.ok(customXml.includes("<lastmod>2026-12-05</lastmod>"));
  });
});
