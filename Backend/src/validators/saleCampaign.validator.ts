import { z } from "zod";

const objectIdString = z
  .string()
  .trim()
  .regex(/^[a-f\d]{24}$/i, "Invalid ObjectId format");

const saleCampaignBaseSchema = z.object({
  name: z.string().trim().min(2, "Campaign name must be at least 2 characters").max(120),
  description: z.string().trim().max(500).optional().default(""),
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.coerce.number().int().min(1, "Discount value must be positive"),
  targetType: z.enum(["products", "categories", "collections", "all"]),
  productIds: z.array(objectIdString).optional().default([]),
  categoryIds: z.array(objectIdString).optional().default([]),
  collectionIds: z.array(objectIdString).optional().default([]),
  startsAt: z.string().datetime("Valid UTC start date/time is required"),
  endsAt: z.string().datetime("Valid UTC end date/time is required"),
  status: z.enum(["draft", "scheduled", "active", "inactive"]).optional().default("draft"),
});

export const saleCampaignCreateSchema = saleCampaignBaseSchema.superRefine((data, ctx) => {
  if (data.discountType === "percentage" && (data.discountValue < 1 || data.discountValue > 90)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["discountValue"],
      message: "Percentage discount must be between 1% and 90%",
    });
  }
  if (data.discountType === "fixed" && data.discountValue < 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["discountValue"],
      message: "Fixed discount must be at least ₹1 (100 paise)",
    });
  }
  if (new Date(data.endsAt) <= new Date(data.startsAt)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "End date and time must be later than start date and time",
    });
  }
  if (data.status === "active") {
    if (data.targetType === "products" && data.productIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["productIds"],
        message: "Select at least one product before activating",
      });
    }
    if (data.targetType === "categories" && data.categoryIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categoryIds"],
        message: "Select at least one category before activating",
      });
    }
    if (data.targetType === "collections" && data.collectionIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collectionIds"],
        message: "Select at least one collection before activating",
      });
    }
  }
});

export const saleCampaignUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  discountType: z.enum(["percentage", "fixed"]).optional(),
  discountValue: z.coerce.number().int().min(1).optional(),
  targetType: z.enum(["products", "categories", "collections", "all"]).optional(),
  productIds: z.array(objectIdString).optional(),
  categoryIds: z.array(objectIdString).optional(),
  collectionIds: z.array(objectIdString).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  status: z.enum(["draft", "scheduled", "active", "inactive"]).optional(),
});

export const saleCampaignStatusSchema = z.object({
  status: z.enum(["draft", "scheduled", "active", "inactive"]),
});

export const saleCampaignListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(80).optional(),
  status: z.enum(["draft", "scheduled", "active", "expired", "inactive"]).optional(),
});

export const publicSaleProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(20),
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(100).optional(),
  sort: z
    .enum(["featured", "price-asc", "price-desc", "newest"])
    .optional()
    .default("featured"),
});

export type SaleCampaignCreateBody = z.infer<typeof saleCampaignCreateSchema>;
export type SaleCampaignUpdateBody = z.infer<typeof saleCampaignUpdateSchema>;
export type SaleCampaignListQuery = z.infer<typeof saleCampaignListQuerySchema>;
export type PublicSaleProductsQuery = z.infer<typeof publicSaleProductsQuerySchema>;
