import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env";
import { orderDao } from "../dao/order.dao";
import { settingsDao } from "../dao/settings.dao";
import { userDao } from "../dao/user.dao";
import { Coupon } from "../models/coupon.model";
import { CouponUsage } from "../models/couponUsage.model";
import { Order, type IOrderItem, type OrderDocument } from "../models/order.model";
import { Product } from "../models/product.model";
import { WebhookEvent } from "../models/webhookEvent.model";
import { AppError } from "../types/common";
import type {
  CheckoutCreateBody,
  RazorpayFailureBody,
  RazorpayVerifyBody,
} from "../validators/payment.validator";
import { notificationService } from "./notification.service";
import { mailerService } from "./mailer.service";
import { paymentGateway } from "./paymentGateway.service";
import { returnExchangeService } from "./returnExchange.service";
import {
  resolveEffectiveProductPricing,
  salePricingService,
} from "./salePricing.service";
import { resolveShippingFromSettings } from "./shipping.service";

const ONLINE_METHODS = new Set(["razorpay", "upi", "card", "netbanking"]);
const RETRYABLE_PAYMENT_STATUSES = new Set([
  "pending",
  "failed",
  "cancelled",
]);

const generateOrderNumber = (): string => {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = crypto.randomInt(10000, 99999);
  return `IC-${y}${m}${d}-${rand}`;
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

const roundQty = (value: number): number => Math.round(value * 100) / 100;

export interface RestockResult {
  restoredCount: number;
  missingVariants: Array<{ productId: string; variantId: string; quantity: number }>;
}

export const restockOrderItems = async (
  order: Pick<OrderDocument, "orderNumber" | "items">,
  session?: mongoose.ClientSession
): Promise<RestockResult> => {
  let restoredCount = 0;
  const missingVariants: Array<{ productId: string; variantId: string; quantity: number }> = [];

  for (const item of order.items) {
    const qty = roundQty(item.quantity);
    const res = await Product.updateOne(
      { _id: item.productId, "variants._id": item.variantId },
      { $inc: { "variants.$.stockQty": qty } },
      session ? { session } : undefined
    ).exec();

    if (res.matchedCount === 0 || res.modifiedCount === 0) {
      missingVariants.push({
        productId: item.productId.toString(),
        variantId: item.variantId.toString(),
        quantity: qty,
      });
      console.warn(
        `[restockOrderItems] Product/variant missing or unmodified for order ${order.orderNumber}: product=${item.productId.toString()}, variant=${item.variantId.toString()}, matched=${res.matchedCount}, modified=${res.modifiedCount}`
      );
    } else {
      restoredCount += 1;
    }
  }

  return { restoredCount, missingVariants };
};

export const checkoutService = {
  async createCheckoutOrder(userId: string, body: CheckoutCreateBody) {
    const user = await userDao.findById(userId, true);
    if (!user || !user.isActive) {
      throw new AppError(401, "Authentication required", "UNAUTHENTICATED");
    }

    const isOnline = ONLINE_METHODS.has(body.paymentMethod);
    if (isOnline && !paymentGateway.isConfigured()) {
      throw new AppError(
        503,
        "Online payment gateway is currently unavailable. Please choose Cash on Delivery or try again later.",
        "PAYMENT_GATEWAY_NOT_CONFIGURED"
      );
    }

    const settings = await settingsDao.getOrCreate();
    const activeSaleCampaigns = await salePricingService.getActiveEligibleCampaigns(new Date());

    // Resolve every item from MongoDB Product (never trust browser prices)
    const resolvedItems: Array<{
      orderItem: IOrderItem;
      productId: mongoose.Types.ObjectId;
      variantId: mongoose.Types.ObjectId;
      quantity: number;
      gstPercent: number;
    }> = [];

    for (const reqItem of body.items) {
      const orConditions: Array<Record<string, unknown>> = [];
      if (reqItem.productId && mongoose.isValidObjectId(reqItem.productId)) {
        orConditions.push({ _id: new mongoose.Types.ObjectId(reqItem.productId) });
      }
      if (reqItem.slug) {
        orConditions.push({ slug: reqItem.slug });
      }
      if (orConditions.length === 0) {
        throw new AppError(400, "Invalid product reference in cart.", "INVALID_PRODUCT");
      }

      const product = await Product.findOne({
        $or: orConditions,
        isActive: true,
        isArchived: { $ne: true },
      }).exec();

      if (!product) {
        throw new AppError(
          404,
          `Product "${reqItem.slug || reqItem.productId}" is unavailable.`,
          "PRODUCT_UNAVAILABLE"
        );
      }

      const variant =
        product.variants.find(
          (v) =>
            (reqItem.variantId && v._id.toString() === reqItem.variantId) ||
            (reqItem.colour &&
              v.colourName.toLowerCase() === reqItem.colour.toLowerCase())
        ) ?? product.variants[0];

      if (!variant) {
        throw new AppError(
          400,
          `No purchasable variant found for "${product.name}".`,
          "VARIANT_UNAVAILABLE"
        );
      }

      const qty = roundQty(reqItem.quantity);

      if (qty < product.minOrderQty) {
        throw new AppError(
          400,
          `Minimum quantity for "${product.name}" is ${product.minOrderQty}.`,
          "MIN_ORDER_QTY"
        );
      }

      if (product.saleUnit !== "metre" && !Number.isInteger(qty)) {
        throw new AppError(
          400,
          `Quantity for "${product.name}" (${product.saleUnit}) must be a whole number.`,
          "INVALID_ORDER_UNIT"
        );
      }

      if (variant.stockQty < qty) {
        throw new AppError(
          409,
          `Insufficient stock for "${product.name}" (${variant.colourName}). Only ${variant.stockQty} available.`,
          "INSUFFICIENT_STOCK"
        );
      }

      const effectivePricing = resolveEffectiveProductPricing(product, activeSaleCampaigns);
      const unitPricePaise = effectivePricing.salePrice;
      const linePaise = Math.round(unitPricePaise * qty);

      resolvedItems.push({
        orderItem: {
          productId: product._id,
          variantId: variant._id,
          name: product.name,
          colour: variant.colourName,
          image: variant.images[0]?.url ?? "",
          unit: product.saleUnit,
          quantity: qty,
          originalUnitPricePaise: effectivePricing.originalPrice,
          discountPerUnitPaise: effectivePricing.discountAmount,
          unitPricePaise,
          linePaise,
          saleCampaignId: effectivePricing.campaignId
            ? new mongoose.Types.ObjectId(effectivePricing.campaignId)
            : null,
          saleCampaignName: effectivePricing.campaignName,
        },
        productId: product._id,
        variantId: variant._id,
        quantity: qty,
        gstPercent: product.gstPercent ?? 5,
      });
    }

    const subtotalPaise = resolvedItems.reduce(
      (sum, entry) => sum + entry.orderItem.linePaise,
      0
    );

    // Coupon compatibility policy:
    // Promo coupons do not stack with active Sale Campaign discounts.
    let discountPaise = 0;
    let appliedCouponCode: string | null = null;
    let appliedCouponUsageLimit: number | null = null;
    let appliedCouponPerUserLimit: number | null = null;
    if (body.couponCode) {
      const hasSaleDiscount = resolvedItems.some(
        (entry) => (entry.orderItem.discountPerUnitPaise ?? 0) > 0
      );
      if (hasSaleDiscount) {
        throw new AppError(
          400,
          "Promo coupons cannot be combined with active Sale Campaign discounts.",
          "COUPON_INCOMPATIBLE_WITH_SALE"
        );
      }

      const normalizedCode = body.couponCode.trim().toUpperCase();
      const coupon = await Coupon.findOne({
        code: normalizedCode,
        isActive: true,
      }).exec();

      if (!coupon) {
        throw new AppError(400, "Invalid or inactive coupon code.", "INVALID_COUPON");
      }
      const now = new Date();
      if (coupon.startsAt && coupon.startsAt > now) {
        throw new AppError(400, "This coupon is not active yet.", "COUPON_NOT_STARTED");
      }
      if (coupon.endsAt && coupon.endsAt < now) {
        throw new AppError(400, "This coupon has expired.", "COUPON_EXPIRED");
      }
      if (subtotalPaise < coupon.minOrderPaise) {
        throw new AppError(
          400,
          `Minimum order value for coupon ${coupon.code} is Rs. ${(coupon.minOrderPaise / 100).toFixed(0)}.`,
          "COUPON_MIN_ORDER"
        );
      }
      if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
        throw new AppError(400, "Coupon usage limit reached.", "COUPON_EXHAUSTED");
      }
      if (coupon.perUserLimit) {
        const userUses = await Order.countDocuments({
          userId: new mongoose.Types.ObjectId(userId),
          couponCode: coupon.code,
          status: { $ne: "cancelled" },
        }).exec();
        if (userUses >= coupon.perUserLimit) {
          throw new AppError(
            400,
            "You have already reached the usage limit for this coupon.",
            "COUPON_USER_LIMIT"
          );
        }
      }

      if (coupon.type === "percent") {
        discountPaise = Math.round((subtotalPaise * coupon.value) / 100);
        if (coupon.maxDiscountPaise && discountPaise > coupon.maxDiscountPaise) {
          discountPaise = coupon.maxDiscountPaise;
        }
      } else {
        discountPaise = Math.min(subtotalPaise, coupon.value);
      }
      appliedCouponCode = coupon.code;
      appliedCouponUsageLimit = coupon.usageLimit ?? null;
      appliedCouponPerUserLimit = coupon.perUserLimit ?? null;
    }

    const discountedSubtotal = Math.max(0, subtotalPaise - discountPaise);
    const shippingBreakdown = resolveShippingFromSettings(
      discountedSubtotal,
      settings,
      body.paymentMethod
    );
    const shippingPaise = shippingBreakdown.shippingChargePaise;
    const codCalculationBasePaise = shippingBreakdown.codCalculationBasePaise;
    const codChargePaise = shippingBreakdown.codChargePaise;
    const platformFeePaise = shippingBreakdown.platformFeePaise;
    const taxPaise = 0; // Product prices are GST-inclusive
    const totalPaise = Math.max(
      0,
      discountedSubtotal + shippingPaise + codChargePaise + platformFeePaise + taxPaise
    );

    const orderNumber = generateOrderNumber();
    let createdOrder: OrderDocument | null = null;
    const lowStockCrossings: Array<{
      productId: string;
      variantId: string;
      productName: string;
      sku: string;
      colour?: string;
      currentStock: number;
      threshold: number;
    }> = [];

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        for (const item of resolvedItems) {
          const updatedProduct = await Product.findOneAndUpdate(
            {
              _id: item.productId,
              isActive: true,
              isArchived: { $ne: true },
              variants: {
                $elemMatch: {
                  _id: item.variantId,
                  stockQty: { $gte: item.quantity },
                },
              },
            },
            {
              $inc: { "variants.$.stockQty": -item.quantity },
            },
            { new: true, session }
          ).exec();

          if (!updatedProduct) {
            throw new AppError(
              409,
              `Stock changed for "${item.orderItem.name}". Please review your bag and retry.`,
              "INSUFFICIENT_STOCK"
            );
          }

          const updatedVariant = updatedProduct.variants?.find(
            (v) => v._id.toString() === item.variantId.toString()
          );
          if (updatedVariant) {
            const newStock = updatedVariant.stockQty;
            const prevStock = newStock + item.quantity;
            if (
              prevStock > settings.lowStockThreshold &&
              newStock <= settings.lowStockThreshold
            ) {
              lowStockCrossings.push({
                productId: item.productId.toString(),
                variantId: item.variantId.toString(),
                productName: item.orderItem.name,
                sku: updatedVariant.sku ?? "",
                colour: updatedVariant.colourName,
                currentStock: newStock,
                threshold: settings.lowStockThreshold,
              });
            }
          }
        }

        if (appliedCouponCode) {
          if (appliedCouponPerUserLimit !== null) {
            const userObjId = new mongoose.Types.ObjectId(userId);
            const usageInc = await CouponUsage.updateOne(
              {
                userId: userObjId,
                couponCode: appliedCouponCode,
                usedCount: { $lt: appliedCouponPerUserLimit },
              },
              { $inc: { usedCount: 1 } },
              { session }
            ).exec();

            if (usageInc.matchedCount === 0) {
              const existingUsage = await CouponUsage.findOne({
                userId: userObjId,
                couponCode: appliedCouponCode,
              })
                .session(session)
                .exec();

              if (existingUsage) {
                throw new AppError(
                  400,
                  "You have already reached the usage limit for this coupon.",
                  "COUPON_USER_LIMIT"
                );
              }

              const txUserUses = await Order.countDocuments({
                userId: userObjId,
                couponCode: appliedCouponCode,
                status: { $ne: "cancelled" },
              })
                .session(session)
                .exec();

              if (txUserUses >= appliedCouponPerUserLimit) {
                throw new AppError(
                  400,
                  "You have already reached the usage limit for this coupon.",
                  "COUPON_USER_LIMIT"
                );
              }

              try {
                await CouponUsage.create(
                  [
                    {
                      userId: userObjId,
                      couponCode: appliedCouponCode,
                      usedCount: txUserUses + 1,
                    },
                  ],
                  { session }
                );
              } catch (usageErr) {
                if (isDuplicateKeyError(usageErr)) {
                  throw new AppError(
                    400,
                    "You have already reached the usage limit for this coupon.",
                    "COUPON_USER_LIMIT"
                  );
                }
                throw usageErr;
              }
            }
          }
          const couponFilter: Record<string, unknown> = {
            code: appliedCouponCode,
            isActive: true,
          };
          if (appliedCouponUsageLimit !== null) {
            couponFilter.usedCount = { $lt: appliedCouponUsageLimit };
          }
          const updatedCoupon = await Coupon.findOneAndUpdate(
            couponFilter,
            { $inc: { usedCount: 1 } },
            { new: true, session }
          ).exec();
          if (!updatedCoupon) {
            throw new AppError(
              400,
              "Coupon usage limit reached.",
              "COUPON_EXHAUSTED"
            );
          }
        }

        const [doc] = await Order.create(
          [
            {
              orderNumber,
              userId: new mongoose.Types.ObjectId(userId),
              items: resolvedItems.map((entry) => entry.orderItem),
              shippingAddress: body.shippingAddress,
              subtotalPaise,
              shippingPaise,
              codCalculationBasePaise,
              codChargePaise,
              platformFeePaise,
              shippingProvider: shippingBreakdown.shippingProvider,
              discountPaise,
              taxPaise,
              totalPaise,
              couponCode: appliedCouponCode,
              payment: {
                method: body.paymentMethod,
                status: "pending",
                currency: "INR",
                gatewayOrderId: "",
                gatewayPaymentId: "",
                gatewaySignature: "",
                paidAt: null,
                failureReason: "",
                refundedPaise: 0,
              },
              status: "created",
              statusHistory: [
                {
                  status: "created",
                  note: isOnline
                    ? "Order created; awaiting Razorpay payment"
                    : "Order placed with Cash on Delivery",
                  adminId: null,
                  at: new Date(),
                },
              ],
              tracking: {
                courier: "",
                trackingNumber: "",
                trackingUrl: "",
              },
              shipment: {
                provider: shippingBreakdown.shippingProvider,
                shiprocketOrderId: "",
                shipmentId: "",
                awbCode: "",
                courierName: "",
                status: "",
                trackingUrl: "",
                lastSyncedAt: null,
                lastError: "",
                shipmentStatusHistory: [],
              },
              notes: "",
            },
          ],
          { session }
        );
        createdOrder = doc;
      });
    } finally {
      await session.endSession();
    }

    if (!createdOrder) {
      throw new AppError(500, "Failed to create order.", "ORDER_CREATE_FAILED");
    }

    const orderDoc: OrderDocument = createdOrder;

    for (const crossing of lowStockCrossings) {
      void mailerService.sendAdminLowStockAlertEmail(crossing).catch(() => {});
    }

    if (!isOnline) {
      void notificationService.notifyOrderCreated({
        id: orderDoc._id.toString(),
        orderNumber: orderDoc.orderNumber,
        userId,
        totalPaise: orderDoc.totalPaise,
        itemCount: orderDoc.items.length,
      });

      const emailItems = orderDoc.items.map((item) => ({
        name: item.name,
        colour: item.colour,
        unit: item.unit,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        linePaise: item.linePaise,
      }));

      void mailerService
        .sendCodOrderConfirmationEmail({
          orderId: orderDoc._id.toString(),
          orderNumber: orderDoc.orderNumber,
          toEmail: user.email,
          customerName: orderDoc.shippingAddress.fullName || user.name,
          createdAt: orderDoc.createdAt ?? new Date(),
          items: emailItems,
          subtotalPaise: orderDoc.subtotalPaise,
          discountPaise: orderDoc.discountPaise,
          shippingPaise: orderDoc.shippingPaise,
          totalPaise: orderDoc.totalPaise,
          shippingCity: orderDoc.shippingAddress.city,
          shippingState: orderDoc.shippingAddress.state,
          shippingPincode: orderDoc.shippingAddress.pincode,
        })
        .catch(() => {});

      void mailerService
        .sendAdminNewOrderEmail({
          orderId: orderDoc._id.toString(),
          orderNumber: orderDoc.orderNumber,
          customerName: orderDoc.shippingAddress.fullName || user.name,
          customerEmail: user.email,
          customerPhone: orderDoc.shippingAddress.phone,
          items: emailItems,
          totalPaise: orderDoc.totalPaise,
          paymentMethod: orderDoc.payment.method,
        })
        .catch(() => {});

      return {
        order: orderDoc,
        paymentRequired: false,
      };
    }

    // Create Razorpay Order on server
    try {
      const rzOrder = await paymentGateway.createRazorpayOrder({
        amountPaise: orderDoc.totalPaise,
        currency: "INR",
        receipt: orderDoc.orderNumber,
        notes: {
          orderId: orderDoc._id.toString(),
          orderNumber: orderDoc.orderNumber,
          userId,
        },
      });

      const updatedOrder = await Order.findByIdAndUpdate(
        orderDoc._id,
        {
          $set: {
            "payment.gatewayOrderId": rzOrder.id,
            "payment.status": "pending",
          },
        },
        { new: true }
      ).exec();

      return {
        order: updatedOrder ?? orderDoc,
        paymentRequired: true,
        razorpay: {
          keyId: env.RAZORPAY_KEY_ID,
          orderId: rzOrder.id,
          amountPaise: rzOrder.amount,
          currency: rzOrder.currency,
          orderNumber: orderDoc.orderNumber,
          prefill: {
            name: body.shippingAddress.fullName || user.name,
            email: user.email,
            contact: body.shippingAddress.phone || user.phone || "",
          },
        },
      };
    } catch (err) {
      // Roll back order, stock & coupon cleanly in a transaction without masking the gateway error
      const rollbackSession = await mongoose.startSession();
      try {
        await rollbackSession.withTransaction(async () => {
          const rolledBack = await Order.findOneAndUpdate(
            { _id: orderDoc._id, status: "created" },
            {
              $set: {
                status: "cancelled",
                "payment.status": "failed",
                "payment.failureReason":
                  err instanceof Error
                    ? err.message
                    : "Razorpay order initialization failed",
              },
              $push: {
                statusHistory: {
                  status: "cancelled",
                  note: "Order cancelled because Razorpay order initialization failed",
                  adminId: null,
                  at: new Date(),
                },
              },
            },
            { new: true, session: rollbackSession }
          ).exec();

          if (!rolledBack) {
            return;
          }

          const restockResult = await restockOrderItems(orderDoc, rollbackSession);
          if (restockResult.missingVariants.length > 0) {
            console.error(
              `[checkoutService] Incomplete stock restoration during rollback for order ${orderDoc.orderNumber}:`,
              restockResult.missingVariants
            );
          }

          if (orderDoc.couponCode) {
            await Coupon.updateOne(
              { code: orderDoc.couponCode, usedCount: { $gt: 0 } },
              { $inc: { usedCount: -1 } },
              { session: rollbackSession }
            ).exec();
            await CouponUsage.updateOne(
              {
                userId: orderDoc.userId,
                couponCode: orderDoc.couponCode,
                usedCount: { $gt: 0 },
              },
              { $inc: { usedCount: -1 } },
              { session: rollbackSession }
            ).exec();
          }
        });
      } catch (rollbackErr) {
        console.error(
          `[checkoutService] Failed to roll back order ${orderDoc.orderNumber} after Razorpay init error:`,
          {
            orderId: orderDoc._id.toString(),
            message: rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr),
          }
        );
      } finally {
        await rollbackSession.endSession();
      }
      throw err;
    }
  },

  async retryOrderPayment(userId: string, orderId: string) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await orderDao.findByUserAndId(userId, orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }

    if (
      order.status === "cancelled" ||
      order.status === "returned" ||
      order.status === "return_requested" ||
      order.status === "delivered"
    ) {
      throw new AppError(
        400,
        `Cannot pay for an order in "${order.status}" status.`,
        "PAYMENT_RETRY_NOT_ALLOWED"
      );
    }

    if (!ONLINE_METHODS.has(order.payment.method)) {
      throw new AppError(
        400,
        "Online payment retry is not available for Cash on Delivery orders.",
        "PAYMENT_RETRY_NOT_ALLOWED"
      );
    }

    if (order.payment.status === "paid") {
      throw new AppError(400, "This order has already been paid.", "ALREADY_PAID");
    }

    if (!RETRYABLE_PAYMENT_STATUSES.has(order.payment.status)) {
      throw new AppError(
        400,
        `Payment cannot be retried from "${order.payment.status}" state.`,
        "PAYMENT_RETRY_NOT_ALLOWED"
      );
    }

    const previousPaymentStatus = order.payment.status;
    const retryLock = await Order.findOneAndUpdate(
      {
        _id: order._id,
        "payment.status": { $in: ["pending", "failed", "cancelled"] },
      },
      {
        $set: { "payment.status": "processing" },
      },
      { new: true }
    ).exec();

    if (!retryLock) {
      throw new AppError(
        409,
        "Payment retry is already in progress or payment status changed concurrently.",
        "PAYMENT_STATUS_CONFLICT"
      );
    }

    const user = await userDao.findById(userId, true);
    let rzOrder: Awaited<ReturnType<typeof paymentGateway.createRazorpayOrder>>;
    try {
      rzOrder = await paymentGateway.createRazorpayOrder({
        amountPaise: order.totalPaise,
        currency: "INR",
        receipt: `${order.orderNumber}-R${Date.now().toString().slice(-4)}`,
        notes: {
          orderId: order._id.toString(),
          orderNumber: order.orderNumber,
          userId,
        },
      });
    } catch (err) {
      await Order.updateOne(
        { _id: order._id, "payment.status": "processing" },
        { $set: { "payment.status": previousPaymentStatus } }
      ).exec();
      throw err;
    }

    const gatewayIdsToKeep = [order.payment.gatewayOrderId, rzOrder.id].filter(
      (gid): gid is string => Boolean(gid)
    );

    const updated = await Order.findOneAndUpdate(
      {
        _id: order._id,
        "payment.status": "processing",
      },
      {
        $set: {
          "payment.gatewayOrderId": rzOrder.id,
          "payment.status": "pending",
          "payment.failureReason": "",
        },
        ...(gatewayIdsToKeep.length > 0
          ? {
              $addToSet: {
                "payment.gatewayOrderIds": { $each: gatewayIdsToKeep },
              },
            }
          : {}),
      },
      { new: true }
    ).exec();

    if (!updated) {
      throw new AppError(
        409,
        "Payment status changed concurrently. Please refresh your order.",
        "PAYMENT_STATUS_CONFLICT"
      );
    }

    return {
      order: updated ?? order,
      paymentRequired: true,
      razorpay: {
        keyId: env.RAZORPAY_KEY_ID,
        orderId: rzOrder.id,
        amountPaise: rzOrder.amount,
        currency: rzOrder.currency,
        orderNumber: order.orderNumber,
        prefill: {
          name: order.shippingAddress.fullName || user?.name || "",
          email: user?.email ?? "",
          contact: order.shippingAddress.phone || user?.phone || "",
        },
      },
    };
  },

  async verifyRazorpayPayment(userId: string, body: RazorpayVerifyBody) {
    if (!mongoose.isValidObjectId(body.orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await orderDao.findByUserAndId(userId, body.orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }

    // Idempotent duplicate callback handling
    if (
      order.payment.status === "paid" ||
      order.payment.status === "partially_refunded" ||
      order.payment.status === "refunded"
    ) {
      if (order.payment.gatewayPaymentId === body.razorpay_payment_id) {
        return { order, alreadyVerified: true, status: "paid" as const };
      }
      throw new AppError(409, "This order has already been paid.", "ALREADY_PAID");
    }

    const matchesKnownGatewayOrder =
      Boolean(order.payment.gatewayOrderId && order.payment.gatewayOrderId === body.razorpay_order_id) ||
      Boolean(order.payment.gatewayOrderIds?.includes(body.razorpay_order_id));

    if (!matchesKnownGatewayOrder) {
      throw new AppError(
        400,
        "Razorpay order ID does not match this order.",
        "ORDER_ID_MISMATCH"
      );
    }

    const validSignature = paymentGateway.verifyPaymentSignature({
      razorpayOrderId: body.razorpay_order_id,
      razorpayPaymentId: body.razorpay_payment_id,
      razorpaySignature: body.razorpay_signature,
    });

    if (!validSignature) {
      await Order.findOneAndUpdate(
        { _id: order._id, "payment.status": { $ne: "paid" } },
        {
          $set: {
            "payment.status": "failed",
            "payment.failureReason": "Invalid payment signature",
          },
        }
      ).exec();
      throw new AppError(
        400,
        "Payment signature verification failed.",
        "INVALID_PAYMENT_SIGNATURE"
      );
    }

    const rzPayment = await paymentGateway.fetchPaymentStatus(
      body.razorpay_payment_id
    );

    if (rzPayment.order_id && rzPayment.order_id !== body.razorpay_order_id) {
      throw new AppError(
        400,
        "Payment does not belong to the expected Razorpay order.",
        "PAYMENT_ORDER_MISMATCH"
      );
    }

    if (rzPayment.amount !== order.totalPaise || rzPayment.currency !== "INR") {
      throw new AppError(
        400,
        "Verified payment amount or currency does not match the order total.",
        "PAYMENT_AMOUNT_MISMATCH"
      );
    }

    if (rzPayment.status === "captured") {
      const updated = await this.markOrderPaymentCaptured({
        order,
        paymentId: body.razorpay_payment_id,
        signature: body.razorpay_signature,
        source: "callback",
      });
      return { order: updated, alreadyVerified: false, status: "paid" as const };
    }

    if (rzPayment.status === "authorized" || rzPayment.status === "created") {
      const updated = await Order.findByIdAndUpdate(
        order._id,
        {
          $set: {
            "payment.status": "verification_pending",
            "payment.gatewayPaymentId": body.razorpay_payment_id,
            "payment.gatewaySignature": body.razorpay_signature,
          },
        },
        { new: true }
      ).exec();
      return {
        order: updated ?? order,
        alreadyVerified: false,
        status: "verification_pending" as const,
      };
    }

    await Order.findOneAndUpdate(
      { _id: order._id, "payment.status": { $ne: "paid" } },
      {
        $set: {
          "payment.status": "failed",
          "payment.gatewayPaymentId": body.razorpay_payment_id,
          "payment.failureReason":
            rzPayment.error_description ?? `Payment status: ${rzPayment.status}`,
        },
      }
    ).exec();

    void notificationService.notifyPaymentFailed({
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      userId: order.userId.toString(),
      reason: rzPayment.error_description ?? "Payment was not captured.",
      eventKey: body.razorpay_payment_id,
    });

    throw new AppError(
      400,
      rzPayment.error_description ?? "Payment was not captured by Razorpay.",
      "PAYMENT_NOT_CAPTURED"
    );
  },

  async recordRazorpayFailure(userId: string, body: RazorpayFailureBody) {
    if (!mongoose.isValidObjectId(body.orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await orderDao.findByUserAndId(userId, body.orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "NOT_FOUND");
    }

    if (
      order.payment.status === "paid" ||
      order.payment.status === "partially_refunded" ||
      order.payment.status === "refunded" ||
      order.payment.status === "refund_initiated"
    ) {
      return { order };
    }

    const nextPaymentStatus = body.dismissed ? "cancelled" : "failed";
    const updated = await Order.findOneAndUpdate(
      {
        _id: order._id,
        "payment.status": {
          $nin: ["paid", "partially_refunded", "refunded", "refund_initiated"],
        },
      },
      {
        $set: {
          "payment.status": nextPaymentStatus,
          ...(body.razorpay_payment_id
            ? { "payment.gatewayPaymentId": body.razorpay_payment_id }
            : {}),
          "payment.failureReason": body.reason,
        },
      },
      { new: true }
    ).exec();

    if (!body.dismissed) {
      const eventKey =
        body.razorpay_payment_id || `${order._id.toString()}-failed`;
      void notificationService.notifyPaymentFailed({
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        userId: order.userId.toString(),
        reason: body.reason,
        eventKey,
      });
      void (async () => {
        try {
          const customer = await userDao.findById(order.userId.toString(), true);
          const customerName =
            order.shippingAddress?.fullName || customer?.name || "Valued Customer";
          if (customer?.email) {
            await mailerService.sendCustomerPaymentFailedEmail({
              orderId: order._id.toString(),
              orderNumber: order.orderNumber,
              toEmail: customer.email,
              customerName,
              reason: body.reason,
              eventKey,
            });
          }
          await mailerService.sendAdminPaymentFailedEmail({
            orderId: order._id.toString(),
            orderNumber: order.orderNumber,
            customerName,
            reason: body.reason,
            eventKey,
          });
        } catch {
          // Never block checkout failure recording
        }
      })();
    }

    return { order: updated ?? order };
  },

  async markOrderPaymentCaptured(params: {
    order: OrderDocument;
    paymentId: string;
    signature?: string;
    source: "callback" | "webhook";
  }): Promise<OrderDocument> {
    const { order, paymentId, signature, source } = params;
    const paidAt = order.payment.paidAt ?? new Date();
    const shouldMoveOrderStatus = order.status === "created";
    const nextOrderStatus = shouldMoveOrderStatus ? "paid" : order.status;

    const updated = await Order.findOneAndUpdate(
      {
        _id: order._id,
        "payment.status": {
          $nin: ["paid", "partially_refunded", "refunded", "refund_initiated"],
        },
      },
      {
        $set: {
          "payment.status": "paid",
          "payment.gatewayPaymentId": paymentId,
          ...(signature ? { "payment.gatewaySignature": signature } : {}),
          "payment.paidAt": paidAt,
          "payment.failureReason": "",
          ...(shouldMoveOrderStatus ? { status: "paid" } : {}),
        },
        ...(shouldMoveOrderStatus
          ? {
              $push: {
                statusHistory: {
                  status: "paid",
                  note: `Razorpay payment captured (${paymentId}) via ${source}`,
                  adminId: null,
                  at: new Date(),
                },
              },
            }
          : {}),
      },
      { new: true }
    ).exec();

    if (!updated) {
      // Already marked paid by concurrent callback/webhook
      const latest = await Order.findById(order._id).exec();
      return latest ?? order;
    }

    void notificationService.notifyOrderCreated({
      id: updated._id.toString(),
      orderNumber: updated.orderNumber,
      userId: updated.userId.toString(),
      totalPaise: updated.totalPaise,
      itemCount: updated.items.length,
    });

    void (async () => {
      try {
        const customer = await userDao.findById(updated.userId.toString(), true);
        const emailItems = updated.items.map((item) => ({
          name: item.name,
          colour: item.colour,
          unit: item.unit,
          quantity: item.quantity,
          unitPricePaise: item.unitPricePaise,
          linePaise: item.linePaise,
        }));
        const customerEmail = customer?.email ?? "";
        const customerName =
          updated.shippingAddress?.fullName || customer?.name || "Valued Customer";

        if (customerEmail) {
          await mailerService.sendRazorpayPaymentConfirmationEmail({
            orderId: updated._id.toString(),
            orderNumber: updated.orderNumber,
            toEmail: customerEmail,
            customerName,
            totalPaise: updated.totalPaise,
            paymentId,
            items: emailItems,
          });
        }

        await mailerService.sendAdminNewOrderEmail({
          orderId: updated._id.toString(),
          orderNumber: updated.orderNumber,
          customerName,
          customerEmail: customerEmail || "N/A",
          customerPhone: updated.shippingAddress?.phone || "N/A",
          items: emailItems,
          totalPaise: updated.totalPaise,
          paymentMethod: updated.payment.method,
        });
      } catch {
        // Email delivery errors must never block payment verification
      }
    })();

    void notificationService.notifyOrderStatusChanged({
      orderId: updated._id.toString(),
      orderNumber: updated.orderNumber,
      userId: updated.userId.toString(),
      previousStatus: order.status,
      nextStatus: nextOrderStatus,
      totalPaise: updated.totalPaise,
      historyCount: updated.statusHistory.length,
    });

    return updated;
  },

  async processRazorpayWebhook(params: {
    rawBody: Buffer;
    signature: string;
    eventIdHeader?: string;
  }) {
    const valid = paymentGateway.verifyWebhookSignature(
      params.rawBody,
      params.signature
    );
    if (!valid) {
      throw new AppError(
        401,
        "Invalid Razorpay webhook signature.",
        "INVALID_WEBHOOK_SIGNATURE"
      );
    }

    let payload: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            status?: string;
            error_description?: string;
          };
        };
        order?: {
          entity?: {
            id?: string;
            amount?: number;
            currency?: string;
            status?: string;
          };
        };
        refund?: {
          entity?: {
            id?: string;
            payment_id?: string;
            amount?: number;
            currency?: string;
            status?: string;
          };
        };
      };
    };

    try {
      payload = JSON.parse(params.rawBody.toString("utf8")) as typeof payload;
    } catch {
      throw new AppError(400, "Invalid webhook JSON payload.", "INVALID_PAYLOAD");
    }

    const eventName = payload.event ?? "unknown";
    const paymentEntity = payload.payload?.payment?.entity;
    const orderEntity = payload.payload?.order?.entity;
    const refundEntity = payload.payload?.refund?.entity;

    const entityId =
      paymentEntity?.id ?? refundEntity?.id ?? orderEntity?.id ?? "";
    const fallbackEventId = crypto
      .createHash("sha256")
      .update(`${eventName}:${entityId}:${params.rawBody.toString("utf8")}`)
      .digest("hex");
    const eventId = params.eventIdHeader?.trim() || fallbackEventId;

    try {
      await WebhookEvent.create({
        eventId,
        event: eventName,
        entityId,
        processedAt: new Date(),
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return { received: true, duplicate: true, event: eventName };
      }
      throw error;
    }

    try {
      if (eventName === "payment.captured" && paymentEntity?.order_id && paymentEntity?.id) {
      if (paymentEntity.currency && String(paymentEntity.currency).toUpperCase() !== "INR") {
        throw new AppError(
          400,
          "Unsupported payment currency; only INR is accepted.",
          "INVALID_PAYMENT_CURRENCY"
        );
      }
      const order = await Order.findOne({
        $or: [
          { "payment.gatewayOrderId": paymentEntity.order_id },
          { "payment.gatewayOrderIds": paymentEntity.order_id },
        ],
      }).exec();
      if (order && paymentEntity.amount === order.totalPaise) {
        await this.markOrderPaymentCaptured({
          order,
          paymentId: paymentEntity.id,
          source: "webhook",
        });
      }
    } else if (eventName === "order.paid" && orderEntity?.id) {
      const orderCurrency = orderEntity.currency ?? paymentEntity?.currency;
      if (orderCurrency && String(orderCurrency).toUpperCase() !== "INR") {
        throw new AppError(
          400,
          "Unsupported payment currency; only INR is accepted.",
          "INVALID_PAYMENT_CURRENCY"
        );
      }
      const order = await Order.findOne({
        $or: [
          { "payment.gatewayOrderId": orderEntity.id },
          { "payment.gatewayOrderIds": orderEntity.id },
        ],
      }).exec();
      const paymentAmountMatches =
        paymentEntity?.amount === undefined || paymentEntity.amount === order?.totalPaise;
      if (order && paymentEntity?.id && orderEntity.amount === order.totalPaise && paymentAmountMatches) {
        await this.markOrderPaymentCaptured({
          order,
          paymentId: paymentEntity.id,
          source: "webhook",
        });
      }
    } else if (eventName === "payment.failed" && paymentEntity?.order_id) {
      const order = await Order.findOne({
        $or: [
          { "payment.gatewayOrderId": paymentEntity.order_id },
          { "payment.gatewayOrderIds": paymentEntity.order_id },
        ],
        "payment.status": {
          $nin: ["paid", "partially_refunded", "refunded", "refund_initiated"],
        },
      }).exec();
      if (order) {
        await Order.updateOne(
          {
            _id: order._id,
            "payment.status": {
              $nin: ["paid", "partially_refunded", "refunded", "refund_initiated"],
            },
          },
          {
            $set: {
              "payment.status": "failed",
              ...(paymentEntity.id
                ? { "payment.gatewayPaymentId": paymentEntity.id }
                : {}),
              "payment.failureReason":
                paymentEntity.error_description ?? "Payment failed",
            },
          }
        ).exec();

        void notificationService.notifyPaymentFailed({
          orderId: order._id.toString(),
          orderNumber: order.orderNumber,
          userId: order.userId.toString(),
          reason: paymentEntity.error_description ?? "Payment failed",
          eventKey: paymentEntity.id || eventId,
        });
      }
    } else if (
      (eventName === "refund.created" || eventName === "refund.processed") &&
      refundEntity?.payment_id &&
      refundEntity?.id
    ) {
      if (refundEntity.currency && String(refundEntity.currency).toUpperCase() !== "INR") {
        throw new AppError(
          400,
          "Unsupported refund currency; only INR is accepted.",
          "INVALID_REFUND_CURRENCY"
        );
      }
      const order = await Order.findOne({
        "payment.gatewayPaymentId": refundEntity.payment_id,
      }).exec();
      if (order) {
        const refundAmount = Number(refundEntity.amount ?? 0);
        const alreadyFailed = Boolean(order.payment.failedRefundIds?.includes(refundEntity.id));
        const alreadyRecorded =
          Boolean(order.payment.refundIds?.includes(refundEntity.id)) ||
          order.payment.lastRefundId === refundEntity.id;

        if (alreadyFailed) {
          // Out-of-order stale refund.created/processed for an already-failed refund must be ignored
          return { received: true, duplicate: false, event: eventName };
        }

        if (!alreadyRecorded) {
          const nextRefunded = Math.min(
            order.totalPaise,
            (order.payment.refundedPaise ?? 0) + refundAmount
          );
          const nextPaymentStatus =
            eventName === "refund.created" && refundEntity.status === "pending"
              ? "refund_initiated"
              : nextRefunded >= order.totalPaise
                ? "refunded"
                : "partially_refunded";

          const updated = await Order.findOneAndUpdate(
            {
              _id: order._id,
              "payment.refundIds": { $ne: refundEntity.id },
              "payment.failedRefundIds": { $ne: refundEntity.id },
            },
            {
              $set: {
                "payment.refundedPaise": nextRefunded,
                "payment.status": nextPaymentStatus,
                "payment.lastRefundId": refundEntity.id,
                "payment.lastRefundStatus": refundEntity.status ?? "processed",
              },
              $addToSet: {
                "payment.refundIds": refundEntity.id,
              },
              $push: {
                statusHistory: {
                  status: order.status,
                  note: `Refund ${nextPaymentStatus.replace(/_/g, " ")} (${(refundAmount / 100).toFixed(2)} INR) via webhook [${refundEntity.id}]`,
                  adminId: null,
                  at: new Date(),
                },
              },
            },
            { new: true }
          ).exec();

          if (updated && refundAmount > 0) {
            void notificationService.notifyOrderRefunded({
              orderId: order._id.toString(),
              orderNumber: order.orderNumber,
              userId: order.userId.toString(),
              amountPaise: refundAmount,
              paymentStatus: nextPaymentStatus,
              gatewayRefundId: refundEntity.id,
            });
            void (async () => {
              try {
                const customer = await userDao.findById(order.userId.toString(), true);
                if (customer?.email) {
                  await mailerService.sendCustomerRefundEmail({
                    orderId: order._id.toString(),
                    orderNumber: order.orderNumber,
                    toEmail: customer.email,
                    customerName:
                      order.shippingAddress?.fullName || customer.name || "Valued Customer",
                    amountPaise: refundAmount,
                    paymentStatus: nextPaymentStatus,
                    gatewayRefundId: String(refundEntity.id),
                  });
                }
              } catch {
                // Never block webhook acknowledgement
              }
            })();
          }
        } else if (
          eventName === "refund.processed" &&
          order.payment.status === "refund_initiated"
        ) {
          const settledStatus =
            (order.payment.refundedPaise ?? 0) >= order.totalPaise
              ? "refunded"
              : "partially_refunded";
          await Order.updateOne(
            { _id: order._id },
            {
              $set: {
                "payment.status": settledStatus,
                "payment.lastRefundStatus": refundEntity.status ?? "processed",
              },
              $push: {
                statusHistory: {
                  status: order.status,
                  note: `Refund settled (${settledStatus.replace(/_/g, " ")}) via webhook [${refundEntity.id}]`,
                  adminId: null,
                  at: new Date(),
                },
              },
            }
          ).exec();
        }
      }
      if (eventName === "refund.processed") {
        await returnExchangeService.handleRazorpayRefundWebhook(
          eventName,
          refundEntity as Record<string, unknown>
        );
      }
    } else if (
      eventName === "refund.failed" &&
      refundEntity?.payment_id &&
      refundEntity?.id
    ) {
      if (refundEntity.currency && String(refundEntity.currency).toUpperCase() !== "INR") {
        throw new AppError(
          400,
          "Unsupported refund currency; only INR is accepted.",
          "INVALID_REFUND_CURRENCY"
        );
      }
      const order = await Order.findOne({
        "payment.gatewayPaymentId": refundEntity.payment_id,
      }).exec();
      if (order) {
        const alreadyFailed = Boolean(order.payment.failedRefundIds?.includes(refundEntity.id));
        if (!alreadyFailed) {
          const wasCounted = Boolean(order.payment.refundIds?.includes(refundEntity.id));
          const refundAmount = Number(refundEntity.amount ?? 0);
          const revertedRefunded = wasCounted
            ? Math.max(0, (order.payment.refundedPaise ?? 0) - refundAmount)
            : (order.payment.refundedPaise ?? 0);
          const revertedStatus = revertedRefunded > 0 ? "partially_refunded" : "paid";

          await Order.updateOne(
            {
              _id: order._id,
              "payment.failedRefundIds": { $ne: refundEntity.id },
            },
            {
              $set: {
                ...(wasCounted
                  ? {
                      "payment.refundedPaise": revertedRefunded,
                      "payment.status": revertedStatus,
                    }
                  : {}),
                "payment.lastRefundId": refundEntity.id,
                "payment.lastRefundStatus": refundEntity.status ?? "failed",
                "payment.refundInProgress": false,
                "payment.refundLockAt": null,
              },
              $addToSet: {
                "payment.failedRefundIds": refundEntity.id,
              },
              ...(wasCounted
                ? {
                    $pull: {
                      "payment.refundIds": refundEntity.id,
                    },
                  }
                : {}),
              $push: {
                statusHistory: {
                  status: order.status,
                  note: `Refund failed via webhook [${refundEntity.id}]`,
                  adminId: null,
                  at: new Date(),
                },
              },
            }
          ).exec();
        }
      }
      await returnExchangeService.handleRazorpayRefundWebhook(
        eventName,
        refundEntity as Record<string, unknown>
      );
    }
    } catch (error) {
      await WebhookEvent.deleteOne({ eventId }).catch(() => {});
      throw error;
    }

    return { received: true, duplicate: false, event: eventName };
  },
};
