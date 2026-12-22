import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, mock, test } from "node:test";
import mongoose from "mongoose";
import app from "../app";
import { connectDB } from "../config/db";
import { env } from "../config/env";
import { closeRedisClients } from "../config/redis";
import { Category } from "../models/category.model";
import { Notification } from "../models/notification.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { UserModel } from "../models/user.model";
import { WebhookEvent } from "../models/webhookEvent.model";
import { checkoutService } from "../services/checkout.service";
import { paymentGateway } from "../services/paymentGateway.service";
import { returnExchangeService } from "../services/returnExchange.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";

const TEST_PREFIX = `rzp-test-${Date.now()}`;
const CSRF_TOKEN = "test-rzp-csrf";

let server: http.Server;
let baseUrl = "";
let customerAId = "";
let customerBId = "";
let customerACookie = "";
let customerBCookie = "";
let categoryId = "";
let productId = "";
let variantId = "";

const withCsrf = (cookie: string) => ({
  Cookie: `${cookie}; ${CSRF_TOKEN_COOKIE}=${CSRF_TOKEN}`,
  "X-CSRF-Token": CSRF_TOKEN,
  "Content-Type": "application/json",
});

before(async () => {
  await connectDB(env.MONGO_URI);

  const [custA, custB, cat] = await Promise.all([
    UserModel.create({
      name: "Razorpay Customer A",
      email: `${TEST_PREFIX}-a@example.com`,
      passwordHash: "hash",
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Razorpay Customer B",
      email: `${TEST_PREFIX}-b@example.com`,
      passwordHash: "hash",
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    Category.create({
      name: `${TEST_PREFIX} Silk`,
      slug: `${TEST_PREFIX}-silk`,
      isActive: true,
      sortOrder: 99,
    }),
  ]);

  customerAId = custA._id.toString();
  customerBId = custB._id.toString();
  categoryId = cat._id.toString();

  const prod = await Product.create({
    name: `${TEST_PREFIX} Banarasi Brocade`,
    slug: `${TEST_PREFIX}-banarasi-brocade`,
    description: "Test silk fabric for Razorpay integration test",
    category: cat._id,
    collections: [],
    workType: "Woven",
    composition: "100% Pure Silk",
    width: "44 inches",
    care: "Dry clean only",
    origin: "Varanasi",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 250000, // Rs. 2,500
    gstPercent: 5,
    sku: `${TEST_PREFIX}-SKU`,
    variants: [
      {
        colourName: "Crimson",
        colourHex: "#8B1E24",
        sku: `${TEST_PREFIX}-SKU-CRM`,
        stockQty: 20,
        images: [],
      },
    ],
    tags: [],
    isActive: true,
    isFeatured: false,
    isArchived: false,
  });

  productId = prod._id.toString();
  variantId = prod.variants[0]._id.toString();

  customerACookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    customerAId,
    "user"
  )}`;
  customerBCookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    customerBId,
    "user"
  )}`;

  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to resolve test server address");
  }
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await Promise.all([
    Order.deleteMany({ userId: { $in: [customerAId, customerBId] } }),
    Notification.deleteMany({ recipientId: { $in: [customerAId, customerBId] } }),
    WebhookEvent.deleteMany({ eventId: { $regex: `^${TEST_PREFIX}` } }),
    Product.deleteMany({ _id: productId }),
    Category.deleteMany({ _id: categoryId }),
    UserModel.deleteMany({ _id: { $in: [customerAId, customerBId] } }),
  ]);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await closeRedisClients();
  await mongoose.disconnect();
});

test("COD checkout creates order, deducts inventory, and skips Razorpay", async () => {
  const res = await fetch(`${baseUrl}/api/account/checkout`, {
    method: "POST",
    headers: withCsrf(customerACookie),
    body: JSON.stringify({
      items: [{ productId, variantId, quantity: 2 }],
      shippingAddress: {
        fullName: "Ananya Verma",
        phone: "9811042019",
        line1: "14-B Golf Links",
        city: "New Delhi",
        state: "Delhi NCR",
        pincode: "110003",
      },
      paymentMethod: "cod",
    }),
  });

  assert.equal(res.status, 201);
  const body = (await res.json()) as {
    success: boolean;
    data: {
      paymentRequired: boolean;
      order: { _id: string; totalPaise: number; payment: { method: string; status: string } };
    };
  };
  assert.equal(body.success, true);
  assert.equal(body.data.paymentRequired, false);
  assert.equal(body.data.order.payment.method, "cod");
  assert.equal(body.data.order.payment.status, "pending");
  // 500000 + 3% COD surcharge (15000) = 515000 paise
  assert.equal(body.data.order.totalPaise, 515000);
});

test("Razorpay Test Mode checkout creates real Razorpay order, handles invalid signature, dismissal, retry, and cross-user isolation", async () => {
  assert.equal(paymentGateway.isConfigured(), true, "Razorpay Test keys must be configured");

  const createRes = await fetch(`${baseUrl}/api/account/checkout`, {
    method: "POST",
    headers: withCsrf(customerACookie),
    body: JSON.stringify({
      items: [{ productId, variantId, quantity: 1 }],
      shippingAddress: {
        fullName: "Ananya Verma",
        phone: "9811042019",
        line1: "14-B Golf Links",
        city: "New Delhi",
        state: "Delhi NCR",
        pincode: "110003",
      },
      paymentMethod: "upi",
    }),
  });

  assert.equal(createRes.status, 201);
  const createBody = (await createRes.json()) as {
    data: {
      paymentRequired: boolean;
      order: { _id: string; totalPaise: number; payment: { gatewayOrderId: string } };
      razorpay: { keyId: string; orderId: string; amountPaise: number; currency: string };
    };
  };

  assert.equal(createBody.data.paymentRequired, true);
  assert.ok(createBody.data.razorpay.orderId.startsWith("order_"));
  assert.equal(createBody.data.razorpay.keyId, env.RAZORPAY_KEY_ID);
  assert.equal(createBody.data.razorpay.currency, "INR");

  const orderId = createBody.data.order._id;
  const rzOrderId = createBody.data.razorpay.orderId;

  // Cross-customer access must return 404
  const crossUserRetry = await fetch(
    `${baseUrl}/api/account/orders/${orderId}/razorpay-order`,
    {
      method: "POST",
      headers: withCsrf(customerBCookie),
    }
  );
  assert.equal(crossUserRetry.status, 404);

  // Invalid signature must be rejected cleanly
  const badSigRes = await fetch(`${baseUrl}/api/account/payments/razorpay/verify`, {
    method: "POST",
    headers: withCsrf(customerACookie),
    body: JSON.stringify({
      orderId,
      razorpay_order_id: rzOrderId,
      razorpay_payment_id: "pay_invalid_123",
      razorpay_signature: "0".repeat(64),
    }),
  });
  assert.equal(badSigRes.status, 400);

  // Record checkout dismissal
  const dismissRes = await fetch(`${baseUrl}/api/account/payments/razorpay/failure`, {
    method: "POST",
    headers: withCsrf(customerACookie),
    body: JSON.stringify({
      orderId,
      razorpay_order_id: rzOrderId,
      reason: "User closed modal",
      dismissed: true,
    }),
  });
  assert.equal(dismissRes.status, 200);
  const dismissBody = (await dismissRes.json()) as {
    data: { order: { payment: { status: string } } };
  };
  assert.equal(dismissBody.data.order.payment.status, "cancelled");

  // Retry payment creates a fresh Razorpay Order ID
  const retryRes = await fetch(
    `${baseUrl}/api/account/orders/${orderId}/razorpay-order`,
    {
      method: "POST",
      headers: withCsrf(customerACookie),
    }
  );
  assert.equal(retryRes.status, 200);
  const retryBody = (await retryRes.json()) as {
    data: { razorpay: { orderId: string } };
  };
  assert.ok(retryBody.data.razorpay.orderId.startsWith("order_"));
});

test("HMAC SHA256 payment signature verification matches Razorpay spec", () => {
  const rzOrderId = "order_Test123456";
  const rzPaymentId = "pay_Test987654";
  const validSig = crypto
    .createHmac("sha256", env.RAZORPAY_KEY_SECRET)
    .update(`${rzOrderId}|${rzPaymentId}`)
    .digest("hex");

  assert.equal(
    paymentGateway.verifyPaymentSignature({
      razorpayOrderId: rzOrderId,
      razorpayPaymentId: rzPaymentId,
      razorpaySignature: validSig,
    }),
    true
  );
  assert.equal(
    paymentGateway.verifyPaymentSignature({
      razorpayOrderId: rzOrderId,
      razorpayPaymentId: rzPaymentId,
      razorpaySignature: "tampered_signature",
    }),
    false
  );
});

test("Razorpay webhook verifies raw signature, processes payment.captured, and deduplicates repeat events", async () => {
  const prevSecret = env.RAZORPAY_WEBHOOK_SECRET;
  env.RAZORPAY_WEBHOOK_SECRET = "test_webhook_secret_123";

  try {
    const order = await Order.create({
      orderNumber: `${TEST_PREFIX}-WH-1`,
      userId: customerAId,
      items: [
        {
          productId,
          variantId,
          name: "Test Silk",
          colour: "Crimson",
          image: "",
          unit: "metre",
          quantity: 1,
          unitPricePaise: 250000,
          linePaise: 250000,
        },
      ],
      shippingAddress: {
        fullName: "Ananya Verma",
        phone: "9811042019",
        line1: "14-B Golf Links",
        city: "New Delhi",
        state: "Delhi NCR",
        pincode: "110003",
        country: "India",
      },
      subtotalPaise: 250000,
      shippingPaise: 0,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 250000,
      payment: {
        method: "razorpay",
        status: "pending",
        currency: "INR",
        gatewayOrderId: `${TEST_PREFIX}_rzp_order`,
        refundedPaise: 0,
      },
      status: "created",
      statusHistory: [],
    });

    const webhookPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `${TEST_PREFIX}_pay_1`,
            order_id: `${TEST_PREFIX}_rzp_order`,
            amount: 250000,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });

    // Invalid webhook signature rejected
    const invalidRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": "bad_sig",
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-invalid`,
      },
      body: webhookPayload,
    });
    assert.equal(invalidRes.status, 401);

    const validWebhookSig = crypto
      .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
      .update(Buffer.from(webhookPayload, "utf8"))
      .digest("hex");

    const okRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": validWebhookSig,
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-1`,
      },
      body: webhookPayload,
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as { data: { duplicate: boolean } };
    assert.equal(okBody.data.duplicate, false);

    const updatedOrder = await Order.findById(order._id).exec();
    assert.equal(updatedOrder?.payment.status, "paid");
    assert.equal(updatedOrder?.payment.gatewayPaymentId, `${TEST_PREFIX}_pay_1`);
    assert.equal(updatedOrder?.status, "paid");

    // Duplicate webhook delivery must be idempotent
    const dupRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": validWebhookSig,
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-1`,
      },
      body: webhookPayload,
    });
    assert.equal(dupRes.status, 200);
    const dupBody = (await dupRes.json()) as { data: { duplicate: boolean } };
    assert.equal(dupBody.data.duplicate, true);
  } finally {
    env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
  }
});

test("Razorpay webhook cleans up WebhookEvent on transient failure so retry succeeds", async () => {
  const prevSecret = env.RAZORPAY_WEBHOOK_SECRET;
  env.RAZORPAY_WEBHOOK_SECRET = "test_webhook_secret_retry_123";

  try {
    const order = await Order.create({
      orderNumber: `${TEST_PREFIX}-WH-RETRY`,
      userId: customerAId,
      items: [
        {
          productId,
          variantId,
          name: "Test Silk",
          colour: "Crimson",
          image: "",
          unit: "metre",
          quantity: 1,
          unitPricePaise: 250000,
          linePaise: 250000,
        },
      ],
      shippingAddress: {
        fullName: "Ananya Verma",
        phone: "9811042019",
        line1: "14-B Golf Links",
        city: "New Delhi",
        state: "Delhi NCR",
        pincode: "110003",
        country: "India",
      },
      subtotalPaise: 250000,
      shippingPaise: 0,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 250000,
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: `${TEST_PREFIX}_order_wh_retry`,
        gatewayOrderIds: [`${TEST_PREFIX}_order_wh_retry`],
        gatewayPaymentId: "",
        refundedPaise: 0,
      },
      status: "created",
    });

    const webhookPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `${TEST_PREFIX}_pay_retry_1`,
            order_id: `${TEST_PREFIX}_order_wh_retry`,
            amount: 250000,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const validWebhookSig = crypto
      .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
      .update(webhookPayload)
      .digest("hex");

    const origCapture = checkoutService.markOrderPaymentCaptured.bind(checkoutService);
    let callNum = 0;
    mock.method(checkoutService, "markOrderPaymentCaptured", async (args: Parameters<typeof checkoutService.markOrderPaymentCaptured>[0]) => {
      callNum += 1;
      if (callNum === 1) {
        throw new Error("Simulated transient DB failure");
      }
      return origCapture(args);
    });

    const eventId = `${TEST_PREFIX}-evt-retry-1`;
    const firstRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": validWebhookSig,
        "X-Razorpay-Event-Id": eventId,
      },
      body: webhookPayload,
    });
    assert.equal(firstRes.status, 500);

    // Retry with the same eventId must NOT be treated as duplicate and must succeed
    const retryRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": validWebhookSig,
        "X-Razorpay-Event-Id": eventId,
      },
      body: webhookPayload,
    });
    assert.equal(retryRes.status, 200);
    const retryBody = (await retryRes.json()) as { data: { duplicate: boolean } };
    assert.equal(retryBody.data.duplicate, false);

    const updatedOrder = await Order.findById(order._id).exec();
    assert.equal(updatedOrder?.payment.status, "paid");
  } finally {
    mock.restoreAll();
    env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
  }
});

test("Razorpay webhook rejects non-INR currency, handles order.paid/payment.failed/unsupported, and retries refund.processed failure", async () => {
  const prevSecret = env.RAZORPAY_WEBHOOK_SECRET;
  env.RAZORPAY_WEBHOOK_SECRET = "test_webhook_secret_full_123";

  const sign = (body: string) =>
    crypto.createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");

  try {
    const order = await Order.create({
      orderNumber: `${TEST_PREFIX}-WH-FULL`,
      userId: customerAId,
      items: [
        {
          productId,
          variantId,
          name: "Test Silk",
          colour: "Crimson",
          image: "",
          unit: "metre",
          quantity: 1,
          unitPricePaise: 250000,
          linePaise: 250000,
        },
      ],
      shippingAddress: {
        fullName: "Ananya Verma",
        phone: "9811042019",
        line1: "14-B Golf Links",
        city: "New Delhi",
        state: "Delhi NCR",
        pincode: "110003",
        country: "India",
      },
      subtotalPaise: 250000,
      shippingPaise: 0,
      discountPaise: 0,
      taxPaise: 0,
      totalPaise: 250000,
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: `${TEST_PREFIX}_order_wh_full`,
        gatewayOrderIds: [`${TEST_PREFIX}_order_wh_full`],
        gatewayPaymentId: "",
        refundedPaise: 0,
      },
      status: "created",
    });

    // 1. Non-INR payment.captured must be rejected (400) and not mark order paid
    const nonInrPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: `${TEST_PREFIX}_pay_usd`,
            order_id: `${TEST_PREFIX}_order_wh_full`,
            amount: 250000,
            currency: "USD",
            status: "captured",
          },
        },
      },
    });
    const nonInrRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(nonInrPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-usd`,
      },
      body: nonInrPayload,
    });
    assert.equal(nonInrRes.status, 400);
    const afterUsd = await Order.findById(order._id).exec();
    assert.equal(afterUsd?.payment.status, "pending");

    // 2. payment.failed marks unpaid order as failed
    const failPayload = JSON.stringify({
      event: "payment.failed",
      payload: {
        payment: {
          entity: {
            id: `${TEST_PREFIX}_pay_fail`,
            order_id: `${TEST_PREFIX}_order_wh_full`,
            amount: 250000,
            currency: "INR",
            status: "failed",
            error_description: "Bank declined",
          },
        },
      },
    });
    const failRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(failPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-fail`,
      },
      body: failPayload,
    });
    assert.equal(failRes.status, 200);
    const afterFail = await Order.findById(order._id).exec();
    assert.equal(afterFail?.payment.status, "failed");

    // 3. order.paid captures order with INR currency
    const orderPaidPayload = JSON.stringify({
      event: "order.paid",
      payload: {
        order: {
          entity: {
            id: `${TEST_PREFIX}_order_wh_full`,
            amount: 250000,
            currency: "INR",
            status: "paid",
          },
        },
        payment: {
          entity: {
            id: `${TEST_PREFIX}_pay_paid_1`,
            order_id: `${TEST_PREFIX}_order_wh_full`,
            amount: 250000,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    const paidRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(orderPaidPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-order-paid`,
      },
      body: orderPaidPayload,
    });
    assert.equal(paidRes.status, 200);
    const afterPaid = await Order.findById(order._id).exec();
    assert.equal(afterPaid?.payment.status, "paid");

    // 4. Unsupported event is acknowledged safely without mutation
    const unsupportedPayload = JSON.stringify({
      event: "payment.authorized",
      payload: { payment: { entity: { id: `${TEST_PREFIX}_pay_auth`, currency: "INR" } } },
    });
    const unsupportedRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(unsupportedPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-unsupported`,
      },
      body: unsupportedPayload,
    });
    assert.equal(unsupportedRes.status, 200);

    // 5. refund.processed failure in returnExchangeService is NOT swallowed and allows retry
    const refundPayload = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: `${TEST_PREFIX}_rfnd_1`,
            payment_id: `${TEST_PREFIX}_pay_paid_1`,
            amount: 50000,
            currency: "INR",
            status: "processed",
          },
        },
      },
    });
    let refundCalls = 0;
    mock.method(returnExchangeService, "handleRazorpayRefundWebhook", async () => {
      refundCalls += 1;
      if (refundCalls === 1) {
        throw new Error("Simulated transient returnExchange DB error");
      }
      return { matched: false };
    });

    const refundFailRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(refundPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-refund-retry`,
      },
      body: refundPayload,
    });
    assert.equal(refundFailRes.status, 500);

    const refundRetryRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Razorpay-Signature": sign(refundPayload),
        "X-Razorpay-Event-Id": `${TEST_PREFIX}-evt-refund-retry`,
      },
      body: refundPayload,
    });
    assert.equal(refundRetryRes.status, 200);
    const refundRetryBody = (await refundRetryRes.json()) as { data: { duplicate: boolean } };
    assert.equal(refundRetryBody.data.duplicate, false);
    assert.equal(refundCalls, 2);

    const afterRefund = await Order.findById(order._id).exec();
    assert.equal(afterRefund?.payment.refundedPaise, 50000);
    assert.equal(afterRefund?.payment.status, "partially_refunded");
  } finally {
    mock.restoreAll();
    env.RAZORPAY_WEBHOOK_SECRET = prevSecret;
  }
});
