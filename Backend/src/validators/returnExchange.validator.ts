import { z } from "zod";

const objectIdString = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

export const createReturnExchangeSchema = z.object({
  orderId: objectIdString,
  requestType: z.enum(["RETURN", "EXCHANGE"]),
  items: z
    .array(
      z.object({
        productId: objectIdString,
        variantId: objectIdString,
        quantity: z.number().positive().max(100),
      })
    )
    .min(1, "Select at least one item")
    .max(20),
  reason: z.string().trim().min(3, "Reason is required").max(160),
  description: z.string().trim().max(1500).optional().default(""),
  images: z
    .array(
      z.object({
        url: z.string().url().max(600),
        publicId: z.string().trim().max(300).optional().default(""),
      })
    )
    .max(5, "At most 5 photographs can be attached")
    .optional()
    .default([]),
  exchangeVariantId: objectIdString.optional(),
  idempotencyKey: z.string().trim().min(6).max(120).optional(),
});

export const adminReturnExchangeStatusSchema = z.object({
  status: z.enum([
    "UNDER_REVIEW",
    "APPROVED",
    "REJECTED",
    "REVERSE_PICKUP_PENDING",
    "RECEIVED_AT_WAREHOUSE",
    "QUALITY_CHECK",
    "INSPECTION_FAILED",
    "REFUND_PENDING",
    "EXCHANGE_APPROVED",
    "EXCHANGE_SHIPMENT_PENDING",
    "COMPLETED",
    "CANCELLED",
  ]),
  note: z.string().trim().max(1000).optional().default(""),
  inspectionStatus: z.enum(["PENDING", "PASSED", "FAILED"]).optional(),
  inspectionNotes: z.string().trim().max(1000).optional(),
  codRefundCompleted: z.boolean().optional(),
});

export const adminReturnExchangeNoteSchema = z.object({
  note: z.string().trim().min(2, "Note is required").max(1000),
});

export const adminReturnExchangeListQuerySchema = z.object({
  requestType: z.enum(["RETURN", "EXCHANGE"]).optional(),
  internalStatus: z.string().trim().optional(),
  shipmentStatus: z.string().trim().optional(),
  search: z.string().trim().optional(),
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const adminReturnExchangePolicySchema = z.object({
  isPublished: z.boolean().optional(),
  returnWindowDays: z.number().int().min(0).max(365).nullable().optional(),
  exchangeWindowDays: z.number().int().min(0).max(365).nullable().optional(),
  eligibleCategoryIds: z.array(objectIdString).optional(),
  nonReturnableCategoryIds: z.array(objectIdString).optional(),
  nonReturnableProductIds: z.array(objectIdString).optional(),
  conditionRequirements: z.string().trim().max(3000).optional(),
  returnShippingResponsibility: z.string().trim().max(2000).optional(),
  refundRules: z.string().trim().max(3000).optional(),
  exchangeRules: z.string().trim().max(3000).optional(),
  codRefundRules: z.string().trim().max(3000).optional(),
  returnWarehouse: z
    .object({
      name: z.string().trim().max(140),
      phone: z.string().trim().max(30),
      email: z.string().trim().max(160),
      addressLine1: z.string().trim().max(300),
      city: z.string().trim().max(100),
      state: z.string().trim().max(100),
      pincode: z.string().trim().max(20),
      country: z.string().trim().max(60).default("India"),
    })
    .optional(),
  defaultPackage: z
    .object({
      weightKg: z.number().min(0.05).max(50),
      lengthCm: z.number().min(1).max(200),
      breadthCm: z.number().min(1).max(200),
      heightCm: z.number().min(1).max(200),
    })
    .optional(),
  policySections: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1).max(160),
        body: z.string().trim().max(5000),
      })
    )
    .max(20)
    .optional(),
  faqs: z
    .array(
      z.object({
        question: z.string().trim().min(3).max(300),
        answer: z.string().trim().min(3).max(3000),
      })
    )
    .max(40)
    .optional(),
});
