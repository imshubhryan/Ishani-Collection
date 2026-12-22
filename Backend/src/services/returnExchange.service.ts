import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env";
import { returnExchangeDao, type AdminReturnExchangeFilter } from "../dao/returnExchange.dao";
import { Order, type OrderDocument } from "../models/order.model";
import { Product } from "../models/product.model";
import type { IReturnExchangePolicy } from "../models/returnExchangePolicy.model";
import {
  ReturnExchangeRequest,
  type ReturnExchangeInternalStatus,
  type ReturnExchangeRequestDocument,
  type ReturnExchangeShipmentStatus,
  type ReturnExchangeType,
} from "../models/returnExchangeRequest.model";
import { UserModel } from "../models/user.model";
import { AppError } from "../types/common";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { mailerService, sendEmail } from "./mailer.service";
import { notificationService } from "./notification.service";
import {
  paymentGateway as defaultPaymentGateway,
  type IPaymentGateway,
} from "./paymentGateway.service";
import {
  defaultShiprocketClient,
  type ShiprocketClient,
  type ShiprocketWebhookPayload,
} from "./shiprocket.service";

const inFlightExchangeShipments = new Set<string>();

const ALLOWED_TRANSITIONS: Record<
  ReturnExchangeInternalStatus,
  ReadonlyArray<ReturnExchangeInternalStatus>
> = {
  REQUESTED: ["UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED"],
  UNDER_REVIEW: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["REVERSE_PICKUP_PENDING", "REVERSE_PICKUP_BOOKED", "REJECTED", "CANCELLED"],
  REJECTED: [],
  REVERSE_PICKUP_PENDING: ["REVERSE_PICKUP_BOOKED", "PICKED_UP", "CANCELLED"],
  REVERSE_PICKUP_BOOKED: ["PICKED_UP", "RETURN_IN_TRANSIT", "RECEIVED_AT_WAREHOUSE", "CANCELLED"],
  PICKED_UP: ["RETURN_IN_TRANSIT", "RECEIVED_AT_WAREHOUSE"],
  RETURN_IN_TRANSIT: ["RECEIVED_AT_WAREHOUSE"],
  RECEIVED_AT_WAREHOUSE: ["QUALITY_CHECK"],
  QUALITY_CHECK: ["INSPECTION_FAILED", "REFUND_PENDING", "EXCHANGE_APPROVED"],
  INSPECTION_FAILED: ["REJECTED", "COMPLETED"],
  REFUND_PENDING: ["REFUND_INITIATED", "REFUNDED", "COMPLETED"],
  REFUND_INITIATED: ["REFUNDED"],
  REFUNDED: ["COMPLETED"],
  EXCHANGE_APPROVED: ["EXCHANGE_SHIPMENT_PENDING", "EXCHANGE_SHIPPED"],
  EXCHANGE_SHIPMENT_PENDING: ["EXCHANGE_SHIPPED"],
  EXCHANGE_SHIPPED: ["EXCHANGE_DELIVERED"],
  EXCHANGE_DELIVERED: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function isReturnExchangeTransitionAllowed(
  from: ReturnExchangeInternalStatus,
  to: ReturnExchangeInternalStatus
): boolean {
  if (from === to) return true;
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

function generateRequestCode(type: ReturnExchangeType): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${type === "RETURN" ? "RET" : "EXC"}-${y}${m}${d}-${rand}`;
}

function getOrderDeliveredTimestamp(order: OrderDocument): Date {
  const deliveredEntry = [...(order.statusHistory ?? [])]
    .reverse()
    .find((entry) => entry.status === "delivered");
  return deliveredEntry?.at ? new Date(deliveredEntry.at) : new Date(order.updatedAt);
}

function isWithinWindow(deliveredAt: Date, windowDays: number | null): boolean {
  if (windowDays === null || windowDays === undefined) return false;
  const elapsedMs = Date.now() - deliveredAt.getTime();
  return elapsedMs <= windowDays * 24 * 60 * 60 * 1000;
}

async function notifyCustomerReturnEvent(
  reqDoc: ReturnExchangeRequestDocument,
  title: string,
  message: string,
  eventSuffix: string
): Promise<void> {
  try {
    const customerId = reqDoc.customer.toString();
    const eventId = `re-${reqDoc._id.toString()}-${eventSuffix}`;
    await notificationService.createAndEmit({
      recipientType: "customer",
      recipientId: customerId,
      type: `return_exchange_${eventSuffix}`,
      title,
      message,
      entityType: "order",
      entityId: reqDoc.originalOrder.toString(),
      link: "/return-exchange",
      eventId,
    });

    const user = await UserModel.findById(reqDoc.customer).select("email name").lean();
    if (user?.email) {
      await sendEmail({
        to: user.email,
        subject: `${title} (${reqDoc.requestId})`,
        html: `<p>Dear ${user.name || "Customer"},</p><p>${message}</p><p>Request ID: <strong>${reqDoc.requestId}</strong></p>`,
        text: `${title} (${reqDoc.requestId})\n\n${message}`,
        eventKey: eventId,
      }).catch(() => undefined);
    }
  } catch {
    // Notifications must not block business transactions
  }
}

export interface CreateReturnExchangeInput {
  orderId: string;
  requestType: ReturnExchangeType;
  items: Array<{ productId: string; variantId: string; quantity: number }>;
  reason: string;
  description?: string;
  images?: Array<{ url: string; publicId?: string }>;
  exchangeVariantId?: string;
  idempotencyKey?: string;
}

export const returnExchangeService = {
  async getPublicPolicy() {
    const policy = await returnExchangeDao.getPolicy();
    if (!policy.isPublished) {
      return {
        isPublished: false,
        returnWindowDays: null,
        exchangeWindowDays: null,
        conditionRequirements: "",
        returnShippingResponsibility: "",
        refundRules: "",
        exchangeRules: "",
        codRefundRules: "",
        policySections: [],
        faqs: [],
      };
    }

    return {
      isPublished: true,
      returnWindowDays: policy.returnWindowDays,
      exchangeWindowDays: policy.exchangeWindowDays,
      conditionRequirements: policy.conditionRequirements,
      returnShippingResponsibility: policy.returnShippingResponsibility,
      refundRules: policy.refundRules,
      exchangeRules: policy.exchangeRules,
      codRefundRules: policy.codRefundRules,
      policySections: policy.policySections,
      faqs: policy.faqs,
    };
  },

  async getAdminPolicy() {
    return returnExchangeDao.getPolicy();
  },

  async updateAdminPolicy(
    patch: Partial<IReturnExchangePolicy>,
    admin: AdminContext
  ) {
    const updated = await returnExchangeDao.updatePolicy(
      patch,
      new mongoose.Types.ObjectId(admin.adminId)
    );
    await auditLogService.record({
      adminId: admin.adminId,
      action: "update_return_exchange_policy",
      entityType: "settings",
      entityId: updated._id.toString(),
      after: { isPublished: updated.isPublished },
      ip: admin.ip,
    });
    return updated;
  },

  async listCustomerEligibleOrders(customerId: string) {
    const policy = await returnExchangeDao.getPolicy();
    const deliveredOrders = await Order.find({
      userId: new mongoose.Types.ObjectId(customerId),
      status: "delivered",
    })
      .sort({ createdAt: -1 })
      .limit(25);

    const nonReturnableCats = new Set(
      policy.nonReturnableCategoryIds.map((id) => id.toString())
    );
    const nonReturnableProds = new Set(
      policy.nonReturnableProductIds.map((id) => id.toString())
    );

    const results = [];
    for (const order of deliveredOrders) {
      const deliveredAt = getOrderDeliveredTimestamp(order);
      const activeQtyMap = await returnExchangeDao.getActiveRequestedQtyMap(order._id);
      const productIds = order.items.map((i) => i.productId);
      const products = await Product.find({ _id: { $in: productIds } })
        .select("category variants isActive isArchived")
        .lean();
      const productMap = new Map(products.map((p) => [p._id.toString(), p]));

      const returnWindowOpen =
        policy.isPublished && isWithinWindow(deliveredAt, policy.returnWindowDays);
      const exchangeWindowOpen =
        policy.isPublished && isWithinWindow(deliveredAt, policy.exchangeWindowDays);

      const items = order.items.map((item) => {
        const key = `${item.productId.toString()}:${item.variantId.toString()}`;
        const usedQty = activeQtyMap.get(key) ?? 0;
        const remainingQty = Math.max(0, Number((item.quantity - usedQty).toFixed(2)));
        const prod = productMap.get(item.productId.toString());
        const isNonReturnable =
          nonReturnableProds.has(item.productId.toString()) ||
          (prod?.category && nonReturnableCats.has(prod.category.toString()));

        const availableExchangeVariants = (prod?.variants ?? [])
          .filter((v) => v.stockQty >= item.quantity && v._id.toString() !== item.variantId.toString())
          .map((v) => ({
            variantId: v._id.toString(),
            colourName: v.colourName,
            sku: v.sku,
            stockQty: v.stockQty,
          }));

        return {
          productId: item.productId.toString(),
          variantId: item.variantId.toString(),
          name: item.name,
          colour: item.colour,
          image: item.image,
          unit: item.unit,
          orderedQuantity: item.quantity,
          remainingQuantity: remainingQty,
          unitPricePaise: item.unitPricePaise,
          eligibleForReturn: returnWindowOpen && !isNonReturnable && remainingQty > 0,
          eligibleForExchange:
            exchangeWindowOpen &&
            !isNonReturnable &&
            remainingQty > 0 &&
            availableExchangeVariants.length > 0,
          availableExchangeVariants,
        };
      });

      results.push({
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        deliveredAt,
        paymentMethod: order.payment.method,
        totalPaise: order.totalPaise,
        returnWindowOpen,
        exchangeWindowOpen,
        items,
      });
    }

    return {
      policyPublished: policy.isPublished,
      returnWindowDays: policy.returnWindowDays,
      exchangeWindowDays: policy.exchangeWindowDays,
      orders: results,
    };
  },

  async createCustomerRequest(
    customerId: string,
    input: CreateReturnExchangeInput
  ): Promise<ReturnExchangeRequestDocument> {
    if (input.idempotencyKey) {
      const existing = await returnExchangeDao.findByIdempotencyKey(input.idempotencyKey);
      if (existing) return existing;
    }

    const policy = await returnExchangeDao.getPolicy();
    if (!policy.isPublished) {
      throw new AppError(
        400,
        "Return & Exchange requests are not open because the policy is not yet published.",
        "POLICY_NOT_PUBLISHED"
      );
    }

    const order = await Order.findOne({
      _id: new mongoose.Types.ObjectId(input.orderId),
      userId: new mongoose.Types.ObjectId(customerId),
    });
    if (!order) {
      throw new AppError(404, "Order not found.", "ORDER_NOT_FOUND");
    }
    if (order.status !== "delivered") {
      throw new AppError(
        400,
        "Only delivered orders are eligible for return or exchange.",
        "ORDER_NOT_DELIVERED"
      );
    }

    const deliveredAt = getOrderDeliveredTimestamp(order);
    const windowDays =
      input.requestType === "RETURN" ? policy.returnWindowDays : policy.exchangeWindowDays;
    if (!isWithinWindow(deliveredAt, windowDays)) {
      throw new AppError(
        400,
        `This order is outside the configured ${input.requestType.toLowerCase()} window.`,
        "OUTSIDE_POLICY_WINDOW"
      );
    }

    const nonReturnableCats = new Set(policy.nonReturnableCategoryIds.map((id) => id.toString()));
    const nonReturnableProds = new Set(policy.nonReturnableProductIds.map((id) => id.toString()));
    const uniqueProductIds = [...new Set(input.items.map((item) => item.productId))];
    const productDocs = await Product.find({ _id: { $in: uniqueProductIds } }).lean();
    const productMap = new Map(productDocs.map((p) => [p._id.toString(), p]));

    for (const reqItem of input.items) {
      const orderItem = order.items.find(
        (oi) =>
          oi.productId.toString() === reqItem.productId &&
          oi.variantId.toString() === reqItem.variantId
      );
      if (!orderItem) {
        throw new AppError(
          400,
          "Selected product and variant do not belong to this order.",
          "ITEM_NOT_IN_ORDER"
        );
      }

      const product = productMap.get(orderItem.productId.toString());
      if (
        nonReturnableProds.has(orderItem.productId.toString()) ||
        (product?.category && nonReturnableCats.has(product.category.toString()))
      ) {
        throw new AppError(
          400,
          `${orderItem.name} is marked as non-returnable under store policy.`,
          "NON_RETURNABLE_ITEM"
        );
      }
    }

    let exchangeVariantSelection: {
      variantId: mongoose.Types.ObjectId;
      colourName: string;
      sku: string;
    } | null = null;
    if (input.requestType === "EXCHANGE") {
      if (!input.exchangeVariantId) {
        throw new AppError(
          400,
          "Please select an exchange variant.",
          "EXCHANGE_VARIANT_REQUIRED"
        );
      }
      const primaryProduct = productMap.get(input.items[0].productId);
      const targetVariant = primaryProduct?.variants.find(
        (v) => v._id.toString() === input.exchangeVariantId
      );
      if (!targetVariant) {
        throw new AppError(404, "Selected exchange variant not found.", "EXCHANGE_VARIANT_NOT_FOUND");
      }
      if (targetVariant.stockQty < input.items[0].quantity) {
        throw new AppError(
          400,
          "Selected exchange variant does not have enough stock available.",
          "EXCHANGE_VARIANT_OUT_OF_STOCK"
        );
      }
      exchangeVariantSelection = {
        variantId: targetVariant._id,
        colourName: targetVariant.colourName,
        sku: targetVariant.sku,
      };
    }

    const session = await mongoose.startSession();
    let created: ReturnExchangeRequestDocument | null = null;
    try {
      await session.withTransaction(async () => {
        // Serialize concurrent return/exchange submissions for the same order
        await Order.updateOne(
          { _id: order._id },
          { $set: { updatedAt: new Date() } },
          { session }
        );

        const activeQtyMap = await returnExchangeDao.getActiveRequestedQtyMap(
          order._id,
          session
        );
        const validatedItems = [];
        for (const reqItem of input.items) {
          const orderItem = order.items.find(
            (oi) =>
              oi.productId.toString() === reqItem.productId &&
              oi.variantId.toString() === reqItem.variantId
          )!;
          const key = `${reqItem.productId}:${reqItem.variantId}`;
          const alreadyRequested = activeQtyMap.get(key) ?? 0;
          const remaining = Number((orderItem.quantity - alreadyRequested).toFixed(2));
          if (reqItem.quantity > remaining) {
            throw new AppError(
              400,
              `Requested quantity (${reqItem.quantity}) exceeds remaining eligible quantity (${remaining}) for ${orderItem.name}.`,
              "QUANTITY_EXCEEDS_ELIGIBLE"
            );
          }
          activeQtyMap.set(key, alreadyRequested + reqItem.quantity);
          validatedItems.push({
            productId: orderItem.productId,
            variantId: orderItem.variantId,
            name: orderItem.name,
            colour: orderItem.colour,
            unit: orderItem.unit,
            quantity: reqItem.quantity,
            unitPricePaise: orderItem.unitPricePaise,
            linePaise: Math.round(orderItem.unitPricePaise * reqItem.quantity),
            image: orderItem.image,
          });
        }

        const requestId = generateRequestCode(input.requestType);
        const estimatedRefundPaise = validatedItems.reduce((s, i) => s + i.linePaise, 0);
        const maxRefundable = Math.max(
          0,
          order.totalPaise - (order.payment.refundedPaise ?? 0)
        );
        const refundAmountPaise =
          input.requestType === "RETURN"
            ? Math.min(estimatedRefundPaise, maxRefundable)
            : 0;

        created = await returnExchangeDao.createRequest(
          {
            requestId,
            customer: new mongoose.Types.ObjectId(customerId),
            originalOrder: order._id,
            items: validatedItems,
            requestType: input.requestType,
            reason: input.reason,
            description: input.description ?? "",
            images: (input.images ?? []).map((img) => ({
              url: img.url,
              publicId: img.publicId ?? "",
            })),
            exchangeVariant: exchangeVariantSelection,
            internalStatus: "REQUESTED",
            shipmentStatus: "NOT_STARTED",
            refundStatus:
              input.requestType === "RETURN"
                ? order.payment.method === "cod"
                  ? "COD_MANUAL_PENDING"
                  : "ELIGIBLE"
                : "NONE",
            inspectionStatus: "PENDING",
            refundAmountPaise,
            statusHistory: [
              {
                status: "REQUESTED",
                note: `Customer submitted ${input.requestType.toLowerCase()} request (${input.reason}).`,
                actorType: "customer",
                actorId: new mongoose.Types.ObjectId(customerId),
                at: new Date(),
              },
            ],
            ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
            requestedAt: new Date(),
          },
          session
        );
      });
    } finally {
      await session.endSession();
    }

    if (!created) {
      throw new AppError(500, "Failed to create return/exchange request.", "REQUEST_CREATE_FAILED");
    }
    const createdRequest: ReturnExchangeRequestDocument = created;

    await notifyCustomerReturnEvent(
      createdRequest,
      `${input.requestType === "RETURN" ? "Return" : "Exchange"} Request Submitted`,
      `Your request ${createdRequest.requestId} has been received and is pending review.`,
      "submitted"
    );

    void notificationService.createAndEmit({
      recipientType: "admin",
      recipientId: null,
      type: "return_exchange_submitted",
      title: `New ${input.requestType.toLowerCase()} request ${createdRequest.requestId}`,
      message: `Order #${order.orderNumber} — ${input.reason}`,
      entityType: "order",
      entityId: order._id.toString(),
      link: "/admin/return-exchange",
      eventId: `re-${createdRequest._id.toString()}-submitted:admin`,
    });

    void (async () => {
      try {
        const customer = await UserModel.findById(customerId).select("name").lean();
        await mailerService.sendAdminReturnExchangeEmail({
          requestId: createdRequest.requestId,
          requestType: input.requestType,
          orderNumber: order.orderNumber,
          customerName: customer?.name || order.shippingAddress?.fullName || "Customer",
          reason: input.reason,
          eventSuffix: "Submitted",
        });
      } catch {
        // Never block request submission on email failure
      }
    })();

    return createdRequest;
  },

  async listCustomerRequests(customerId: string) {
    return returnExchangeDao.listCustomerRequests(customerId);
  },

  async getCustomerRequest(customerId: string, idOrRequestId: string) {
    const doc = await returnExchangeDao.findByCustomerAndId(customerId, idOrRequestId);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    return doc;
  },

  async cancelCustomerRequest(customerId: string, idOrRequestId: string) {
    const doc = await returnExchangeDao.findByCustomerAndId(customerId, idOrRequestId);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    if (!isReturnExchangeTransitionAllowed(doc.internalStatus, "CANCELLED")) {
      throw new AppError(
        400,
        `Cannot cancel request in status ${doc.internalStatus}.`,
        "INVALID_STATUS_TRANSITION"
      );
    }
    const updated = await ReturnExchangeRequest.findOneAndUpdate(
      {
        _id: doc._id,
        customer: new mongoose.Types.ObjectId(customerId),
        internalStatus: doc.internalStatus,
      },
      {
        $set: { internalStatus: "CANCELLED" },
        $push: {
          statusHistory: {
            status: "CANCELLED",
            note: "Cancelled by customer.",
            actorType: "customer",
            actorId: new mongoose.Types.ObjectId(customerId),
            at: new Date(),
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      throw new AppError(
        409,
        "Request status was updated concurrently. Please refresh.",
        "CONCURRENT_STATUS_UPDATE"
      );
    }
    return updated;
  },

  async listAdminRequests(filter: AdminReturnExchangeFilter) {
    const [list, stats] = await Promise.all([
      returnExchangeDao.listAdminRequests(filter),
      returnExchangeDao.getDashboardStats(),
    ]);
    return { ...list, stats };
  },

  async getAdminRequestDetail(id: string) {
    const doc = await returnExchangeDao.findById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    return doc;
  },

  async addAdminNote(id: string, note: string, admin: AdminContext) {
    const doc = await returnExchangeDao.findRawById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    doc.adminNotes.push({
      note,
      adminId: new mongoose.Types.ObjectId(admin.adminId),
      at: new Date(),
    });
    await doc.save();
    return doc;
  },

  async updateAdminStatus(
    id: string,
    payload: {
      status: ReturnExchangeInternalStatus;
      note?: string;
      inspectionStatus?: "PENDING" | "PASSED" | "FAILED";
      inspectionNotes?: string;
      codRefundCompleted?: boolean;
    },
    admin: AdminContext
  ) {
    const doc = await returnExchangeDao.findRawById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }

    if (!isReturnExchangeTransitionAllowed(doc.internalStatus, payload.status)) {
      throw new AppError(
        400,
        `Transition from ${doc.internalStatus} to ${payload.status} is not allowed.`,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const now = new Date();
    const setFields: Record<string, unknown> = {
      internalStatus: payload.status,
    };
    if (payload.status === "APPROVED" && !doc.approvedAt) setFields.approvedAt = now;
    if (payload.status === "RECEIVED_AT_WAREHOUSE" && !doc.receivedAt) {
      setFields.receivedAt = now;
    }
    if (
      (payload.status === "QUALITY_CHECK" ||
        payload.status === "INSPECTION_FAILED" ||
        payload.status === "REFUND_PENDING" ||
        payload.status === "EXCHANGE_APPROVED") &&
      !doc.inspectedAt
    ) {
      setFields.inspectedAt = now;
    }
    if (payload.status === "COMPLETED") setFields.completedAt = now;

    if (payload.inspectionStatus) setFields.inspectionStatus = payload.inspectionStatus;
    if (payload.inspectionNotes !== undefined) {
      setFields.inspectionNotes = payload.inspectionNotes;
    }
    if (payload.codRefundCompleted && doc.refundStatus === "COD_MANUAL_PENDING") {
      setFields.refundStatus = "COD_MANUAL_COMPLETED";
      setFields.refundConfirmedAt = now;
    }

    const updatedDoc = await ReturnExchangeRequest.findOneAndUpdate(
      { _id: doc._id, internalStatus: doc.internalStatus },
      {
        $set: setFields,
        $push: {
          statusHistory: {
            status: payload.status,
            note: payload.note || `Updated to ${payload.status} by admin.`,
            actorType: "admin",
            actorId: new mongoose.Types.ObjectId(admin.adminId),
            at: now,
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updatedDoc) {
      throw new AppError(
        409,
        "Request status was updated concurrently. Please refresh.",
        "CONCURRENT_STATUS_UPDATE"
      );
    }
    Object.assign(doc, updatedDoc.toObject());

    await auditLogService.record({
      adminId: admin.adminId,
      action: "update_return_exchange_status",
      entityType: "order",
      entityId: doc.originalOrder.toString(),
      after: { requestId: doc.requestId, status: payload.status },
      ip: admin.ip,
    });

    if (payload.status === "APPROVED" || payload.status === "REJECTED") {
      await notifyCustomerReturnEvent(
        doc,
        `Request ${payload.status === "APPROVED" ? "Approved" : "Rejected"}`,
        `Your request ${doc.requestId} has been ${payload.status.toLowerCase()}.`,
        payload.status.toLowerCase()
      );
    } else if (payload.status === "RECEIVED_AT_WAREHOUSE") {
      await notifyCustomerReturnEvent(
        doc,
        "Returned Item Received",
        `We have received your item for request ${doc.requestId} at our atelier.`,
        "received"
      );
    } else if (
      payload.status === "REFUND_PENDING" ||
      payload.status === "EXCHANGE_APPROVED" ||
      payload.status === "INSPECTION_FAILED"
    ) {
      await notifyCustomerReturnEvent(
        doc,
        "Quality Inspection Completed",
        `Quality inspection for ${doc.requestId} finished (${doc.inspectionStatus}).`,
        `inspected-${doc.inspectionStatus.toLowerCase()}`
      );
    }

    return doc;
  },

  async createOrRetryReversePickup(
    id: string,
    admin: AdminContext,
    clientOverride: ShiprocketClient = defaultShiprocketClient
  ) {
    const doc = await returnExchangeDao.findRawById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }

    if (doc.returnAwb && doc.shiprocketReturnShipmentId) {
      return { request: doc, alreadyBooked: true };
    }

    if (
      !["APPROVED", "REVERSE_PICKUP_PENDING"].includes(doc.internalStatus) &&
      doc.shipmentStatus !== "PENDING_RETRY" &&
      doc.shipmentStatus !== "FAILED"
    ) {
      throw new AppError(
        400,
        "Request must be approved before creating a reverse pickup.",
        "INVALID_PICKUP_STATE"
      );
    }

    const order = await Order.findById(doc.originalOrder);
    if (!order) {
      throw new AppError(404, "Original order not found.", "ORDER_NOT_FOUND");
    }
    const policy = await returnExchangeDao.getPolicy();
    const wh = policy.returnWarehouse;
    if (!wh.addressLine1 || !wh.city || !wh.state || !wh.pincode || !wh.phone || !wh.name) {
      throw new AppError(
        400,
        "Return warehouse address is not configured in Return & Exchange Policy.",
        "RETURN_WAREHOUSE_NOT_CONFIGURED"
      );
    }

    const customer = await UserModel.findById(doc.customer).select("email").lean();
    const totalRupees = Math.max(
      1,
      Math.round(doc.items.reduce((s, i) => s + i.linePaise, 0) / 100)
    );

    const payload = {
      order_id: `${order.orderNumber}-RET-${doc.requestId}`,
      order_date: new Date().toISOString().slice(0, 16).replace("T", " "),
      channel_id: "",
      pickup_customer_name: order.shippingAddress.fullName,
      pickup_last_name: "",
      pickup_address: order.shippingAddress.line1,
      pickup_address_2: order.shippingAddress.line2 || "",
      pickup_city: order.shippingAddress.city,
      pickup_state: order.shippingAddress.state,
      pickup_country: order.shippingAddress.country || "India",
      pickup_pincode: order.shippingAddress.pincode,
      pickup_email: customer?.email || env.MAIL_FROM,
      pickup_phone: order.shippingAddress.phone,
      shipping_customer_name: wh.name,
      shipping_address: wh.addressLine1,
      shipping_city: wh.city,
      shipping_state: wh.state,
      shipping_country: wh.country || "India",
      shipping_pincode: wh.pincode,
      shipping_email: wh.email || env.MAIL_FROM,
      shipping_phone: wh.phone,
      order_items: doc.items.map((item) => ({
        name: item.name,
        sku: item.variantId.toString(),
        units: Math.max(1, Math.ceil(item.quantity)),
        selling_price: Math.max(1, Math.round(item.unitPricePaise / 100)),
      })),
      payment_method: "Prepaid",
      sub_total: totalRupees,
      length: policy.defaultPackage.lengthCm,
      breadth: policy.defaultPackage.breadthCm,
      height: policy.defaultPackage.heightCm,
      weight: policy.defaultPackage.weightKg,
    };

    try {
      const token = await clientOverride.authenticate();
      let created: Record<string, unknown> = {};

      if (clientOverride.createReturnShipment) {
        created = (await clientOverride.createReturnShipment(token, payload)) as unknown as Record<string, unknown>;
      } else if (clientOverride.createReturnOrder) {
        created = (await clientOverride.createReturnOrder(token, payload)) as unknown as Record<string, unknown>;
        if (!created.awb_code && created.shipment_id && clientOverride.assignReturnAwb) {
          const awbRes = await clientOverride.assignReturnAwb(token, {
            shipment_id: created.shipment_id,
          });
          created = { ...created, ...awbRes };
        }
      } else {
        throw new AppError(501, "Shiprocket return client method is not implemented.", "NOT_IMPLEMENTED");
      }

      const srOrderId = String(created.order_id ?? "");
      const srShipmentId = String(created.shipment_id ?? "");
      const awb = String(created.awb_code ?? "");
      const courier = String(created.courier_name ?? "Shiprocket Reverse");

      doc.shiprocketReturnOrderId = srOrderId;
      doc.shiprocketReturnShipmentId = srShipmentId;
      doc.returnAwb = awb;
      doc.returnCourier = courier;
      doc.returnPickupStatus = awb ? "PICKUP_SCHEDULED" : "ORDER_CREATED";
      doc.returnTrackingUrl = awb ? `https://shiprocket.co/tracking/${awb}` : "";
      doc.shipmentStatus = awb ? "BOOKED" : "PICKUP_SCHEDULED";
      doc.internalStatus = "REVERSE_PICKUP_BOOKED";
      doc.lastSyncedAt = new Date();
      doc.lastProviderError = "";
      doc.statusHistory.push({
        status: "REVERSE_PICKUP_BOOKED",
        note: `Reverse pickup booked via ${courier}${awb ? ` (AWB: ${awb})` : ""}.`,
        actorType: "admin",
        actorId: new mongoose.Types.ObjectId(admin.adminId),
        at: new Date(),
      });
      await doc.save();

      await notifyCustomerReturnEvent(
        doc,
        "Reverse Pickup Booked",
        `Reverse pickup has been scheduled for ${doc.requestId}${awb ? ` (AWB: ${awb})` : ""}.`,
        "pickup-booked"
      );

      return { request: doc, alreadyBooked: false };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Shiprocket reverse pickup failed";
      doc.retryCount += 1;
      doc.shipmentStatus = doc.retryCount >= 3 ? "FAILED" : "PENDING_RETRY";
      doc.lastProviderError = msg.slice(0, 300);
      if (doc.internalStatus === "APPROVED") {
        doc.internalStatus = "REVERSE_PICKUP_PENDING";
      }
      doc.statusHistory.push({
        status: doc.internalStatus,
        note: `Reverse pickup attempt failed: ${doc.lastProviderError}`,
        actorType: "system",
        actorId: new mongoose.Types.ObjectId(admin.adminId),
        at: new Date(),
      });
      await doc.save();

      await notifyCustomerReturnEvent(
        doc,
        "Reverse Pickup Issue",
        `We encountered an issue scheduling pickup for ${doc.requestId}. Our team will retry shortly.`,
        `pickup-failed-${doc.retryCount}`
      );

      void notificationService.createAndEmit({
        recipientType: "admin",
        recipientId: null,
        type: "return_exchange_pickup_failed",
        title: `Reverse pickup failed: ${doc.requestId}`,
        message: doc.lastProviderError || "Shiprocket reverse pickup failed.",
        entityType: "order",
        entityId: doc.originalOrder.toString(),
        link: "/admin/return-exchange",
        eventId: `re-${doc._id.toString()}-pickup-failed-${doc.retryCount}:admin`,
      });

      void mailerService
        .sendAdminReturnExchangeEmail({
          requestId: doc.requestId,
          requestType: doc.requestType,
          orderNumber: doc.originalOrder.toString(),
          customerName: "Customer",
          reason: doc.lastProviderError || "Reverse pickup failed",
          eventSuffix: `Pickup Failed (${doc.retryCount})`,
        })
        .catch(() => {});

      throw err;
    }
  },

  async createOrRetryExchangeShipment(
    id: string,
    admin: AdminContext,
    clientOverride: ShiprocketClient = defaultShiprocketClient
  ) {
    const doc = await returnExchangeDao.findRawById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    if (doc.requestType !== "EXCHANGE") {
      throw new AppError(400, "Exchange shipment is only valid for EXCHANGE requests.", "INVALID_TYPE");
    }
    if (doc.exchangeAwb && doc.exchangeShipmentId) {
      return { request: doc, alreadyShipped: true };
    }
    if (!["EXCHANGE_APPROVED", "EXCHANGE_SHIPMENT_PENDING"].includes(doc.internalStatus)) {
      throw new AppError(
        400,
        "Exchange must pass quality inspection and be EXCHANGE_APPROVED before dispatch.",
        "INVALID_EXCHANGE_STATE"
      );
    }

    const order = await Order.findById(doc.originalOrder);
    if (!order) {
      throw new AppError(404, "Original order not found.", "ORDER_NOT_FOUND");
    }
    const policy = await returnExchangeDao.getPolicy();
    const customer = await UserModel.findById(doc.customer).select("email").lean();

    const requestLockKey = doc._id.toString();
    if (inFlightExchangeShipments.has(requestLockKey)) {
      throw new AppError(
        409,
        "Exchange shipment creation is already in progress for this request.",
        "EXCHANGE_SHIPMENT_IN_PROGRESS"
      );
    }
    inFlightExchangeShipments.add(requestLockKey);

    let reservedStock: {
      productId: mongoose.Types.ObjectId;
      variantId: mongoose.Types.ObjectId;
      quantity: number;
    } | null = null;

    try {
      const primaryItem = doc.items[0];
      if (doc.exchangeVariant?.variantId && primaryItem) {
        const decremented = await Product.findOneAndUpdate(
          {
            _id: primaryItem.productId,
            variants: {
              $elemMatch: {
                _id: doc.exchangeVariant.variantId,
                stockQty: { $gte: primaryItem.quantity },
              },
            },
          },
          { $inc: { "variants.$.stockQty": -primaryItem.quantity } },
          { returnDocument: "after" }
        );
        if (!decremented) {
          throw new AppError(
            400,
            "Selected exchange variant does not have enough stock available.",
            "EXCHANGE_VARIANT_OUT_OF_STOCK"
          );
        }
        reservedStock = {
          productId: primaryItem.productId,
          variantId: doc.exchangeVariant.variantId,
          quantity: primaryItem.quantity,
        };
      }

      const token = await clientOverride.authenticate();
      const created = await clientOverride.createAdhocOrder(token, {
        order_id: `${order.orderNumber}-EXC-${doc.requestId}`,
        order_date: new Date().toISOString().slice(0, 16).replace("T", " "),
        pickup_location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
        billing_customer_name: order.shippingAddress.fullName,
        billing_last_name: "",
        billing_address: order.shippingAddress.line1,
        billing_address_2: order.shippingAddress.line2 || "",
        billing_city: order.shippingAddress.city,
        billing_pincode: order.shippingAddress.pincode,
        billing_state: order.shippingAddress.state,
        billing_country: order.shippingAddress.country || "India",
        billing_email: customer?.email || env.MAIL_FROM,
        billing_phone: order.shippingAddress.phone,
        shipping_is_billing: true,
        order_items: doc.items.map((item) => ({
          name: `${item.name} (${doc.exchangeVariant?.colourName || item.colour})`,
          sku: doc.exchangeVariant?.sku || item.variantId.toString(),
          units: Math.max(1, Math.ceil(item.quantity)),
          selling_price: Math.max(1, Math.round(item.unitPricePaise / 100)),
        })),
        payment_method: "Prepaid",
        sub_total: Math.max(
          1,
          Math.round(doc.items.reduce((s, i) => s + i.linePaise, 0) / 100)
        ),
        length: policy.defaultPackage.lengthCm,
        breadth: policy.defaultPackage.breadthCm,
        height: policy.defaultPackage.heightCm,
        weight: policy.defaultPackage.weightKg,
      });

      const awb = String(created.awb_code ?? "");
      const courier = String(created.courier_name ?? "Shiprocket Lite");
      const updated = await ReturnExchangeRequest.findOneAndUpdate(
        {
          _id: doc._id,
          $or: [{ exchangeShipmentId: "" }, { exchangeShipmentId: null }],
        },
        {
          $set: {
            exchangeShiprocketOrderId: String(created.order_id ?? ""),
            exchangeShipmentId: String(created.shipment_id ?? ""),
            exchangeAwb: awb,
            exchangeCourier: courier,
            exchangeTrackingUrl: awb ? `https://shiprocket.co/tracking/${awb}` : "",
            exchangeShipmentStatus: created.status || "SHIPPED",
            internalStatus: "EXCHANGE_SHIPPED",
            lastProviderError: "",
          },
          $push: {
            statusHistory: {
              status: "EXCHANGE_SHIPPED",
              note: `Exchange replacement dispatched via ${courier}${awb ? ` (AWB: ${awb})` : ""}.`,
              actorType: "admin",
              actorId: new mongoose.Types.ObjectId(admin.adminId),
              at: new Date(),
            },
          },
        },
        { returnDocument: "after" }
      );

      if (!updated) {
        if (reservedStock) {
          await Product.updateOne(
            { _id: reservedStock.productId, "variants._id": reservedStock.variantId },
            { $inc: { "variants.$.stockQty": reservedStock.quantity } }
          );
          reservedStock = null;
        }
        const latest = await returnExchangeDao.findRawById(id);
        if (latest?.exchangeAwb && latest.exchangeShipmentId) {
          return { request: latest, alreadyShipped: true };
        }
        throw new AppError(409, "Exchange shipment was modified concurrently.", "CONCURRENT_STATUS_UPDATE");
      }

      await notifyCustomerReturnEvent(
        updated,
        "Exchange Replacement Dispatched",
        `Your replacement item for ${updated.requestId} has been dispatched${awb ? ` (AWB: ${awb})` : ""}.`,
        "exchange-dispatched"
      );

      return { request: updated, alreadyShipped: false };
    } catch (err) {
      if (reservedStock) {
        await Product.updateOne(
          { _id: reservedStock.productId, "variants._id": reservedStock.variantId },
          { $inc: { "variants.$.stockQty": reservedStock.quantity } }
        );
      }
      if (!(err instanceof AppError && err.code === "EXCHANGE_VARIANT_OUT_OF_STOCK")) {
        const msg = err instanceof Error ? err.message : "Exchange shipment creation failed";
        await ReturnExchangeRequest.updateOne(
          { _id: doc._id },
          {
            $set: {
              internalStatus: "EXCHANGE_SHIPMENT_PENDING",
              lastProviderError: msg.slice(0, 300),
            },
          }
        );
      }
      throw err;
    } finally {
      inFlightExchangeShipments.delete(requestLockKey);
    }
  },

  async initiateRefund(
    id: string,
    admin: AdminContext,
    gatewayOverride: IPaymentGateway = defaultPaymentGateway
  ) {
    const doc = await returnExchangeDao.findRawById(id);
    if (!doc) {
      throw new AppError(404, "Return/Exchange request not found.", "REQUEST_NOT_FOUND");
    }
    if (doc.requestType !== "RETURN") {
      throw new AppError(400, "Refunds apply only to RETURN requests.", "INVALID_TYPE");
    }
    if (!["REFUND_PENDING", "QUALITY_CHECK"].includes(doc.internalStatus)) {
      throw new AppError(
        400,
        "Quality inspection must pass (REFUND_PENDING) before initiating refund.",
        "INVALID_REFUND_STATE"
      );
    }
    if (doc.razorpayRefundId || doc.refundStatus === "INITIATED" || doc.refundStatus === "CONFIRMED") {
      throw new AppError(409, "Refund has already been initiated for this request.", "DUPLICATE_REFUND");
    }

    const order = await Order.findById(doc.originalOrder);
    if (!order) {
      throw new AppError(404, "Original order not found.", "ORDER_NOT_FOUND");
    }
    if (order.payment.method === "cod") {
      throw new AppError(
        400,
        "COD orders cannot be refunded through Razorpay. Use the approved manual COD refund process.",
        "COD_RAZORPAY_BLOCKED"
      );
    }
    if (!order.payment.gatewayPaymentId) {
      throw new AppError(400, "Original order is missing Razorpay payment ID.", "MISSING_PAYMENT_ID");
    }

    const itemTotalPaise = doc.items.reduce((s, i) => s + i.linePaise, 0);
    const maxRemainingPaise = Math.max(0, order.totalPaise - (order.payment.refundedPaise ?? 0));
    const refundAmountPaise = Math.min(itemTotalPaise, maxRemainingPaise);
    if (refundAmountPaise <= 0) {
      throw new AppError(400, "No refundable balance remains on this order.", "NO_REFUNDABLE_BALANCE");
    }

    const previousRefundStatus = doc.refundStatus;
    const lockedDoc = await ReturnExchangeRequest.findOneAndUpdate(
      {
        _id: doc._id,
        requestType: "RETURN",
        internalStatus: { $in: ["REFUND_PENDING", "QUALITY_CHECK"] },
        $or: [{ razorpayRefundId: "" }, { razorpayRefundId: null }],
        refundStatus: { $nin: ["INITIATED", "CONFIRMED", "PENDING"] },
      },
      { $set: { refundStatus: "PENDING" } },
      { returnDocument: "after" }
    );
    if (!lockedDoc) {
      throw new AppError(
        409,
        "Refund has already been initiated or is currently in progress for this request.",
        "DUPLICATE_REFUND"
      );
    }

    let refundRes: Awaited<ReturnType<IPaymentGateway["refund"]>>;
    try {
      refundRes = await gatewayOverride.refund({
        gatewayPaymentId: order.payment.gatewayPaymentId,
        amountPaise: refundAmountPaise,
        reason: `Return ${lockedDoc.requestId}: ${lockedDoc.reason}`,
      });
    } catch (err) {
      await ReturnExchangeRequest.updateOne(
        { _id: lockedDoc._id, refundStatus: "PENDING" },
        { $set: { refundStatus: previousRefundStatus } }
      );
      throw err;
    }

    lockedDoc.refundAmountPaise = refundAmountPaise;
    lockedDoc.razorpayRefundId = refundRes.refundId;
    lockedDoc.refundStatus = "INITIATED";
    lockedDoc.refundInitiatedAt = new Date();
    lockedDoc.internalStatus = "REFUND_INITIATED";
    lockedDoc.statusHistory.push({
      status: "REFUND_INITIATED",
      note: `Razorpay refund ${refundRes.refundId} initiated for ₹${(refundAmountPaise / 100).toFixed(2)}.`,
      actorType: "admin",
      actorId: new mongoose.Types.ObjectId(admin.adminId),
      at: new Date(),
    });
    await lockedDoc.save();

    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          "payment.lastRefundId": refundRes.refundId,
          "payment.lastRefundStatus": refundRes.status,
          "payment.status": "refund_initiated",
        },
        $addToSet: { "payment.refundIds": refundRes.refundId },
      }
    );

    await notifyCustomerReturnEvent(
      lockedDoc,
      "Refund Initiated",
      `A refund of ₹${(refundAmountPaise / 100).toFixed(2)} for ${lockedDoc.requestId} has been initiated.`,
      "refund-initiated"
    );

    return lockedDoc;
  },

  async handleRazorpayRefundWebhook(event: string, refundEntity: Record<string, unknown>) {
    const refundId = typeof refundEntity.id === "string" ? refundEntity.id : "";
    if (!refundId) return { matched: false };
    const doc = await returnExchangeDao.findByRazorpayRefundId(refundId);
    if (!doc) return { matched: false };

    const now = new Date();
    if (event === "refund.processed") {
      if (doc.refundStatus === "CONFIRMED") return { matched: true, duplicate: true };
      doc.refundStatus = "CONFIRMED";
      doc.refundConfirmedAt = now;
      doc.internalStatus = "REFUNDED";
      doc.statusHistory.push({
        status: "REFUNDED",
        note: `Razorpay refund ${refundId} confirmed via webhook.`,
        actorType: "webhook",
        at: now,
      });
      await doc.save();

      await notifyCustomerReturnEvent(
        doc,
        "Refund Confirmed",
        `Your refund for ${doc.requestId} has been confirmed by Razorpay.`,
        "refund-confirmed"
      );
      return { matched: true, updated: true };
    }

    if (event === "refund.failed") {
      if (doc.refundStatus === "FAILED") return { matched: true, duplicate: true };
      doc.refundStatus = "FAILED";
      doc.statusHistory.push({
        status: doc.internalStatus,
        note: `Razorpay refund ${refundId} failed via webhook.`,
        actorType: "webhook",
        at: now,
      });
      await doc.save();

      void notificationService.createAndEmit({
        recipientType: "admin",
        recipientId: null,
        type: "return_exchange_refund_failed",
        title: `Refund failed for ${doc.requestId}`,
        message: `Razorpay refund ${refundId} failed for Order #${doc.originalOrder.toString()}.`,
        entityType: "order",
        entityId: doc.originalOrder.toString(),
        link: "/admin/return-exchange",
        eventId: `re-${doc._id.toString()}-refund-failed-${refundId}:admin`,
      });

      void mailerService
        .sendAdminReturnExchangeEmail({
          requestId: doc.requestId,
          requestType: doc.requestType,
          orderNumber: doc.originalOrder.toString(),
          customerName: "Customer",
          reason: `Razorpay refund ${refundId} failed`,
          eventSuffix: "Refund Failed",
        })
        .catch(() => {});

      return { matched: true, updated: true };
    }

    return { matched: true, updated: false };
  },

  async handleShiprocketWebhook(payload: ShiprocketWebhookPayload): Promise<{
    matched: boolean;
    updated: boolean;
  }> {
    const awb = typeof payload.awb === "string" ? payload.awb.trim() : "";
    const shipmentId = payload.shipment_id !== undefined ? String(payload.shipment_id).trim() : "";
    const srOrderId = payload.sr_order_id !== undefined ? String(payload.sr_order_id).trim() : "";
    const rawStatus = String(payload.current_status ?? payload.shipment_status ?? "").trim();
    const norm = rawStatus.toLowerCase();
    const now = new Date();

    const reverseDoc = await returnExchangeDao.findByReverseTrackingIdentifiers({
      awb,
      shipmentId,
      shiprocketOrderId: srOrderId,
    });

    if (reverseDoc) {
      let nextShipmentStatus: ReturnExchangeShipmentStatus = reverseDoc.shipmentStatus;
      let nextInternal: ReturnExchangeInternalStatus | null = null;

      if (norm.includes("delivered") && !norm.includes("undelivered")) {
        nextShipmentStatus = "DELIVERED";
        if (isReturnExchangeTransitionAllowed(reverseDoc.internalStatus, "RECEIVED_AT_WAREHOUSE")) {
          nextInternal = "RECEIVED_AT_WAREHOUSE";
          reverseDoc.receivedAt = now;
        }
      } else if (norm.includes("in transit")) {
        nextShipmentStatus = "IN_TRANSIT";
        if (isReturnExchangeTransitionAllowed(reverseDoc.internalStatus, "RETURN_IN_TRANSIT")) {
          nextInternal = "RETURN_IN_TRANSIT";
        }
      } else if (norm.includes("picked up")) {
        nextShipmentStatus = "IN_TRANSIT";
        if (isReturnExchangeTransitionAllowed(reverseDoc.internalStatus, "PICKED_UP")) {
          nextInternal = "PICKED_UP";
        }
      } else if (norm.includes("pickup failed") || norm.includes("not picked")) {
        nextShipmentStatus = "PICKUP_FAILED";
      } else if (norm.includes("cancel")) {
        nextShipmentStatus = "CANCELLED";
      } else if (norm.includes("lost")) {
        nextShipmentStatus = "LOST";
      } else if (norm.includes("damaged")) {
        nextShipmentStatus = "DAMAGED";
      }

      reverseDoc.shipmentStatus = nextShipmentStatus;
      reverseDoc.returnPickupStatus = rawStatus || reverseDoc.returnPickupStatus;
      reverseDoc.lastSyncedAt = now;
      reverseDoc.lastRawEvent = rawStatus.slice(0, 120);
      if (payload.tracking_url) reverseDoc.returnTrackingUrl = payload.tracking_url;
      if (nextInternal && nextInternal !== reverseDoc.internalStatus) {
        reverseDoc.internalStatus = nextInternal;
        reverseDoc.statusHistory.push({
          status: nextInternal,
          note: `Shiprocket reverse update: ${rawStatus}`,
          actorType: "webhook",
          at: now,
        });
      }
      await reverseDoc.save();
      return { matched: true, updated: true };
    }

    const exchangeDoc = await returnExchangeDao.findByExchangeTrackingIdentifiers({
      awb,
      shipmentId,
      shiprocketOrderId: srOrderId,
    });

    if (exchangeDoc) {
      exchangeDoc.exchangeShipmentStatus = rawStatus || exchangeDoc.exchangeShipmentStatus;
      exchangeDoc.lastSyncedAt = now;
      exchangeDoc.lastRawEvent = rawStatus.slice(0, 120);
      if (payload.tracking_url) exchangeDoc.exchangeTrackingUrl = payload.tracking_url;
      if (norm.includes("delivered") && !norm.includes("undelivered")) {
        if (isReturnExchangeTransitionAllowed(exchangeDoc.internalStatus, "EXCHANGE_DELIVERED")) {
          exchangeDoc.internalStatus = "EXCHANGE_DELIVERED";
          exchangeDoc.statusHistory.push({
            status: "EXCHANGE_DELIVERED",
            note: `Exchange replacement delivered (${rawStatus}).`,
            actorType: "webhook",
            at: now,
          });
          await notifyCustomerReturnEvent(
            exchangeDoc,
            "Exchange Delivered",
            `Your replacement item for ${exchangeDoc.requestId} has been delivered.`,
            "exchange-delivered"
          );
        }
      }
      await exchangeDoc.save();
      return { matched: true, updated: true };
    }

    return { matched: false, updated: false };
  },
};
