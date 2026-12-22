import crypto from "node:crypto";
import type { CookieOptions, Response } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";
import type { AccessTokenPayload, UserRole } from "../types/auth.types";
import { AppError } from "../types/common";

export const ACCESS_TOKEN_COOKIE = "accessToken";
export const REFRESH_TOKEN_COOKIE = "refreshToken";
export const CSRF_TOKEN_COOKIE = "csrfToken";

const parseDurationMs = (raw: string, fallbackMs: number): number => {
  const match = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(raw.trim());
  if (!match) {
    const asSeconds = Number(raw);
    return Number.isFinite(asSeconds) && asSeconds > 0
      ? asSeconds * 1000
      : fallbackMs;
  }

  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * (multipliers[unit] ?? 60 * 1000);
};

const getBaseCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: env.COOKIE_SAME_SITE,
  secure: env.NODE_ENV === "production" || env.COOKIE_SAME_SITE === "none",
});

export const tokenService = {
  signAccessToken(userId: string, role: UserRole): string {
    const payload: AccessTokenPayload = {
      sub: userId,
      role,
      jti: crypto.randomUUID(),
      iatMs: Date.now(),
    };
    const options: SignOptions = {
      expiresIn: env.ACCESS_TOKEN_EXPIRES_IN as SignOptions["expiresIn"],
    };
    return jwt.sign(payload, env.JWT_SECRET, options);
  },

  verifyAccessToken(token: string): AccessTokenPayload {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.sub !== "string" ||
      (decoded.role !== "user" && decoded.role !== "admin")
    ) {
      throw new AppError(401, "Invalid access token");
    }
    return {
      sub: decoded.sub,
      role: decoded.role,
      jti: typeof decoded.jti === "string" && decoded.jti ? decoded.jti : undefined,
      iat: typeof decoded.iat === "number" ? decoded.iat : undefined,
      exp: typeof decoded.exp === "number" ? decoded.exp : undefined,
      iatMs: typeof decoded.iatMs === "number" ? decoded.iatMs : undefined,
    };
  },

  getAccessTokenMaxAgeSeconds(): number {
    const ms = parseDurationMs(env.ACCESS_TOKEN_EXPIRES_IN, 15 * 60 * 1000);
    return Math.max(1, Math.ceil(ms / 1000));
  },

  generateRefreshToken(): string {
    return crypto.randomBytes(48).toString("hex");
  },

  generateCsrfToken(): string {
    return crypto.randomBytes(32).toString("hex");
  },

  setCsrfCookie(res: Response, token?: string): string {
    const csrfToken = token ?? this.generateCsrfToken();
    res.cookie(CSRF_TOKEN_COOKIE, csrfToken, {
      httpOnly: false,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.NODE_ENV === "production" || env.COOKIE_SAME_SITE === "none",
      path: "/",
      maxAge: env.REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
    });
    return csrfToken;
  },

  hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
  },

  getRefreshTokenExpiresAt(): Date {
    return new Date(
      Date.now() + env.REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000
    );
  },

  setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string
  ): void {
    const base = getBaseCookieOptions();
    const accessMaxAge = parseDurationMs(
      env.ACCESS_TOKEN_EXPIRES_IN,
      15 * 60 * 1000
    );
    const refreshMaxAge =
      env.REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000;

    res.cookie(ACCESS_TOKEN_COOKIE, accessToken, {
      ...base,
      path: "/",
      maxAge: accessMaxAge,
    });

    res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, {
      ...base,
      path: "/api/auth",
      maxAge: refreshMaxAge,
    });

    this.setCsrfCookie(res);
  },

  clearAuthCookies(res: Response): void {
    const base = getBaseCookieOptions();
    res.clearCookie(ACCESS_TOKEN_COOKIE, { ...base, path: "/" });
    res.clearCookie(REFRESH_TOKEN_COOKIE, { ...base, path: "/api/auth" });
    res.clearCookie(CSRF_TOKEN_COOKIE, {
      httpOnly: false,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.NODE_ENV === "production" || env.COOKIE_SAME_SITE === "none",
      path: "/",
    });
  },
};
