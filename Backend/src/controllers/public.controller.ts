import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { bannerDao } from "../dao/banner.dao";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";
import { contactInquiryService } from "../services/contactInquiry.service";
import { contentService } from "../services/content.service";
import { newsletterService } from "../services/newsletter.service";
import { publicProductService } from "../services/publicProduct.service";
import { lookupIndianPincode } from "../services/pincode.service";
import { settingsService } from "../services/settings.service";
import { shiprocketService } from "../services/shiprocket.service";
import type {
  NewsletterSubscribeBody,
  PublicProductListQuery,
} from "../validators/public.validator";
import type { ContactInquiryCreateBody } from "../validators/phase5.validator";
import type { PublicSaleProductsQuery } from "../validators/saleCampaign.validator";

export const publicController = {
  async listBanners(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await bannerDao.findActivePublic(new Date());
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async listContentPages(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await contentService.getPublicContentPages();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async getContentPageBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = await contentService.getPublicContentPageBySlug(String(req.params.slug));
      res.status(200).json({ page });
    } catch (error) {
      next(error);
    }
  },

  async listFaqs(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await contentService.getPublicFaqs();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async getSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const settings = await settingsService.getPublicSettings();
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  },

  async listCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await categoryDao.findActivePublic();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async listCollections(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await collectionDao.findActivePublic();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async listProducts(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as PublicProductListQuery;
      const result = await publicProductService.listProducts(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getProductBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await publicProductService.getProductBySlug(
        String(req.params.slug ?? "")
      );
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async listSaleProducts(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as PublicSaleProductsQuery;
      const result = await publicProductService.listSaleProducts(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getActiveSaleCampaigns(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.setHeader("Cache-Control", "no-store");
      const result = await publicProductService.getActiveSaleSummary();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getSitemap(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const xml = await publicProductService.buildSitemapXml();
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.status(200).send(xml);
    } catch (error) {
      next(error);
    }
  },

  async subscribeNewsletter(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as NewsletterSubscribeBody;
      const result = await newsletterService.subscribe(body.email);
      res.status(result.alreadySubscribed ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  },

  async submitContactInquiry(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const body = req.body as ContactInquiryCreateBody;
      const result = await contactInquiryService.submitInquiry(body);
      res.status(201).json({
        success: true,
        inquiry: result,
        message: "Thank you for contacting Ishani Collection. Our atelier team will respond shortly.",
      });
    } catch (error) {
      next(error);
    }
  },

  async checkShippingServiceability(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const pincode = String(req.query.pincode ?? "").trim();
      const cod = String(req.query.cod ?? "0") === "1" || String(req.query.cod ?? "") === "true";

      if (!/^[1-9][0-9]{5}$/.test(pincode)) {
        res.status(400).json({
          message: "Please enter a valid 6-digit Indian pincode.",
          code: "INVALID_PINCODE",
        });
        return;
      }

      if (!shiprocketService.isConfigured() || !/^[1-9][0-9]{5}$/.test(env.SHIPROCKET_PICKUP_PINCODE)) {
        res.status(200).json({
          configured: false,
          pincode,
          serviceable: null,
          couriers: [],
          message: "Live courier serviceability check is not configured yet.",
        });
        return;
      }

      const result = await shiprocketService.checkPincodeServiceability({
        deliveryPostcode: pincode,
        cod,
      });
      res.status(200).json({
        configured: true,
        pincode,
        ...result,
      });
    } catch (error) {
      next(error);
    }
  },

  async lookupPincode(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const pincode = String(req.params.pincode ?? "").trim();
      const result = await lookupIndianPincode(pincode);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
