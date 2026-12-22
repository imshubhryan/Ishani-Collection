import { z } from "zod";

export const auditLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  entityType: z
    .enum([
      "auth",
      "product",
      "category",
      "collection",
      "inventory",
      "order",
      "customer",
      "coupon",
      "banner",
      "content",
      "settings",
    ])
    .optional(),
  action: z.string().trim().max(80).optional(),
  search: z.string().trim().max(120).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "from must be YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "to must be YYYY-MM-DD")
    .optional(),
});

export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const adminShipmentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.string().trim().max(64).optional(),
  courier: z.string().trim().max(64).optional(),
  awb: z.string().trim().max(64).optional(),
  orderNumber: z.string().trim().max(64).optional(),
  bucket: z.enum(["all", "delayed", "failed", "rto"]).default("all"),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});
