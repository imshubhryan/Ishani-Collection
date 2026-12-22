import crypto from "node:crypto";
import Razorpay from "razorpay";
import { env } from "../config/env";
import { AppError } from "../types/common";

export interface CreateRazorpayOrderRequest {
  amountPaise: number;
  currency?: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface CreateRazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface VerifyRazorpaySignatureInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export interface RazorpayPaymentDetails {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
  method?: string;
  captured?: boolean;
  error_description?: string | null;
  created_at?: number;
}

export interface RefundRequest {
  gatewayPaymentId?: string;
  amountPaise: number;
  reason: string;
}

export interface RefundResult {
  refundId: string;
  status: string;
  isPlaceholder: false;
}

export interface IPaymentGateway {
  isConfigured(): boolean;
  createRazorpayOrder(
    request: CreateRazorpayOrderRequest
  ): Promise<CreateRazorpayOrderResult>;
  verifyPaymentSignature(input: VerifyRazorpaySignatureInput): boolean;
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  fetchPaymentStatus(paymentId: string): Promise<RazorpayPaymentDetails>;
  refund(request: RefundRequest): Promise<RefundResult>;
}

const timingSafeEqualHex = (expected: string, actual: string): boolean => {
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
};

export class RazorpayPaymentGateway implements IPaymentGateway {
  private client: Razorpay | null = null;
  private cachedKeyId = "";
  private cachedKeySecret = "";

  isConfigured(): boolean {
    return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  }

  private getClient(): Razorpay {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new AppError(
        503,
        "Razorpay payment gateway is not configured on the server.",
        "PAYMENT_GATEWAY_NOT_CONFIGURED"
      );
    }

    if (
      !this.client ||
      this.cachedKeyId !== env.RAZORPAY_KEY_ID ||
      this.cachedKeySecret !== env.RAZORPAY_KEY_SECRET
    ) {
      this.client = new Razorpay({
        key_id: env.RAZORPAY_KEY_ID,
        key_secret: env.RAZORPAY_KEY_SECRET,
      });
      this.cachedKeyId = env.RAZORPAY_KEY_ID;
      this.cachedKeySecret = env.RAZORPAY_KEY_SECRET;
    }

    return this.client;
  }

  async createRazorpayOrder(
    request: CreateRazorpayOrderRequest
  ): Promise<CreateRazorpayOrderResult> {
    if (!Number.isInteger(request.amountPaise) || request.amountPaise < 100) {
      throw new AppError(
        400,
        "Order amount must be at least 1 INR (100 paise) for online payment.",
        "INVALID_PAYMENT_AMOUNT"
      );
    }

    const client = this.getClient();
    try {
      const order = await client.orders.create({
        amount: request.amountPaise,
        currency: request.currency ?? "INR",
        receipt: request.receipt.slice(0, 40),
        notes: request.notes ?? {},
      });

      return {
        id: order.id,
        amount: Number(order.amount),
        currency: order.currency,
        receipt: order.receipt ?? request.receipt,
        status: order.status,
      };
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Razorpay order creation failed";
      throw new AppError(
        502,
        `Unable to initialize Razorpay payment: ${msg}`,
        "PAYMENT_GATEWAY_ERROR"
      );
    }
  }

  verifyPaymentSignature(input: VerifyRazorpaySignatureInput): boolean {
    if (!env.RAZORPAY_KEY_SECRET) {
      throw new AppError(
        503,
        "Razorpay payment gateway is not configured on the server.",
        "PAYMENT_GATEWAY_NOT_CONFIGURED"
      );
    }
    const body = `${input.razorpayOrderId}|${input.razorpayPaymentId}`;
    const expected = crypto
      .createHmac("sha256", env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    return timingSafeEqualHex(expected, input.razorpaySignature);
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    if (!env.RAZORPAY_WEBHOOK_SECRET) {
      throw new AppError(
        503,
        "Razorpay webhook secret is not configured on the server.",
        "WEBHOOK_SECRET_NOT_CONFIGURED"
      );
    }
    if (!signature) {
      return false;
    }
    const expected = crypto
      .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest("hex");

    return timingSafeEqualHex(expected, signature);
  }

  async fetchPaymentStatus(paymentId: string): Promise<RazorpayPaymentDetails> {
    const client = this.getClient();
    try {
      const payment = await client.payments.fetch(paymentId);
      return {
        id: payment.id,
        order_id: payment.order_id ?? null,
        amount: Number(payment.amount),
        currency: payment.currency,
        status: payment.status,
        method: payment.method,
        captured: Boolean(payment.captured),
        error_description: payment.error_description ?? null,
        created_at: payment.created_at,
      };
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to fetch Razorpay payment";
      throw new AppError(
        502,
        `Unable to verify payment status with Razorpay: ${msg}`,
        "PAYMENT_GATEWAY_ERROR"
      );
    }
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    if (!request.gatewayPaymentId) {
      throw new AppError(
        400,
        "Cannot issue Razorpay refund: no Razorpay payment ID is recorded for this order.",
        "MISSING_GATEWAY_PAYMENT_ID"
      );
    }

    const client = this.getClient();
    try {
      const refund = await client.payments.refund(request.gatewayPaymentId, {
        amount: request.amountPaise,
        notes: {
          reason: request.reason.slice(0, 200),
        },
      });

      return {
        refundId: refund.id,
        status: refund.status ?? "processed",
        isPlaceholder: false,
      };
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Razorpay refund request failed";
      throw new AppError(
        502,
        `Razorpay refund failed: ${msg}`,
        "PAYMENT_REFUND_FAILED"
      );
    }
  }
}

export const paymentGateway: IPaymentGateway = new RazorpayPaymentGateway();
