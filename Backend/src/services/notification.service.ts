import mongoose from "mongoose";
import {
  notificationDao,
  type CreateNotificationInput,
  type NotificationScope,
} from "../dao/notification.dao";
import type { INotification } from "../models/notification.model";
import { emitToAdmin, emitToCustomer } from "../realtime/socket";
import { AppError } from "../types/common";

export interface PublicNotification {
  id: string;
  recipientType: "admin" | "customer";
  type: string;
  title: string;
  message: string;
  entityType: "order" | "product" | "customer" | "inventory" | "system";
  entityId: string;
  link: string;
  isRead: boolean;
  readAt: string | null;
  eventId: string;
  createdAt: string;
}

export const toPublicNotification = (
  doc: INotification
): PublicNotification => ({
  id: doc._id.toString(),
  recipientType: doc.recipientType,
  type: doc.type,
  title: doc.title,
  message: doc.message,
  entityType: doc.entityType,
  entityId: doc.entityId,
  link: doc.link,
  isRead: doc.isRead,
  readAt: doc.readAt ? doc.readAt.toISOString() : null,
  eventId: doc.eventId,
  createdAt: doc.createdAt.toISOString(),
});

const emitToScope = (
  scope: NotificationScope,
  event: string,
  payload: unknown
): void => {
  if (scope.recipientType === "admin") {
    emitToAdmin(event, payload);
  } else if (scope.recipientId) {
    emitToCustomer(scope.recipientId, event, payload);
  }
};

const safeNotify = async (input: CreateNotificationInput): Promise<void> => {
  try {
    const { notification, created } =
      await notificationDao.createIdempotent(input);
    if (!created) {
      return;
    }

    const scope: NotificationScope = {
      recipientType: input.recipientType,
      recipientId: input.recipientId,
    };
    const unreadCount = await notificationDao.countUnread(scope);
    emitToScope(scope, "notification:new", toPublicNotification(notification));
    emitToScope(scope, "notification:unread-count", { unreadCount });
  } catch (error) {
    console.error("[NotificationService] Failed to create/emit notification:", {
      type: input.type,
      recipientType: input.recipientType,
      entityType: input.entityType,
      entityId: input.entityId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

const formatInr = (paise: number): string =>
  `Rs. ${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

export const notificationService = {
  safeCreateAndEmit(input: CreateNotificationInput): Promise<void> {
    return safeNotify(input);
  },

  async createAndEmit(
    input: CreateNotificationInput
  ): Promise<{ notification: PublicNotification; created: boolean }> {
    const { notification, created } =
      await notificationDao.createIdempotent(input);
    if (created) {
      const scope: NotificationScope = {
        recipientType: input.recipientType,
        recipientId: input.recipientId,
      };
      const unreadCount = await notificationDao.countUnread(scope);
      const payload = toPublicNotification(notification);
      emitToScope(scope, "notification:new", payload);
      emitToScope(scope, "notification:unread-count", { unreadCount });
    }
    return { notification: toPublicNotification(notification), created };
  },

  async listNotifications(
    scope: NotificationScope,
    query: {
      page: number;
      limit: number;
      unreadOnly?: boolean;
      since?: string;
    }
  ) {
    const sinceDate = query.since ? new Date(query.since) : undefined;
    const { items, total, unreadCount } = await notificationDao.listPaginated(
      scope,
      {
        page: query.page,
        limit: query.limit,
        unreadOnly: query.unreadOnly,
        since:
          sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate : undefined,
      }
    );

    return {
      items: items.map(toPublicNotification),
      unreadCount,
      serverTime: new Date().toISOString(),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getUnreadCount(scope: NotificationScope) {
    const unreadCount = await notificationDao.countUnread(scope);
    return { unreadCount };
  },

  async markAsRead(scope: NotificationScope, id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid notification ID", "INVALID_ID");
    }
    const updated = await notificationDao.markOneRead(scope, id);
    if (!updated) {
      throw new AppError(404, "Notification not found", "NOT_FOUND");
    }

    const unreadCount = await notificationDao.countUnread(scope);
    const payload = toPublicNotification(updated);
    emitToScope(scope, "notification:read", { id: payload.id, readAt: payload.readAt });
    emitToScope(scope, "notification:unread-count", { unreadCount });

    return {
      notification: payload,
      unreadCount,
    };
  },

  async markAllAsRead(scope: NotificationScope) {
    const modifiedCount = await notificationDao.markAllRead(scope);
    const unreadCount = await notificationDao.countUnread(scope);

    emitToScope(scope, "notification:read-all", { modifiedCount });
    emitToScope(scope, "notification:unread-count", { unreadCount });

    return {
      modifiedCount,
      unreadCount,
    };
  },

  async deleteNotification(scope: NotificationScope, id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid notification ID", "INVALID_ID");
    }
    const deleted = await notificationDao.deleteOne(scope, id);
    if (!deleted) {
      throw new AppError(404, "Notification not found", "NOT_FOUND");
    }

    const unreadCount = await notificationDao.countUnread(scope);
    emitToScope(scope, "notification:unread-count", { unreadCount });

    return {
      deletedId: id,
      unreadCount,
    };
  },

  async clearReadNotifications(scope: NotificationScope) {
    const deletedCount = await notificationDao.clearRead(scope);
    const unreadCount = await notificationDao.countUnread(scope);
    return {
      deletedCount,
      unreadCount,
    };
  },

  // --- Domain event helpers (non-blocking & idempotent) ---

  async notifyShipmentMilestone(input: {
    orderId: string;
    orderNumber: string;
    userId: string;
    milestoneKey: string;
    title: string;
    message: string;
    notifyAdmin?: boolean;
  }): Promise<void> {
    await safeNotify({
      recipientType: "customer",
      recipientId: input.userId,
      type: "shipment_update",
      title: input.title,
      message: input.message,
      entityType: "order",
      entityId: input.orderId,
      link: `/account/orders/${input.orderId}#tracking`,
      eventId: `shipment:${input.orderId}:${input.milestoneKey}:customer`,
    });

    if (input.notifyAdmin) {
      await safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "shipment_update",
        title: `Order #${input.orderNumber}: ${input.title}`,
        message: input.message,
        entityType: "order",
        entityId: input.orderId,
        link: `/admin/orders/${input.orderId}`,
        eventId: `shipment:${input.orderId}:${input.milestoneKey}:admin`,
      });
    }
  },

  async notifyOrderCreated(order: {
    id: string;
    orderNumber: string;
    userId: string;
    totalPaise: number;
    itemCount?: number;
  }): Promise<void> {
    const summary =
      order.itemCount && order.itemCount > 0
        ? `${order.itemCount} item(s) • ${formatInr(order.totalPaise)}`
        : formatInr(order.totalPaise);

    await Promise.all([
      safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "order.created",
        title: `New order #${order.orderNumber}`,
        message: `Order placed for ${summary}.`,
        entityType: "order",
        entityId: order.id,
        link: `/admin/orders/${order.id}`,
        eventId: `order.created:${order.id}:admin`,
      }),
      safeNotify({
        recipientType: "customer",
        recipientId: order.userId,
        type: "order.created",
        title: `Order #${order.orderNumber} placed`,
        message: `Thank you! Your order for ${summary} has been received.`,
        entityType: "order",
        entityId: order.id,
        link: `/account/orders/${order.id}`,
        eventId: `order.created:${order.id}:customer`,
      }),
    ]);
  },

  async notifyOrderStatusChanged(params: {
    orderId: string;
    orderNumber: string;
    userId: string;
    previousStatus: string;
    nextStatus: string;
    totalPaise: number;
    historyCount: number;
  }): Promise<void> {
    const {
      orderId,
      orderNumber,
      userId,
      nextStatus,
      totalPaise,
      historyCount,
    } = params;

    const statusCopy: Record<string, { title: string; message: string }> = {
      paid: {
        title: `Payment confirmed for #${orderNumber}`,
        message: `Payment of ${formatInr(totalPaise)} has been verified.`,
      },
      packed: {
        title: `Order #${orderNumber} packed`,
        message: "Your fabrics have been carefully packed and are ready for dispatch.",
      },
      shipped: {
        title: `Order #${orderNumber} shipped`,
        message: "Your order is on the way. Check your order details for tracking.",
      },
      delivered: {
        title: `Order #${orderNumber} delivered`,
        message: "Your order has been delivered. We hope you love your fabrics!",
      },
      cancelled: {
        title: `Order #${orderNumber} cancelled`,
        message: "Your order has been cancelled.",
      },
      returned: {
        title: `Order #${orderNumber} returned`,
        message: "Your order return has been recorded.",
      },
    };

    const copy = statusCopy[nextStatus];
    if (copy) {
      await safeNotify({
        recipientType: "customer",
        recipientId: userId,
        type: `order.${nextStatus}`,
        title: copy.title,
        message: copy.message,
        entityType: "order",
        entityId: orderId,
        link:
          nextStatus === "shipped"
            ? `/account/orders/${orderId}#tracking`
            : `/account/orders/${orderId}`,
        eventId: `order.${nextStatus}:${orderId}:${historyCount}:customer`,
      });
    }

    if (nextStatus === "paid") {
      await safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "order.paid",
        title: `Payment verified #${orderNumber}`,
        message: `Payment of ${formatInr(totalPaise)} confirmed.`,
        entityType: "order",
        entityId: orderId,
        link: `/admin/orders/${orderId}`,
        eventId: `order.paid:${orderId}:${historyCount}:admin`,
      });
    } else if (nextStatus === "cancelled") {
      await safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "order.cancelled",
        title: `Order #${orderNumber} cancelled`,
        message: "Order was cancelled and stock was restored.",
        entityType: "order",
        entityId: orderId,
        link: `/admin/orders/${orderId}`,
        eventId: `order.cancelled:${orderId}:${historyCount}:admin`,
      });
    }
  },

  async notifyOrderTrackingUpdated(params: {
    orderId: string;
    orderNumber: string;
    userId: string;
    courier: string;
    trackingNumber: string;
  }): Promise<void> {
    const suffix = params.trackingNumber
      ? `${params.courier} (${params.trackingNumber})`
      : params.courier;

    await safeNotify({
      recipientType: "customer",
      recipientId: params.userId,
      type: "order.tracking_updated",
      title: `Tracking updated for #${params.orderNumber}`,
      message: `Shipment details updated: ${suffix}.`,
      entityType: "order",
      entityId: params.orderId,
      link: `/account/orders/${params.orderId}#tracking`,
      eventId: `order.tracking:${params.orderId}:${params.courier}:${params.trackingNumber}:customer`,
    });
  },

  async notifyOrderRefunded(params: {
    orderId: string;
    orderNumber: string;
    userId: string;
    amountPaise: number;
    paymentStatus: string;
    gatewayRefundId: string;
  }): Promise<void> {
    const amountLabel = formatInr(params.amountPaise);
    const isFull = params.paymentStatus === "refunded";
    const statusLabel = isFull ? "Full refund" : "Partial refund";

    await Promise.all([
      safeNotify({
        recipientType: "customer",
        recipientId: params.userId,
        type: "order.refunded",
        title: `${statusLabel} for #${params.orderNumber}`,
        message: `A refund of ${amountLabel} has been recorded for your order.`,
        entityType: "order",
        entityId: params.orderId,
        link: `/account/orders/${params.orderId}`,
        eventId: `order.refunded:${params.orderId}:${params.gatewayRefundId}:customer`,
      }),
      safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "order.refunded",
        title: `${statusLabel} recorded #${params.orderNumber}`,
        message: `Refund of ${amountLabel} processed (${params.paymentStatus}).`,
        entityType: "order",
        entityId: params.orderId,
        link: `/admin/orders/${params.orderId}`,
        eventId: `order.refunded:${params.orderId}:${params.gatewayRefundId}:admin`,
      }),
    ]);
  },

  async notifyPaymentFailed(params: {
    orderId: string;
    orderNumber: string;
    userId: string;
    reason: string;
    eventKey: string;
  }): Promise<void> {
    await Promise.all([
      safeNotify({
        recipientType: "customer",
        recipientId: params.userId,
        type: "payment.failed",
        title: `Payment failed for #${params.orderNumber}`,
        message: `${params.reason} You can retry payment from your orders.`,
        entityType: "order",
        entityId: params.orderId,
        link: `/account/orders/${params.orderId}`,
        eventId: `payment.failed:${params.orderId}:${params.eventKey}:customer`,
      }),
      safeNotify({
        recipientType: "admin",
        recipientId: null,
        type: "payment.failed",
        title: `Payment failed #${params.orderNumber}`,
        message: params.reason,
        entityType: "order",
        entityId: params.orderId,
        link: `/admin/orders/${params.orderId}`,
        eventId: `payment.failed:${params.orderId}:${params.eventKey}:admin`,
      }),
    ]);
  },

  async notifyStockAlert(params: {
    productId: string;
    productTitle: string;
    variantId: string;
    sku: string;
    stockQty: number;
    threshold: number;
  }): Promise<void> {
    if (params.stockQty > params.threshold) {
      return;
    }

    const isOutOfStock = params.stockQty <= 0;
    const type = isOutOfStock
      ? "inventory.out_of_stock"
      : "inventory.low_stock";
    const title = isOutOfStock
      ? `Out of stock: ${params.productTitle}`
      : `Low stock: ${params.productTitle}`;
    const message = isOutOfStock
      ? `Variant ${params.sku} is now out of stock (0 remaining).`
      : `Variant ${params.sku} has only ${params.stockQty} left (threshold: ${params.threshold}).`;

    await safeNotify({
      recipientType: "admin",
      recipientId: null,
      type,
      title,
      message,
      entityType: "inventory",
      entityId: params.productId,
      link: `/admin/inventory`,
      eventId: `${type}:${params.productId}:${params.variantId}:${params.stockQty}:admin`,
    });
  },

  async notifyCustomerRegistered(params: {
    customerId: string;
    name: string;
    email: string;
  }): Promise<void> {
    await safeNotify({
      recipientType: "admin",
      recipientId: null,
      type: "customer.registered",
      title: "New customer registered",
      message: `${params.name} (${params.email}) created an account.`,
      entityType: "customer",
      entityId: params.customerId,
      link: `/admin/customers/${params.customerId}`,
      eventId: `customer.registered:${params.customerId}:admin`,
    });
  },
};
