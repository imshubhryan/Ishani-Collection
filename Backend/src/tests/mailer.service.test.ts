import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

process.env.JWT_SECRET ??= "test-jwt-secret-for-mailer-tests-123456";
process.env.RESEND_API_KEY = "re_test_key_placeholder";
process.env.EMAIL_FROM = "Ishani Collection <support@ishanicollection.com>";

import {
  mailerService,
  sendEmail,
  setResendClientForTests,
  type ResendLikeClient,
} from "../services/mailer.service";

afterEach(() => {
  setResendClientForTests(null);
  process.env.RESEND_API_KEY = "re_test_key_placeholder";
  process.env.EMAIL_FROM = "Ishani Collection <support@ishanicollection.com>";
});

describe("Resend Mailer Service", () => {
  it("sends email via Resend with EMAIL_FROM and idempotencyKey", async () => {
    const calls: Array<{ payload: Record<string, unknown>; options?: { idempotencyKey?: string } }> = [];
    const mockClient: ResendLikeClient = {
      emails: {
        async send(payload, options) {
          calls.push({ payload, options });
          return { data: { id: "email_123" }, error: null };
        },
      },
    };
    setResendClientForTests(mockClient, 1);

    const res = await sendEmail({
      to: "customer@example.com",
      subject: "Test Subject",
      text: "Hello",
      html: "<p>Hello</p>",
    });

    assert.deepEqual(res, { id: "email_123" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].payload.from, "Ishani Collection <support@ishanicollection.com>");
    assert.equal(calls[0].payload.to, "customer@example.com");
    assert.ok(calls[0].options?.idempotencyKey?.startsWith("ishani-"));
  });

  it("retries transient 5xx/429 errors with the same idempotencyKey and succeeds", async () => {
    const idempotencyKeys: string[] = [];
    let attempt = 0;
    const mockClient: ResendLikeClient = {
      emails: {
        async send(_payload, options) {
          attempt += 1;
          idempotencyKeys.push(options?.idempotencyKey ?? "");
          if (attempt < 3) {
            return {
              data: null,
              error: { message: "Rate limit exceeded", statusCode: 429 },
            };
          }
          return { data: { id: "email_retry_ok" }, error: null };
        },
      },
    };
    setResendClientForTests(mockClient, 1);

    const res = await sendEmail({
      to: "customer@example.com",
      subject: "Retry Test",
      text: "Hello",
      html: "<p>Hello</p>",
    });

    assert.deepEqual(res, { id: "email_retry_ok" });
    assert.equal(attempt, 3);
    assert.equal(new Set(idempotencyKeys).size, 1);
  });

  it("fails immediately without retrying on non-transient 4xx Resend error", async () => {
    let attempts = 0;
    const mockClient: ResendLikeClient = {
      emails: {
        async send() {
          attempts += 1;
          return {
            data: null,
            error: { message: "Invalid recipient", statusCode: 422 },
          };
        },
      },
    };
    setResendClientForTests(mockClient, 1);

    await assert.rejects(
      () =>
        sendEmail({
          to: "rejected@example.com",
          subject: "Validation Fail",
          text: "Hello",
          html: "<p>Hello</p>",
        }),
      /Resend API error: Invalid recipient/
    );
    assert.equal(attempts, 1);
  });

  it("rejects invalid EMAIL_FROM or missing RESEND_API_KEY in production", async () => {
    process.env.EMAIL_FROM = "not-a-valid-sender";
    await assert.rejects(
      () =>
        sendEmail({
          to: "customer@example.com",
          subject: "Bad Sender",
          text: "Hello",
          html: "<p>Hello</p>",
        }),
      /EMAIL_FROM configuration is invalid/
    );

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    process.env.RESEND_API_KEY = "";
    process.env.EMAIL_FROM = "Ishani Collection <support@ishanicollection.com>";
    setResendClientForTests(null);
    try {
      await assert.rejects(
        () =>
          sendEmail({
            to: "customer@example.com",
            subject: "Missing Key",
            text: "Hello",
            html: "<p>Hello</p>",
          }),
        /RESEND_API_KEY configuration is missing/
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it("preserves all existing mailerService templates and HTML escaping", async () => {
    const sent: Array<Record<string, unknown>> = [];
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            sent.push(payload);
            return { data: { id: `id_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    await mailerService.sendVerificationOtpEmail("u@example.com", "<Meera>", "123456");
    await mailerService.sendPasswordResetOtpEmail("u@example.com", "Meera", "654321");
    await mailerService.sendPasswordChangedNotificationEmail("u@example.com", "Meera");
    await mailerService.sendAccountDeletedEmail("u@example.com", "Meera");

    assert.equal(sent.length, 4);
    assert.equal(sent[0].subject, "Verify your email — Ishani Collection");
    assert.ok(String(sent[0].html).includes("&lt;Meera&gt;"));
    assert.equal(sent[1].subject, "Reset your password — Ishani Collection");
    assert.equal(sent[2].subject, "Your password was changed — Ishani Collection");
    assert.equal(sent[3].subject, "Account deleted — Ishani Collection");
  });
});
