import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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

import { OAuth2Client } from "google-auth-library";
import app from "../app";
import { env } from "../config/env";
import { ContentPage } from "../models/contentPage.model";
import { OtpTokenModel } from "../models/otpToken.model";
import { UserModel } from "../models/user.model";
import { authService } from "../services/auth.service";
import { setResendClientForTests } from "../services/mailer.service";

const TEST_DB_NAME = "ishani_sale_audit_test";
const createdEmails: string[] = [];

describe("Terms & Privacy Consent Enforcement (Isolated MongoDB)", () => {
  let server: http.Server;
  let baseUrl = "";

  before(async () => {
    setResendClientForTests({
      emails: {
        send: async () => ({ data: { id: "test_email_id" }, error: null }),
      },
    } as never);
    await mongoose.connect(env.MONGO_URI, { dbName: TEST_DB_NAME });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    setResendClientForTests(null);
    if (createdEmails.length > 0) {
      const users = await UserModel.find({ email: { $in: createdEmails } }).select("_id");
      const ids = users.map((u) => u._id);
      await OtpTokenModel.deleteMany({ userId: { $in: ids } });
      await UserModel.deleteMany({ _id: { $in: ids } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  });

  it("rejects email registration when termsAccepted or privacyPolicyAccepted is missing or false", async () => {
    const ts = Date.now();
    const resMissing = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "No Consent User",
        email: `noconsent_${ts}@example.com`,
        password: "Password123!",
      }),
    });
    assert.equal(resMissing.status, 400);

    const resPartial = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Partial Consent User",
        email: `partial_${ts}@example.com`,
        password: "Password123!",
        termsAccepted: true,
        privacyPolicyAccepted: false,
      }),
    });
    assert.equal(resPartial.status, 400);

    await assert.rejects(
      () =>
        authService.register({
          name: "Service Direct",
          email: `svc_noconsent_${ts}@example.com`,
          password: "Password123!",
          termsAccepted: true,
          privacyPolicyAccepted: false,
        }),
      (err: Error & { code?: string }) => err.code === "CONSENT_REQUIRED"
    );
  });

  it("records explicit EMAIL consent with CMS versions in MongoDB and issues verified Google consentToken", async () => {
    const ts = Date.now();
    const email = `consented_${ts}@example.com`;
    createdEmails.push(email);

    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Consented User",
        email,
        password: "Password123!",
        termsAccepted: true,
        privacyPolicyAccepted: true,
        consentMethod: "GOOGLE",
      }),
    });
    assert.equal(res.status, 201);

    const saved = await UserModel.findOne({ email }).lean();
    assert.ok(saved);
    assert.equal(saved.termsAccepted, true);
    assert.equal(saved.privacyPolicyAccepted, true);
    assert.equal(saved.consentMethod, "EMAIL");
    assert.equal(saved.consentSource, "register_page");
    assert.ok(saved.consentedAt instanceof Date);

    console.log("SANITIZED_CONSENT_RECORD:", JSON.stringify({
      termsAccepted: saved.termsAccepted,
      privacyPolicyAccepted: saved.privacyPolicyAccepted,
      termsVersion: saved.termsVersion,
      privacyPolicyVersion: saved.privacyPolicyVersion,
      consentMethod: saved.consentMethod,
      consentedAt: saved.consentedAt,
      consentSource: saved.consentSource,
    }));

    const tokenRes = await fetch(`${baseUrl}/api/auth/consent-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        termsAccepted: true,
        privacyPolicyAccepted: true,
        source: "login_page_google",
      }),
    });
    assert.equal(tokenRes.status, 200);
    const tokenBody = (await tokenRes.json()) as { consentToken?: string };
    assert.ok(typeof tokenBody.consentToken === "string" && tokenBody.consentToken.length > 20);
  });

  it("persists published legal versions and google_oauth consentSource after verified Google registration", async () => {
    const ts = Date.now();
    const googleEmail = `google_oauth_${ts}@example.com`;
    const googleSub = `sub_${ts}`;
    createdEmails.push(googleEmail);

    const prevTerms = await ContentPage.findOne({ slug: "terms" }).lean();
    const prevPrivacy = await ContentPage.findOne({ slug: "privacy-policy" }).lean();
    const publishedDate = new Date("2026-12-10T00:00:00.000Z");

    await ContentPage.findOneAndUpdate(
      { slug: "terms" },
      {
        $set: {
          slug: "terms",
          title: "Terms & Conditions",
          content: "Terms content",
          isPublished: true,
          publishedAt: publishedDate,
        },
      },
      { upsert: true }
    );
    await ContentPage.findOneAndUpdate(
      { slug: "privacy-policy" },
      {
        $set: {
          slug: "privacy-policy",
          title: "Privacy Policy",
          content: "Privacy content",
          isPublished: true,
          publishedAt: publishedDate,
        },
      },
      { upsert: true }
    );

    const origVerify = OAuth2Client.prototype.verifyIdToken;
    OAuth2Client.prototype.verifyIdToken = (async (opts: { idToken: string }) => {
      if (opts.idToken === "invalid-google-token") {
        throw new Error("Invalid token");
      }
      return {
        getPayload: () => ({
          sub: googleSub,
          email: googleEmail,
          email_verified: true,
          name: "Google OAuth Tester",
        }),
      };
    }) as unknown as typeof origVerify;

    try {
      // 1. Invalid Google token creates no user and no consent record
      await assert.rejects(
        () =>
          authService.googleLogin(
            "invalid-google-token",
            { userAgent: "test-agent", ip: "127.0.0.1" },
            { consentInitiated: true, consentSource: "google_oauth" }
          ),
        (err: Error & { code?: string }) => err.code === "INVALID_GOOGLE_TOKEN"
      );
      assert.equal(await UserModel.findOne({ email: googleEmail }).lean(), null);

      // 2. Valid Google auth with google_oauth registers user and records published policy versions
      const reg = await authService.googleLogin(
        "valid-google-token",
        { userAgent: "test-agent", ip: "127.0.0.1" },
        { consentInitiated: true, consentSource: "google_oauth" }
      );
      assert.equal(reg.user.email, googleEmail);

      const saved = await UserModel.findOne({ email: googleEmail }).lean();
      assert.ok(saved);
      assert.equal(saved.termsAccepted, true);
      assert.equal(saved.privacyPolicyAccepted, true);
      assert.equal(saved.termsVersion, "2026-12-10");
      assert.equal(saved.privacyPolicyVersion, "2026-12-10");
      assert.equal(saved.consentMethod, "GOOGLE");
      assert.equal(saved.consentSource, "google_oauth");
      assert.ok(saved.consentedAt instanceof Date);

      // 3. Existing Google user login does not create duplicate account
      const again = await authService.googleLogin(
        "valid-google-token",
        { userAgent: "test-agent", ip: "127.0.0.1" },
        { consentInitiated: true, consentSource: "google_oauth" }
      );
      assert.equal(again.user.id, reg.user.id);
      assert.equal(await UserModel.countDocuments({ email: googleEmail }), 1);

      // 4. Unpublished policy rejects new google_oauth registration without fabricating versions
      await ContentPage.updateOne({ slug: "terms" }, { $set: { isPublished: false } });
      const unpubEmail = `google_unpub_${ts}@example.com`;
      createdEmails.push(unpubEmail);
      OAuth2Client.prototype.verifyIdToken = (async () => ({
        getPayload: () => ({
          sub: `sub_unpub_${ts}`,
          email: unpubEmail,
          email_verified: true,
          name: "Unpub Tester",
        }),
      })) as unknown as typeof origVerify;

      await assert.rejects(
        () =>
          authService.googleLogin(
            "valid-google-token",
            { userAgent: "test-agent", ip: "127.0.0.1" },
            { consentInitiated: true, consentSource: "google_oauth" }
          ),
        (err: Error & { code?: string }) => err.code === "LEGAL_POLICY_UNAVAILABLE"
      );
      assert.equal(await UserModel.findOne({ email: unpubEmail }).lean(), null);
    } finally {
      OAuth2Client.prototype.verifyIdToken = origVerify;
      if (prevTerms) {
        await ContentPage.replaceOne({ _id: prevTerms._id }, prevTerms);
      } else {
        await ContentPage.deleteOne({ slug: "terms" });
      }
      if (prevPrivacy) {
        await ContentPage.replaceOne({ _id: prevPrivacy._id }, prevPrivacy);
      } else {
        await ContentPage.deleteOne({ slug: "privacy-policy" });
      }
    }
  });
});
