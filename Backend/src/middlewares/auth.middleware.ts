import type { NextFunction, Request, Response } from "express";
import { userDao } from "../dao/user.dao";
import { toPublicUser } from "../services/auth.service";
import { ACCESS_TOKEN_COOKIE, tokenService } from "../services/token.service";
import { tokenBlacklistService } from "../services/tokenBlacklist.service";
import type { UserRole } from "../types/auth.types";
import { AppError } from "../types/common";

export const requireAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[ACCESS_TOKEN_COOKIE];
    if (typeof rawToken !== "string" || !rawToken) {
      next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
      return;
    }

    const payload = tokenService.verifyAccessToken(rawToken);
    if (await tokenBlacklistService.isAccessTokenRevoked(payload)) {
      next(new AppError(401, "Access token has been revoked", "TOKEN_REVOKED"));
      return;
    }

    const user = await userDao.findById(payload.sub, true);

    if (!user || !user.isActive) {
      next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
      return;
    }

    if (user.lastPasswordChangedAt) {
      const changedAtMs = user.lastPasswordChangedAt.getTime();
      const issuedBeforeChange =
        typeof payload.iatMs === "number"
          ? payload.iatMs < changedAtMs
          : typeof payload.iat === "number" &&
            (payload.iat + 1) * 1000 <= changedAtMs;
      if (issuedBeforeChange) {
        next(new AppError(401, "Session expired after password change", "UNAUTHENTICATED"));
        return;
      }
    }

    req.user = toPublicUser(user);
    next();
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }
    next(new AppError(401, "Invalid or expired session", "UNAUTHENTICATED"));
  }
};

export const requireRole =
  (...allowedRoles: UserRole[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, "Insufficient permissions", "FORBIDDEN"));
      return;
    }

    next();
  };
