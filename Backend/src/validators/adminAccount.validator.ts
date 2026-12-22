import { z } from "zod";

export const adminAccountUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(60, "Name must be at most 60 characters"),
});

export const adminChangePasswordSchema = z.object({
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

export type AdminAccountUpdateBody = z.infer<typeof adminAccountUpdateSchema>;
export type AdminChangePasswordBody = z.infer<typeof adminChangePasswordSchema>;
