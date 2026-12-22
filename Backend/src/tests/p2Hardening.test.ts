import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";

process.env.JWT_SECRET ??= "test-jwt-secret-for-p2-hardening-1234";
process.env.CLIENT_URL = "https://ishanicollection.com";

import app from "../app";
import { env, getAllowedCorsOrigins } from "../config/env";
import { isValidImageMagicBytes, uploadAvatarMiddleware } from "../middlewares/upload.middleware";
import { cloudinaryService } from "../services/cloudinary.service";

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
  env.CORS_ALLOWED_ORIGINS = "";
});

describe("Batch 3 P2 Hardening (JSON Limits, Multi-Origin CORS, Upload Magic Bytes)", () => {
  it("B1: enforces 16kb limit on public/auth routes while allowing 512kb on /api/admin", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const largeBody = JSON.stringify({ data: "x".repeat(25_000) });

      const authRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: largeBody,
      });
      assert.equal(authRes.status, 413);

      // Admin route parses >16kb JSON without 413 and reaches auth/CSRF check (401/403)
      const adminRes = await fetch(`${baseUrl}/api/admin/content-pages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": "test",
          Cookie: "csrfToken=test",
        },
        body: largeBody,
      });
      assert.notEqual(adminRes.status, 413);
      assert.equal(adminRes.status, 401);
    } finally {
      await closeServer(server);
    }
  });

  it("B2: supports exact multi-origin CORS allowlist and never allows wildcard *", async () => {
    const prevClientUrl = env.CLIENT_URL;
    env.CLIENT_URL = "https://ishanicollection.com";
    env.CORS_ALLOWED_ORIGINS = "https://www.ishanicollection.com, *, https://staging.ishanicollection.com/";
    try {
      const allowed = getAllowedCorsOrigins();
      assert.equal(allowed.has("https://ishanicollection.com"), true);
      assert.equal(allowed.has("https://www.ishanicollection.com"), true);
      assert.equal(allowed.has("https://staging.ishanicollection.com"), true);
      assert.equal(allowed.has("*"), false);

      const { server, baseUrl } = await startTestServer();
      try {
        const okRes = await fetch(`${baseUrl}/api/health`, {
          method: "OPTIONS",
          headers: { Origin: "https://www.ishanicollection.com" },
        });
        assert.equal(okRes.status, 204);
        assert.equal(
          okRes.headers.get("access-control-allow-origin"),
          "https://www.ishanicollection.com"
        );
        assert.equal(okRes.headers.get("access-control-allow-credentials"), "true");

        const blockedRes = await fetch(`${baseUrl}/api/health`, {
          method: "OPTIONS",
          headers: { Origin: "https://evil.example.com" },
        });
        assert.equal(blockedRes.status, 204);
        assert.equal(blockedRes.headers.get("access-control-allow-origin"), null);
      } finally {
        await closeServer(server);
      }
    } finally {
      env.CLIENT_URL = prevClientUrl;
    }
  });

  it("B5: validates actual image magic bytes and rejects spoofed MIME uploads", async () => {
    const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webpBuf = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "ascii");
    const avifBuf = Buffer.from("\x00\x00\x00\x1cftypavif\x00\x00\x00\x00", "ascii");
    const spoofedSvg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");

    assert.equal(isValidImageMagicBytes(jpegBuf), true);
    assert.equal(isValidImageMagicBytes(pngBuf), true);
    assert.equal(isValidImageMagicBytes(webpBuf), true);
    assert.equal(isValidImageMagicBytes(avifBuf), true);
    assert.equal(isValidImageMagicBytes(spoofedSvg), false);

    await assert.rejects(
      () => cloudinaryService.uploadBuffer(spoofedSvg),
      (err: unknown) =>
        typeof err === "object" &&
        err !== null &&
        (err as { code?: string }).code === "INVALID_FILE_TYPE"
    );

    // Middleware test with spoofed multipart PNG upload
    const appWithUpload = (await import("express")).default();
    appWithUpload.post(
      "/test-upload",
      uploadAvatarMiddleware,
      (_req, res) => res.status(200).json({ ok: true })
    );
    appWithUpload.use((err: { statusCode?: number; code?: string }, _req: unknown, res: { status: (s: number) => { json: (b: unknown) => void } }, _next: unknown) => {
      res.status(err.statusCode ?? 500).json({ code: err.code });
    });

    const uploadServer = http.createServer(appWithUpload);
    await new Promise<void>((resolve) => uploadServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = uploadServer.address() as AddressInfo;

    try {
      const form = new FormData();
      form.append("avatar", new Blob([spoofedSvg], { type: "image/png" }), "evil.png");
      const res = await fetch(`http://127.0.0.1:${addr.port}/test-upload`, {
        method: "POST",
        body: form,
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, "INVALID_FILE_TYPE");
    } finally {
      await closeServer(uploadServer);
    }
  });
});
