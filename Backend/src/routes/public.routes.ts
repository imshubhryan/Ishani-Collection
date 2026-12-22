import { Router } from "express";
import { publicController } from "../controllers/public.controller";
import { returnExchangeController } from "../controllers/returnExchange.controller";
import { createStrictAuthLimiter } from "../middlewares/rateLimiter";
import { validateBody, validateQuery } from "../middlewares/validate";
import {
  newsletterSubscribeSchema,
  publicProductListQuerySchema,
} from "../validators/public.validator";
import { contactInquiryCreateSchema } from "../validators/phase5.validator";
import { publicSaleProductsQuerySchema } from "../validators/saleCampaign.validator";

const publicRouter = Router();

publicRouter.get("/banners", publicController.listBanners);
publicRouter.get("/pages", publicController.listContentPages);
publicRouter.get("/pages/:slug", publicController.getContentPageBySlug);
publicRouter.get("/faqs", publicController.listFaqs);
publicRouter.get("/settings", publicController.getSettings);
publicRouter.get("/pincode/:pincode", publicController.lookupPincode);
publicRouter.get("/shipping/serviceability", publicController.checkShippingServiceability);
publicRouter.get("/categories", publicController.listCategories);
publicRouter.get("/collections", publicController.listCollections);
publicRouter.get(
  "/products",
  validateQuery(publicProductListQuerySchema),
  publicController.listProducts
);
publicRouter.get("/products/:slug", publicController.getProductBySlug);
publicRouter.get(
  "/sale-products",
  validateQuery(publicSaleProductsQuerySchema),
  publicController.listSaleProducts
);
publicRouter.get("/sale-campaigns/active", publicController.getActiveSaleCampaigns);
publicRouter.get("/return-exchange/policy", returnExchangeController.getPublicPolicy);
publicRouter.get("/sitemap.xml", publicController.getSitemap);
publicRouter.post(
  "/newsletter",
  createStrictAuthLimiter(),
  validateBody(newsletterSubscribeSchema),
  publicController.subscribeNewsletter
);
publicRouter.post(
  "/contact",
  createStrictAuthLimiter(),
  validateBody(contactInquiryCreateSchema),
  publicController.submitContactInquiry
);

export default publicRouter;
