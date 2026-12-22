import type { NextFunction, Request, Response } from "express";
import type { NotificationScope } from "../dao/notification.dao";
import { notificationService } from "../services/notification.service";
import type { NotificationListQuery } from "../validators/notification.validator";

const getCustomerScope = (req: Request): NotificationScope => ({
  recipientType: "customer",
  recipientId: req.user!.id,
});

const getAdminScope = (): NotificationScope => ({
  recipientType: "admin",
  recipientId: null,
});

export const notificationController = {
  // Customer endpoints
  async listCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const query = (res.locals.validatedQuery as NotificationListQuery | undefined) ?? {
        page: Math.max(1, Number(req.query.page) || 1),
        limit: Math.min(50, Math.max(1, Number(req.query.limit) || 20)),
        unreadOnly: req.query.unreadOnly === "true",
        since: typeof req.query.since === "string" ? req.query.since : undefined,
      };
      const result = await notificationService.listNotifications(
        getCustomerScope(req),
        query
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async unreadCountCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.getUnreadCount(
        getCustomerScope(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async markReadCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.markAsRead(
        getCustomerScope(req),
        String(req.params.id ?? "")
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async markAllReadCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.markAllAsRead(
        getCustomerScope(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async deleteCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.deleteNotification(
        getCustomerScope(req),
        String(req.params.id ?? "")
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async clearReadCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.clearReadNotifications(
        getCustomerScope(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  // Admin endpoints
  async listAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const query = (res.locals.validatedQuery as NotificationListQuery | undefined) ?? {
        page: Math.max(1, Number(req.query.page) || 1),
        limit: Math.min(50, Math.max(1, Number(req.query.limit) || 20)),
        unreadOnly: req.query.unreadOnly === "true",
        since: typeof req.query.since === "string" ? req.query.since : undefined,
      };
      const result = await notificationService.listNotifications(
        getAdminScope(),
        query
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async unreadCountAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.getUnreadCount(getAdminScope());
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async markReadAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.markAsRead(
        getAdminScope(),
        String(req.params.id ?? "")
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async markAllReadAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.markAllAsRead(getAdminScope());
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async deleteAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.deleteNotification(
        getAdminScope(),
        String(req.params.id ?? "")
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },

  async clearReadAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationService.clearReadNotifications(
        getAdminScope()
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
};
