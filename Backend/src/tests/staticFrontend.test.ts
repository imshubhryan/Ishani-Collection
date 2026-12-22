import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import app from "../app";
import { closeRedisClients } from "../config/redis";
import { closeSocketServer, initSocketServer } from "../realtime/socket";

let server: http.Server;
let baseUrl: string;

describe("Static React production build serving & SPA fallback", () => {
  before(async () => {
    server = http.createServer(app);
    await initSocketServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind test server");
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await closeSocketServer();
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await closeRedisClients();
  });

  it("serves index.html for / with no-cache header", async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    const html = await res.text();
    assert.match(html, /<div id="root">/i);

    const csp = res.headers.get("content-security-policy") ?? "";
    assert.match(csp, /script-src[^;]*https:\/\/accounts\.google\.com/);
    assert.match(csp, /script-src[^;]*https:\/\/checkout\.razorpay\.com/);
    assert.match(csp, /img-src[^;]*https:\/\/res\.cloudinary\.com/);
    assert.match(csp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
    assert.match(csp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
    assert.doesNotMatch(csp, /'unsafe-eval'/);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  });

  it("serves index.html for nested React Router paths on direct navigation/refresh", async () => {
    for (const route of ["/shop", "/account/orders/12345", "/admin/shipments"]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 for ${route}`);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      const html = await res.text();
      assert.match(html, /<div id="root">/i);
    }
  });

  it("serves hashed assets from /assets with immutable caching", async () => {
    const assetsDir = path.resolve(__dirname, "..", "..", "dist", "assets");
    const jsAsset = fs.readdirSync(assetsDir).find((f) => f.endsWith(".js"));
    assert.ok(jsAsset, "Expected at least one JS asset in Backend/dist/assets");

    const res = await fetch(`${baseUrl}/assets/${jsAsset}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") ?? "", /immutable/);
  });

  it("preserves existing /api endpoints", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    const body = (await res.json()) as { status?: string };
    assert.equal(body.status, "ok");
  });

  it("returns JSON 404 for unknown /api/* endpoints instead of React HTML", async () => {
    const res = await fetch(`${baseUrl}/api/nonexistent-route-check`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, "NOT_FOUND");
  });

  it("returns 404 (not React HTML) for missing asset URLs and file extensions", async () => {
    for (const missing of ["/assets/does-not-exist-123.js", "/missing-image.png", "/server.js", "/src/app.js"]) {
      const res = await fetch(`${baseUrl}${missing}`);
      assert.equal(res.status, 404, `Expected 404 for ${missing}`);
      assert.doesNotMatch(res.headers.get("content-type") ?? "", /text\/html/);
    }
  });

  it("does not intercept /socket.io/ polling handshake with React HTML", async () => {
    const res = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
    assert.doesNotMatch(res.headers.get("content-type") ?? "", /text\/html/);
    const text = await res.text();
    assert.doesNotMatch(text, /<div id="root">/i);
  });
});
