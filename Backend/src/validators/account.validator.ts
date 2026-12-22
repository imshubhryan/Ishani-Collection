import { z } from "zod";

export const normalizeIndianPhone = (raw: string): string => {
  const digits = raw.replace(/[\s\-()+]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
};

const indianPhoneSchema = z
  .string()
  .trim()
  .transform(normalizeIndianPhone)
  .refine((val) => /^[6-9]\d{9}$/.test(val), {
    message: "Enter a valid 10-digit Indian mobile number",
  });

const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit Indian PIN code");

export const accountProfileUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(60, "Name must be at most 60 characters"),
  phone: z
    .union([z.literal(""), z.null(), indianPhoneSchema])
    .optional()
    .transform((val) => (val === "" || val === undefined ? null : val)),
});

const addressBaseSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(80),
  phone: indianPhoneSchema,
  houseNumber: z.string().trim().max(80).optional().default(""),
  street: z.string().trim().max(120).optional().default(""),
  locality: z.string().trim().max(120).optional().default(""),
  postOffice: z.string().trim().max(120).optional().default(""),
  line1: z.string().trim().max(160).optional().default(""),
  line2: z.string().trim().max(160).optional().default(""),
  landmark: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().min(2, "City is required").max(80),
  district: z.string().trim().max(80).optional().default(""),
  state: z.string().trim().min(2, "State is required").max(80),
  pincode: pincodeSchema,
  country: z.string().trim().min(2).max(60).optional().default("India"),
  label: z.enum(["Home", "Work", "Other"]).default("Home"),
  isDefault: z.boolean().optional().default(false),
});

export const addressCreateSchema = addressBaseSchema
  .transform((val) => {
    const composedLine1 =
      val.line1 ||
      [val.houseNumber, val.street].filter(Boolean).join(", ");
    const composedLine2 = val.line2 || val.locality || "";
    return {
      ...val,
      line1: composedLine1.trim(),
      line2: composedLine2.trim(),
    };
  })
  .refine((val) => val.line1.length >= 3, {
    message: "Address line 1 or house/street details are required",
    path: ["line1"],
  });

export const addressUpdateSchema = addressBaseSchema.partial().transform((val) => {
  if (val.line1 !== undefined || val.houseNumber !== undefined || val.street !== undefined) {
    const composed =
      val.line1?.trim() ||
      [val.houseNumber, val.street].filter(Boolean).join(", ").trim();
    if (composed) {
      val.line1 = composed;
    }
  }
  if (val.line2 === undefined && val.locality !== undefined) {
    val.line2 = val.locality;
  }
  return val;
});

export const accountOrderListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z
    .enum(["all", "processing", "shipped", "delivered", "cancelled"])
    .optional()
    .default("all"),
  search: z.string().trim().max(40).optional().default(""),
});

export const accountCancelOrderSchema = z.object({
  reason: z.string().trim().max(240).optional().default(""),
});

export const wishlistAddSchema = z.object({
  productId: z.string().trim().min(1, "Product ID is required"),
  variantId: z.string().trim().nullable().optional(),
});

export const accountChangePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, "Current password is required")
    .max(72, "Password must be at most 72 characters"),
  newPassword: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: "Password must not be only whitespace",
    })
    .pipe(
      z
        .string()
        .min(8, "New password must be at least 8 characters")
        .max(72, "New password must be at most 72 characters")
    ),
});

export const preferencesUpdateSchema = z.object({
  offerEmails: z.boolean(),
});

export const deleteAccountSchema = z.object({
  password: z.string().max(72).optional(),
  googleIdToken: z.string().min(1).optional(),
});

export type AccountProfileUpdateBody = z.infer<typeof accountProfileUpdateSchema>;
export type AddressCreateBody = z.infer<typeof addressCreateSchema>;
export type AddressUpdateBody = z.infer<typeof addressUpdateSchema>;
export type AccountOrderListQuery = z.infer<typeof accountOrderListQuerySchema>;
export type AccountCancelOrderBody = z.infer<typeof accountCancelOrderSchema>;
export type WishlistAddBody = z.infer<typeof wishlistAddSchema>;
export type AccountChangePasswordBody = z.infer<typeof accountChangePasswordSchema>;
export type PreferencesUpdateBody = z.infer<typeof preferencesUpdateSchema>;
export type DeleteAccountBody = z.infer<typeof deleteAccountSchema>;
