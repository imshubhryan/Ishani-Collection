import { Router } from "express";
import { accountController } from "../controllers/account.controller";
import { notificationController } from "../controllers/notification.controller";
import { paymentController } from "../controllers/payment.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import {
  createStrictAuthLimiter,
  generalAuthLimiter,
} from "../middlewares/rateLimiter";
import { validateBody, validateQuery } from "../middlewares/validate";
import { uploadAvatarMiddleware } from "../middlewares/upload.middleware";
import {
  accountCancelOrderSchema,
  accountChangePasswordSchema,
  accountOrderListQuerySchema,
  accountProfileUpdateSchema,
  addressCreateSchema,
  addressUpdateSchema,
  deleteAccountSchema,
  preferencesUpdateSchema,
  wishlistAddSchema,
} from "../validators/account.validator";
import { notificationListQuerySchema } from "../validators/notification.validator";
import {
  checkoutCreateSchema,
  couponValidateSchema,
  razorpayFailureSchema,
  razorpayVerifySchema,
} from "../validators/payment.validator";

const accountRouter = Router();

accountRouter.use(requireAuth, generalAuthLimiter);

// Profile
accountRouter.get("/profile", accountController.getProfile);
accountRouter.patch(
  "/profile",
  validateBody(accountProfileUpdateSchema),
  accountController.updateProfile
);
accountRouter.post(
  "/profile/avatar",
  uploadAvatarMiddleware,
  accountController.uploadAvatar
);
accountRouter.delete("/profile/avatar", accountController.removeAvatar);

// Addresses
accountRouter.get("/addresses", accountController.listAddresses);
accountRouter.post(
  "/addresses",
  validateBody(addressCreateSchema),
  accountController.createAddress
);
accountRouter.patch(
  "/addresses/:id",
  validateBody(addressUpdateSchema),
  accountController.updateAddress
);
accountRouter.delete("/addresses/:id", accountController.deleteAddress);
accountRouter.post("/addresses/:id/default", accountController.setDefaultAddress);

// Orders
accountRouter.get(
  "/orders",
  validateQuery(accountOrderListQuerySchema),
  accountController.listOrders
);
accountRouter.get("/orders/:id", accountController.getOrder);
accountRouter.get("/orders/:id/tracking", accountController.getOrderTracking);
accountRouter.post("/orders/:id/tracking/refresh", accountController.refreshOrderTracking);
accountRouter.post(
  "/orders/:id/cancel",
  validateBody(accountCancelOrderSchema),
  accountController.cancelOrder
);

// Checkout & Razorpay Payments
accountRouter.post(
  "/checkout",
  createStrictAuthLimiter(),
  validateBody(checkoutCreateSchema),
  paymentController.createCheckoutOrder
);
accountRouter.post(
  "/orders/:id/razorpay-order",
  createStrictAuthLimiter(),
  paymentController.retryOrderPayment
);
accountRouter.post(
  "/payments/razorpay/verify",
  validateBody(razorpayVerifySchema),
  paymentController.verifyRazorpayPayment
);
accountRouter.post(
  "/payments/razorpay/failure",
  validateBody(razorpayFailureSchema),
  paymentController.recordRazorpayFailure
);
accountRouter.post(
  "/coupons/validate",
  validateBody(couponValidateSchema),
  paymentController.validateCoupon
);

// Wishlist
accountRouter.get("/wishlist", accountController.listWishlist);
accountRouter.post(
  "/wishlist",
  validateBody(wishlistAddSchema),
  accountController.addToWishlist
);
accountRouter.delete("/wishlist/:productId", accountController.removeFromWishlist);

// Security & Sessions
accountRouter.post(
  "/change-password",
  createStrictAuthLimiter(),
  validateBody(accountChangePasswordSchema),
  accountController.changePassword
);
accountRouter.get("/sessions", accountController.listSessions);
accountRouter.delete(
  "/sessions/:id",
  createStrictAuthLimiter(),
  accountController.revokeSession
);
accountRouter.post(
  "/logout-all",
  createStrictAuthLimiter(),
  accountController.logoutAll
);

// Preferences & Account Deletion
accountRouter.patch(
  "/preferences",
  validateBody(preferencesUpdateSchema),
  accountController.updatePreferences
);
accountRouter.post(
  "/delete",
  createStrictAuthLimiter(),
  validateBody(deleteAccountSchema),
  accountController.deleteAccount
);

// Notifications
accountRouter.get(
  "/notifications",
  validateQuery(notificationListQuerySchema),
  notificationController.listCustomer
);
accountRouter.get(
  "/notifications/unread-count",
  notificationController.unreadCountCustomer
);
accountRouter.patch(
  "/notifications/:id/read",
  notificationController.markReadCustomer
);
accountRouter.patch(
  "/notifications/read-all",
  notificationController.markAllReadCustomer
);
accountRouter.delete(
  "/notifications/clear-read",
  notificationController.clearReadCustomer
);
accountRouter.delete(
  "/notifications/:id",
  notificationController.deleteCustomer
);

export default accountRouter;
