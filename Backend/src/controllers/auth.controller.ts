import type { NextFunction, Request, Response } from "express";
import { authService } from "../services/auth.service";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  tokenService,
} from "../services/token.service";
import type { ClientContext } from "../types/auth.types";
import { AppError } from "../types/common";
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  GoogleLoginInput,
  LoginInput,
  RegisterInput,
  ResendOtpInput,
  ResetPasswordInput,
  UpdateMeInput,
  VerifyEmailInput,
} from "../validators/auth.validator";

const getClientContext = (req: Request): ClientContext => ({
  userAgent: req.get("user-agent") ?? "",
  ip: req.ip ?? req.socket.remoteAddress ?? "",
});

const getRefreshTokenCookie = (req: Request): string | undefined => {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const raw = cookies?.[REFRESH_TOKEN_COOKIE];
  return typeof raw === "string" && raw.length > 0 ? raw : undefined;
};

export const authController = {
  async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as RegisterInput;
      const result = await authService.register(body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },

  async verifyEmail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as VerifyEmailInput;
      const result = await authService.verifyEmail(
        body,
        getClientContext(req)
      );
      tokenService.setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(200).json({ user: result.user });
    } catch (error) {
      next(error);
    }
  },

  async resendOtp(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as ResendOtpInput;
      const result = await authService.resendOtp(body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as LoginInput;
      const result = await authService.login(body, getClientContext(req));
      tokenService.setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(200).json({ user: result.user });
    } catch (error) {
      next(error);
    }
  },

  async issueConsentToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await authService.issueConsentToken(req.body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async googleLogin(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as GoogleLoginInput;
      const result = await authService.googleLogin(
        body.idToken,
        getClientContext(req),
        {
          consentToken: body.consentToken,
          consentInitiated: body.consentInitiated,
          consentSource: body.consentSource,
        }
      );
      tokenService.setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(200).json({ user: result.user });
    } catch (error) {
      next(error);
    }
  },

  async refresh(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await authService.refresh(
        getRefreshTokenCookie(req),
        getClientContext(req)
      );
      tokenService.setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(200).json({ user: result.user });
    } catch (error) {
      tokenService.clearAuthCookies(res);
      next(error);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const cookies = req.cookies as Record<string, unknown> | undefined;
      const rawAccessToken = cookies?.[ACCESS_TOKEN_COOKIE];
      const result = await authService.logout(
        getRefreshTokenCookie(req),
        typeof rawAccessToken === "string" ? rawAccessToken : undefined
      );
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async logoutAll(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
        return;
      }
      const result = await authService.logoutAll(req.user.id);
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async forgotPassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as ForgotPasswordInput;
      const result = await authService.forgotPassword(body.email);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async resetPassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as ResetPasswordInput;
      const result = await authService.resetPassword(body);
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  me(req: Request, res: Response, next: NextFunction): void {
    if (!req.user) {
      next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
      return;
    }
    res.status(200).json({ user: req.user });
  },

  async updateMe(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
        return;
      }
      const body = req.body as UpdateMeInput;
      const result = await authService.updateMe(req.user.id, body.name);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async changePassword(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user) {
        next(new AppError(401, "Authentication required", "UNAUTHENTICATED"));
        return;
      }
      const body = req.body as ChangePasswordInput;
      const result = await authService.changePassword(req.user.id, body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
