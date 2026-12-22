import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import app from "../app";
import { connectDB } from "../config/db";
import { env } from "../config/env";
import { closeRedisClients } from "../config/redis";
import { adminDashboardDao } from "../dao/adminDashboard.dao";
import { auditLogDao } from "../dao/auditLog.dao";
import { Category } from "../models/category.model";
import { Coupon } from "../models/coupon.model";
import { Notification } from "../models/notification.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { UserModel } from "../models/user.model";
import { WebhookEvent } from "../models/webhookEvent.model";
import { accountService } from "../services/account.service";
import { adminAccountService } from "../services/adminAccount.service";
import { catalogueService } from "../services/catalogue.service";
import { checkoutService } from "../services/checkout.service";
import { escapeCsv, orderService } from "../services/order.service";
import { paymentGateway } from "../services/paymentGateway.service";
import { setResendClientForTests } from "../services/mailer.service";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import { sanitizeContentBody } from "../utils/sanitizeContent";

const TEST_PREFIX = `p12-fix-${Date.now()}`;
const CSRF_TOKEN = "test-p12-csrf";

let server: http.Server;
let baseUrl = "";
let adminId = "";
let customerAId = "";
let customerBId = "";
let heavyCustomerId = "";
let adminCookie = "";
let categoryId = "";
let productId = "";
let variantId = "";

const withCsrf = (cookie: string) => ({
  Cookie: `${cookie}; ${CSRF_TOKEN_COOKIE}=${CSRF_TOKEN}`,
  "X-CSRF-Token": CSRF_TOKEN,
  "Content-Type": "application/json",
});

before(async () => {
  setResendClientForTests({
    emails: {
      send: async () => ({ data: { id: "test_email_id" }, error: null }),
    },
  } as never);
  await connectDB(env.MONGO_URI);

  const pwdHash = await bcrypt.hash("AdminPass@123", 10);
  const [adminUser, custA, custB, heavyCust, cat] = await Promise.all([
    UserModel.create({
      name: "Phase12 Admin",
      email: `${TEST_PREFIX}-admin@example.com`,
      passwordHash: pwdHash,
      role: "admin",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Phase12 Customer A",
      email: `${TEST_PREFIX}-a@example.com`,
      passwordHash: pwdHash,
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Phase12 Customer B",
      email: `${TEST_PREFIX}-b@example.com`,
      passwordHash: pwdHash,
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    UserModel.create({
      name: "Heavy Order Customer",
      email: `${TEST_PREFIX}-heavy@example.com`,
      passwordHash: pwdHash,
      role: "user",
      emailVerified: true,
      isActive: true,
    }),
    Category.create({
      name: `${TEST_PREFIX} Silk`,
      slug: `${TEST_PREFIX}-silk`,
      isActive: true,
      sortOrder: 1,
    }),
  ]);

  adminId = adminUser._id.toString();
  customerAId = custA._id.toString();
  customerBId = custB._id.toString();
  heavyCustomerId = heavyCust._id.toString();
  categoryId = cat._id.toString();

  const prod = await Product.create({
    name: `${TEST_PREFIX} Chanderi Silk`,
    slug: `${TEST_PREFIX}-chanderi-silk`,
    description: "Test fabric",
    category: cat._id,
    collections: [],
    workType: "Woven",
    composition: "Silk Cotton",
    width: "44 inches",
    care: "Dry clean",
    origin: "Chanderi",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 100000, // Rs. 1000
    gstPercent: 5,
    sku: `${TEST_PREFIX}-SKU`,
    variants: [
      {
        colourName: "Ivory",
        colourHex: "#FFFFF0",
        sku: `${TEST_PREFIX}-SKU-IVR`,
        stockQty: 50,
        images: [
          {
            url: "https://res.cloudinary.com/demo/image/upload/v1/sample1.jpg",
            publicId: `${TEST_PREFIX}/sample1`,
          },
          {
            url: "https://res.cloudinary.com/demo/image/upload/v1/sample2.jpg",
            publicId: `${TEST_PREFIX}/sample2`,
          },
        ],
      },
    ],
    tags: [],
    isActive: true,
    isFeatured: false,
    isArchived: false,
  });

  productId = prod._id.toString();
  variantId = prod.variants[0]._id.toString();

  adminCookie = `${ACCESS_TOKEN_COOKIE}=${tokenService.signAccessToken(
    adminId,
    "admin"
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
    Order.deleteMany({
      userId: { $in: [customerAId, customerBId, heavyCustomerId] },
    }),
    Coupon.deleteMany({ code: { $regex: `^${TEST_PREFIX.toUpperCase()}` } }),
    Notification.deleteMany({ eventId: { $regex: `^${TEST_PREFIX}` } }),
    WebhookEvent.deleteMany({ eventId: { $regex: `^${TEST_PREFIX}` } }),
    Product.deleteMany({ sku: { $regex: `^${TEST_PREFIX}` } }),
    Category.deleteMany({ _id: categoryId }),
    UserModel.deleteMany({
      _id: { $in: [adminId, customerAId, customerBId, heavyCustomerId] },
    }),
  ]);
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  await closeRedisClients();
  await mongoose.disconnect();
});

test("1. Concurrent refunds are locked and multiple partial refunds + webhooks never double-count", async () => {
  const order = await Order.create({
    orderNumber: `${TEST_PREFIX}-REF-1`,
    userId: customerAId,
    items: [
      {
        productId,
        variantId,
        name: "Test Fabric",
        colour: "Ivory",
        image: "",
        unit: "metre",
        quantity: 1,
        unitPricePaise: 100000,
        linePaise: 100000,
      },
    ],
    shippingAddress: {
      fullName: "=cmd|'/C calc'!A0",
      phone: "9811042019",
      line1: " +SUM(1,1)",
      city: "New Delhi",
      state: "Delhi NCR",
      pincode: "110003",
      country: "India",
    },
    subtotalPaise: 100000,
    shippingPaise: 0,
    discountPaise: 0,
    taxPaise: 0,
    totalPaise: 100000,
    payment: {
      method: "upi",
      status: "paid",
      currency: "INR",
      gatewayOrderId: `${TEST_PREFIX}_ord_ref`,
      gatewayPaymentId: `${TEST_PREFIX}_pay_ref`,
      refundedPaise: 0,
      refundIds: [],
    },
    status: "paid",
    statusHistory: [],
  });

  // Mock paymentGateway.refund temporarily for deterministic concurrency test
  const origRefund = paymentGateway.refund.bind(paymentGateway);
  let refundCounter = 0;
  paymentGateway.refund = async () => {
    await new Promise((r) => setTimeout(r, 40));
    refundCounter += 1;
    return {
      refundId: `${TEST_PREFIX}_rfnd_${refundCounter}`,
      status: "processed",
      isPlaceholder: false,
    };
  };

  try {
    const [r1, r2] = await Promise.allSettled([
      orderService.recordRefund(
        order._id.toString(),
        { amountPaise: 60000, reason: "Partial 1" },
        { adminId, ip: "127.0.0.1" }
      ),
      orderService.recordRefund(
        order._id.toString(),
        { amountPaise: 60000, reason: "Concurrent duplicate" },
        { adminId, ip: "127.0.0.1" }
      ),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(refundCounter, 1);

    // Second legitimate partial refund (remaining 40000 paise)
    const second = await orderService.recordRefund(
      order._id.toString(),
      { amountPaise: 40000, reason: "Partial 2" },
      { adminId, ip: "127.0.0.1" }
    );
    assert.equal(second.order.payment.refundedPaise, 100000);
    assert.equal(second.order.payment.status, "refunded");
    assert.equal(second.order.payment.refundIds?.length, 2);

    // Out-of-order / delayed webhook for the FIRST refund must NOT double-count or regress status
    const prevWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = "test_wh_secret";
    try {
      const payload = JSON.stringify({
        event: "refund.processed",
        payload: {
          refund: {
            entity: {
              id: `${TEST_PREFIX}_rfnd_1`,
              payment_id: `${TEST_PREFIX}_pay_ref`,
              amount: 60000,
              status: "processed",
            },
          },
        },
      });
      const sig = crypto
        .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
        .update(Buffer.from(payload, "utf8"))
        .digest("hex");

      const whRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Razorpay-Signature": sig,
          "X-Razorpay-Event-Id": `${TEST_PREFIX}-wh-rfnd-1`,
        },
        body: payload,
      });
      assert.equal(whRes.status, 200);
      const afterWh = await Order.findById(order._id).exec();
      assert.equal(afterWh?.payment.refundedPaise, 100000);
      assert.equal(afterWh?.payment.status, "refunded");
    } finally {
      env.RAZORPAY_WEBHOOK_SECRET = prevWebhookSecret;
    }
  } finally {
    paymentGateway.refund = origRefund;
  }
});

test("2. Coupons enforce perUserLimit, atomic global usageLimit, and rollback on cancel", async () => {
  const code = `${TEST_PREFIX.toUpperCase()}_LIM`;
  await Coupon.create({
    code,
    type: "flat",
    value: 10000, // Rs. 100
    minOrderPaise: 50000,
    usageLimit: 2,
    perUserLimit: 1,
    usedCount: 0,
    isActive: true,
  });

  // Customer A places first COD order with coupon
  const first = await checkoutService.createCheckoutOrder(customerAId, {
    items: [{ productId, variantId, quantity: 1 }],
    shippingAddress: {
      fullName: "Customer A",
      phone: "9811042019",
      line1: "14-B Golf Links",
      line2: "",
      city: "New Delhi",
      state: "Delhi NCR",
      pincode: "110003",
      country: "India",
    },
    paymentMethod: "cod",
    couponCode: code,
  });
  assert.equal(first.order.couponCode, code);

  // Customer A second attempt must fail perUserLimit
  await assert.rejects(
    () =>
      checkoutService.createCheckoutOrder(customerAId, {
        items: [{ productId, variantId, quantity: 1 }],
        shippingAddress: {
          fullName: "Customer A",
          phone: "9811042019",
          line1: "14-B Golf Links",
          line2: "",
          city: "New Delhi",
          state: "Delhi NCR",
          pincode: "110003",
          country: "India",
        },
        paymentMethod: "cod",
        couponCode: code,
      }),
    (err: { code?: string }) => err.code === "COUPON_USER_LIMIT"
  );

  // Customer A cancels order -> usedCount rolls back to 0
  await accountService.cancelOrder(customerAId, first.order._id.toString(), {
    reason: "Changed mind",
  });
  const couponAfterCancel = await Coupon.findOne({ code }).exec();
  assert.equal(couponAfterCancel?.usedCount, 0);

  // Admin coupon list filter `isActive=true|false` works
  const activeRes = await fetch(
    `${baseUrl}/api/admin/coupons?search=${encodeURIComponent(code)}&isActive=true`,
    { headers: { Cookie: adminCookie } }
  );
  assert.equal(activeRes.status, 200);
  const activeJson = (await activeRes.json()) as { items: Array<{ code: string }> };
  assert.equal(activeJson.items.length, 1);

  const inactiveRes = await fetch(
    `${baseUrl}/api/admin/coupons?search=${encodeURIComponent(code)}&isActive=false`,
    { headers: { Cookie: adminCookie } }
  );
  const inactiveJson = (await inactiveRes.json()) as { items: Array<{ code: string }> };
  assert.equal(inactiveJson.items.length, 0);
});

test("3. Notification controller handles ?since without page/limit and ?unreadOnly=false", async () => {
  const beforeIso = new Date(Date.now() - 50).toISOString();
  await Notification.create({
    recipientType: "admin",
    recipientId: null,
    type: "order.created",
    title: "Read admin notif",
    message: "Already read",
    entityType: "order",
    entityId: "ord-read",
    isRead: true,
    eventId: `${TEST_PREFIX}:admin-read`,
  });

  const sinceRes = await fetch(
    `${baseUrl}/api/admin/notifications?since=${encodeURIComponent(beforeIso)}&unreadOnly=false`,
    { headers: { Cookie: adminCookie } }
  );
  assert.equal(sinceRes.status, 200);
  const body = (await sinceRes.json()) as {
    data: {
      items: Array<{ eventId: string }>;
      pagination: { page: number; limit: number; totalPages: number };
    };
  };
  assert.equal(typeof body.data.pagination.page, "number");
  assert.equal(typeof body.data.pagination.limit, "number");
  assert.equal(typeof body.data.pagination.totalPages, "number");
  assert.ok(
    body.data.items.some((i) => i.eventId === `${TEST_PREFIX}:admin-read`),
    "Read notification must be returned when unreadOnly=false"
  );
});

test("4. Dashboard revenue excludes fully refunded orders and subtracts partial refunds", async () => {
  const now = new Date();
  const baseOrder = {
    userId: customerBId,
    items: [
      {
        productId: new mongoose.Types.ObjectId(productId),
        variantId: new mongoose.Types.ObjectId(variantId),
        name: `${TEST_PREFIX} Chanderi Silk`,
        colour: "Ivory",
        image: "",
        unit: "metre" as const,
        quantity: 1,
        unitPricePaise: 100000,
        linePaise: 100000,
      },
    ],
    shippingAddress: {
      fullName: "Rev Test",
      phone: "9811042019",
      line1: "Line 1",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
      country: "India",
    },
    subtotalPaise: 100000,
    shippingPaise: 0,
    discountPaise: 0,
    taxPaise: 0,
    totalPaise: 100000,
    status: "paid" as const,
    statusHistory: [],
  };

  const [fullRef, partRef] = await Promise.all([
    Order.create({
      ...baseOrder,
      orderNumber: `${TEST_PREFIX}-REV-FULL`,
      payment: {
        method: "upi" as const,
        status: "refunded" as const,
        refundedPaise: 100000,
      },
      createdAt: now,
    }),
    Order.create({
      ...baseOrder,
      orderNumber: `${TEST_PREFIX}-REV-PART`,
      payment: {
        method: "upi" as const,
        status: "partially_refunded" as const,
        refundedPaise: 30000,
      },
      createdAt: now,
    }),
  ]);

  const series = await adminDashboardDao.getDailySalesSince(
    new Date(now.getTime() - 60_000)
  );
  // Note: series covers all today's orders in DB, so verify at minimum our partial order contributed 70,000 and fullRef was excluded
  const totalDayRevenue = series.reduce((s, d) => s + d.revenuePaise, 0);
  assert.ok(totalDayRevenue >= 70000);

  const topFabrics = await adminDashboardDao.getTopSellingFabrics(20);
  const ourFabric = topFabrics.find((f) => f.productId === productId);
  assert.ok(ourFabric);
  // Our product had: customerA COD order (created, excluded), heavyCust orders (none yet), fullRef (excluded), partRef (70000)
  assert.equal(ourFabric.revenuePaise, 70000);

  await Order.deleteMany({
    _id: { $in: [fullRef._id, partRef._id] },
  });
});

test("5. Product duplication preserves multiple variant image URLs and publicIds", async () => {
  const duplicated = await catalogueService.duplicateProduct(productId, {
    adminId,
    ip: "127.0.0.1",
  });
  assert.ok(duplicated);
  assert.equal(duplicated.variants[0].images.length, 2);
  assert.equal(
    duplicated.variants[0].images[0].url,
    "https://res.cloudinary.com/demo/image/upload/v1/sample1.jpg"
  );
  assert.equal(
    duplicated.variants[0].images[1].publicId,
    `${TEST_PREFIX}/sample2`
  );
});

test("6. Admin orders endpoint accepts all 9 paymentStatus filters", async () => {
  const statuses = [
    "pending",
    "processing",
    "verification_pending",
    "paid",
    "failed",
    "cancelled",
    "refund_initiated",
    "refunded",
    "partially_refunded",
  ];
  for (const ps of statuses) {
    const res = await fetch(`${baseUrl}/api/admin/orders?paymentStatus=${ps}`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(res.status, 200, `paymentStatus=${ps} should return 200`);
  }
});

test("7. Customer with >50 orders reports exact ordersCount and totalSpentPaise", async () => {
  const docs = Array.from({ length: 55 }, (_, i) => ({
    orderNumber: `${TEST_PREFIX}-HVY-${i + 1}`,
    userId: heavyCustomerId,
    items: [
      {
        productId,
        variantId,
        name: "Test Fabric",
        colour: "Ivory",
        image: "",
        unit: "metre",
        quantity: 1,
        unitPricePaise: 10000,
        linePaise: 10000,
      },
    ],
    shippingAddress: {
      fullName: "Heavy",
      phone: "9811042019",
      line1: "Line 1",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
      country: "India",
    },
    subtotalPaise: 10000,
    shippingPaise: 0,
    discountPaise: 0,
    taxPaise: 0,
    totalPaise: 10000,
    payment: { method: "cod", status: "paid", refundedPaise: 0 },
    status: "delivered",
    statusHistory: [],
  }));
  await Order.insertMany(docs);

  const res = await fetch(`${baseUrl}/api/admin/customers/${heavyCustomerId}`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    ordersCount: number;
    totalSpentPaise: number;
    orders: unknown[];
  };
  assert.equal(body.ordersCount, 55);
  assert.equal(body.totalSpentPaise, 550000);
  assert.equal(body.orders.length, 50);
});

test("8. Security fixes: password change invalidates old access tokens, admin lockout resets after expiry, /api/auth/change-password blocks admins, regex/CSV/XSS", async () => {
  // Old access token works before password change
  const beforeRes = await fetch(`${baseUrl}/api/admin/account`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(beforeRes.status, 200);

  // Admin cannot bypass via /api/auth/change-password
  const bypassRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: "POST",
    headers: withCsrf(adminCookie),
    body: JSON.stringify({
      currentPassword: "AdminPass@123",
      newPassword: "NewAdminPass@123",
    }),
  });
  assert.equal(bypassRes.status, 403);

  // Expired lockout resets failedLoginAttempts instead of immediately re-locking
  await UserModel.updateOne(
    { _id: adminId },
    {
      $set: {
        failedLoginAttempts: 5,
        lockUntil: new Date(Date.now() - 60_000),
      },
    }
  );
  await assert.rejects(
    () =>
      adminAccountService.changePassword(
        adminId,
        { currentPassword: "WrongPassword", newPassword: "NewAdminPass@123" },
        { adminId, ip: "127.0.0.1" }
      ),
    (err: { statusCode?: number }) => err.statusCode === 401
  );
  const afterExpiredFail = await UserModel.findById(adminId).exec();
  assert.equal(afterExpiredFail?.failedLoginAttempts, 1);

  // Reset attempts and change admin password -> old token must immediately be 401
  await UserModel.updateOne(
    { _id: adminId },
    { $set: { failedLoginAttempts: 0, lockUntil: null } }
  );
  await adminAccountService.changePassword(
    adminId,
    { currentPassword: "AdminPass@123", newPassword: "NewAdminPass@123" },
    { adminId, ip: "127.0.0.1" }
  );

  const afterPwdRes = await fetch(`${baseUrl}/api/admin/account`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(afterPwdRes.status, 401);

  // Audit log regex escaping: passing "[" in action filter must not throw
  const auditRes = await auditLogDao.findPaginated({ action: "[" }, 1, 10);
  assert.ok(Array.isArray(auditRes.items));

  // Leading-whitespace CSV formula injection is prefixed with apostrophe
  const csv = await orderService.exportOrdersCsv({
    page: 1,
    limit: 15,
    search: `${TEST_PREFIX}-REF-1`,
  });
  assert.ok(csv.includes("'=cmd|"), "Leading = formula must be neutralized");
  assert.equal(
    escapeCsv(" +SUM(1,1)"),
    "\"' +SUM(1,1)\"",
    "Leading-space + formula must be neutralized"
  );

  // Protocol-relative URL blocked in content sanitizer
  const sanitized = sanitizeContentBody('<a href="//evil.com/phish">Click</a>');
  assert.equal(sanitized, "<a>Click</a>");
});
