import { z } from "zod";

export const customerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  search: z.string().trim().max(120).optional(),
  status: z.enum(["all", "active", "blocked"]).default("all"),
});

export const customerBlockSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(240).optional(),
});

const couponBaseSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, "Coupon code must be at least 3 characters")
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, "Coupon code may only contain A-Z, 0-9, _ and -"),
  type: z.enum(["percent", "flat"]),
  value: z.coerce.number().int().min(1, "Value must be positive"),
  maxDiscountPaise: z.coerce.number().int().min(100).nullable().optional(),
  minOrderPaise: z.coerce.number().int().min(0).default(0),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  usageLimit: z.coerce.number().int().min(1).nullable().optional(),
  perUserLimit: z.coerce.number().int().min(1).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const couponCreateSchema = couponBaseSchema
  .refine(
    (data) => data.type !== "percent" || (data.value >= 1 && data.value <= 100),
    {
      path: ["value"],
      message: "Percent discount must be between 1 and 100",
    }
  )
  .refine(
    (data) => data.type !== "flat" || data.value >= 100,
    {
      path: ["value"],
      message: "Flat discount must be at least ₹1 (100 paise)",
    }
  )
  .refine(
    (data) =>
      !data.startsAt ||
      !data.endsAt ||
      new Date(data.endsAt) >= new Date(data.startsAt),
    {
      path: ["endsAt"],
      message: "End date must be on or after start date",
    }
  );

export const couponUpdateSchema = couponBaseSchema.partial();

export const couponListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(80).optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
});

const bannerBaseSchema = z.object({
  image: z
    .object({
      url: z.string().trim().min(1, "Image URL is required"),
      publicId: z.string().trim().min(1, "Image publicId is required"),
    })
    .nullable()
    .optional(),
  title: z.string().trim().min(2, "Banner title is required").max(120),
  subtitle: z.string().trim().max(240).default(""),
  link: z.string().trim().max(300).default(""),
  placement: z.enum(["hero", "strip"]).default("hero"),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const bannerCreateSchema = bannerBaseSchema.superRefine((data, ctx) => {
  if ((data.placement ?? "hero") === "hero" && !data.image) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["image"],
      message: "Banner image is required for hero banners",
    });
  }
  if (data.startsAt && data.endsAt && new Date(data.endsAt) <= new Date(data.startsAt)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "End date and time must be later than start date and time",
    });
  }
});

export const bannerUpdateSchema = z.object({
  image: z
    .object({
      url: z.string().trim().min(1, "Image URL is required"),
      publicId: z.string().trim().min(1, "Image publicId is required"),
    })
    .nullable()
    .optional(),
  title: z.string().trim().min(2, "Banner title is required").max(120).optional(),
  subtitle: z.string().trim().max(240).optional(),
  link: z.string().trim().max(300).optional(),
  placement: z.enum(["hero", "strip"]).optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const announcementUpdateSchema = z.object({
  announcementText: z.string().trim().max(240),
});

export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;
export type CustomerBlockBody = z.infer<typeof customerBlockSchema>;
export type CouponCreateBody = z.infer<typeof couponCreateSchema>;
export type CouponUpdateBody = z.infer<typeof couponUpdateSchema>;
export type CouponListQuery = z.infer<typeof couponListQuerySchema>;
export type BannerCreateBody = z.infer<typeof bannerCreateSchema>;
export type BannerUpdateBody = z.infer<typeof bannerUpdateSchema>;
export type AnnouncementUpdateBody = z.infer<typeof announcementUpdateSchema>;
