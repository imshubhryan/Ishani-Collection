import { z } from "zod";

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) =>
      val === "" || val.startsWith("https://") || val.startsWith("http://"),
    "Must be a valid http(s) URL"
  )
  .optional()
  .default("");

const contentSectionImageSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .refine(
        (val) => val.startsWith("https://") || val.startsWith("http://") || val.startsWith("/"),
        "Invalid image URL"
      ),
    publicId: z.string().trim().max(300).optional().default(""),
    alt: z.string().trim().max(300).optional().default(""),
  })
  .nullable()
  .optional();

export const contentSectionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum([
    "heading",
    "rich_text",
    "image",
    "image_text",
    "text_image",
    "list",
    "highlight",
  ]),
  heading: z.string().trim().max(240).optional().default(""),
  body: z.string().max(20000).optional().default(""),
  image: contentSectionImageSchema,
  items: z.array(z.string().trim().max(500)).max(50).optional().default([]),
  order: z.coerce.number().int().min(0).optional().default(0),
});

export const contentPageCreateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers, and hyphens"),
  title: z.string().trim().min(2).max(160),
  metaTitle: z.string().trim().max(180).optional().default(""),
  metaDescription: z.string().trim().max(400).optional().default(""),
  body: z.string().max(100000).optional().default(""),
  sections: z.array(contentSectionSchema).max(40).optional().default([]),
  displayOrder: z.coerce.number().int().min(0).optional().default(0),
  isPublished: z.boolean().optional().default(false),
});

export const contentPageUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  metaTitle: z.string().trim().max(180).optional(),
  metaDescription: z.string().trim().max(400).optional(),
  body: z.string().max(100000).optional(),
  sections: z.array(contentSectionSchema).max(40).optional(),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isPublished: z.boolean().optional(),
});

export const contentPageStatusSchema = z.object({
  isPublished: z.boolean(),
});

export const faqCreateSchema = z.object({
  question: z.string().trim().min(3).max(400),
  answer: z.string().trim().min(3).max(4000),
  category: z.string().trim().min(2).max(80).optional().default("Ordering & Shopping"),
  order: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const faqUpdateSchema = faqCreateSchema.partial();

export const faqReorderSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        order: z.coerce.number().int().min(0),
      })
    )
    .min(1)
    .max(200),
});

export const contactInquiryCreateSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().email("Please enter a valid email address").max(160),
  subject: z.string().trim().min(3, "Subject is required").max(200),
  message: z.string().trim().min(10, "Message must be at least 10 characters").max(5000),
  website: z.string().max(200).optional().default(""),
});

export const contactInquiryListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  status: z.enum(["new", "in_progress", "resolved"]).optional(),
  search: z.string().trim().max(100).optional(),
});

export const contactInquiryUpdateStatusSchema = z.object({
  status: z.enum(["new", "in_progress", "resolved"]),
  adminNotes: z.string().trim().max(2000).optional(),
});

export const settingsUpdateSchema = z.object({
  storeName: z.string().trim().min(2).max(120),
  supportEmail: z
    .string()
    .trim()
    .max(160)
    .refine(
      (val) => val === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      "Invalid support email"
    ),
  whatsappNumber: z.string().trim().max(30),
  supportHours: z.string().trim().max(160),
  shippingProvider: z.string().trim().min(1).max(80).optional().default("Shiprocket Lite"),
  baseCourierCostPaise: z.coerce.number().int().min(0).optional().default(5000),
  shippingFlatRatePaise: z.coerce.number().int().min(0),
  freeShippingAbovePaise: z.coerce.number().int().min(0),
  platformFeePaise: z.coerce.number().int().min(0).max(0).optional().default(0),
  gstNumber: z.string().trim().max(30),
  lowStockThreshold: z.coerce.number().int().min(0),
  socialLinks: z.object({
    instagram: optionalUrlSchema,
    facebook: optionalUrlSchema,
    pinterest: optionalUrlSchema,
    youtube: optionalUrlSchema,
  }),
});

export type ContentPageCreateBody = z.infer<typeof contentPageCreateSchema>;
export type ContentPageUpdateBody = z.infer<typeof contentPageUpdateSchema>;
export type ContentPageStatusBody = z.infer<typeof contentPageStatusSchema>;
export type FaqCreateBody = z.infer<typeof faqCreateSchema>;
export type FaqUpdateBody = z.infer<typeof faqUpdateSchema>;
export type FaqReorderBody = z.infer<typeof faqReorderSchema>;
export type ContactInquiryCreateBody = z.infer<typeof contactInquiryCreateSchema>;
export type ContactInquiryListQuery = z.infer<typeof contactInquiryListQuerySchema>;
export type ContactInquiryUpdateStatusBody = z.infer<typeof contactInquiryUpdateStatusSchema>;
export type SettingsUpdateBody = z.infer<typeof settingsUpdateSchema>;
