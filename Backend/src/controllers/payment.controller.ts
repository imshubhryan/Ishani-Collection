import type { NextFunction, Request, Response } from "express";
import { checkoutService } from "../services/checkout.service";
import { couponService } from "../services/coupon.service";
import { AppError } from "../types/common";
import type {
  CheckoutCreateBody,
  CouponValidateBody,
  RazorpayFailureBody,
  RazorpayVerifyBody,
} from "../validators/payment.validator";

export const paymentController = {
  async createCheckoutOrder(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await checkoutService.createCheckoutOrder(
        req.user!.id,
        req.body as CheckoutCreateBody
      );
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async retryOrderPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await checkoutService.retryOrderPayment(
        req.user!.id,
        String(req.params.id ?? "")
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async verifyRazorpayPayment(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await checkoutService.verifyRazorpayPayment(
        req.user!.id,
        req.body as RazorpayVerifyBody
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async recordRazorpayFailure(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await checkoutService.recordRazorpayFailure(
        req.user!.id,
        req.body as RazorpayFailureBody
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async validateCoupon(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as CouponValidateBody;
      const result = await couponService.validateCoupon({
        code: body.code,
        subtotalPaise: body.subtotalPaise,
        userId: req.user!.id,
      });
      if (!result.valid) {
        throw new AppError(400, result.reason || "Invalid coupon code");
      }
      res.status(200).json({
        success: true,
        data: {
          coupon: { code: result.code },
          discountPaise: result.discountPaise,
        },
      });
    } catch (error) {
      next(error);
    }
  },

  async handleRazorpayWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(
            typeof req.body === "string"
              ? req.body
              : JSON.stringify(req.body ?? {}),
            "utf8"
          );
      const signature = String(req.get("x-razorpay-signature") ?? "");
      const eventIdHeader = req.get("x-razorpay-event-id");

      const result = await checkoutService.processRazorpayWebhook({
        rawBody,
        signature,
        eventIdHeader: eventIdHeader ?? undefined,
      });

      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
};
