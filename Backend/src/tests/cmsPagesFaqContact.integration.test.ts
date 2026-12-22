import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";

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

process.env.JWT_SECRET ??= "test-jwt-secret-for-cms-faq-contact-audit-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { closeRedisClients } from "../config/redis";
import { ContactInquiry } from "../models/contactInquiry.model";
import { ContentPage } from "../models/contentPage.model";
import { Faq } from "../models/faq.model";
import { UserModel } from "../models/user.model";
import { ACCESS_TOKEN_COOKIE, CSRF_TOKEN_COOKIE, tokenService } from "../services/token.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const RUN_TAG = `cms-${Date.now()}`;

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

const buildAuthCookies = (userId: string, role: "admin" | "user") => {
  const access = tokenService.signAccessToken(userId, role);
  const csrf = `csrf_${RUN_TAG}_${role}`;
  return {
    csrf,
    cookieHeader: `${ACCESS_TOKEN_COOKIE}=${access}; ${CSRF_TOKEN_COOKIE}=${csrf}`,
  };
};

describe("8 Storefront Pages, CMS, FAQ & Contact Inquiry Integration (Isolated MongoDB)", () => {
  let server: http.Server;
  let baseUrl: string;
  let adminId: mongoose.Types.ObjectId;
  let customerId: mongoose.Types.ObjectId;

  const createdPageIds: string[] = [];
  const createdFaqIds: string[] = [];
  const createdInquiryIds: string[] = [];

  before(async () => {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
      throw new Error("MONGO_URI is required.");
    }
    await mongoose.connect(mongoUri, { dbName: TEST_DB_NAME });
    assert.equal(mongoose.connection.db?.databaseName, TEST_DB_NAME);

    const admin = await UserModel.create({
      name: `CMS Admin ${RUN_TAG}`,
      email: `cms.admin.${RUN_TAG}@example.test`,
      passwordHash: "hashed",
      role: "admin",
      emailVerified: true,
      isActive: true,
    });
    adminId = admin._id;

    const customer = await UserModel.create({
      name: `CMS User ${RUN_TAG}`,
      email: `cms.user.${RUN_TAG}@example.test`,
      passwordHash: "hashed",
      role: "user",
      emailVerified: true,
      isActive: true,
    });
    customerId = customer._id;

    const started = await startTestServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    try {
      await ContentPage.deleteMany({ _id: { $in: createdPageIds } });
      await Faq.deleteMany({ _id: { $in: createdFaqIds } });
      await ContactInquiry.deleteMany({ _id: { $in: createdInquiryIds } });
      await UserModel.deleteMany({ _id: { $in: [adminId, customerId] } });
    } finally {
      if (server) await closeServer(server);
      await closeRedisClients();
      await mongoose.disconnect();
    }
  });

  it("1. CMS Pages: draft protection, structured sections, publish/unpublish, SEO metadata, admin RBAC, delete", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");
    const userAuth = buildAuthCookies(customerId.toString(), "user");
    const slug = `cms-test-${RUN_TAG}`;

    // Non-admin blocked
    const forbidden = await fetch(`${baseUrl}/api/admin/pages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: userAuth.cookieHeader,
        "x-csrf-token": userAuth.csrf,
      },
      body: JSON.stringify({ slug, title: "Forbidden", body: "" }),
    });
    assert.equal(forbidden.status, 403);

    // Admin creates draft page with structured sections
    const createRes = await fetch(`${baseUrl}/api/admin/pages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        slug,
        title: "Our Loom Story Test",
        metaTitle: "Loom Story SEO",
        metaDescription: "Editorial heritage textiles",
        body: "Fallback story",
        sections: [
          {
            id: "s1",
            type: "heading",
            heading: "Handloom Heritage",
            body: "Woven with care.",
            order: 0,
          },
          {
            id: "s2",
            type: "list",
            heading: "Principles",
            items: ["Pure silk", "Artisan looms"],
            order: 1,
          },
        ],
        isPublished: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { page: { _id: string } }).page;
    createdPageIds.push(created._id);

    // Unpublished page must return 404 publicly
    const pubDraft = await fetch(`${baseUrl}/api/public/pages/${slug}`);
    assert.equal(pubDraft.status, 404);

    // Publish via status endpoint
    const pubStatusRes = await fetch(`${baseUrl}/api/admin/pages/${created._id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({ isPublished: true }),
    });
    assert.equal(pubStatusRes.status, 200);

    // Published page accessible publicly with sections & SEO metadata
    const pubLive = await fetch(`${baseUrl}/api/public/pages/${slug}`);
    assert.equal(pubLive.status, 200);
    const pubJson = (await pubLive.json()) as {
      page: {
        slug: string;
        metaTitle: string;
        sections: Array<{ id: string; type: string }>;
      };
    };
    assert.equal(pubJson.page.slug, slug);
    assert.equal(pubJson.page.metaTitle, "Loom Story SEO");
    assert.equal(pubJson.page.sections.length, 2);

    // Delete page
    const delRes = await fetch(`${baseUrl}/api/admin/pages/${created._id}`, {
      method: "DELETE",
      headers: { Cookie: adminAuth.cookieHeader, "x-csrf-token": adminAuth.csrf },
    });
    assert.equal(delRes.status, 200);
  });

  it("2. FAQs: create with category, reorder, public active filtering, delete", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");

    const f1Res = await fetch(`${baseUrl}/api/admin/faqs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        question: `Cut length question ${RUN_TAG}?`,
        answer: "Minimum 1 metre in 0.5m steps.",
        category: "Measurements & Cut Length",
        order: 2,
        isActive: true,
      }),
    });
    assert.equal(f1Res.status, 201);
    const f1 = ((await f1Res.json()) as { faq: { _id: string } }).faq;
    createdFaqIds.push(f1._id);

    const f2Res = await fetch(`${baseUrl}/api/admin/faqs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({
        question: `Hidden FAQ ${RUN_TAG}?`,
        answer: "Not published.",
        category: "Fabric Care",
        order: 1,
        isActive: false,
      }),
    });
    assert.equal(f2Res.status, 201);
    const f2 = ((await f2Res.json()) as { faq: { _id: string } }).faq;
    createdFaqIds.push(f2._id);

    // Reorder
    const reorderRes = await fetch(`${baseUrl}/api/admin/faqs/reorder`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({ items: [{ id: f1._id, order: 1 }] }),
    });
    assert.equal(reorderRes.status, 200);

    // Public FAQs returns active only with category
    const pubFaqsRes = await fetch(`${baseUrl}/api/public/faqs`);
    assert.equal(pubFaqsRes.status, 200);
    const pubFaqs = (await pubFaqsRes.json()) as {
      items: Array<{ question: string; category: string }>;
    };
    assert.equal(
      pubFaqs.items.some((x) => x.question.includes(RUN_TAG) && x.category === "Measurements & Cut Length"),
      true
    );
    assert.equal(
      pubFaqs.items.some((x) => x.question.includes(`Hidden FAQ ${RUN_TAG}`)),
      false
    );

    // Delete FAQs
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/faqs/${f1._id}`, {
          method: "DELETE",
          headers: { Cookie: adminAuth.cookieHeader, "x-csrf-token": adminAuth.csrf },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/faqs/${f2._id}`, {
          method: "DELETE",
          headers: { Cookie: adminAuth.cookieHeader, "x-csrf-token": adminAuth.csrf },
        })
      ).status,
      200
    );
  });

  it("3. Contact Inquiries: validation, spam honeypot, submission, admin list & status update", async () => {
    const adminAuth = buildAuthCookies(adminId.toString(), "admin");

    // Validation error
    const badRes = await fetch(`${baseUrl}/api/public/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "A", email: "bad", subject: "x", message: "short" }),
    });
    assert.equal(badRes.status, 400);

    // Honeypot spam rejected
    const spamRes = await fetch(`${baseUrl}/api/public/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bot Name",
        email: "bot@example.test",
        subject: "Spam Subject",
        message: "This is an automated bot message.",
        website: "https://spam.example",
      }),
    });
    assert.equal(spamRes.status, 400);

    // Valid submission
    const okRes = await fetch(`${baseUrl}/api/public/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Ananya Sharma",
        email: `ananya.${RUN_TAG}@example.test`,
        subject: `Silk Inquiry ${RUN_TAG}`,
        message: "Looking for 4.5 metres of Banarasi Katan floral brocade.",
      }),
    });
    assert.equal(okRes.status, 201);
    const okJson = (await okRes.json()) as { inquiry: { id: string; status: string } };
    assert.equal(okJson.inquiry.status, "new");
    createdInquiryIds.push(okJson.inquiry.id);

    // Admin lists and updates status
    const listRes = await fetch(`${baseUrl}/api/admin/inquiries?status=new`, {
      headers: { Cookie: adminAuth.cookieHeader },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      items: Array<{ _id: string; subject: string }>;
    };
    assert.equal(listJson.items.some((i) => i._id === okJson.inquiry.id), true);

    const statusRes = await fetch(`${baseUrl}/api/admin/inquiries/${okJson.inquiry.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminAuth.cookieHeader,
        "x-csrf-token": adminAuth.csrf,
      },
      body: JSON.stringify({ status: "resolved", adminNotes: "Replied via email." }),
    });
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { inquiry: { status: string } };
    assert.equal(statusJson.inquiry.status, "resolved");
  });
});
