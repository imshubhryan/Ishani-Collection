import { Router } from "express";
import { z } from "zod";
import { adminAccountController } from "../controllers/adminAccount.controller";
import { adminAuditLogController } from "../controllers/adminAuditLog.controller";
import { adminCatalogueController } from "../controllers/adminCatalogue.controller";
import { adminDashboardController } from "../controllers/adminDashboard.controller";
import { adminOrderController } from "../controllers/adminOrder.controller";
import { adminPhase4Controller } from "../controllers/adminPhase4.controller";
import { adminPhase5Controller } from "../controllers/adminPhase5.controller";
import { adminSaleCampaignController } from "../controllers/adminSaleCampaign.controller";
import { returnExchangeController } from "../controllers/returnExchange.controller";
import { notificationController } from "../controllers/notification.controller";
import { requireAuth, requireRole } from "../middlewares/auth.middleware";
import { adminRateLimiter, createStrictAuthLimiter } from "../middlewares/rateLimiter";
import { uploadAvatarMiddleware, uploadImagesMiddleware } from "../middlewares/upload.middleware";
import { validateBody, validateQuery } from "../middlewares/validate";
import {
  adminAccountUpdateSchema,
  adminChangePasswordSchema,
} from "../validators/adminAccount.validator";
import { auditLogQuerySchema, adminShipmentsQuerySchema } from "../validators/admin.validator";
import {
  bulkProductActionSchema,
  categoryBodySchema,
  categoryUpdateSchema,
  collectionBodySchema,
  collectionUpdateSchema,
  inventoryQuerySchema,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
  updateThresholdSchema,
  updateVariantStockSchema,
} from "../validators/catalogue.validator";
import {
  codCollectSchema,
  orderListQuerySchema,
  orderNotesUpdateSchema,
  orderRefundSchema,
  orderStatusUpdateSchema,
  orderTrackingUpdateSchema,
} from "../validators/order.validator";
import {
  announcementUpdateSchema,
  bannerCreateSchema,
  bannerUpdateSchema,
  couponCreateSchema,
  couponListQuerySchema,
  couponUpdateSchema,
  customerBlockSchema,
  customerListQuerySchema,
} from "../validators/phase4.validator";
import {
  contentPageCreateSchema,
  contentPageStatusSchema,
  contentPageUpdateSchema,
  contactInquiryListQuerySchema,
  contactInquiryUpdateStatusSchema,
  faqCreateSchema,
  faqReorderSchema,
  faqUpdateSchema,
  settingsUpdateSchema,
} from "../validators/phase5.validator";
import { notificationListQuerySchema } from "../validators/notification.validator";
import {
  saleCampaignCreateSchema,
  saleCampaignListQuerySchema,
  saleCampaignStatusSchema,
  saleCampaignUpdateSchema,
} from "../validators/saleCampaign.validator";
import {
  adminReturnExchangeListQuerySchema,
  adminReturnExchangeNoteSchema,
  adminReturnExchangePolicySchema,
  adminReturnExchangeStatusSchema,
} from "../validators/returnExchange.validator";

const adminRouter = Router();

adminRouter.use(adminRateLimiter, requireAuth, requireRole("admin"));

adminRouter.get("/dashboard", adminDashboardController.getDashboard);
adminRouter.get("/account", adminAccountController.getAccount);
adminRouter.patch(
  "/account",
  validateBody(adminAccountUpdateSchema),
  adminAccountController.updateAccount
);
adminRouter.post(
  "/account/avatar",
  uploadAvatarMiddleware,
  adminAccountController.uploadAvatar
);
adminRouter.delete("/account/avatar", adminAccountController.removeAvatar);
adminRouter.post(
  "/account/change-password",
  createStrictAuthLimiter(),
  validateBody(adminChangePasswordSchema),
  adminAccountController.changePassword
);
adminRouter.get(
  "/audit-logs",
  validateQuery(auditLogQuerySchema),
  adminAuditLogController.listAuditLogs
);

// Categories
adminRouter.get("/categories", adminCatalogueController.listCategories);
adminRouter.post(
  "/categories",
  validateBody(categoryBodySchema),
  adminCatalogueController.createCategory
);
adminRouter.patch(
  "/categories/:id",
  validateBody(categoryUpdateSchema),
  adminCatalogueController.updateCategory
);
adminRouter.delete("/categories/:id", adminCatalogueController.deleteCategory);

// Collections
adminRouter.get("/collections", adminCatalogueController.listCollections);
adminRouter.post(
  "/collections",
  validateBody(collectionBodySchema),
  adminCatalogueController.createCollection
);
adminRouter.patch(
  "/collections/:id",
  validateBody(collectionUpdateSchema),
  adminCatalogueController.updateCollection
);
adminRouter.delete("/collections/:id", adminCatalogueController.deleteCollection);

// Products
adminRouter.get(
  "/products",
  validateQuery(productListQuerySchema),
  adminCatalogueController.listProducts
);
adminRouter.post(
  "/products",
  validateBody(productCreateSchema),
  adminCatalogueController.createProduct
);
adminRouter.post(
  "/products/bulk",
  validateBody(bulkProductActionSchema),
  adminCatalogueController.bulkAction
);
adminRouter.get("/products/:id", adminCatalogueController.getProduct);
adminRouter.patch(
  "/products/:id",
  validateBody(productUpdateSchema),
  adminCatalogueController.updateProduct
);
adminRouter.patch(
  "/products/:id/visibility",
  validateBody(z.object({ isActive: z.boolean() })),
  adminCatalogueController.toggleVisibility
);
adminRouter.patch(
  "/products/:id/archive",
  adminCatalogueController.archiveProduct
);
adminRouter.delete("/products/:id", adminCatalogueController.deleteProduct);
adminRouter.patch(
  "/products/:id/restore",
  adminCatalogueController.restoreProduct
);
adminRouter.post(
  "/products/:id/duplicate",
  adminCatalogueController.duplicateProduct
);

// Inventory
adminRouter.get(
  "/inventory",
  validateQuery(inventoryQuerySchema),
  adminCatalogueController.listInventory
);
adminRouter.patch(
  "/inventory/stock",
  validateBody(updateVariantStockSchema),
  adminCatalogueController.updateStock
);
adminRouter.patch(
  "/inventory/threshold",
  validateBody(updateThresholdSchema),
  adminCatalogueController.updateThreshold
);

// Image upload
adminRouter.post(
  "/uploads/images",
  uploadImagesMiddleware,
  adminCatalogueController.uploadImages
);

// Orders
adminRouter.get(
  "/orders",
  validateQuery(orderListQuerySchema),
  adminOrderController.listOrders
);
adminRouter.get(
  "/orders/export",
  validateQuery(orderListQuerySchema),
  adminOrderController.exportCsv
);
adminRouter.get("/orders/:id", adminOrderController.getOrder);
adminRouter.patch(
  "/orders/:id/status",
  validateBody(orderStatusUpdateSchema),
  adminOrderController.updateStatus
);
adminRouter.patch(
  "/orders/:id/tracking",
  validateBody(orderTrackingUpdateSchema),
  adminOrderController.updateTracking
);
adminRouter.patch(
  "/orders/:id/notes",
  validateBody(orderNotesUpdateSchema),
  adminOrderController.updateNotes
);
adminRouter.post(
  "/orders/:id/refund",
  validateBody(orderRefundSchema),
  adminOrderController.recordRefund
);
adminRouter.post(
  "/orders/:id/cod-collect",
  validateBody(codCollectSchema),
  adminOrderController.collectCodPayment
);
adminRouter.get(
  "/shipments",
  validateQuery(adminShipmentsQuerySchema),
  adminOrderController.listShipments
);
adminRouter.post(
  "/orders/:id/shiprocket",
  adminOrderController.createShiprocketShipment
);
adminRouter.post(
  "/orders/:id/shiprocket/sync",
  adminOrderController.syncShiprocketTracking
);
adminRouter.post(
  "/orders/:id/shiprocket/reconcile",
  adminOrderController.reconcileShiprocketShipment
);
adminRouter.post(
  "/orders/:id/shiprocket/awb",
  adminOrderController.assignShiprocketAwb
);
adminRouter.post(
  "/orders/:id/shiprocket/label",
  adminOrderController.generateShiprocketLabel
);
adminRouter.post(
  "/orders/:id/shiprocket/manifest",
  adminOrderController.generateShiprocketManifest
);
adminRouter.post(
  "/orders/:id/shiprocket/cancel",
  adminOrderController.cancelShiprocketShipment
);
adminRouter.get(
  "/shipping/shiprocket/serviceability",
  adminOrderController.checkShiprocketServiceability
);

// Customers
adminRouter.get(
  "/customers",
  validateQuery(customerListQuerySchema),
  adminPhase4Controller.listCustomers
);
adminRouter.get("/customers/:id", adminPhase4Controller.getCustomer);
adminRouter.patch(
  "/customers/:id/block",
  validateBody(customerBlockSchema),
  adminPhase4Controller.setCustomerBlock
);

// Coupons
adminRouter.get(
  "/coupons",
  validateQuery(couponListQuerySchema),
  adminPhase4Controller.listCoupons
);
adminRouter.post(
  "/coupons",
  validateBody(couponCreateSchema),
  adminPhase4Controller.createCoupon
);
adminRouter.patch(
  "/coupons/:id",
  validateBody(couponUpdateSchema),
  adminPhase4Controller.updateCoupon
);
adminRouter.delete("/coupons/:id", adminPhase4Controller.deleteCoupon);

// Sale Campaigns
adminRouter.get(
  "/sale-campaigns",
  validateQuery(saleCampaignListQuerySchema),
  adminSaleCampaignController.list
);
adminRouter.get("/sale-campaigns/:id", adminSaleCampaignController.getById);
adminRouter.post(
  "/sale-campaigns",
  validateBody(saleCampaignCreateSchema),
  adminSaleCampaignController.create
);
adminRouter.patch(
  "/sale-campaigns/:id",
  validateBody(saleCampaignUpdateSchema),
  adminSaleCampaignController.update
);
adminRouter.patch(
  "/sale-campaigns/:id/status",
  validateBody(saleCampaignStatusSchema),
  adminSaleCampaignController.updateStatus
);
adminRouter.get(
  "/sale-campaigns/:id/products",
  adminSaleCampaignController.getAffectedProducts
);
adminRouter.delete("/sale-campaigns/:id", adminSaleCampaignController.delete);

// Marketing (Banners & Announcement)
adminRouter.get("/banners", adminPhase4Controller.listBanners);
adminRouter.post(
  "/banners",
  validateBody(bannerCreateSchema),
  adminPhase4Controller.createBanner
);
adminRouter.patch(
  "/banners/:id",
  validateBody(bannerUpdateSchema),
  adminPhase4Controller.updateBanner
);
adminRouter.delete("/banners/:id", adminPhase4Controller.deleteBanner);
adminRouter.get("/marketing/announcement", adminPhase4Controller.getAnnouncement);
adminRouter.patch(
  "/marketing/announcement",
  validateBody(announcementUpdateSchema),
  adminPhase4Controller.updateAnnouncement
);

// Content Pages (supports both /content-pages and /pages aliases)
adminRouter.get("/content-pages", adminPhase5Controller.listContentPages);
adminRouter.get("/content-pages/:id", adminPhase5Controller.getContentPageById);
adminRouter.post(
  "/content-pages",
  validateBody(contentPageCreateSchema),
  adminPhase5Controller.createContentPage
);
adminRouter.patch(
  "/content-pages/:id",
  validateBody(contentPageUpdateSchema),
  adminPhase5Controller.updateContentPage
);
adminRouter.patch(
  "/content-pages/:id/status",
  validateBody(contentPageStatusSchema),
  adminPhase5Controller.updateContentPageStatus
);
adminRouter.delete("/content-pages/:id", adminPhase5Controller.deleteContentPage);

adminRouter.get("/pages", adminPhase5Controller.listContentPages);
adminRouter.get("/pages/:id", adminPhase5Controller.getContentPageById);
adminRouter.post(
  "/pages",
  validateBody(contentPageCreateSchema),
  adminPhase5Controller.createContentPage
);
adminRouter.patch(
  "/pages/:id",
  validateBody(contentPageUpdateSchema),
  adminPhase5Controller.updateContentPage
);
adminRouter.patch(
  "/pages/:id/status",
  validateBody(contentPageStatusSchema),
  adminPhase5Controller.updateContentPageStatus
);
adminRouter.delete("/pages/:id", adminPhase5Controller.deleteContentPage);

// FAQs
adminRouter.get("/faqs", adminPhase5Controller.listFaqs);
adminRouter.post(
  "/faqs",
  validateBody(faqCreateSchema),
  adminPhase5Controller.createFaq
);
adminRouter.patch(
  "/faqs/reorder",
  validateBody(faqReorderSchema),
  adminPhase5Controller.reorderFaqs
);
adminRouter.patch(
  "/faqs/:id",
  validateBody(faqUpdateSchema),
  adminPhase5Controller.updateFaq
);
adminRouter.delete("/faqs/:id", adminPhase5Controller.deleteFaq);

// Contact Inquiries
adminRouter.get(
  "/inquiries",
  validateQuery(contactInquiryListQuerySchema),
  adminPhase5Controller.listInquiries
);
adminRouter.get("/inquiries/:id", adminPhase5Controller.getInquiryById);
adminRouter.patch(
  "/inquiries/:id/status",
  validateBody(contactInquiryUpdateStatusSchema),
  adminPhase5Controller.updateInquiryStatus
);

// Store Settings
adminRouter.get("/settings", adminPhase5Controller.getSettings);
adminRouter.patch(
  "/settings",
  validateBody(settingsUpdateSchema),
  adminPhase5Controller.updateSettings
);

// Notifications
adminRouter.get(
  "/notifications",
  validateQuery(notificationListQuerySchema),
  notificationController.listAdmin
);
adminRouter.get(
  "/notifications/unread-count",
  notificationController.unreadCountAdmin
);
adminRouter.patch(
  "/notifications/:id/read",
  notificationController.markReadAdmin
);
adminRouter.patch(
  "/notifications/read-all",
  notificationController.markAllReadAdmin
);
adminRouter.delete(
  "/notifications/clear-read",
  notificationController.clearReadAdmin
);
adminRouter.delete("/notifications/:id", notificationController.deleteAdmin);

// Return & Exchange Management
adminRouter.get(
  "/return-exchange/requests",
  validateQuery(adminReturnExchangeListQuerySchema),
  returnExchangeController.listAdminRequests
);
adminRouter.get("/return-exchange/requests/:id", returnExchangeController.getAdminRequest);
adminRouter.patch(
  "/return-exchange/requests/:id/status",
  validateBody(adminReturnExchangeStatusSchema),
  returnExchangeController.updateAdminStatus
);
adminRouter.post(
  "/return-exchange/requests/:id/notes",
  validateBody(adminReturnExchangeNoteSchema),
  returnExchangeController.addAdminNote
);
adminRouter.post(
  "/return-exchange/requests/:id/reverse-pickup",
  returnExchangeController.triggerReversePickup
);
adminRouter.post(
  "/return-exchange/requests/:id/retry-pickup",
  returnExchangeController.triggerReversePickup
);
adminRouter.post(
  "/return-exchange/requests/:id/refund",
  returnExchangeController.triggerRefund
);
adminRouter.post(
  "/return-exchange/requests/:id/exchange-shipment",
  returnExchangeController.triggerExchangeShipment
);
adminRouter.get("/return-exchange/policy", returnExchangeController.getAdminPolicy);
adminRouter.patch(
  "/return-exchange/policy",
  validateBody(adminReturnExchangePolicySchema),
  returnExchangeController.updateAdminPolicy
);

export default adminRouter;
