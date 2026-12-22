import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { AppError, type ErrorResponse, type HttpError } from "../types/common";

const isDuplicateKeyError = (
  err: unknown
): err is { code: number; keyPattern?: Record<string, unknown> } =>
  typeof err === "object" &&
  err !== null &&
  "code" in err &&
  (err as { code: unknown }).code === 11000;

const SENSITIVE_TEXT_RE =
  /(Bearer\s+[A-Za-z0-9._~+/=-]+|(?:password|token|secret|cookie|authorization|rzp_(?:test|live)_[A-Za-z0-9]+)\s*[:=]\s*[^\s,;]+)/gi;

export const redactSensitiveText = (value: string): string =>
  value.replace(SENSITIVE_TEXT_RE, "[REDACTED]");

export const sanitizeErrorForLog = (
  err: unknown,
  req?: Pick<Request, "method" | "originalUrl">
): Record<string, unknown> => ({
  method: req?.method ?? "UNKNOWN",
  path: req?.originalUrl?.split("?")[0] ?? "UNKNOWN",
  name: err instanceof Error ? err.name : typeof err,
  message: redactSensitiveText(
    err instanceof Error ? err.message : String(err ?? "Unknown error")
  ),
  ...(err instanceof Error && err.stack
    ? { stack: redactSensitiveText(err.stack.split("\n").slice(0, 5).join("\n")) }
    : {}),
});

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response<ErrorResponse>,
  _next: NextFunction
): void => {
  if (err instanceof AppError) {
    const body: ErrorResponse = { message: err.message };
    if (err.code) {
      body.code = err.code;
    }
    if (err.errors) {
      body.errors = err.errors;
    }
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const errors: Record<string, string[]> = {};
    for (const [field, detail] of Object.entries(err.errors)) {
      errors[field] = [detail.message];
    }
    res.status(400).json({
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      errors,
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    const isTooLarge = err.code === "LIMIT_FILE_SIZE";
    res.status(isTooLarge ? 413 : 400).json({
      message: isTooLarge
        ? "Uploaded file exceeds the 5 MB limit."
        : err.message || "File upload error.",
      code: isTooLarge ? "FILE_TOO_LARGE" : "UPLOAD_ERROR",
    });
    return;
  }

  if (isDuplicateKeyError(err)) {
    res.status(409).json({
      message: "A record with this unique value already exists",
      code: "DUPLICATE_KEY",
    });
    return;
  }

  const httpErr = err as HttpError | undefined;
  const statusCode =
    typeof httpErr?.statusCode === "number" && httpErr.statusCode >= 400
      ? httpErr.statusCode
      : 500;

  if (statusCode >= 500) {
    console.error("[errorHandler] Unhandled server error:", sanitizeErrorForLog(err, req));
  }

  if (
    statusCode === 429 &&
    typeof httpErr?.retryAfterSeconds === "number" &&
    httpErr.retryAfterSeconds > 0
  ) {
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil(httpErr.retryAfterSeconds))));
  }

  res.status(statusCode).json({
    message:
      statusCode >= 500
        ? "Internal Server Error"
        : httpErr?.message || "Request failed",
    ...(httpErr?.code ? { code: httpErr.code } : {}),
  });
};
