import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  ACCESS_TOKEN_COOKIE,
  CSRF_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import { AppError } from "../types/common";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const PUBLIC_AUTH_EXEMPT_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/verify-email",
  "/api/auth/resend-otp",
  "/api/auth/google",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/webhooks/razorpay",
]);

const timingSafeEqualStrings = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
};

export const ensureCsrfCookie = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const cookies = req.cookies as Record<string, unknown> | undefined;
  const hasSessionCookie =
    (typeof cookies?.[ACCESS_TOKEN_COOKIE] === "string" &&
      (cookies[ACCESS_TOKEN_COOKIE] as string).length > 0) ||
    (typeof cookies?.[REFRESH_TOKEN_COOKIE] === "string" &&
      (cookies[REFRESH_TOKEN_COOKIE] as string).length > 0);
  const hasCsrfCookie =
    typeof cookies?.[CSRF_TOKEN_COOKIE] === "string" &&
    (cookies[CSRF_TOKEN_COOKIE] as string).length > 0;

  if (hasSessionCookie && !hasCsrfCookie) {
    tokenService.setCsrfCookie(res);
  }

  next();
};

export const requireCsrf = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const requestPath = req.originalUrl.split("?")[0];
  if (PUBLIC_AUTH_EXEMPT_PATHS.has(requestPath)) {
    next();
    return;
  }

  const cookies = req.cookies as Record<string, unknown> | undefined;
  const hasAuthCookie =
    (typeof cookies?.[ACCESS_TOKEN_COOKIE] === "string" &&
      (cookies[ACCESS_TOKEN_COOKIE] as string).length > 0) ||
    (typeof cookies?.[REFRESH_TOKEN_COOKIE] === "string" &&
      (cookies[REFRESH_TOKEN_COOKIE] as string).length > 0);

  if (!hasAuthCookie) {
    next();
    return;
  }

  const cookieToken = cookies?.[CSRF_TOKEN_COOKIE];
  const headerToken = req.get("x-csrf-token");

  if (
    typeof cookieToken !== "string" ||
    !cookieToken ||
    typeof headerToken !== "string" ||
    !headerToken ||
    !timingSafeEqualStrings(cookieToken, headerToken)
  ) {
    next(new AppError(403, "Invalid or missing CSRF token", "CSRF_TOKEN_INVALID"));
    return;
  }

  next();
};
