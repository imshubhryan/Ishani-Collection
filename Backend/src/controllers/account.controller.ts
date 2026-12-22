import type { NextFunction, Request, Response } from "express";
import { accountService } from "../services/account.service";
import { shiprocketService } from "../services/shiprocket.service";
import { REFRESH_TOKEN_COOKIE, tokenService } from "../services/token.service";
import type {
  AccountCancelOrderBody,
  AccountChangePasswordBody,
  AccountOrderListQuery,
  AccountProfileUpdateBody,
  AddressCreateBody,
  AddressUpdateBody,
  DeleteAccountBody,
  PreferencesUpdateBody,
  WishlistAddBody,
} from "../validators/account.validator";

const getRefreshCookie = (req: Request): string | undefined => {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const raw = cookies?.[REFRESH_TOKEN_COOKIE];
  return typeof raw === "string" && raw.length > 0 ? raw : undefined;
};

export const accountController = {
  async getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await accountService.getProfile(req.user?.id ?? "");
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  },

  async updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await accountService.updateProfile(
        req.user?.id ?? "",
        req.body as AccountProfileUpdateBody
      );
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  },

  async uploadAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await accountService.uploadAvatar(req.user?.id ?? "", req.file);
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  },

  async removeAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await accountService.removeAvatar(req.user?.id ?? "");
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  },

  // Addresses
  async listAddresses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await accountService.listAddresses(req.user?.id ?? "");
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async createAddress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const address = await accountService.createAddress(
        req.user?.id ?? "",
        req.body as AddressCreateBody
      );
      res.status(201).json({ address });
    } catch (error) {
      next(error);
    }
  },

  async updateAddress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const address = await accountService.updateAddress(
        req.user?.id ?? "",
        String(req.params.id),
        req.body as AddressUpdateBody
      );
      res.status(200).json({ address });
    } catch (error) {
      next(error);
    }
  },

  async deleteAddress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await accountService.deleteAddress(req.user?.id ?? "", String(req.params.id));
      res.status(200).json({ message: "Address deleted." });
    } catch (error) {
      next(error);
    }
  },

  async setDefaultAddress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const address = await accountService.setDefaultAddress(
        req.user?.id ?? "",
        String(req.params.id)
      );
      res.status(200).json({ address });
    } catch (error) {
      next(error);
    }
  },

  // Orders
  async listOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as AccountOrderListQuery;
      const result = await accountService.listOrders(req.user?.id ?? "", query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const order = await accountService.getOrder(
        req.user?.id ?? "",
        String(req.params.id)
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async getOrderTracking(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const tracking = await accountService.getOrderTracking(
        req.user?.id ?? "",
        String(req.params.id)
      );
      res.status(200).json({ tracking });
    } catch (error) {
      next(error);
    }
  },

  async refreshOrderTracking(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id ?? "";
      const orderId = String(req.params.id);
      await shiprocketService.syncOrderTrackingForCustomer(userId, orderId);
      const tracking = await accountService.getOrderTracking(userId, orderId);
      const order = await accountService.getOrder(userId, orderId);
      res.status(200).json({ tracking, order });
    } catch (error) {
      next(error);
    }
  },

  async cancelOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const order = await accountService.cancelOrder(
        req.user?.id ?? "",
        String(req.params.id),
        req.body as AccountCancelOrderBody
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  // Wishlist
  async listWishlist(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await accountService.listWishlist(req.user?.id ?? "");
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async addToWishlist(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const item = await accountService.addToWishlist(
        req.user?.id ?? "",
        req.body as WishlistAddBody
      );
      res.status(201).json({ item });
    } catch (error) {
      next(error);
    }
  },

  async removeFromWishlist(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await accountService.removeFromWishlist(
        req.user?.id ?? "",
        String(req.params.productId)
      );
      res.status(200).json({ message: "Removed from wishlist." });
    } catch (error) {
      next(error);
    }
  },

  // Security & Sessions
  async changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await accountService.changePassword(
        req.user?.id ?? "",
        req.body as AccountChangePasswordBody
      );
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await accountService.listSessions(
        req.user?.id ?? "",
        getRefreshCookie(req)
      );
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await accountService.revokeSession(
        req.user?.id ?? "",
        String(req.params.id)
      );
      res.status(200).json({ message: "Session revoked." });
    } catch (error) {
      next(error);
    }
  },

  async logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await accountService.logoutAllSessions(req.user?.id ?? "");
      tokenService.clearAuthCookies(res);
      res.status(200).json({ message: "Logged out from all devices." });
    } catch (error) {
      next(error);
    }
  },

  // Preferences & Delete Account
  async updatePreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await accountService.updatePreferences(
        req.user?.id ?? "",
        req.body as PreferencesUpdateBody
      );
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  },

  async deleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await accountService.deleteAccount(
        req.user?.id ?? "",
        req.body as DeleteAccountBody
      );
      tokenService.clearAuthCookies(res);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
