import { z } from "zod";

export const orderListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  search: z.string().trim().max(120).optional(),
  status: z
    .enum([
      "created",
      "paid",
      "packed",
      "shipped",
      "delivered",
      "cancelled",
      "return_requested",
      "returned",
    ])
    .optional(),
  paymentStatus: z
    .enum([
      "pending",
      "processing",
      "verification_pending",
      "paid",
      "failed",
      "cancelled",
      "refund_initiated",
      "refunded",
      "partially_refunded",
    ])
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "from must be YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "to must be YYYY-MM-DD")
    .optional(),
});

export const orderStatusUpdateSchema = z.object({
  status: z.enum([
    "created",
    "paid",
    "packed",
    "shipped",
    "delivered",
    "cancelled",
    "return_requested",
    "returned",
  ]),
  note: z.string().trim().max(300).default(""),
  overrideShipmentGuard: z.boolean().optional(),
});

export const orderTrackingUpdateSchema = z.object({
  courier: z.string().trim().min(1, "Courier name is required").max(80),
  trackingNumber: z.string().trim().min(1, "Tracking number is required").max(80),
  trackingUrl: z
    .string()
    .trim()
    .url("Tracking URL must be a valid URL")
    .or(z.literal(""))
    .default(""),
});

export const orderNotesUpdateSchema = z.object({
  notes: z.string().trim().max(2000),
});

export const orderRefundSchema = z.object({
  amountPaise: z.coerce
    .number()
    .int()
    .min(100, "Refund amount must be at least ₹1"),
  reason: z.string().trim().min(3, "Refund reason is required").max(300),
});

export const codCollectSchema = z.object({
  note: z.string().trim().max(300).default(""),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderStatusUpdateBody = z.infer<typeof orderStatusUpdateSchema>;
export type OrderTrackingUpdateBody = z.infer<typeof orderTrackingUpdateSchema>;
export type OrderNotesUpdateBody = z.infer<typeof orderNotesUpdateSchema>;
export type OrderRefundBody = z.infer<typeof orderRefundSchema>;
export type CodCollectBody = z.infer<typeof codCollectSchema>;
