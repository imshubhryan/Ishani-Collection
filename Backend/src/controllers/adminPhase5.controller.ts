import type { NextFunction, Request, Response } from "express";
import { contactInquiryService } from "../services/contactInquiry.service";
import { contentService } from "../services/content.service";
import { settingsService } from "../services/settings.service";
import type {
  ContactInquiryListQuery,
  ContactInquiryUpdateStatusBody,
  ContentPageCreateBody,
  ContentPageStatusBody,
  ContentPageUpdateBody,
  FaqCreateBody,
  FaqReorderBody,
  FaqUpdateBody,
  SettingsUpdateBody,
} from "../validators/phase5.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminPhase5Controller = {
  // Content Pages
  async listContentPages(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await contentService.listContentPages();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async getContentPageById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = await contentService.getContentPageById(String(req.params.id));
      res.status(200).json({ page });
    } catch (error) {
      next(error);
    }
  },

  async createContentPage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as ContentPageCreateBody;
      const page = await contentService.createContentPage(body, getAdminContext(req));
      res.status(201).json({ page });
    } catch (error) {
      next(error);
    }
  },

  async updateContentPage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as ContentPageUpdateBody;
      const page = await contentService.updateContentPage(
        String(req.params.id),
        body,
        getAdminContext(req)
      );
      res.status(200).json({ page });
    } catch (error) {
      next(error);
    }
  },

  async updateContentPageStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as ContentPageStatusBody;
      const page = await contentService.updateContentPageStatus(
        String(req.params.id),
        body.isPublished,
        getAdminContext(req)
      );
      res.status(200).json({ page });
    } catch (error) {
      next(error);
    }
  },

  async deleteContentPage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await contentService.deleteContentPage(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  // FAQs
  async listFaqs(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await contentService.listFaqs();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async createFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as FaqCreateBody;
      const faq = await contentService.createFaq(body, getAdminContext(req));
      res.status(201).json({ faq });
    } catch (error) {
      next(error);
    }
  },

  async updateFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as FaqUpdateBody;
      const faq = await contentService.updateFaq(
        String(req.params.id),
        body,
        getAdminContext(req)
      );
      res.status(200).json({ faq });
    } catch (error) {
      next(error);
    }
  },

  async deleteFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await contentService.deleteFaq(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async reorderFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as FaqReorderBody;
      const items = await contentService.reorderFaqs(body, getAdminContext(req));
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  // Contact Inquiries
  async listInquiries(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as ContactInquiryListQuery;
      const result = await contactInquiryService.listInquiries(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getInquiryById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const inquiry = await contactInquiryService.getInquiryById(String(req.params.id));
      res.status(200).json({ inquiry });
    } catch (error) {
      next(error);
    }
  },

  async updateInquiryStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as ContactInquiryUpdateStatusBody;
      const inquiry = await contactInquiryService.updateInquiryStatus(
        String(req.params.id),
        body,
        getAdminContext(req)
      );
      res.status(200).json({ inquiry });
    } catch (error) {
      next(error);
    }
  },

  // Settings
  async getSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const settings = await settingsService.getAdminSettings();
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  },

  async updateSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as SettingsUpdateBody;
      const settings = await settingsService.updateSettings(body, getAdminContext(req));
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  },
};
