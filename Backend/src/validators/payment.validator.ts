import { z } from "zod";
import { normalizeIndianPhone } from "./account.validator";

export const checkoutItemSchema = z.object({
  productId: z.string().trim().optional(),
  slug: z.string().trim().optional(),
  variantId: z.string().trim().optional(),
  colour: z.string().trim().optional(),
  quantity: z.coerce.number().min(0.25).max(500),
});

export const checkoutShippingAddressSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .transform(normalizeIndianPhone)
      .refine((val) => /^[6-9]\d{9}$/.test(val), {
        message: "Enter a valid 10-digit Indian mobile number",
      }),
    houseNumber: z.string().trim().max(80).optional(),
    street: z.string().trim().max(120).optional(),
    locality: z.string().trim().max(120).optional(),
    postOffice: z.string().trim().max(120).optional(),
    line1: z.string().trim().max(200).optional().default(""),
    line2: z.string().trim().max(200).optional().default(""),
    landmark: z.string().trim().max(120).optional(),
    city: z.string().trim().min(2).max(100),
    district: z.string().trim().max(100).optional(),
    state: z.string().trim().min(2).max(100),
    pincode: z
      .string()
      .trim()
      .regex(/^[1-9]\d{5}$/, "Pincode must be a valid 6-digit Indian PIN code"),
    country: z.string().trim().min(2).max(60).optional().default("India"),
  })
  .transform((val) => ({
    ...val,
    line1: (val.line1 || [val.houseNumber, val.street].filter(Boolean).join(", ")).trim(),
    line2: (val.line2 || val.locality || "").trim(),
  }))
  .refine((val) => val.line1.length >= 3, {
    message: "Street address or house/street details are required",
    path: ["line1"],
  });

export const checkoutCreateSchema = z.object({
  items: z.array(checkoutItemSchema).min(1).max(50),
  shippingAddress: checkoutShippingAddressSchema,
  paymentMethod: z.enum(["razorpay", "upi", "card", "netbanking", "cod"]),
  couponCode: z.string().trim().max(40).optional().nullable(),
});

export const razorpayVerifySchema = z.object({
  orderId: z.string().trim().min(1),
  razorpay_order_id: z.string().trim().min(1),
  razorpay_payment_id: z.string().trim().min(1),
  razorpay_signature: z.string().trim().min(1),
});

export const razorpayFailureSchema = z.object({
  orderId: z.string().trim().min(1),
  razorpay_order_id: z.string().trim().optional(),
  razorpay_payment_id: z.string().trim().optional(),
  reason: z.string().trim().max(300).optional().default("Payment failed or cancelled"),
  dismissed: z.boolean().optional().default(false),
});

export const couponValidateSchema = z.object({
  code: z.string().trim().min(1, "Coupon code is required").max(40),
  subtotalPaise: z.coerce.number().int().min(0),
});

export type CheckoutCreateBody = z.infer<typeof checkoutCreateSchema>;
export type RazorpayVerifyBody = z.infer<typeof razorpayVerifySchema>;
export type CouponValidateBody = z.infer<typeof couponValidateSchema>;
export type RazorpayFailureBody = z.infer<typeof razorpayFailureSchema>;
