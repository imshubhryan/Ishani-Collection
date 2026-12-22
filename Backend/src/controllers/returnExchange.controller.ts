import type { NextFunction, Request, Response } from "express";
import { cloudinaryService } from "../services/cloudinary.service";
import { returnExchangeService } from "../services/returnExchange.service";
import { AppError } from "../types/common";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const returnExchangeController = {
  // Public
  async getPublicPolicy(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const policy = await returnExchangeService.getPublicPolicy();
      res.status(200).json({ policy });
    } catch (error) {
      next(error);
    }
  },

  // Customer (Authenticated)
  async listEligibleOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await returnExchangeService.listCustomerEligibleOrders(req.user!.id);
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },

  async uploadEvidenceImages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        throw new AppError(400, "Please select at least one image file.", "FILES_REQUIRED");
      }
      if (files.length > 5) {
        throw new AppError(400, "At most 5 evidence photos can be uploaded.", "TOO_MANY_FILES");
      }

      const uploaded = await Promise.all(
        files.map((file) =>
          cloudinaryService.uploadBuffer(file.buffer, "ishani-collection/returns")
        )
      );
      res.status(201).json({
        images: uploaded.map((item) => ({
          url: item.url,
          publicId: item.publicId,
        })),
      });
    } catch (error) {
      next(error);
    }
  },

  async createRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const created = await returnExchangeService.createCustomerRequest(
        req.user!.id,
        req.body
      );
      res.status(201).json({ request: created });
    } catch (error) {
      next(error);
    }
  },

  async listCustomerRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await returnExchangeService.listCustomerRequests(req.user!.id);
      res.status(200).json({ requests: items });
    } catch (error) {
      next(error);
    }
  },

  async getCustomerRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.getCustomerRequest(
        req.user!.id,
        String(req.params.id)
      );
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  async cancelCustomerRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.cancelCustomerRequest(
        req.user!.id,
        String(req.params.id)
      );
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  // Admin
  async listAdminRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await returnExchangeService.listAdminRequests(req.query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getAdminRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.getAdminRequestDetail(String(req.params.id));
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  async updateAdminStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.updateAdminStatus(
        String(req.params.id),
        req.body,
        getAdminContext(req)
      );
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  async addAdminNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.addAdminNote(
        String(req.params.id),
        String(req.body.note),
        getAdminContext(req)
      );
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  async triggerReversePickup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await returnExchangeService.createOrRetryReversePickup(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async triggerExchangeShipment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await returnExchangeService.createOrRetryExchangeShipment(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async triggerRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const doc = await returnExchangeService.initiateRefund(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ request: doc });
    } catch (error) {
      next(error);
    }
  },

  async getAdminPolicy(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const policy = await returnExchangeService.getAdminPolicy();
      res.status(200).json({ policy });
    } catch (error) {
      next(error);
    }
  },

  async updateAdminPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const policy = await returnExchangeService.updateAdminPolicy(
        req.body,
        getAdminContext(req)
      );
      res.status(200).json({ policy });
    } catch (error) {
      next(error);
    }
  },
};
