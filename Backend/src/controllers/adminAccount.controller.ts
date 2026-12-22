import type { NextFunction, Request, Response } from "express";
import { adminAccountService } from "../services/adminAccount.service";
import { tokenService } from "../services/token.service";
import type {
  AdminAccountUpdateBody,
  AdminChangePasswordBody,
} from "../validators/adminAccount.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminAccountController = {
  async getAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const account = await adminAccountService.getAccount(req.user?.id ?? "");
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },

  async updateAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as AdminAccountUpdateBody;
      const account = await adminAccountService.updateAccountName(
        req.user?.id ?? "",
        body,
        getAdminContext(req)
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },

  async uploadAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const account = await adminAccountService.uploadAvatar(
        req.user?.id ?? "",
        req.file,
        getAdminContext(req)
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },

  async removeAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const account = await adminAccountService.removeAvatar(
        req.user?.id ?? "",
        getAdminContext(req)
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },

  async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as AdminChangePasswordBody;
      const result = await adminAccountService.changePassword(
        req.user?.id ?? "",
        body,
        getAdminContext(req)
      );
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
