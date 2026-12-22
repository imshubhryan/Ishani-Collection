import { z } from "zod";

const storedImageSchema = z.object({
  url: z.string().url("Image URL must be valid"),
  publicId: z.string().trim().min(1, "Image publicId is required"),
});

export const categoryBodySchema = z.object({
  name: z.string().trim().min(2, "Category name must be at least 2 characters").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  image: storedImageSchema.nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export const categoryUpdateSchema = categoryBodySchema.partial();

export const collectionBodySchema = z.object({
  name: z.string().trim().min(2, "Collection name must be at least 2 characters").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  description: z.string().trim().max(500).default(""),
  banner: storedImageSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});

export const collectionUpdateSchema = collectionBodySchema.partial();

export const productVariantSchema = z.object({
  _id: z.string().trim().optional(),
  colourName: z.string().trim().min(1, "Colour name is required").max(60),
  colourHex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Colour hex must be in #RRGGBB format"),
  sku: z.string().trim().min(2, "Variant SKU is required").max(60),
  stockQty: z.coerce.number().min(0, "Stock cannot be negative"),
  images: z
    .array(storedImageSchema)
    .max(8, "At most 8 images per variant")
    .default([]),
});

const baseProductSchema = z.object({
  name: z.string().trim().min(2, "Product name is required").max(140),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  description: z.string().trim().max(2500).default(""),
  category: z.string().trim().min(1, "Category is required"),
  collections: z.array(z.string().trim()).default([]),
  workType: z.enum(["Printed", "Embroidered", "Woven", "Plain", "Handwork"]),
  composition: z.string().trim().min(2, "Composition is required").max(180),
  width: z.string().trim().min(1, "Width is required").max(60),
  care: z.string().trim().max(300).default(""),
  origin: z.string().trim().max(120).default(""),
  saleUnit: z.enum(["metre", "piece", "set"]),
  minOrderQty: z.coerce.number().min(0.25, "Minimum order qty must be at least 0.25"),
  orderStep: z.coerce.number().min(0.25, "Order step must be at least 0.25"),
  pricePaise: z.coerce.number().int().min(100, "Price must be at least ₹1"),
  mrpPaise: z.coerce.number().int().min(100).nullable().optional(),
  gstPercent: z.coerce.number().min(0).max(28).default(5),
  sku: z.string().trim().min(2, "SKU is required").max(60),
  variants: z
    .array(productVariantSchema)
    .min(1, "At least one variant is required"),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  isActive: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
});

export const productCreateSchema = baseProductSchema.refine(
  (data) =>
    data.mrpPaise === undefined ||
    data.mrpPaise === null ||
    data.mrpPaise >= data.pricePaise,
  {
    path: ["mrpPaise"],
    message: "MRP must be greater than or equal to selling price",
  }
);

export const productUpdateSchema = baseProductSchema.partial().refine(
  (data) =>
    data.mrpPaise === undefined ||
    data.mrpPaise === null ||
    data.pricePaise === undefined ||
    data.mrpPaise >= data.pricePaise,
  {
    path: ["mrpPaise"],
    message: "MRP must be greater than or equal to selling price",
  }
);

export const productListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().optional(),
  status: z.enum(["all", "active", "hidden", "archived"]).default("all"),
  stock: z.enum(["all", "low", "out"]).default("all"),
});

export const bulkProductActionSchema = z
  .object({
    ids: z.array(z.string().trim().min(1)).min(1, "Select at least one product"),
    action: z.enum(["hide", "show", "change_category"]),
    categoryId: z.string().trim().optional(),
  })
  .refine(
    (data) => data.action !== "change_category" || Boolean(data.categoryId),
    {
      path: ["categoryId"],
      message: "categoryId is required when changing category",
    }
  );

export const inventoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  stock: z.enum(["all", "low", "out"]).default("all"),
});

export const updateVariantStockSchema = z.object({
  productId: z.string().trim().min(1, "productId is required"),
  variantId: z.string().trim().min(1, "variantId is required"),
  stockQty: z.coerce.number().min(0, "Stock cannot be negative"),
});

export const updateThresholdSchema = z.object({
  lowStockThreshold: z.coerce
    .number()
    .int()
    .min(0, "Threshold cannot be negative")
    .max(500),
});

export type CategoryBody = z.infer<typeof categoryBodySchema>;
export type CategoryUpdateBody = z.infer<typeof categoryUpdateSchema>;
export type CollectionBody = z.infer<typeof collectionBodySchema>;
export type CollectionUpdateBody = z.infer<typeof collectionUpdateSchema>;
export type ProductCreateBody = z.infer<typeof productCreateSchema>;
export type ProductUpdateBody = z.infer<typeof productUpdateSchema>;
export type ProductListQuery = z.infer<typeof productListQuerySchema>;
export type BulkProductActionBody = z.infer<typeof bulkProductActionSchema>;
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;
export type UpdateVariantStockBody = z.infer<typeof updateVariantStockSchema>;
export type UpdateThresholdBody = z.infer<typeof updateThresholdSchema>;
