import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-razorpay-reliability-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import { orderDao } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Order } from "../models/order.model";
import { WebhookEvent } from "../models/webhookEvent.model";
import { auditLogService } from "../services/auditLog.service";
import { checkoutService } from "../services/checkout.service";
import { notificationService } from "../services/notification.service";
import { orderService } from "../services/order.service";
import { paymentGateway } from "../services/paymentGateway.service";
import { returnExchangeService } from "../services/returnExchange.service";

afterEach(() => {
  mock.restoreAll();
});

const makeOrderDoc = (overrides?: Partial<Record<string, unknown>>) => {
  const orderId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  return {
    _id: orderId,
    orderNumber: "IC-2026-9001",
    userId,
    status: "created",
    totalPaise: 250000,
    items: [{ productId: new mongoose.Types.ObjectId(), variantId: new mongoose.Types.ObjectId(), quantity: 2 }],
    shippingAddress: { fullName: "Asha", phone: "9876543210" },
    statusHistory: [],
    payment: {
      method: "razorpay",
      status: "pending",
      currency: "INR",
      gatewayOrderId: "order_rzp_initial",
      gatewayOrderIds: ["order_rzp_initial"],
      gatewayPaymentId: "",
      refundedPaise: 0,
      refundIds: [] as string[],
      failedRefundIds: [] as string[],
      refundInProgress: false,
      refundLockAt: null as Date | null,
    },
    ...overrides,
  };
};

describe("Razorpay Payment Retry & Refund Reliability (P1-2 & P1-3)", () => {
  it("rejects retryOrderPayment for COD, return_requested, and verification_pending orders", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const orderId = new mongoose.Types.ObjectId().toString();

    // 1. COD retry rejection
    mock.method(orderDao, "findByUserAndId", async () =>
      makeOrderDoc({
        _id: orderId,
        payment: { method: "cod", status: "pending", refundedPaise: 0 },
      }) as never
    );
    await assert.rejects(
      () => checkoutService.retryOrderPayment(userId, orderId),
      (err: unknown) =>
        (err as { statusCode?: number; code?: string }).statusCode === 400 &&
        (err as { code?: string }).code === "PAYMENT_RETRY_NOT_ALLOWED"
    );

    // 2. return_requested retry rejection
    mock.restoreAll();
    mock.method(orderDao, "findByUserAndId", async () =>
      makeOrderDoc({
        _id: orderId,
        status: "return_requested",
        payment: { method: "razorpay", status: "failed", refundedPaise: 0 },
      }) as never
    );
    await assert.rejects(
      () => checkoutService.retryOrderPayment(userId, orderId),
      (err: unknown) =>
        (err as { statusCode?: number; code?: string }).statusCode === 400 &&
        (err as { code?: string }).code === "PAYMENT_RETRY_NOT_ALLOWED"
    );

    // 3. verification_pending retry protection
    mock.restoreAll();
    mock.method(orderDao, "findByUserAndId", async () =>
      makeOrderDoc({
        _id: orderId,
        status: "created",
        payment: { method: "razorpay", status: "verification_pending", refundedPaise: 0 },
      }) as never
    );
    await assert.rejects(
      () => checkoutService.retryOrderPayment(userId, orderId),
      (err: unknown) =>
        (err as { statusCode?: number; code?: string }).statusCode === 400 &&
        (err as { code?: string }).code === "PAYMENT_RETRY_NOT_ALLOWED"
    );
  });

  it("prevents concurrent retryOrderPayment requests and preserves previous gatewayOrderId", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const doc = makeOrderDoc({
      payment: {
        method: "razorpay",
        status: "failed",
        gatewayOrderId: "order_rzp_old",
        gatewayOrderIds: ["order_rzp_old"],
        refundedPaise: 0,
      },
    });

    mock.method(orderDao, "findByUserAndId", async () => ({
      ...doc,
      payment: { ...doc.payment },
    }) as never);
    mock.method(userDao, "findById", async () => ({
      _id: doc.userId,
      name: "Asha",
      email: "asha@example.com",
    }) as never);

    let gatewayCalls = 0;
    mock.method(paymentGateway, "createRazorpayOrder", async () => {
      gatewayCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { id: "order_rzp_new", amount: 250000, currency: "INR" } as never;
    });

    mock.method(
      Order,
      "findOneAndUpdate",
      (
        filter: Record<string, unknown>,
        update: {
          $set?: Record<string, unknown>;
          $addToSet?: { "payment.gatewayOrderIds"?: { $each: string[] } };
        }
      ) => ({
        exec: async () => {
          const allowed = filter["payment.status"];
          const current = doc.payment.status;
          const matchesLock =
            typeof allowed === "string"
              ? current === allowed
              : Array.isArray((allowed as { $in?: string[] })?.$in)
                ? (allowed as { $in: string[] }).$in.includes(current)
                : false;
          if (!matchesLock) {
            return null;
          }
          if (update.$set?.["payment.status"]) {
            doc.payment.status = String(update.$set["payment.status"]);
          }
          if (update.$set?.["payment.gatewayOrderId"]) {
            doc.payment.gatewayOrderId = String(update.$set["payment.gatewayOrderId"]);
          }
          const added = update.$addToSet?.["payment.gatewayOrderIds"]?.$each ?? [];
          for (const gid of added) {
            if (!doc.payment.gatewayOrderIds.includes(gid)) {
              doc.payment.gatewayOrderIds.push(gid);
            }
          }
          return { ...doc, payment: { ...doc.payment } };
        },
      }) as never
    );

    const results = await Promise.allSettled([
      checkoutService.retryOrderPayment(userId, doc._id.toString()),
      checkoutService.retryOrderPayment(userId, doc._id.toString()),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(gatewayCalls, 1);
    assert.equal(doc.payment.gatewayOrderId, "order_rzp_new");
    assert.deepEqual(doc.payment.gatewayOrderIds, ["order_rzp_old", "order_rzp_new"]);
  });

  it("correlates delayed payment.captured after retry and blocks payment.failed after paid", async () => {
    const doc = makeOrderDoc({
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: "order_rzp_new",
        gatewayOrderIds: ["order_rzp_old", "order_rzp_new"],
        gatewayPaymentId: "",
        refundedPaise: 0,
      },
    });

    const seenEvents = new Set<string>();
    mock.method(WebhookEvent, "create", async (input: { eventId: string }) => {
      if (seenEvents.has(input.eventId)) {
        const dupErr = Object.assign(new Error("Duplicate key"), { code: 11000 });
        throw dupErr;
      }
      seenEvents.add(input.eventId);
      return input as never;
    });
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);
    mock.method(notificationService, "notifyOrderStatusChanged", async () => undefined);
    mock.method(paymentGateway, "verifyWebhookSignature", () => true);
    const failNotifyMock = mock.method(notificationService, "notifyPaymentFailed", async () => undefined);

    mock.method(Order, "findOne", (query: Record<string, unknown>) => ({
      exec: async () => {
        const orList = (query.$or as Array<Record<string, string>> | undefined) ?? [];
        const matchedOrderId = orList.some(
          (clause) =>
            clause["payment.gatewayOrderId"] === doc.payment.gatewayOrderId ||
            doc.payment.gatewayOrderIds.includes(clause["payment.gatewayOrderIds"] ?? "")
        );
        if (!matchedOrderId) return null;
        if (
          query["payment.status"] &&
          (query["payment.status"] as { $nin?: string[] }).$nin?.includes(doc.payment.status)
        ) {
          return null;
        }
        return { ...doc, payment: { ...doc.payment } };
      },
    }) as never);

    mock.method(
      Order,
      "findOneAndUpdate",
      (filter: Record<string, unknown>, update: { $set?: Record<string, unknown> }) => ({
        exec: async () => {
          const nin = (filter["payment.status"] as { $nin?: string[] } | undefined)?.$nin ?? [];
          if (nin.includes(doc.payment.status)) {
            return null;
          }
          doc.payment.status = String(update.$set?.["payment.status"] ?? doc.payment.status);
          doc.payment.gatewayPaymentId = String(
            update.$set?.["payment.gatewayPaymentId"] ?? doc.payment.gatewayPaymentId
          );
          if (update.$set?.status) {
            doc.status = String(update.$set.status);
          }
          return { ...doc, payment: { ...doc.payment } };
        },
      }) as never
    );

    // Delayed capture arrives for the OLD gateway order ID
    const capturePayload = Buffer.from(
      JSON.stringify({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: "pay_delayed_old",
              order_id: "order_rzp_old",
              amount: 250000,
            },
          },
        },
      })
    );
    const captureRes = await checkoutService.processRazorpayWebhook({
      rawBody: capturePayload,
      signature: "sig_test",
      eventIdHeader: "evt_cap_old_1",
    });
    assert.equal(captureRes.received, true);
    assert.equal(doc.payment.status, "paid");
    assert.equal(doc.status, "paid");

    // Delayed payment.failed arrives AFTER successful payment -> must NOT overwrite paid!
    const failPayload = Buffer.from(
      JSON.stringify({
        event: "payment.failed",
        payload: {
          payment: {
            entity: {
              id: "pay_failed_new",
              order_id: "order_rzp_new",
              error_description: "Timeout",
            },
          },
        },
      })
    );
    await checkoutService.processRazorpayWebhook({
      rawBody: failPayload,
      signature: "sig_test",
      eventIdHeader: "evt_fail_late_1",
    });
    assert.equal(doc.payment.status, "paid");
    assert.equal(failNotifyMock.mock.callCount(), 0);
  });

  it("handles duplicate and out-of-order refund.failed / refund.processed webhooks accurately", async () => {
    const doc = makeOrderDoc({
      status: "paid",
      totalPaise: 200000,
      payment: {
        method: "razorpay",
        status: "paid",
        gatewayOrderId: "order_rzp_1",
        gatewayOrderIds: ["order_rzp_1"],
        gatewayPaymentId: "pay_rzp_1",
        refundedPaise: 0,
        refundIds: [],
        failedRefundIds: [],
        refundInProgress: false,
        refundLockAt: null,
      },
    });

    const seenEvents = new Set<string>();
    mock.method(WebhookEvent, "create", async (input: { eventId: string }) => {
      if (seenEvents.has(input.eventId)) {
        throw Object.assign(new Error("Duplicate"), { code: 11000 });
      }
      seenEvents.add(input.eventId);
      return input as never;
    });
    mock.method(notificationService, "notifyOrderRefunded", async () => undefined);
    mock.method(paymentGateway, "verifyWebhookSignature", () => true);
    mock.method(returnExchangeService, "handleRazorpayRefundWebhook", async () => ({
      matched: false,
    }));

    mock.method(Order, "findOne", () => ({
      exec: async () => ({ ...doc, payment: { ...doc.payment } }),
    }) as never);

    mock.method(
      Order,
      "findOneAndUpdate",
      (
        filter: Record<string, unknown>,
        update: {
          $set?: Record<string, unknown>;
          $addToSet?: { "payment.refundIds"?: string };
        }
      ) => ({
        exec: async () => {
          const neRefund = (filter["payment.refundIds"] as { $ne?: string } | undefined)?.$ne;
          const neFailed = (filter["payment.failedRefundIds"] as { $ne?: string } | undefined)?.$ne;
          if (neRefund && doc.payment.refundIds.includes(neRefund)) return null;
          if (neFailed && doc.payment.failedRefundIds.includes(neFailed)) return null;
          if (typeof update.$set?.["payment.refundedPaise"] === "number") {
            doc.payment.refundedPaise = update.$set["payment.refundedPaise"];
          }
          if (typeof update.$set?.["payment.status"] === "string") {
            doc.payment.status = update.$set["payment.status"];
          }
          if (update.$addToSet?.["payment.refundIds"]) {
            doc.payment.refundIds.push(update.$addToSet["payment.refundIds"]);
          }
          return { ...doc, payment: { ...doc.payment } };
        },
      }) as never
    );

    mock.method(
      Order,
      "updateOne",
      (
        _filter: unknown,
        update: {
          $set?: Record<string, unknown>;
          $addToSet?: { "payment.failedRefundIds"?: string };
          $pull?: { "payment.refundIds"?: string };
        }
      ) => ({
        exec: async () => {
          if (typeof update.$set?.["payment.refundedPaise"] === "number") {
            doc.payment.refundedPaise = update.$set["payment.refundedPaise"];
          }
          if (typeof update.$set?.["payment.status"] === "string") {
            doc.payment.status = update.$set["payment.status"];
          }
          if (update.$addToSet?.["payment.failedRefundIds"]) {
            doc.payment.failedRefundIds.push(update.$addToSet["payment.failedRefundIds"]);
          }
          if (update.$pull?.["payment.refundIds"]) {
            doc.payment.refundIds = doc.payment.refundIds.filter(
              (id) => id !== update.$pull?.["payment.refundIds"]
            );
          }
          return { modifiedCount: 1 };
        },
      }) as never
    );

    // 1. Out-of-order: refund.failed arrives BEFORE refund.processed for rfnd_fail_1
    await checkoutService.processRazorpayWebhook({
      rawBody: Buffer.from(
        JSON.stringify({
          event: "refund.failed",
          payload: {
            refund: { entity: { id: "rfnd_fail_1", payment_id: "pay_rzp_1", amount: 100000, status: "failed" } },
          },
        })
      ),
      signature: "sig_test",
      eventIdHeader: "evt_rfnd_fail_1",
    });
    assert.deepEqual(doc.payment.failedRefundIds, ["rfnd_fail_1"]);
    assert.equal(doc.payment.refundedPaise, 0);
    assert.equal(doc.payment.status, "paid");

    // Duplicate refund.failed is ignored
    const dupFail = await checkoutService.processRazorpayWebhook({
      rawBody: Buffer.from(
        JSON.stringify({
          event: "refund.failed",
          payload: {
            refund: { entity: { id: "rfnd_fail_1", payment_id: "pay_rzp_1", amount: 100000, status: "failed" } },
          },
        })
      ),
      signature: "sig_test",
      eventIdHeader: "evt_rfnd_fail_1",
    });
    assert.equal(dupFail.duplicate, true);

    // Stale refund.processed for rfnd_fail_1 arriving later must be ignored!
    await checkoutService.processRazorpayWebhook({
      rawBody: Buffer.from(
        JSON.stringify({
          event: "refund.processed",
          payload: {
            refund: { entity: { id: "rfnd_fail_1", payment_id: "pay_rzp_1", amount: 100000, status: "processed" } },
          },
        })
      ),
      signature: "sig_test",
      eventIdHeader: "evt_rfnd_proc_stale",
    });
    assert.equal(doc.payment.refundedPaise, 0);
    assert.equal(doc.payment.status, "paid");

    // 2. Valid partial refund processed, then duplicate refund.processed -> counted once
    await checkoutService.processRazorpayWebhook({
      rawBody: Buffer.from(
        JSON.stringify({
          event: "refund.processed",
          payload: {
            refund: { entity: { id: "rfnd_ok_1", payment_id: "pay_rzp_1", amount: 100000, status: "processed" } },
          },
        })
      ),
      signature: "sig_test",
      eventIdHeader: "evt_rfnd_ok_1",
    });
    assert.equal(doc.payment.refundedPaise, 100000);
    assert.equal(doc.payment.status, "partially_refunded");

    // Duplicate with different header eventId still guarded by refundIds
    await checkoutService.processRazorpayWebhook({
      rawBody: Buffer.from(
        JSON.stringify({
          event: "refund.processed",
          payload: {
            refund: { entity: { id: "rfnd_ok_1", payment_id: "pay_rzp_1", amount: 100000, status: "processed" } },
          },
        })
      ),
      signature: "sig_test",
      eventIdHeader: "evt_rfnd_ok_1_dup",
    });
    assert.equal(doc.payment.refundedPaise, 100000);
  });

  it("recovers stale refund locks and rejects concurrent refund requests", async () => {
    const adminId = new mongoose.Types.ObjectId().toString();
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const doc = makeOrderDoc({
      status: "paid",
      totalPaise: 200000,
      payment: {
        method: "razorpay",
        status: "paid",
        gatewayPaymentId: "pay_rzp_lock",
        refundedPaise: 0,
        refundIds: [],
        refundInProgress: true,
        refundLockAt: staleDate,
      },
    });

    mock.method(orderDao, "findById", async () => ({
      ...doc,
      payment: { ...doc.payment },
    }) as never);
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(notificationService, "notifyOrderRefunded", async () => undefined);
    mock.method(paymentGateway, "verifyWebhookSignature", () => true);
    mock.method(returnExchangeService, "handleRazorpayRefundWebhook", async () => ({
      matched: false,
    }));

    let gatewayRefunds = 0;
    mock.method(paymentGateway, "refund", async () => {
      gatewayRefunds += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { refundId: "rfnd_lock_ok", status: "processed" };
    });

    mock.method(
      Order,
      "findOneAndUpdate",
      (filter: Record<string, unknown>, update: { $set?: Record<string, unknown> }) => {
        const run = async () => {
          // Lock acquisition filter
          if (Array.isArray(filter.$or)) {
            const cutoff = (filter.$or[1] as { "payment.refundLockAt"?: { $lt: Date } })?.[
              "payment.refundLockAt"
            ]?.$lt;
            const unlocked = !doc.payment.refundInProgress;
            const stale = Boolean(
              doc.payment.refundInProgress &&
                doc.payment.refundLockAt &&
                cutoff &&
                doc.payment.refundLockAt < cutoff
            );
            if (!unlocked && !stale) return null;
            doc.payment.refundInProgress = true;
            doc.payment.refundLockAt = new Date();
            return { ...doc, payment: { ...doc.payment } };
          }

          // Finalize refund update
          doc.payment.refundedPaise = Number(update.$set?.["payment.refundedPaise"] ?? 0);
          doc.payment.status = String(update.$set?.["payment.status"] ?? doc.payment.status);
          doc.payment.refundInProgress = false;
          doc.payment.refundLockAt = null;
          return { ...doc, payment: { ...doc.payment } };
        };
        const chain = {
          populate: () => chain,
          exec: run,
          then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
            run().then(resolve, reject),
        };
        return chain as never;
      }
    );

    const results = await Promise.allSettled([
      orderService.recordRefund(
        doc._id.toString(),
        { amountPaise: 200000, reason: "Customer cancelled" },
        { adminId, ip: "127.0.0.1" }
      ),
      orderService.recordRefund(
        doc._id.toString(),
        { amountPaise: 200000, reason: "Duplicate click" },
        { adminId, ip: "127.0.0.1" }
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(gatewayRefunds, 1);
    assert.equal(doc.payment.refundedPaise, 200000);
    assert.equal(doc.payment.status, "refunded");
    assert.equal(doc.payment.refundInProgress, false);
  });
});
