import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const envCandidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../../.env"),
  path.resolve(__dirname, "../../../.env"),
];
const envFilePath = envCandidates.find((candidate) => fs.existsSync(candidate));
if (envFilePath) {
  process.loadEnvFile(envFilePath);
}

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(5000),
  MONGO_URI: z.string().default(""),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  ACCESS_TOKEN_EXPIRES_IN: z
    .string()
    .trim()
    .min(1, "ACCESS_TOKEN_EXPIRES_IN is required")
    .default("15m"),
  REFRESH_TOKEN_EXPIRES_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(90)
    .default(7),
  GOOGLE_CLIENT_ID: z.string().trim().default(""),
  MAIL_FROM: z
    .string()
    .trim()
    .min(1, "MAIL_FROM is required")
    .default("no-reply@ishanicollection.local"),
  RESEND_API_KEY: z.string().trim().default(""),
  EMAIL_FROM: z.string().trim().default(""),
  ADMIN_EMAIL: z.string().trim().default(""),
  ADMIN_NEW_CUSTOMER_EMAIL_ENABLED: z
    .string()
    .trim()
    .default("true")
    .transform((val) => val.toLowerCase() !== "false"),
  CLIENT_URL: z
    .string()
    .trim()
    .url("CLIENT_URL must be a valid URL")
    .default("http://localhost:5173"),
  CORS_ALLOWED_ORIGINS: z.string().trim().default(""),
  COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
  CLOUDINARY_CLOUD_NAME: z.string().trim().default(""),
  CLOUDINARY_API_KEY: z.string().trim().default(""),
  CLOUDINARY_API_SECRET: z.string().trim().default(""),
  REDIS_URL: z.string().trim().default(""),
  SOCKET_IO_ENABLED: z
    .string()
    .trim()
    .default("true")
    .transform((val) => val.toLowerCase() !== "false"),
  RAZORPAY_KEY_ID: z.string().trim().default(""),
  RAZORPAY_KEY_SECRET: z.string().trim().default(""),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().default(""),
  SHIPROCKET_API_BASE_URL: z
    .string()
    .trim()
    .default("https://apiv2.shiprocket.in/v1/external"),
  SHIPROCKET_EMAIL: z.string().trim().default(""),
  SHIPROCKET_PASSWORD: z.string().trim().default(""),
  SHIPROCKET_PICKUP_LOCATION: z.string().trim().default("Primary"),
  SHIPROCKET_PICKUP_PINCODE: z.string().trim().default(""),
  SHIPROCKET_WEBHOOK_TOKEN: z.string().trim().default(""),
});

export const envSchema = baseEnvSchema.superRefine((data, ctx) => {
  if (data.NODE_ENV !== "production") {
    return;
  }
  if (!data.MONGO_URI.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["MONGO_URI"],
      message: "MONGO_URI is required in production",
    });
  }
  if (!data.REDIS_URL.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["REDIS_URL"],
      message: "REDIS_URL is required in production",
    });
  }
  if (!data.RAZORPAY_WEBHOOK_SECRET.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["RAZORPAY_WEBHOOK_SECRET"],
      message: "RAZORPAY_WEBHOOK_SECRET is required in production",
    });
  }
  try {
    const url = new URL(data.CLIENT_URL);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CLIENT_URL"],
        message: "CLIENT_URL must not point to localhost in production",
      });
    }
  } catch {
    // URL format already validated by baseEnvSchema
  }
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  const details = parsedEnv.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${details}`);
}

export type EnvConfig = z.infer<typeof envSchema>;
export const env: EnvConfig = parsedEnv.data;

export const getAllowedCorsOrigins = (): Set<string> => {
  const origins = new Set<string>();
  const addOrigin = (raw: string) => {
    const trimmed = raw.trim().replace(/\/+$/, "");
    if (!trimmed || trimmed === "*") return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed extra origins
    }
  };
  addOrigin(env.CLIENT_URL);
  if (env.CORS_ALLOWED_ORIGINS) {
    for (const part of env.CORS_ALLOWED_ORIGINS.split(",")) {
      addOrigin(part);
    }
  }
  return origins;
};
