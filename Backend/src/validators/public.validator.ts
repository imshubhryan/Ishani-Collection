import { z } from "zod";

export const publicProductListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(60),
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  collection: z.string().trim().max(120).optional(),
  minPricePaise: z.coerce.number().int().min(0).optional(),
  maxPricePaise: z.coerce.number().int().min(0).optional(),
  sort: z
    .enum(["featured", "price-asc", "price-desc", "newest"])
    .default("featured"),
});

export type PublicProductListQuery = z.infer<typeof publicProductListQuerySchema>;

export const newsletterSubscribeSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Please enter an email address.")
    .max(254, "Email address is too long.")
    .email("Please enter a valid email address.")
    .transform((value) => value.toLowerCase()),
});

export type NewsletterSubscribeBody = z.infer<typeof newsletterSubscribeSchema>;
