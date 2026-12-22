import mongoose from "mongoose";
import { orderDao, type OrderListFilter } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Coupon } from "../models/coupon.model";
import { CouponUsage } from "../models/couponUsage.model";
import { Order, type OrderStatus } from "../models/order.model";
import { AppError } from "../types/common";
import type {
  CodCollectBody,
  OrderListQuery,
  OrderNotesUpdateBody,
  OrderRefundBody,
  OrderStatusUpdateBody,
  OrderTrackingUpdateBody,
} from "../validators/order.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { restockOrderItems } from "./checkout.service";
import { mailerService } from "./mailer.service";
import { notificationService } from "./notification.service";
import { paymentGateway } from "./paymentGateway.service";

export const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  created: ["paid", "cancelled"],
  paid: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: ["return_requested"],
  return_requested: ["returned"],
  cancelled: [],
  returned: [],
};

export const isTransitionAllowed = (
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  paymentMethod?: string
): boolean => {
  if (paymentMethod === "cod") {
    const codTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
      created: ["packed", "cancelled"],
      paid: ["packed", "cancelled"],
      packed: ["shipped", "cancelled"],
      shipped: ["delivered"],
      delivered: ["return_requested"],
      return_requested: ["returned"],
      cancelled: [],
      returned: [],
    };
    return codTransitions[currentStatus].includes(nextStatus);
  }
  return ALLOWED_ORDER_TRANSITIONS[currentStatus].includes(nextStatus);
};

export const extractUserId = (userRef: unknown): string => {
  if (typeof userRef === "string") {
    return userRef;
  }
  if (userRef && typeof userRef === "object" && "_id" in userRef) {
    return String((userRef as { _id: unknown })._id);
  }
  return String(userRef ?? "");
};

const buildOrderFilter = (query: OrderListQuery): OrderListFilter => {
  const filter: OrderListFilter = {};
  if (query.search) filter.search = query.search;
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.from) filter.from = new Date(`${query.from}T00:00:00.000Z`);
  if (query.to) filter.to = new Date(`${query.to}T23:59:59.999Z`);
  return filter;
};

const FORMULA_TRIGGER_RE = /^\s*[=+\-@\t\r]/;

export const escapeCsv = (value: string | number): string => {
  const raw = String(value);
  const safe = FORMULA_TRIGGER_RE.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
};

export const orderService = {
  async listOrders(query: OrderListQuery) {
    const filter = buildOrderFilter(query);
    const { items, total } = await orderDao.findPaginated(
      filter,
      query.page,
      query.limit
    );

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async exportOrdersCsv(query: OrderListQuery): Promise<string> {
    const filter = buildOrderFilter(query);
    const rows = await orderDao.findAllForExport(filter);

    const header = [
      "Order Number",
      "Date",
      "Customer Name",
      "Phone",
      "City",
      "State",
      "Order Status",
      "Payment Method",
      "Payment Status",
      "Subtotal (INR)",
      "Shipping (INR)",
      "Discount (INR)",
      "Tax (INR)",
      "Total (INR)",
      "Refunded (INR)",
    ].join(",");

    const lines = rows.map((order) =>
      [
        escapeCsv(order.orderNumber),
        escapeCsv(order.createdAt.toISOString().slice(0, 10)),
        escapeCsv(order.shippingAddress.fullName),
        escapeCsv(order.shippingAddress.phone),
        escapeCsv(order.shippingAddress.city),
        escapeCsv(order.shippingAddress.state),
        escapeCsv(order.status),
        escapeCsv(order.payment.method),
        escapeCsv(order.payment.status),
        escapeCsv((order.subtotalPaise / 100).toFixed(2)),
        escapeCsv((order.shippingPaise / 100).toFixed(2)),
        escapeCsv((order.discountPaise / 100).toFixed(2)),
        escapeCsv((order.taxPaise / 100).toFixed(2)),
        escapeCsv((order.totalPaise / 100).toFixed(2)),
        escapeCsv((order.payment.refundedPaise / 100).toFixed(2)),
      ].join(",")
    );

    return [header, ...lines].join("\n");
  },

  async getOrderById(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }
    const order = await orderDao.findById(id);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }
    return order;
  },

  async updateStatus(
    id: string,
    body: OrderStatusUpdateBody,
    ctx: AdminContext
  ) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const existing = await orderDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }

    const currentStatus = existing.status;
    const nextStatus = body.status;

    if (nextStatus === "return_requested") {
      throw new AppError(
        400,
        "Return requests must originate from the customer Return & Exchange process and be managed in the Returns & Exchanges module.",
        "RETURN_REQUEST_VIA_MODULE"
      );
    }

    if (!isTransitionAllowed(currentStatus, nextStatus, existing.payment.method)) {
      throw new AppError(
        400,
        `Cannot transition order from "${currentStatus}" to "${nextStatus}"`,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const isShiprocketManaged = Boolean(
      existing.shipment?.shipmentId || existing.shipment?.shiprocketOrderId
    );
    if (isShiprocketManaged && (nextStatus === "shipped" || nextStatus === "delivered")) {
      const shipStatus = (existing.shipment?.status || "").trim().toUpperCase();
      if (shipStatus === "CANCELLED") {
        throw new AppError(
          400,
          "Cannot mark order as shipped or delivered when its Shiprocket shipment is cancelled.",
          "SHIPMENT_CANCELLED"
        );
      }
      if (!existing.shipment?.awbCode) {
        if (!body.overrideShipmentGuard || !body.note.trim()) {
          throw new AppError(
            400,
            "Cannot mark order as shipped or delivered while AWB is pending. Assign an AWB or provide an audited override note.",
            "AWB_REQUIRED_FOR_DISPATCH"
          );
        }
      }
      const verifiedDispatchStatuses = new Set([
        "PICKED_UP",
        "IN_TRANSIT",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
      ]);
      const isProviderVerified =
        nextStatus === "delivered"
          ? shipStatus === "DELIVERED"
          : verifiedDispatchStatuses.has(shipStatus);

      if (!isProviderVerified && !(body.overrideShipmentGuard && body.note.trim())) {
        throw new AppError(
          400,
          `Order status "${nextStatus}" for Shiprocket-managed shipments must be driven by verified tracking sync/webhook or an authorized audited override with a reason.`,
          "SHIPMENT_TRACKING_REQUIRED"
        );
      }
    }

    const shouldRestock =
      nextStatus === "cancelled" || nextStatus === "returned";

    const historyEntry = {
      status: nextStatus,
      note:
        body.note ||
        (shouldRestock
          ? `Status changed to ${nextStatus}; inventory restored`
          : `Status updated to ${nextStatus}`),
      adminId: new mongoose.Types.ObjectId(ctx.adminId),
      at: new Date(),
    };

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const updatedOrder = await Order.findOneAndUpdate(
          { _id: existing._id, status: currentStatus },
          {
            $set: {
              status: nextStatus,
              ...(existing.payment.method !== "cod" &&
              nextStatus === "paid" &&
              existing.payment.status === "pending"
                ? { "payment.status": "paid" }
                : {}),
            },
            $push: { statusHistory: historyEntry },
          },
          { new: true, session }
        );

        if (!updatedOrder) {
          throw new AppError(
            409,
            "Order status changed concurrently; please refresh and retry",
            "STATUS_CONFLICT"
          );
        }

        if (shouldRestock) {
          await restockOrderItems(existing, session);

          if (nextStatus === "cancelled" && existing.couponCode) {
            await Coupon.updateOne(
              { code: existing.couponCode, usedCount: { $gt: 0 } },
              { $inc: { usedCount: -1 } },
              { session }
            );
            await CouponUsage.updateOne(
              {
                userId: new mongoose.Types.ObjectId(extractUserId(existing.userId)),
                couponCode: existing.couponCode,
                usedCount: { $gt: 0 },
              },
              { $inc: { usedCount: -1 } },
              { session }
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ORDER_STATUS_CHANGE",
      entityType: "order",
      entityId: id,
      before: { status: currentStatus },
      after: {
        status: nextStatus,
        note: historyEntry.note,
        restocked: shouldRestock,
      },
      ip: ctx.ip,
    });

    void notificationService.notifyOrderStatusChanged({
      orderId: id,
      orderNumber: existing.orderNumber,
      userId: extractUserId(existing.userId),
      previousStatus: currentStatus,
      nextStatus,
      totalPaise: existing.totalPaise,
      historyCount: (existing.statusHistory?.length ?? 0) + 1,
    });

    const statusEmailLabel: "Order Confirmed" | "Processing" | "Cancelled" | null =
      nextStatus === "paid"
        ? "Order Confirmed"
        : nextStatus === "packed"
          ? "Processing"
          : nextStatus === "cancelled"
            ? "Cancelled"
            : null;

    if (statusEmailLabel && nextStatus !== currentStatus) {
      void (async () => {
        try {
          const populated =
            existing.userId &&
            typeof existing.userId === "object" &&
            "email" in existing.userId
              ? (existing.userId as { email?: string; name?: string })
              : null;
          let toEmail = populated?.email ?? "";
          let customerName = populated?.name ?? "";
          if (!toEmail) {
            const customer = await userDao.findById(
              extractUserId(existing.userId),
              true
            );
            toEmail = customer?.email ?? "";
            customerName = customer?.name ?? "";
          }
          if (toEmail) {
            await mailerService.sendOrderStatusUpdateEmail({
              orderId: id,
              orderNumber: existing.orderNumber,
              toEmail,
              customerName: customerName || "Valued Customer",
              statusLabel: statusEmailLabel,
              nextStatus,
              historyCount: (existing.statusHistory?.length ?? 0) + 1,
              note: body.note || undefined,
            });
          }
        } catch {
          // Email delivery errors must never affect order status updates
        }
      })();
    }

    return orderDao.findById(id);
  },

  async updateTracking(
    id: string,
    body: OrderTrackingUpdateBody,
    ctx: AdminContext
  ) {
    const existing = await this.getOrderById(id);

    const updated = await orderDao.updateById(id, {
      tracking: {
        courier: body.courier,
        trackingNumber: body.trackingNumber,
        trackingUrl: body.trackingUrl,
      },
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ORDER_TRACKING_UPDATE",
      entityType: "order",
      entityId: id,
      before: { tracking: existing.tracking },
      after: { tracking: body },
      ip: ctx.ip,
    });

    void notificationService.notifyOrderTrackingUpdated({
      orderId: id,
      orderNumber: existing.orderNumber,
      userId: extractUserId(existing.userId),
      courier: body.courier,
      trackingNumber: body.trackingNumber,
    });

    return updated;
  },

  async updateNotes(id: string, body: OrderNotesUpdateBody, ctx: AdminContext) {
    const existing = await this.getOrderById(id);

    const updated = await orderDao.updateById(id, {
      notes: body.notes,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ORDER_NOTES_UPDATE",
      entityType: "order",
      entityId: id,
      before: { notes: existing.notes },
      after: { notes: body.notes },
      ip: ctx.ip,
    });

    return updated;
  },

  async recordRefund(id: string, body: OrderRefundBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    // Acquire atomic refund lock (allowing recovery if a previous lock is > 5 min stale)
    const staleLockCutoff = new Date(Date.now() - 5 * 60 * 1000);
    const lockedOrder = await Order.findOneAndUpdate(
      {
        _id: id,
        "payment.status": { $in: ["paid", "partially_refunded"] },
        $or: [
          { "payment.refundInProgress": { $ne: true } },
          { "payment.refundLockAt": { $lt: staleLockCutoff } },
        ],
        $expr: {
          $lte: [
            {
              $add: [
                { $ifNull: ["$payment.refundedPaise", 0] },
                body.amountPaise,
              ],
            },
            "$totalPaise",
          ],
        },
      },
      {
        $set: {
          "payment.refundInProgress": true,
          "payment.refundLockAt": new Date(),
        },
      },
      { new: true }
    ).exec();

    if (!lockedOrder) {
      const existing = await this.getOrderById(id);
      if (
        existing.payment.status !== "paid" &&
        existing.payment.status !== "partially_refunded"
      ) {
        throw new AppError(
          400,
          `Cannot refund an order with payment status "${existing.payment.status}"`,
          "REFUND_NOT_ALLOWED"
        );
      }
      if (existing.payment.refundInProgress) {
        throw new AppError(
          409,
          "Another refund is currently in progress for this order.",
          "REFUND_IN_PROGRESS"
        );
      }
      const alreadyRefunded = existing.payment.refundedPaise ?? 0;
      const remainingPaise = Math.max(0, existing.totalPaise - alreadyRefunded);
      throw new AppError(
        400,
        `Refund amount exceeds remaining paid balance (${(remainingPaise / 100).toFixed(2)} INR)`,
        "REFUND_EXCEEDS_PAID"
      );
    }

    const alreadyRefunded = lockedOrder.payment.refundedPaise ?? 0;
    let gatewayResult: Awaited<ReturnType<typeof paymentGateway.refund>>;
    try {
      gatewayResult = await paymentGateway.refund({
        gatewayPaymentId: lockedOrder.payment.gatewayPaymentId,
        amountPaise: body.amountPaise,
        reason: body.reason,
      });
    } catch (err) {
      await Order.updateOne(
        { _id: id },
        { $set: { "payment.refundInProgress": false, "payment.refundLockAt": null } }
      ).exec();
      throw err;
    }

    const nextRefunded = Math.min(
      lockedOrder.totalPaise,
      alreadyRefunded + body.amountPaise
    );
    const nextPaymentStatus =
      gatewayResult.status === "pending"
        ? "refund_initiated"
        : nextRefunded >= lockedOrder.totalPaise
          ? "refunded"
          : "partially_refunded";

    const refundHistoryEntry = {
      status: lockedOrder.status,
      note: `Refund recorded (${(body.amountPaise / 100).toFixed(2)} INR): ${body.reason} [${gatewayResult.refundId}]`,
      adminId: new mongoose.Types.ObjectId(ctx.adminId),
      at: new Date(),
    };

    // Only apply refundedPaise increment if a webhook didn't already record this refundId
    const updated = await Order.findOneAndUpdate(
      {
        _id: id,
        "payment.refundIds": { $ne: gatewayResult.refundId },
      },
      {
        $set: {
          "payment.refundedPaise": nextRefunded,
          "payment.status": nextPaymentStatus,
          "payment.lastRefundId": gatewayResult.refundId,
          "payment.lastRefundStatus": gatewayResult.status,
          "payment.refundInProgress": false,
          "payment.refundLockAt": null,
        },
        $addToSet: {
          "payment.refundIds": gatewayResult.refundId,
        },
        $push: {
          statusHistory: refundHistoryEntry,
        },
      },
      { new: true }
    )
      .populate("userId", "name email")
      .populate("statusHistory.adminId", "name email");

    if (!updated) {
      await Order.updateOne(
        { _id: id },
        {
          $set: { "payment.refundInProgress": false, "payment.refundLockAt": null },
          $push: { statusHistory: refundHistoryEntry },
        }
      ).exec();
    }

    const finalOrder = updated ?? (await this.getOrderById(id));

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ORDER_REFUND",
      entityType: "order",
      entityId: id,
      before: {
        paymentStatus: lockedOrder.payment.status,
        refundedPaise: alreadyRefunded,
      },
      after: {
        paymentStatus: finalOrder.payment.status,
        refundedPaise: finalOrder.payment.refundedPaise,
        refundAmountPaise: body.amountPaise,
        reason: body.reason,
        gatewayRefundId: gatewayResult.refundId,
      },
      ip: ctx.ip,
    });

    void notificationService.notifyOrderRefunded({
      orderId: id,
      orderNumber: lockedOrder.orderNumber,
      userId: extractUserId(lockedOrder.userId),
      amountPaise: body.amountPaise,
      paymentStatus: finalOrder.payment.status,
      gatewayRefundId: gatewayResult.refundId,
    });

    return {
      order: finalOrder,
      gatewayRefund: gatewayResult,
    };
  },

  async collectCodPayment(
    id: string,
    body: CodCollectBody,
    ctx: AdminContext
  ) {
    const existing = await this.getOrderById(id);

    if (existing.payment.method !== "cod") {
      throw new AppError(
        400,
        "COD collection confirmation is only valid for Cash on Delivery orders",
        "NOT_COD_ORDER"
      );
    }

    if (
      existing.status === "cancelled" ||
      existing.status === "returned" ||
      existing.payment.status === "cancelled"
    ) {
      throw new AppError(
        400,
        "Cannot confirm COD payment collection for a cancelled or returned order",
        "COD_CANCELLED_ORDER"
      );
    }

    if (
      existing.payment.status === "paid" ||
      existing.payment.status === "partially_refunded" ||
      existing.payment.status === "refunded"
    ) {
      throw new AppError(
        409,
        "COD payment has already been collected for this order",
        "COD_ALREADY_COLLECTED"
      );
    }

    const collectedAt = new Date();
    const note = body.note.trim() || "COD cash collection confirmed";

    const updatedOrder = await Order.findOneAndUpdate(
      {
        _id: existing._id,
        "payment.method": "cod",
        "payment.status": "pending",
        status: { $nin: ["cancelled", "returned"] },
      },
      {
        $set: {
          "payment.status": "paid",
          "payment.paidAt": collectedAt,
        },
        $push: {
          statusHistory: {
            status: existing.status,
            note,
            adminId: new mongoose.Types.ObjectId(ctx.adminId),
            at: collectedAt,
          },
        },
      },
      { new: true }
    );

    if (!updatedOrder) {
      throw new AppError(
        409,
        "COD payment status changed concurrently; please refresh and retry",
        "COD_COLLECTION_CONFLICT"
      );
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ORDER_COD_COLLECTED",
      entityType: "order",
      entityId: id,
      before: {
        status: existing.status,
        paymentStatus: existing.payment.status,
        paidAt: existing.payment.paidAt ?? null,
      },
      after: {
        status: updatedOrder.status,
        paymentStatus: updatedOrder.payment.status,
        paidAt: collectedAt.toISOString(),
        note,
      },
      ip: ctx.ip,
    });

    return orderDao.findById(id);
  },
};
