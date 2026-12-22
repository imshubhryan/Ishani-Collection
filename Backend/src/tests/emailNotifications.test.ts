import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import mongoose from "mongoose";

process.env.JWT_SECRET ??= "test-jwt-secret-for-email-notifications-1234";
process.env.RESEND_API_KEY = "re_test_key_placeholder";
process.env.EMAIL_FROM = "Ishani Collection <support@ishanicollection.com>";
process.env.ADMIN_EMAIL = "admin-alerts@ishanicollection.com";
process.env.ADMIN_NEW_CUSTOMER_EMAIL_ENABLED = "true";

import { adminDashboardDao } from "../dao/adminDashboard.dao";
import { orderDao } from "../dao/order.dao";
import { productDao } from "../dao/product.dao";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { env } from "../config/env";
import { ContentPage } from "../models/contentPage.model";
import { EmailDispatchLog } from "../models/emailDispatchLog.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import { Settings } from "../models/settings.model";
import { auditLogService } from "../services/auditLog.service";
import { authService } from "../services/auth.service";
import { catalogueService } from "../services/catalogue.service";
import { checkoutService } from "../services/checkout.service";
import {
  clearDispatchedEmailKeysForTests,
  mailerService,
  sendEmail,
  setResendClientForTests,
} from "../services/mailer.service";
import { notificationService } from "../services/notification.service";
import { orderService } from "../services/order.service";
import { otpService } from "../services/otp.service";

afterEach(() => {
  mock.restoreAll();
  setResendClientForTests(null);
  clearDispatchedEmailKeysForTests();
  process.env.ADMIN_EMAIL = "admin-alerts@ishanicollection.com";
  process.env.ADMIN_NEW_CUSTOMER_EMAIL_ENABLED = "true";
});

describe("Initial Launch Email Notification Triggers & Deduplication", () => {
  beforeEach(() => {
    mock.method(saleCampaignDao, "findEligibleActive", async () => []);
    mock.method(ContentPage, "find", () => ({ select: () => ({ lean: async () => [] }) }) as never);
  });
  it("triggers Admin New Customer email on registration (respecting toggle) and Welcome email once on verification", async () => {
    const sent: Array<{ to: string | string[]; subject: string }> = [];
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            sent.push({ to: payload.to, subject: payload.subject });
            return { data: { id: `msg_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    const userId = new mongoose.Types.ObjectId();
    mock.method(userDao, "findByEmail", async () => null);
    mock.method(userDao, "createUser", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
      role: "user",
      emailVerified: false,
      isActive: true,
    }));
    mock.method(otpService, "generateAndSendOtp", async () => undefined);

    await authService.register({
      name: "Meera Nair",
      email: "meera@example.com",
      password: "Password123!",
      termsAccepted: true,
      privacyPolicyAccepted: true,
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "admin-alerts@ishanicollection.com");
    assert.match(sent[0].subject, /New Customer Registered/i);

    // Disable Admin New Customer email and verify it does not send
    process.env.ADMIN_NEW_CUSTOMER_EMAIL_ENABLED = "false";
    const userId2 = new mongoose.Types.ObjectId();
    mock.method(userDao, "createUser", async () => ({
      _id: userId2,
      name: "Asha Rao",
      email: "asha@example.com",
      role: "user",
      emailVerified: false,
      isActive: true,
    }));
    await authService.register({
      name: "Asha Rao",
      email: "asha@example.com",
      password: "Password123!",
      termsAccepted: true,
      privacyPolicyAccepted: true,
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);

    // Verify email -> sends Welcome email once
    mock.method(userDao, "findByEmail", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
      role: "user",
      emailVerified: false,
      isActive: true,
    }));
    mock.method(otpService, "verifyAndConsumeOtp", async () => undefined);
    mock.method(userDao, "markEmailVerified", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
      role: "user",
      emailVerified: true,
      isActive: true,
    }));
    mock.method(userDao, "findById", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
      role: "user",
      emailVerified: true,
      isActive: true,
    }));
    mock.method(notificationService, "notifyCustomerRegistered", async () => undefined);
    mock.method(refreshTokenDao, "createToken", async () => undefined);

    await authService.verifyEmail(
      { email: "meera@example.com", otp: "123456" },
      { userAgent: "qa", ip: "127.0.0.1" }
    );
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(sent.length, 2);
    assert.equal(sent[1].to, "meera@example.com");
    assert.match(sent[1].subject, /Welcome to Ishani Collection/i);

    // Duplicate welcome eventKey is ignored
    await mailerService.sendWelcomeEmail("meera@example.com", "Meera Nair", userId.toString());
    assert.equal(sent.length, 2);
  });

  it("sends COD order confirmation + Admin new order, and does not roll back order if Resend fails", async () => {
    const sent: Array<{ to: string | string[]; subject: string }> = [];
    let shouldFailEmail = true;
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            if (shouldFailEmail) {
              return { data: null, error: { message: "Forbidden", statusCode: 403 } };
            }
            sent.push({ to: payload.to, subject: payload.subject });
            return { data: { id: `msg_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    const userId = new mongoose.Types.ObjectId();
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();

    mock.method(userDao, "findById", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
      isActive: true,
    }));
    mock.method(settingsDao, "getOrCreate", async () => ({
      freeShippingAbovePaise: 250_000,
      shippingFlatRatePaise: 15_000,
      lowStockThreshold: 5,
    }));
    mock.method(Product, "findOne", () => ({
      exec: async () => ({
        _id: productId,
        slug: "chanderi-silk",
        name: "Chanderi Silk",
        saleUnit: "metre",
        minOrderQty: 1,
        pricePaise: 100_000,
        gstPercent: 5,
        variants: [{ _id: variantId, colourName: "Ivory", sku: "IC-CH-1", stockQty: 10, images: [] }],
      }),
    }));
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }));
    mock.method(Product, "findOneAndUpdate", () => ({
      exec: async () => ({
        _id: productId,
        variants: [{ _id: variantId, colourName: "Ivory", sku: "IC-CH-1", stockQty: 8 }],
      }),
    }));
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => [
      { ...docs[0], _id: orderId, createdAt: new Date("2026-12-14T10:00:00Z") },
    ]);
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);

    // 1. Order succeeds even when Resend returns 403
    const res1 = await checkoutService.createCheckoutOrder(userId.toString(), {
      items: [{ productId: productId.toString(), variantId: variantId.toString(), quantity: 2 }],
      shippingAddress: {
        fullName: "Meera Nair",
        phone: "9876543210",
        line1: "12 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      paymentMethod: "cod",
    });
    assert.equal(res1.order._id.toString(), orderId.toString());

    // 2. When Resend succeeds, both customer COD confirmation and Admin new order email fire
    shouldFailEmail = false;
    const orderId2 = new mongoose.Types.ObjectId();
    mock.method(Order, "create", async (docs: Array<Record<string, unknown>>) => [
      { ...docs[0], _id: orderId2, createdAt: new Date("2026-12-14T10:00:00Z") },
    ]);

    await checkoutService.createCheckoutOrder(userId.toString(), {
      items: [{ productId: productId.toString(), variantId: variantId.toString(), quantity: 2 }],
      shippingAddress: {
        fullName: "Meera Nair",
        phone: "9876543210",
        line1: "12 Loom Street",
        line2: "",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        country: "India",
      },
      paymentMethod: "cod",
    });
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(sent.length, 2);
    assert.equal(sent[0].to, "meera@example.com");
    assert.match(sent[0].subject, /Cash on Delivery/i);
    assert.equal(sent[1].to, "admin-alerts@ishanicollection.com");
    assert.match(sent[1].subject, /\[Admin\] New Order/i);
  });

  it("sends Razorpay payment confirmation only when markOrderPaymentCaptured succeeds and deduplicates concurrent calls", async () => {
    const sent: Array<{ to: string | string[]; subject: string }> = [];
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            sent.push({ to: payload.to, subject: payload.subject });
            return { data: { id: `msg_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    const orderId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const fakeOrder = {
      _id: orderId,
      orderNumber: "IC-261214-12345",
      userId,
      status: "created",
      totalPaise: 200_000,
      items: [
        {
          name: "Banarasi Silk",
          colour: "Crimson",
          unit: "metre",
          quantity: 2,
          unitPricePaise: 100_000,
          linePaise: 200_000,
        },
      ],
      shippingAddress: { fullName: "Meera Nair", phone: "9876543210" },
      payment: { method: "upi", status: "pending", paidAt: null },
      statusHistory: [{ status: "created", at: new Date() }],
    };

    let firstCall = true;
    mock.method(Order, "findOneAndUpdate", () => ({
      exec: async () => {
        if (firstCall) {
          firstCall = false;
          return { ...fakeOrder, status: "paid", payment: { method: "upi", status: "paid", gatewayPaymentId: "pay_123" } };
        }
        return null;
      },
    }));
    mock.method(Order, "findById", () => ({
      exec: async () => ({ ...fakeOrder, status: "paid", payment: { method: "upi", status: "paid", gatewayPaymentId: "pay_123" } }),
    }));
    mock.method(userDao, "findById", async () => ({
      _id: userId,
      name: "Meera Nair",
      email: "meera@example.com",
    }));
    mock.method(notificationService, "notifyOrderCreated", async () => undefined);
    mock.method(notificationService, "notifyOrderStatusChanged", async () => undefined);

    await checkoutService.markOrderPaymentCaptured({
      order: fakeOrder as never,
      paymentId: "pay_123",
      source: "callback",
    });
    // Concurrent webhook duplicate
    await checkoutService.markOrderPaymentCaptured({
      order: fakeOrder as never,
      paymentId: "pay_123",
      source: "webhook",
    });
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(sent.length, 2);
    assert.equal(sent[0].to, "meera@example.com");
    assert.match(sent[0].subject, /Payment Received/i);
    assert.equal(sent[1].to, "admin-alerts@ishanicollection.com");
  });

  it("sends customer Order Status Update emails for Processing and Cancelled, and deduplicates Low Stock alerts", async () => {
    const sent: Array<{ to: string | string[]; subject: string }> = [];
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            sent.push({ to: payload.to, subject: payload.subject });
            return { data: { id: `msg_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    const orderId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();

    mock.method(orderDao, "findById", async () => ({
      _id: orderId,
      orderNumber: "IC-261214-77777",
      userId: { _id: userId, name: "Meera Nair", email: "meera@example.com" },
      status: "created",
      totalPaise: 150_000,
      payment: { method: "cod", status: "pending" },
      items: [],
      statusHistory: [{ status: "created", at: new Date() }],
    }));
    mock.method(mongoose, "startSession", async () => ({
      withTransaction: async (fn: () => Promise<void>) => fn(),
      endSession: async () => undefined,
    }));
    mock.method(Order, "findOneAndUpdate", async () => ({ _id: orderId, status: "packed" }));
    mock.method(auditLogService, "record", async () => undefined);
    mock.method(notificationService, "notifyOrderStatusChanged", async () => undefined);

    await orderService.updateStatus(
      orderId.toString(),
      { status: "packed", note: "Cut & packed" },
      { adminId: adminId.toString(), ip: "127.0.0.1" }
    );
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "meera@example.com");
    assert.match(sent[0].subject, /Processing/);

    // Low stock crossing: 8 -> 4 (threshold 5) triggers once; 4 -> 2 does NOT re-trigger
    const productId = new mongoose.Types.ObjectId();
    const variantId = new mongoose.Types.ObjectId();
    let currentQty = 8;
    mock.method(productDao, "findById", async () => ({
      _id: productId,
      name: "Kora Silk",
      variants: [{ _id: variantId, sku: "IC-KS-01", colourName: "Ivory", stockQty: currentQty }],
    }));
    mock.method(productDao, "updateVariantStock", async (_p: string, _v: string, qty: number) => {
      currentQty = qty;
    });
    mock.method(adminDashboardDao, "getLowStockThreshold", async () => 5);
    mock.method(notificationService, "notifyStockAlert", async () => undefined);

    await catalogueService.updateVariantStock(
      { productId: productId.toString(), variantId: variantId.toString(), stockQty: 4 },
      { adminId: adminId.toString(), ip: "127.0.0.1" }
    );
    await catalogueService.updateVariantStock(
      { productId: productId.toString(), variantId: variantId.toString(), stockQty: 2 },
      { adminId: adminId.toString(), ip: "127.0.0.1" }
    );
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(sent.length, 2);
    assert.equal(sent[1].to, "admin-alerts@ishanicollection.com");
    assert.match(sent[1].subject, /Low Stock Alert: Kora Silk/);
  });

  it("B4: does not create EmailDispatchLog pending lease when RESEND_API_KEY is absent in test mode", async () => {
    const prevKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "";
    setResendClientForTests(null);

    const origReadyState = Object.getOwnPropertyDescriptor(
      mongoose.connection,
      "readyState"
    );
    Object.defineProperty(mongoose.connection, "readyState", {
      configurable: true,
      get: () => 1,
    });

    const createMock = mock.method(EmailDispatchLog, "create", async () => ({} as never));
    const findUpdateMock = mock.method(EmailDispatchLog, "findOneAndUpdate", () => ({
      exec: async () => null,
    }));

    try {
      const res = await sendEmail({
        to: "meera@example.com",
        subject: "No Key Test",
        html: "<p>Hello</p>",
        text: "Hello",
        eventKey: `b4-no-key-${Date.now()}`,
      });
      assert.equal(res, null);
      assert.equal(createMock.mock.callCount(), 0);
      assert.equal(findUpdateMock.mock.callCount(), 0);
    } finally {
      process.env.RESEND_API_KEY = prevKey;
      if (origReadyState) {
        Object.defineProperty(mongoose.connection, "readyState", origReadyState);
      } else {
        delete (mongoose.connection as unknown as { readyState?: unknown }).readyState;
      }
    }
  });

  it("resolves all 8 admin notifications to ADMIN_EMAIL (with Settings.supportEmail fallback), skips missing/invalid, and preserves OTP MAIL_FROM", async () => {
    const prevAdminEnv = process.env.ADMIN_EMAIL;
    const prevEnvAdmin = env.ADMIN_EMAIL;
    const prevEmailFrom = process.env.EMAIL_FROM;
    const prevMailFrom = process.env.MAIL_FROM;

    const sent: Array<{ from: string; to: string | string[]; subject: string }> = [];
    setResendClientForTests(
      {
        emails: {
          async send(payload) {
            sent.push({ from: payload.from, to: payload.to, subject: payload.subject });
            return { data: { id: `msg_${sent.length}` }, error: null };
          },
        },
      },
      1
    );

    try {
      // 1. ADMIN_EMAIL takes priority over Settings.supportEmail
      process.env.ADMIN_EMAIL = "support@ishanicollection.com";
      env.ADMIN_EMAIL = "support@ishanicollection.com";
      mock.method(Settings, "findOne", () => ({
        select: () => ({
          lean: async () => ({ supportEmail: "fallback@ishanicollection.com" }),
        }),
      }));

      await mailerService.sendAdminNewOrderEmail({
        orderId: "ord-1",
        orderNumber: "IC-1001",
        customerName: "Ananya",
        customerEmail: "ananya@example.com",
        customerPhone: "9876543210",
        items: [{ name: "Silk", colour: "Red", quantity: 1, unit: "metre", unitPricePaise: 100000, linePaise: 100000 }],
        totalPaise: 100000,
        paymentMethod: "cod",
      });
      await mailerService.sendAdminNewCustomerEmail({
        userId: "usr-1",
        name: "Ananya",
        email: "ananya@example.com",
      });
      await mailerService.sendAdminLowStockAlertEmail({
        productId: "prd-1",
        variantId: "var-1",
        productName: "Chanderi",
        colour: "Ivory",
        sku: "CH-1",
        currentStock: 2,
        threshold: 5,
      });
      await mailerService.sendAdminContactInquiryEmail({
        inquiryId: "inq-1",
        name: "Ananya",
        email: "ananya@example.com",
        subject: "Bulk order",
        message: "Hello",
      });
      await mailerService.sendAdminReturnExchangeEmail({
        requestId: "RET-1",
        requestType: "RETURN",
        orderNumber: "IC-1001",
        customerName: "Ananya",
        reason: "Size",
        eventSuffix: "Submitted",
      });
      await mailerService.sendAdminReturnExchangeEmail({
        requestId: "EXC-1",
        requestType: "EXCHANGE",
        orderNumber: "IC-1002",
        customerName: "Ananya",
        reason: "Colour",
        eventSuffix: "Submitted",
      });
      await mailerService.sendAdminPaymentFailedEmail({
        orderId: "ord-2",
        orderNumber: "IC-1003",
        customerName: "Ananya",
        reason: "Bank declined",
        eventKey: "pay-fail-test-1",
      });
      await mailerService.sendAdminShipmentExceptionEmail({
        orderId: "ord-3",
        orderNumber: "IC-1004",
        awbCode: "AWB-1",
        statusText: "RTO Initiated",
        eventKey: "ship-exc-test-1",
      });

      assert.equal(sent.length, 8);
      for (const msg of sent) {
        assert.equal(msg.to, "support@ishanicollection.com");
      }

      // 2. Fallback to Settings.supportEmail when ADMIN_EMAIL is empty
      sent.length = 0;
      process.env.ADMIN_EMAIL = "";
      env.ADMIN_EMAIL = "";
      await mailerService.sendAdminContactInquiryEmail({
        inquiryId: "inq-fallback",
        name: "Ananya",
        email: "ananya@example.com",
        subject: "Fallback test",
        message: "Hi",
      });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, "fallback@ishanicollection.com");

      // 3. Missing / invalid recipient safely skips without throwing
      sent.length = 0;
      mock.restoreAll();
      mock.method(Settings, "findOne", () => ({
        select: () => ({
          lean: async () => ({ supportEmail: "invalid.local" }),
        }),
      }));
      await mailerService.sendAdminContactInquiryEmail({
        inquiryId: "inq-skip",
        name: "Ananya",
        email: "ananya@example.com",
        subject: "Skip test",
        message: "Hi",
      });
      assert.equal(sent.length, 0);

      // 4. OTP sender resolves through MAIL_FROM
      delete process.env.EMAIL_FROM;
      process.env.MAIL_FROM = "Ishani Collection <support@ishanicollection.com>";
      await mailerService.sendVerificationOtpEmail("ananya@example.com", "Ananya", "123456");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].from, "Ishani Collection <support@ishanicollection.com>");
    } finally {
      process.env.ADMIN_EMAIL = prevAdminEnv;
      env.ADMIN_EMAIL = prevEnvAdmin;
      process.env.EMAIL_FROM = prevEmailFrom;
      process.env.MAIL_FROM = prevMailFrom;
    }
  });
});
