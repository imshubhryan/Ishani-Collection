import assert from "node:assert/strict";
import fs from "node:fs";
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
    if (!process.env[key]) process.env[key] = val;
  }
}

import { env } from "../config/env";
import { ContactInquiry } from "../models/contactInquiry.model";
import { EmailDispatchLog } from "../models/emailDispatchLog.model";
import { Notification } from "../models/notification.model";
import { contactInquiryService } from "../services/contactInquiry.service";
import {
  clearDispatchedEmailKeysForTests,
  mailerService,
  sendEmail,
  setResendClientForTests,
  type ResendLikeClient,
} from "../services/mailer.service";

describe("Production Email Templates, Retries, Idempotency & Triggers", () => {
  const sentEmails: Array<{ to: string | string[]; subject: string; text?: string; html: string; idempotencyKey?: string }> = [];
  const createdInquiryIds: mongoose.Types.ObjectId[] = [];
  const createdNotifIds: string[] = [];
  const createdDispatchKeys: string[] = [];

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }
    process.env.EMAIL_FROM = "Ishani Collection <orders@ishanicollection.com>";
    process.env.ADMIN_EMAIL = "admin-test@ishanicollection.com";
  });

  after(async () => {
    setResendClientForTests(null);
    clearDispatchedEmailKeysForTests();
    if (createdInquiryIds.length > 0) {
      await ContactInquiry.deleteMany({ _id: { $in: createdInquiryIds } });
    }
    if (createdNotifIds.length > 0) {
      await Notification.deleteMany({ eventId: { $in: createdNotifIds } });
    }
    if (createdDispatchKeys.length > 0) {
      await EmailDispatchLog.deleteMany({ eventKey: { $in: createdDispatchKeys } });
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("renders and retries transient failures with idempotency across new email templates", async () => {
    clearDispatchedEmailKeysForTests();
    sentEmails.length = 0;
    const runSuffix = `${Date.now()}`;
    const ordId = `ord_${runSuffix}`;
    createdDispatchKeys.push(
      `customer-payment-failed:${ordId}:pay_fail_${runSuffix}`,
      `refund:${ordId}:rfnd_${runSuffix}`,
      `admin-shipment-exception:${ordId}:rto_${runSuffix}`,
      `tracking-milestone:${ordId}:ofd_${runSuffix}`
    );
    let attempts = 0;

    const mockClient: ResendLikeClient = {
      emails: {
        async send(payload, options) {
          attempts += 1;
          if (attempts === 1) {
            return { data: null, error: { message: "Temporary outage", statusCode: 503 } };
          }
          sentEmails.push({ ...payload, idempotencyKey: options?.idempotencyKey });
          return { data: { id: `msg_${attempts}` }, error: null };
        },
      },
    };
    setResendClientForTests(mockClient, 5);

    await mailerService.sendCustomerPaymentFailedEmail({
      orderId: ordId,
      orderNumber: "IC-TEST-1",
      toEmail: "customer@example.com",
      customerName: "Asha",
      reason: "Card declined",
      eventKey: `pay_fail_${runSuffix}`,
    });

    assert.equal(attempts, 2);
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].html, new RegExp(`/account/orders/${ordId}`));
    assert.match(sentEmails[0].text ?? "", /IC-TEST-1/);

    // Duplicate eventKey is deduplicated
    await mailerService.sendCustomerPaymentFailedEmail({
      orderId: ordId,
      orderNumber: "IC-TEST-1",
      toEmail: "customer@example.com",
      customerName: "Asha",
      reason: "Card declined",
      eventKey: `pay_fail_${runSuffix}`,
    });
    assert.equal(sentEmails.length, 1);

    await mailerService.sendCustomerRefundEmail({
      orderId: ordId,
      orderNumber: "IC-TEST-1",
      toEmail: "customer@example.com",
      customerName: "Asha",
      amountPaise: 97900,
      paymentStatus: "refunded",
      gatewayRefundId: `rfnd_${runSuffix}`,
    });
    await mailerService.sendAdminShipmentExceptionEmail({
      orderId: ordId,
      orderNumber: "IC-TEST-1",
      awbCode: "AWB123",
      statusText: "RTO Initiated",
      eventKey: `rto_${runSuffix}`,
    });
    await mailerService.sendCustomerTrackingMilestoneEmail({
      orderId: ordId,
      orderNumber: "IC-TEST-1",
      toEmail: "customer@example.com",
      customerName: "Asha",
      statusText: "Out for Delivery",
      courierName: "Delhivery",
      awbCode: "AWB123",
      eventKey: `ofd_${runSuffix}`,
    });

    assert.equal(sentEmails.length, 4);
    assert.equal(sentEmails[2].to, "admin-test@ishanicollection.com");
    assert.match(sentEmails[3].html, new RegExp(`/account/orders/${ordId}#tracking`));
  });

  it("contactInquiryService.submitInquiry sends customer ack, admin email, and admin in-app notification", async () => {
    clearDispatchedEmailKeysForTests();
    sentEmails.length = 0;

    setResendClientForTests(
      {
        emails: {
          async send(payload, options) {
            sentEmails.push({ ...payload, idempotencyKey: options?.idempotencyKey });
            return { data: { id: "msg_contact" }, error: null };
          },
        },
      },
      5
    );

    const res = await contactInquiryService.submitInquiry({
      name: "Meera",
      email: "meera@example.com",
      subject: "Bulk silk fabric order",
      message: "Looking for 25 metres of Chanderi silk.",
      website: "",
    });

    createdInquiryIds.push(new mongoose.Types.ObjectId(res.id));
    const adminEventId = `contact-inquiry:${res.id}:admin`;
    createdNotifIds.push(adminEventId);

    // Wait briefly for fire-and-forget promises
    await new Promise((r) => setTimeout(r, 150));

    const recipients = sentEmails.map((m) => m.to);
    assert.ok(recipients.includes("meera@example.com"));
    assert.ok(recipients.includes("admin-test@ishanicollection.com"));

    const notif = await Notification.findOne({ eventId: adminEventId }).lean();
    assert.ok(notif);
    assert.equal(notif?.recipientType, "admin");
    assert.equal(notif?.link, "/admin/content");
  });

  it("persists email idempotency across restarts and allows retrying failed deliveries", async () => {
    clearDispatchedEmailKeysForTests();
    sentEmails.length = 0;

    const failKey = `persist-retry-${Date.now()}`;
    const sentKey = `persist-dedupe-${Date.now()}`;
    createdDispatchKeys.push(failKey, sentKey);

    let failFirst = true;
    setResendClientForTests(
      {
        emails: {
          async send(payload, options) {
            if (failFirst) {
              failFirst = false;
              return { data: null, error: { message: "Invalid recipient", statusCode: 400 } };
            }
            sentEmails.push({ ...payload, idempotencyKey: options?.idempotencyKey });
            return { data: { id: "msg_persisted" }, error: null };
          },
        },
      },
      5
    );

    // 1. Failed send records status="failed" and can be retried
    await assert.rejects(() =>
      sendEmail({
        to: "customer@example.com",
        subject: "Retryable Email",
        text: "Hello",
        html: "<p>Hello</p>",
        eventKey: failKey,
      })
    );
    const failedDoc = await EmailDispatchLog.findOne({ eventKey: failKey }).lean();
    assert.equal(failedDoc?.status, "failed");

    await sendEmail({
      to: "customer@example.com",
      subject: "Retryable Email",
      text: "Hello",
      html: "<p>Hello</p>",
      eventKey: failKey,
    });
    const retriedDoc = await EmailDispatchLog.findOne({ eventKey: failKey }).lean();
    assert.equal(retriedDoc?.status, "sent");

    // 2. Successful send persists across in-memory cache clear (simulated restart)
    await sendEmail({
      to: "customer@example.com",
      subject: "Dedupe Email",
      text: "Hello",
      html: "<p>Hello</p>",
      eventKey: sentKey,
    });
    const countBeforeRestart = sentEmails.length;

    clearDispatchedEmailKeysForTests();
    await sendEmail({
      to: "customer@example.com",
      subject: "Dedupe Email",
      text: "Hello",
      html: "<p>Hello</p>",
      eventKey: sentKey,
    });
    assert.equal(sentEmails.length, countBeforeRestart);
  });

  it("ensures atomic single-winner lease on concurrent sends and reclaims stale pending leases", async () => {
    clearDispatchedEmailKeysForTests();
    sentEmails.length = 0;

    const concurrentKey = `concurrent-lease-${Date.now()}`;
    const staleKey = `stale-lease-${Date.now()}`;
    createdDispatchKeys.push(concurrentKey, staleKey);

    setResendClientForTests(
      {
        emails: {
          async send(payload, options) {
            await new Promise((r) => setTimeout(r, 25));
            sentEmails.push({ ...payload, idempotencyKey: options?.idempotencyKey });
            return { data: { id: "msg_concurrent" }, error: null };
          },
        },
      },
      5
    );

    // 1. Concurrent sends for the same eventKey must result in exactly 1 provider call
    const [res1, res2] = await Promise.all([
      sendEmail({
        to: "customer@example.com",
        subject: "Concurrent Event",
        text: "Hello",
        html: "<p>Hello</p>",
        eventKey: concurrentKey,
      }),
      sendEmail({
        to: "customer@example.com",
        subject: "Concurrent Event",
        text: "Hello",
        html: "<p>Hello</p>",
        eventKey: concurrentKey,
      }),
    ]);

    const sentCount = [res1, res2].filter((r) => r !== null).length;
    assert.equal(sentCount, 1);
    assert.equal(sentEmails.length, 1);

    // 2. Stale pending record (> 2 minutes old) is reclaimed atomically
    await EmailDispatchLog.collection.insertOne({
      eventKey: staleKey,
      subject: "Stale Pending",
      status: "pending",
      providerMessageId: "",
      attempts: 1,
      lastError: "",
      sentAt: null,
      createdAt: new Date(Date.now() - 5 * 60 * 1000),
      updatedAt: new Date(Date.now() - 5 * 60 * 1000),
    });

    const reclaimedRes = await sendEmail({
      to: "customer@example.com",
      subject: "Stale Pending",
      text: "Hello",
      html: "<p>Hello</p>",
      eventKey: staleKey,
    });
    assert.equal(reclaimedRes?.id, "msg_concurrent");
    const staleDoc = await EmailDispatchLog.findOne({ eventKey: staleKey }).lean();
    assert.equal(staleDoc?.status, "sent");
    assert.equal(staleDoc?.attempts, 2);
  });
});
