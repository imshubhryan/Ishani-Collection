import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import mongoose from "mongoose";
import { env } from "../config/env";
import { addressDao } from "../dao/address.dao";
import { orderDao } from "../dao/order.dao";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { userDao } from "../dao/user.dao";
import { wishlistDao } from "../dao/wishlist.dao";
import { Order, type OrderStatus } from "../models/order.model";
import { Coupon } from "../models/coupon.model";
import { CouponUsage } from "../models/couponUsage.model";
import { Product } from "../models/product.model";
import { AppError } from "../types/common";
import { restockOrderItems } from "./checkout.service";
import { notificationService } from "./notification.service";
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
import { toPublicUser } from "./auth.service";
import { mailerService } from "./mailer.service";
import { profileAvatarService } from "./profileAvatar.service";
import { tokenService } from "./token.service";

const BCRYPT_COST = 12;
const MAX_ADDRESSES = 10;
const CUSTOMER_CANCELABLE_STATUSES = new Set<OrderStatus>([
  "created",
  "paid",
  "packed",
]);

const googleClient = env.GOOGLE_CLIENT_ID
  ? new OAuth2Client(env.GOOGLE_CLIENT_ID)
  : null;

const parseDeviceLabel = (userAgent: string): string => {
  const ua = userAgent || "";
  if (!ua) return "Unknown device";
  const os = /windows/i.test(ua)
    ? "Windows"
    : /macintosh|mac os/i.test(ua)
      ? "macOS"
      : /iphone|ipad|ios/i.test(ua)
        ? "iOS"
        : /android/i.test(ua)
          ? "Android"
          : /linux/i.test(ua)
            ? "Linux"
            : "Device";
  const browser = /edg\//i.test(ua)
    ? "Edge"
    : /chrome\//i.test(ua)
      ? "Chrome"
      : /firefox\//i.test(ua)
        ? "Firefox"
        : /safari\//i.test(ua)
          ? "Safari"
          : "Browser";
  return `${browser} on ${os}`;
};

export const accountService = {
  // 1. Profile
  async getProfile(userId: string) {
    const user = await userDao.findById(userId, true);
    if (!user || !user.isActive) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }
    return toPublicUser(user);
  },

  async updateProfile(userId: string, body: AccountProfileUpdateBody) {
    const updated = await userDao.updateProfile(userId, {
      name: body.name,
      phone: body.phone ?? null,
    });
    if (!updated) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }
    const full = await userDao.findById(userId, true);
    return toPublicUser(full ?? updated);
  },

  async uploadAvatar(userId: string, file?: Express.Multer.File) {
    await profileAvatarService.uploadAvatar(userId, file);
    const full = await userDao.findById(userId, true);
    if (!full) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }
    return toPublicUser(full);
  },

  async removeAvatar(userId: string) {
    await profileAvatarService.removeAvatar(userId);
    const full = await userDao.findById(userId, true);
    if (!full) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }
    return toPublicUser(full);
  },

  // 2. Addresses
  async listAddresses(userId: string) {
    return addressDao.findByUser(userId);
  },

  async createAddress(userId: string, body: AddressCreateBody) {
    const count = await addressDao.countByUser(userId);
    if (count >= MAX_ADDRESSES) {
      throw new AppError(
        400,
        `You can save at most ${MAX_ADDRESSES} addresses.`,
        "ADDRESS_LIMIT_REACHED"
      );
    }

    const shouldBeDefault = count === 0 ? true : Boolean(body.isDefault);
    if (shouldBeDefault) {
      await addressDao.clearDefaultForUser(userId);
    }

    return addressDao.create({
      userId: new mongoose.Types.ObjectId(userId),
      fullName: body.fullName,
      phone: body.phone,
      line1: body.line1,
      line2: body.line2 ?? "",
      landmark: body.landmark ?? "",
      city: body.city,
      state: body.state,
      pincode: body.pincode,
      label: body.label ?? "Home",
      isDefault: shouldBeDefault,
    });
  },

  async updateAddress(userId: string, addressId: string, body: AddressUpdateBody) {
    const existing = await addressDao.findOneByUserAndId(userId, addressId);
    if (!existing) {
      throw new AppError(404, "Address not found", "NOT_FOUND");
    }

    if (body.isDefault === true) {
      await addressDao.clearDefaultForUser(userId);
    }

    const updated = await addressDao.updateByUserAndId(userId, addressId, {
      ...body,
      // Prevent unsetting the only default directly unless another default is chosen
      isDefault: existing.isDefault && body.isDefault === false ? true : body.isDefault,
    });

    if (!updated) {
      throw new AppError(404, "Address not found", "NOT_FOUND");
    }
    return updated;
  },

  async deleteAddress(userId: string, addressId: string): Promise<void> {
    const deleted = await addressDao.deleteByUserAndId(userId, addressId);
    if (!deleted) {
      throw new AppError(404, "Address not found", "NOT_FOUND");
    }

    if (deleted.isDefault) {
      const replacement = await addressDao.findMostRecentByUser(userId);
      if (replacement) {
        await addressDao.updateByUserAndId(
          userId,
          replacement._id.toString(),
          { isDefault: true }
        );
      }
    }
  },

  async setDefaultAddress(userId: string, addressId: string) {
    const existing = await addressDao.findOneByUserAndId(userId, addressId);
    if (!existing) {
      throw new AppError(404, "Address not found", "NOT_FOUND");
    }

    await addressDao.clearDefaultForUser(userId);
    const updated = await addressDao.updateByUserAndId(userId, addressId, {
      isDefault: true,
    });
    if (!updated) {
      throw new AppError(404, "Address not found", "NOT_FOUND");
    }
    return updated;
  },

  // 3. Orders (Customer View + Tracking + Cancel)
  async listOrders(userId: string, query: AccountOrderListQuery) {
    const { items, total } = await orderDao.findByUserPaginated(
      userId,
      query.page,
      query.limit,
      { status: query.status, search: query.search }
    );
    return {
      items: items.map((order) => {
        const obj = typeof order.toObject === "function" ? order.toObject() : order;
        return {
          ...obj,
          payment: obj.payment
            ? {
                method: obj.payment.method,
                status: obj.payment.status,
                currency: obj.payment.currency,
                gatewayOrderId: obj.payment.gatewayOrderId,
                gatewayPaymentId: obj.payment.gatewayPaymentId,
                paidAt: obj.payment.paidAt,
                failureReason: obj.payment.failureReason,
                refundedPaise: obj.payment.refundedPaise,
                lastRefundId: obj.payment.lastRefundId,
                lastRefundStatus: obj.payment.lastRefundStatus,
              }
            : obj.payment,
          shipment: obj.shipment
            ? {
                provider: obj.shipment.provider,
                awbCode: obj.shipment.awbCode || "",
                courierName: obj.shipment.courierName || "",
                status: obj.shipment.status || "",
                trackingUrl: obj.shipment.trackingUrl || "",
                estimatedDeliveryDate: obj.shipment.estimatedDeliveryDate || "",
                lastSyncedAt: obj.shipment.lastSyncedAt ?? null,
                shipmentStatusHistory: Array.isArray(obj.shipment.shipmentStatusHistory)
                  ? obj.shipment.shipmentStatusHistory
                  : [],
              }
            : undefined,
          statusHistory: Array.isArray(obj.statusHistory)
            ? obj.statusHistory.map((h) => ({
                status: h.status,
                note: h.note,
                at: h.at,
              }))
            : [],
        };
      }),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getOrder(userId: string, orderId: string) {
    const order = await orderDao.findByUserAndId(userId, orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }
    const obj = typeof order.toObject === "function" ? order.toObject() : order;
    return {
      ...obj,
      payment: obj.payment
        ? {
            method: obj.payment.method,
            status: obj.payment.status,
            currency: obj.payment.currency,
            gatewayOrderId: obj.payment.gatewayOrderId,
            gatewayPaymentId: obj.payment.gatewayPaymentId,
            paidAt: obj.payment.paidAt,
            failureReason: obj.payment.failureReason,
            refundedPaise: obj.payment.refundedPaise,
            lastRefundId: obj.payment.lastRefundId,
            lastRefundStatus: obj.payment.lastRefundStatus,
          }
        : obj.payment,
      shipment: obj.shipment
        ? {
            provider: obj.shipment.provider,
            awbCode: obj.shipment.awbCode || "",
            courierName: obj.shipment.courierName || "",
            status: obj.shipment.status || "",
            trackingUrl: obj.shipment.trackingUrl || "",
            lastSyncedAt: obj.shipment.lastSyncedAt ?? null,
            shipmentStatusHistory: Array.isArray(obj.shipment.shipmentStatusHistory)
              ? obj.shipment.shipmentStatusHistory
              : [],
          }
        : undefined,
      statusHistory: Array.isArray(obj.statusHistory)
        ? obj.statusHistory.map((h) => ({
            status: h.status,
            note: h.note,
            at: h.at,
          }))
        : [],
    };
  },

  async getOrderTracking(userId: string, orderId: string) {
    const order = await orderDao.findByUserAndId(userId, orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }
    return {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      paymentStatus: order.payment.status,
      paymentMethod: order.payment.method,
      createdAt: order.createdAt,
      shippingProvider: order.shippingProvider || "Shiprocket Lite",
      tracking: {
        courier: order.tracking?.courier || order.shipment?.courierName || "",
        trackingNumber: order.tracking?.trackingNumber || order.shipment?.awbCode || "",
        trackingUrl: order.tracking?.trackingUrl || order.shipment?.trackingUrl || "",
      },
      shipment: {
        provider: order.shipment?.provider || order.shippingProvider || "Shiprocket Lite",
        awbCode: order.shipment?.awbCode || order.tracking?.trackingNumber || "",
        courierName: order.shipment?.courierName || order.tracking?.courier || "",
        status: order.shipment?.status || "",
        trackingUrl: order.shipment?.trackingUrl || order.tracking?.trackingUrl || "",
        estimatedDeliveryDate: order.shipment?.estimatedDeliveryDate || "",
        lastSyncedAt: order.shipment?.lastSyncedAt ?? null,
        shipmentStatusHistory: Array.isArray(order.shipment?.shipmentStatusHistory)
          ? order.shipment.shipmentStatusHistory
          : [],
      },
      statusHistory: Array.isArray(order.statusHistory)
        ? order.statusHistory.map((h) => ({
            status: h.status,
            note: h.note,
            at: h.at,
          }))
        : [],
    };
  },

  async cancelOrder(
    userId: string,
    orderId: string,
    body: AccountCancelOrderBody
  ) {
    const existing = await orderDao.findByUserAndId(userId, orderId);
    if (!existing) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }

    if (!CUSTOMER_CANCELABLE_STATUSES.has(existing.status)) {
      throw new AppError(
        400,
        `Orders in "${existing.status}" status can no longer be cancelled.`,
        "CANCEL_NOT_ALLOWED"
      );
    }

    const note = body.reason
      ? `Cancelled by customer: ${body.reason}`
      : "Cancelled by customer; inventory restored";

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const updatedOrder = await Order.findOneAndUpdate(
          { _id: existing._id, userId, status: existing.status },
          {
            $set: { status: "cancelled" },
            $push: {
              statusHistory: {
                status: "cancelled",
                note,
                adminId: null,
                at: new Date(),
              },
            },
          },
          { new: true, session }
        );

        if (!updatedOrder) {
          throw new AppError(
            409,
            "Order status changed concurrently; please refresh and retry.",
            "STATUS_CONFLICT"
          );
        }

        await restockOrderItems(existing, session);

        if (existing.couponCode) {
          await Coupon.updateOne(
            { code: existing.couponCode, usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } },
            { session }
          );
          await CouponUsage.updateOne(
            {
              userId: new mongoose.Types.ObjectId(userId),
              couponCode: existing.couponCode,
              usedCount: { $gt: 0 },
            },
            { $inc: { usedCount: -1 } },
            { session }
          );
        }
      });
    } finally {
      await session.endSession();
    }

    void notificationService.notifyOrderStatusChanged({
      orderId: existing._id.toString(),
      orderNumber: existing.orderNumber,
      userId,
      previousStatus: existing.status,
      nextStatus: "cancelled",
      totalPaise: existing.totalPaise,
      historyCount: existing.statusHistory.length + 1,
    });

    return orderDao.findByUserAndId(userId, orderId);
  },

  // 4. Wishlist
  async listWishlist(userId: string) {
    const rows = await wishlistDao.findByUser(userId);
    return rows.filter((row) => Boolean(row.productId));
  },

  async addToWishlist(userId: string, body: WishlistAddBody) {
    if (!mongoose.isValidObjectId(body.productId)) {
      throw new AppError(400, "Invalid product ID", "INVALID_ID");
    }

    const product = await Product.findOne({
      _id: body.productId,
      isActive: true,
      isArchived: { $ne: true },
    }).exec();

    if (!product) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    return wishlistDao.upsert(userId, body.productId, body.variantId);
  },

  async removeFromWishlist(userId: string, productId: string): Promise<void> {
    await wishlistDao.removeByUserAndProduct(userId, productId);
  },

  // 5. Security (Change Password & Active Sessions)
  async changePassword(
    userId: string,
    body: AccountChangePasswordBody
  ): Promise<{ message: string }> {
    const user = await userDao.findById(userId, true);
    if (!user || !user.isActive) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    if (!user.passwordHash) {
      throw new AppError(
        400,
        "This account uses Google Sign-In and has no password yet. Use Forgot Password to set one.",
        "NO_PASSWORD_SET"
      );
    }

    const matches = await bcrypt.compare(body.currentPassword, user.passwordHash);
    if (!matches) {
      throw new AppError(
        401,
        "Current password is incorrect",
        "INVALID_CURRENT_PASSWORD"
      );
    }

    if (body.newPassword === body.currentPassword) {
      throw new AppError(
        400,
        "New password must be different from your current password",
        "SAME_PASSWORD"
      );
    }

    const nextHash = await bcrypt.hash(body.newPassword, BCRYPT_COST);
    await userDao.updatePasswordHash(user._id, nextHash);
    await refreshTokenDao.revokeAllByUserId(user._id);
    await mailerService.sendPasswordChangedNotificationEmail(user.email, user.name);
    void notificationService.safeCreateAndEmit({
      recipientType: "customer",
      recipientId: userId,
      type: "account.security",
      title: "Password changed",
      message: "Your account password was changed. If this was not you, please reset your password immediately.",
      entityType: "customer",
      entityId: userId,
      link: "/account",
      eventId: `password-changed:${userId}:${Date.now()}`,
    });

    return {
      message: "Password changed successfully. Please log in again.",
    };
  },

  async listSessions(userId: string, rawCurrentRefreshToken?: string) {
    const tokens = await refreshTokenDao.findActiveByUserId(userId);
    const currentHash = rawCurrentRefreshToken
      ? tokenService.hashToken(rawCurrentRefreshToken)
      : null;

    return tokens.map((doc) => ({
      id: doc._id.toString(),
      device: parseDeviceLabel(doc.userAgent),
      userAgent: doc.userAgent || "Unknown",
      ip: doc.ip || "Unknown",
      lastUsedAt: doc.updatedAt,
      createdAt: doc.createdAt,
      expiresAt: doc.expiresAt,
      isCurrent: Boolean(currentHash && doc.tokenHash === currentHash),
    }));
  },

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    if (!mongoose.isValidObjectId(sessionId)) {
      throw new AppError(404, "Session not found", "NOT_FOUND");
    }
    const existing = await refreshTokenDao.findActiveByUserAndId(userId, sessionId);
    if (!existing) {
      throw new AppError(404, "Session not found", "NOT_FOUND");
    }
    await refreshTokenDao.revokeById(existing._id);
  },

  async logoutAllSessions(userId: string): Promise<void> {
    await refreshTokenDao.revokeAllByUserId(userId);
  },

  // 6. Preferences & Account Deletion
  async updatePreferences(userId: string, body: PreferencesUpdateBody) {
    const updated = await userDao.updateNotificationPreferences(
      userId,
      body.offerEmails
    );
    if (!updated) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }
    const full = await userDao.findById(userId, true);
    return toPublicUser(full ?? updated);
  },

  async deleteAccount(
    userId: string,
    body: DeleteAccountBody
  ): Promise<{ message: string }> {
    const user = await userDao.findById(userId, true);
    if (!user || !user.isActive) {
      throw new AppError(404, "Account not found", "NOT_FOUND");
    }

    if (user.passwordHash) {
      if (!body.password) {
        throw new AppError(
          400,
          "Please enter your password to confirm account deletion.",
          "PASSWORD_REQUIRED"
        );
      }
      const ok = await bcrypt.compare(body.password, user.passwordHash);
      if (!ok) {
        throw new AppError(401, "Incorrect password", "INVALID_PASSWORD");
      }
    } else if (user.googleId) {
      if (!body.googleIdToken) {
        throw new AppError(
          400,
          "Please re-verify with Google to confirm account deletion.",
          "GOOGLE_REAUTH_REQUIRED"
        );
      }
      if (!googleClient || !env.GOOGLE_CLIENT_ID) {
        throw new AppError(
          503,
          "Google verification is not configured on the server.",
          "GOOGLE_NOT_CONFIGURED"
        );
      }
      const ticket = await googleClient.verifyIdToken({
        idToken: body.googleIdToken,
        audience: env.GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();
      if (!payload || payload.sub !== user.googleId || !payload.email_verified) {
        throw new AppError(
          401,
          "Google account verification failed.",
          "GOOGLE_VERIFY_FAILED"
        );
      }
    }

    // Send confirmation email before anonymizing email address
    await mailerService.sendAccountDeletedEmail(user.email, user.name);

    await Promise.all([
      addressDao.deleteAllByUser(user._id),
      wishlistDao.deleteAllByUser(user._id),
      refreshTokenDao.revokeAllByUserId(user._id),
      userDao.anonymizeUser(user._id),
    ]);

    return {
      message: "Your account has been deleted and personal details anonymised.",
    };
  },
};
