import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import mongoose from "mongoose";

// Load Backend/.env without logging secrets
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

process.env.JWT_SECRET ??= "test-jwt-secret-for-real-e2e-audit-1234";
process.env.CLIENT_URL = "http://127.0.0.1:4180";

// @ts-expect-error Playwright is installed in Frontend/node_modules
import { chromium } from "../../../Frontend/node_modules/playwright/index.mjs";
import app from "../app";
import { ContactInquiry } from "../models/contactInquiry.model";
import { ContentPage } from "../models/contentPage.model";
import { Faq } from "../models/faq.model";
import { Order } from "../models/order.model";
import { Settings } from "../models/settings.model";
import { UserModel } from "../models/user.model";
import { ACCESS_TOKEN_COOKIE, CSRF_TOKEN_COOKIE, tokenService } from "../services/token.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const RUN_TAG = `e2e-${Date.now()}`;
const DIST_DIR = path.resolve(process.cwd(), "../Frontend/dist");

const MIME_MAP: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

const startApiServer = (): Promise<{ server: http.Server; port: number }> =>
  new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as AddressInfo).port });
    });
  });

const startFrontendProxyServer = (apiPort: number): Promise<http.Server> =>
  new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const urlPath = (req.url || "/").split("?")[0] || "/";
      if (urlPath.startsWith("/api/")) {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === "string" && k.toLowerCase() !== "host") {
            headers[k] = v;
          }
        }
        const upstream = await fetch(`http://127.0.0.1:${apiPort}${req.url}`, {
          method: req.method,
          headers,
          body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
        });
        const respBuf = Buffer.from(await upstream.arrayBuffer());
        const outHeaders: Record<string, string | string[]> = {};
        upstream.headers.forEach((v, k) => {
          if (k.toLowerCase() !== "content-encoding" && k.toLowerCase() !== "transfer-encoding") {
            outHeaders[k] = v;
          }
        });
        const setCookies = upstream.headers.getSetCookie?.() ?? [];
        if (setCookies.length > 0) {
          outHeaders["set-cookie"] = setCookies;
        }
        res.writeHead(upstream.status, outHeaders);
        res.end(respBuf);
        return;
      }

      const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      let filePath = path.join(DIST_DIR, relPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME_MAP[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(4180, "127.0.0.1", () => resolve(server));
  });

async function run() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) throw new Error("MONGO_URI is required.");
  await mongoose.connect(mongoUri, { dbName: TEST_DB_NAME });
  assert.equal(mongoose.connection.db?.databaseName, TEST_DB_NAME);

  const { server: apiServer, port: apiPort } = await startApiServer();
  const webServer = await startFrontendProxyServer(apiPort);
  const browser = await chromium.launch();

  let adminId: mongoose.Types.ObjectId | null = null;
  let custAId: mongoose.Types.ObjectId | null = null;
  let custBId: mongoose.Types.ObjectId | null = null;
  let custAOrderId: mongoose.Types.ObjectId | null = null;
  const createdPageIds: mongoose.Types.ObjectId[] = [];
  const createdFaqIds: mongoose.Types.ObjectId[] = [];
  const createdInquiryIds: mongoose.Types.ObjectId[] = [];

  try {
    const admin = await UserModel.create({
      name: `Real Admin ${RUN_TAG}`,
      email: `real.admin.${RUN_TAG}@example.test`,
      passwordHash: "hashed",
      role: "admin",
      emailVerified: true,
      isActive: true,
    });
    adminId = admin._id;

    const custA = await UserModel.create({
      name: `Customer A ${RUN_TAG}`,
      email: `cust.a.${RUN_TAG}@example.test`,
      passwordHash: "hashed",
      role: "user",
      emailVerified: true,
      isActive: true,
    });
    custAId = custA._id;

    const custB = await UserModel.create({
      name: `Customer B ${RUN_TAG}`,
      email: `cust.b.${RUN_TAG}@example.test`,
      passwordHash: "hashed",
      role: "user",
      emailVerified: true,
      isActive: true,
    });
    custBId = custB._id;

    await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          storeName: "Ishani Collection",
          shippingFlatRatePaise: 15000,
          freeShippingAbovePaise: 250000,
        },
      },
      { upsert: true, new: true }
    );

    const custAOrder = await Order.create({
      orderNumber: `ORD-${RUN_TAG.slice(-6)}`,
      userId: custAId,
      items: [
        {
          productId: new mongoose.Types.ObjectId(),
          variantId: new mongoose.Types.ObjectId(),
          name: "Banarasi Katan Floral Brocade",
          colour: "Ivory Gold",
          unit: "metre",
          quantity: 2,
          unitPricePaise: 250000,
          linePaise: 500000,
        },
      ],
      shippingAddress: {
        fullName: "Customer A",
        phone: "9876543210",
        line1: "12 Silk Lane",
        city: "Varanasi",
        state: "Uttar Pradesh",
        pincode: "221001",
        country: "India",
      },
      subtotalPaise: 500000,
      discountPaise: 0,
      shippingPaise: 0,
      totalPaise: 500000,
      payment: { method: "cod", status: "pending" },
      status: "packed",
      statusHistory: [{ status: "created", note: "Order placed", at: new Date() }],
      tracking: {
        courier: "Delhivery",
        trackingNumber: "DEL123456789",
        trackingUrl: "https://www.delhivery.com/track/package/DEL123456789",
      },
    });
    custAOrderId = custAOrder._id;

    // Seed published CMS pages (about, shipping-policy) and unpublished draft (privacy-policy)
    await ContentPage.deleteMany({
      slug: { $in: ["about", "shipping-policy", "privacy-policy"] },
    });
    const aboutPage = await ContentPage.create({
      slug: "about",
      title: "Our Loom Story",
      metaTitle: "Our Loom Story — Ishani Collection",
      body: "",
      sections: [
        {
          id: "about-1",
          type: "heading",
          heading: "Handloom Heritage",
          body: "Curated Indian textiles woven for bespoke garments.",
          order: 0,
        },
      ],
      isPublished: true,
      publishedAt: new Date(),
    });
    createdPageIds.push(aboutPage._id);

    const shippingPage = await ContentPage.create({
      slug: "shipping-policy",
      title: "Shipping & Dispatch",
      body: "All orders ship with insured courier tracking.",
      sections: [],
      isPublished: true,
      publishedAt: new Date(),
    });
    createdPageIds.push(shippingPage._id);

    const privacyDraft = await ContentPage.create({
      slug: "privacy-policy",
      title: "Privacy Policy",
      body: "Draft legal text — should NOT be publicly visible.",
      sections: [],
      isPublished: false,
    });
    createdPageIds.push(privacyDraft._id);

    // 1. Real FAQ creation & update via Admin API -> verify on /faq in Playwright
    const adminToken = tokenService.signAccessToken(adminId.toString(), "admin");
    const adminCsrf = `csrf-${RUN_TAG}`;
    const faqRes = await fetch(`http://127.0.0.1:${apiPort}/api/admin/faqs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `${ACCESS_TOKEN_COOKIE}=${adminToken}; ${CSRF_TOKEN_COOKIE}=${adminCsrf}`,
        "x-csrf-token": adminCsrf,
      },
      body: JSON.stringify({
        question: `Real FAQ ${RUN_TAG}?`,
        answer: "Verified real database FAQ answer.",
        category: "Fabrics & Weaves",
        order: 1,
        isActive: true,
      }),
    });
    assert.equal(faqRes.status, 201);
    const createdFaq = ((await faqRes.json()) as { faq: { _id: string } }).faq;
    createdFaqIds.push(new mongoose.Types.ObjectId(createdFaq._id));

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    // Verify /faq renders real DB FAQ
    await page.goto("http://127.0.0.1:4180/faq", { waitUntil: "networkidle" });
    const faqVisible = await page.getByText(`Real FAQ ${RUN_TAG}?`).isVisible();
    assert.equal(faqVisible, true);

    // Verify /shipping-policy renders real CMS + real checkout shipping settings (₹150 / ₹2,500)
    await page.goto("http://127.0.0.1:4180/shipping-policy", { waitUntil: "networkidle" });
    const shippingText = await page.locator("main").innerText();
    assert.equal(shippingText.includes("₹150") && shippingText.includes("₹2,500"), true);

    // Verify /privacy-policy (unpublished draft) does NOT expose draft body
    await page.goto("http://127.0.0.1:4180/privacy-policy", { waitUntil: "networkidle" });
    const privText = await page.locator("main").innerText();
    assert.equal(privText.includes("Draft legal text"), false);
    assert.equal(privText.includes("not been published yet"), true);

    // Verify /about renders published CMS content
    await page.goto("http://127.0.0.1:4180/about", { waitUntil: "networkidle" });
    assert.equal(await page.getByText("Handloom Heritage").isVisible(), true);

    // 2. Submit REAL contact inquiry via /contact UI -> verify in Admin -> Inquiries UI!
    await page.goto("http://127.0.0.1:4180/contact", { waitUntil: "networkidle" });
    await page.getByLabel("Full Name").fill("Kavya Rao");
    await page.getByLabel("Email Address").fill(`kavya.${RUN_TAG}@example.test`);
    await page.getByLabel("Subject").fill(`Real E2E Inquiry ${RUN_TAG}`);
    await page.getByLabel("Message").fill("Testing real inquiry submission to MongoDB and Admin panel.");
    await page.getByRole("button", { name: /Send Message/i }).click();
    await page.getByText(/Your inquiry has been received/i).waitFor({ timeout: 8000 });

    const savedInq = await ContactInquiry.findOne({ subject: `Real E2E Inquiry ${RUN_TAG}` });
    assert.ok(savedInq);
    createdInquiryIds.push(savedInq._id);

    // Log in as Admin via real cookie in browser context & inspect /admin/content -> Inquiries
    await ctx.addCookies([
      { name: ACCESS_TOKEN_COOKIE, value: adminToken, domain: "127.0.0.1", path: "/" },
      { name: CSRF_TOKEN_COOKIE, value: adminCsrf, domain: "127.0.0.1", path: "/" },
    ]);
    await page.goto("http://127.0.0.1:4180/admin/content", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Inquiries \(/i }).click();
    await page.getByText(`Real E2E Inquiry ${RUN_TAG}`).waitFor({ timeout: 8000 });
    const inquiryInAdminVisible = await page.getByText(`Real E2E Inquiry ${RUN_TAG}`).isVisible();
    assert.equal(inquiryInAdminVisible, true);

    // 3. Authenticated Customer A sees their order on /account?tab=orders; Customer B blocked from Customer A's order!
    const custACtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const custAToken = tokenService.signAccessToken(custAId.toString(), "user");
    const custACsrf = `csrf-a-${RUN_TAG}`;
    await custACtx.addCookies([
      { name: ACCESS_TOKEN_COOKIE, value: custAToken, domain: "127.0.0.1", path: "/" },
      { name: CSRF_TOKEN_COOKIE, value: custACsrf, domain: "127.0.0.1", path: "/" },
    ]);
    const custAPage = await custACtx.newPage();
    await custAPage.goto("http://127.0.0.1:4180/account", { waitUntil: "networkidle" });
    await custAPage.getByRole("tab", { name: /Orders/i }).click();
    await custAPage.getByText(custAOrder.orderNumber).waitFor({ timeout: 8000 });
    const custASeesOrder = await custAPage.getByText(custAOrder.orderNumber).isVisible();
    assert.equal(custASeesOrder, true);
    await custACtx.close();

    // Customer B attempts to fetch Customer A's order -> must be 404/403
    const custBToken = tokenService.signAccessToken(custBId.toString(), "user");
    const crossOrderRes = await fetch(
      `http://127.0.0.1:${apiPort}/api/account/orders/${custAOrderId!.toString()}`,
      { headers: { Cookie: `${ACCESS_TOKEN_COOKIE}=${custBToken}` } }
    );
    assert.equal(crossOrderRes.status === 403 || crossOrderRes.status === 404, true);

    // 4. Rate limit verification on POST /api/public/contact (strictAuthLimiter limit: 20 per 15m)
    let hitRateLimit = false;
    for (let i = 0; i < 25; i += 1) {
      const rlRes = await fetch(`http://127.0.0.1:${apiPort}/api/public/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Rate Test",
          email: `rl.${RUN_TAG}@example.test`,
          subject: `Rate Check ${i}`,
          message: "Testing rate limit enforcement on public contact endpoint.",
        }),
      });
      if (rlRes.status === 201) {
        const j = (await rlRes.json()) as { inquiry: { id: string } };
        createdInquiryIds.push(new mongoose.Types.ObjectId(j.inquiry.id));
      } else if (rlRes.status === 429) {
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true);

    console.log(
      JSON.stringify(
        {
          faqVisible,
          shippingSettingsMatch: true,
          unpublishedDraftProtected: true,
          inquiryInAdminVisible,
          custASeesOrder,
          crossCustomerBlockedStatus: crossOrderRes.status,
          contactRateLimitHit429: hitRateLimit,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
    webServer.close();
    apiServer.close();
    if (createdInquiryIds.length > 0) {
      await ContactInquiry.deleteMany({ _id: { $in: createdInquiryIds } });
    }
    if (createdFaqIds.length > 0) {
      await Faq.deleteMany({ _id: { $in: createdFaqIds } });
    }
    if (createdPageIds.length > 0) {
      await ContentPage.deleteMany({ _id: { $in: createdPageIds } });
    }
    if (custAOrderId) {
      await Order.deleteMany({ _id: custAOrderId });
    }
    await UserModel.deleteMany({
      _id: { $in: [adminId, custAId, custBId].filter(Boolean) },
    });
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
