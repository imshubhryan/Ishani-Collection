import type { NextFunction, Request, Response } from "express";
import { couponService } from "../services/coupon.service";
import { customerService } from "../services/customer.service";
import { marketingService } from "../services/marketing.service";
import type {
  AnnouncementUpdateBody,
  BannerCreateBody,
  BannerUpdateBody,
  CouponCreateBody,
  CouponListQuery,
  CouponUpdateBody,
  CustomerBlockBody,
  CustomerListQuery,
} from "../validators/phase4.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminPhase4Controller = {
  // Customers
  async listCustomers(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as CustomerListQuery;
      const result = await customerService.listCustomers(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getCustomer(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await customerService.getCustomerDetail(String(req.params.id));
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async setCustomerBlock(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await customerService.setCustomerBlockStatus(
        String(req.params.id),
        req.body as CustomerBlockBody,
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  // Coupons
  async listCoupons(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as CouponListQuery;
      const result = await couponService.listCoupons(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async createCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const coupon = await couponService.createCoupon(
        req.body as CouponCreateBody,
        getAdminContext(req)
      );
      res.status(201).json({ coupon });
    } catch (error) {
      next(error);
    }
  },

  async updateCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const coupon = await couponService.updateCoupon(
        String(req.params.id),
        req.body as CouponUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ coupon });
    } catch (error) {
      next(error);
    }
  },

  async deleteCoupon(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await couponService.deleteCoupon(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  // Banners & Announcement
  async listBanners(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await marketingService.listBanners();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async createBanner(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const banner = await marketingService.createBanner(
        req.body as BannerCreateBody,
        getAdminContext(req)
      );
      res.status(201).json({ banner });
    } catch (error) {
      next(error);
    }
  },

  async updateBanner(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const banner = await marketingService.updateBanner(
        String(req.params.id),
        req.body as BannerUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ banner });
    } catch (error) {
      next(error);
    }
  },

  async deleteBanner(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await marketingService.deleteBanner(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ message: "Banner deleted" });
    } catch (error) {
      next(error);
    }
  },

  async getAnnouncement(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await marketingService.getAnnouncement();
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },

  async updateAnnouncement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await marketingService.updateAnnouncement(
        req.body as AnnouncementUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
};
