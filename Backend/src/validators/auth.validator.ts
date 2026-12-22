import { z } from "zod";

const nameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(80, "Name must be at most 80 characters");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Please enter a valid email address")
  .max(254, "Email address is too long");

const passwordSchema = z
  .string()
  .refine((val) => val.trim().length > 0, {
    message: "Password must not be only whitespace",
  })
  .pipe(
    z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(72, "Password must be at most 72 characters")
  );

const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Verification code must be 6 digits");

const purposeSchema = z.enum(["verify_email", "reset_password"]);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  termsAccepted: z.literal(true, {
    message: "Please accept the Terms & Conditions and Privacy Policy to continue.",
  }),
  privacyPolicyAccepted: z.literal(true, {
    message: "Please accept the Terms & Conditions and Privacy Policy to continue.",
  }),
  termsVersion: z.string().trim().max(40).nullable().optional(),
  privacyPolicyVersion: z.string().trim().max(40).nullable().optional(),
});

export const verifyEmailSchema = z.object({
  email: emailSchema,
  otp: otpSchema,
});

export const resendOtpSchema = z.object({
  email: emailSchema,
  purpose: purposeSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .max(72, "Password must be at most 72 characters"),
});

export const consentTokenSchema = z.object({
  termsAccepted: z.literal(true),
  privacyPolicyAccepted: z.literal(true),
  termsVersion: z.string().trim().max(40).nullable().optional(),
  privacyPolicyVersion: z.string().trim().max(40).nullable().optional(),
  source: z.enum(["login_page_google", "register_page_google"]).default("login_page_google"),
});

export const googleLoginSchema = z.object({
  idToken: z.string().trim().min(1, "Google ID token is required"),
  consentToken: z.string().trim().min(1).max(1500).optional(),
  consentInitiated: z.boolean().optional(),
  consentSource: z.string().trim().max(80).optional(),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  email: emailSchema,
  otp: otpSchema,
  newPassword: passwordSchema,
});

export const updateMeSchema = z.object({
  name: nameSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, "Current password is required")
    .max(72, "Password must be at most 72 characters"),
  newPassword: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendOtpInput = z.infer<typeof resendOtpSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
