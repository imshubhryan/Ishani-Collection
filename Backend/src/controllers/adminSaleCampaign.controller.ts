import type { NextFunction, Request, Response } from "express";
import { saleCampaignService } from "../services/saleCampaign.service";
import type {
  SaleCampaignCreateBody,
  SaleCampaignListQuery,
  SaleCampaignUpdateBody,
} from "../validators/saleCampaign.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminSaleCampaignController = {
  async list(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as SaleCampaignListQuery;
      const result = await saleCampaignService.listCampaigns(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const campaign = await saleCampaignService.getCampaign(String(req.params.id));
      res.status(200).json({ campaign });
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const campaign = await saleCampaignService.createCampaign(
        req.body as SaleCampaignCreateBody,
        getAdminContext(req)
      );
      res.status(201).json({ campaign });
    } catch (error) {
      next(error);
    }
  },

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const campaign = await saleCampaignService.updateCampaign(
        String(req.params.id),
        req.body as SaleCampaignUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ campaign });
    } catch (error) {
      next(error);
    }
  },

  async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { status } = req.body as {
        status: "draft" | "scheduled" | "active" | "inactive";
      };
      const campaign = await saleCampaignService.updateStatus(
        String(req.params.id),
        status,
        getAdminContext(req)
      );
      res.status(200).json({ campaign });
    } catch (error) {
      next(error);
    }
  },

  async getAffectedProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await saleCampaignService.getAffectedProductsPreview(
        String(req.params.id)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await saleCampaignService.deleteCampaign(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
