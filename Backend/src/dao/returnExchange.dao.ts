import mongoose from "mongoose";
import {
  ReturnExchangePolicy,
  type IReturnExchangePolicy,
  type ReturnExchangePolicyDocument,
} from "../models/returnExchangePolicy.model";
import {
  ReturnExchangeRequest,
  type IReturnExchangeRequest,
  type ReturnExchangeInternalStatus,
  type ReturnExchangeRequestDocument,
  type ReturnExchangeShipmentStatus,
  type ReturnExchangeType,
} from "../models/returnExchangeRequest.model";

export interface AdminReturnExchangeFilter {
  requestType?: ReturnExchangeType;
  internalStatus?: ReturnExchangeInternalStatus;
  shipmentStatus?: ReturnExchangeShipmentStatus;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export const returnExchangeDao = {
  async getPolicy(): Promise<ReturnExchangePolicyDocument> {
    let doc = await ReturnExchangePolicy.findOne({ key: "default" });
    if (!doc) {
      doc = await ReturnExchangePolicy.create({ key: "default" });
    }
    return doc;
  },

  async updatePolicy(
    patch: Partial<IReturnExchangePolicy>,
    adminId?: mongoose.Types.ObjectId
  ): Promise<ReturnExchangePolicyDocument> {
    const doc = await ReturnExchangePolicy.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          ...patch,
          ...(adminId ? { updatedBy: adminId } : {}),
        },
        $setOnInsert: { key: "default" },
      },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    return doc!;
  },

  async createRequest(
    input: Partial<IReturnExchangeRequest>,
    session?: mongoose.ClientSession
  ): Promise<ReturnExchangeRequestDocument> {
    if (session) {
      const [created] = await ReturnExchangeRequest.create([input], { session });
      return created;
    }
    return ReturnExchangeRequest.create(input);
  },

  async findById(id: string): Promise<ReturnExchangeRequestDocument | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return ReturnExchangeRequest.findById(id)
      .populate("customer", "name email phone")
      .populate("originalOrder");
  },

  async findRawById(id: string): Promise<ReturnExchangeRequestDocument | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return ReturnExchangeRequest.findById(id);
  },

  async findByRequestId(requestId: string): Promise<ReturnExchangeRequestDocument | null> {
    return ReturnExchangeRequest.findOne({ requestId })
      .populate("customer", "name email phone")
      .populate("originalOrder");
  },

  async findByCustomerAndId(
    customerId: string,
    idOrRequestId: string
  ): Promise<ReturnExchangeRequestDocument | null> {
    const filter: Record<string, unknown> = { customer: new mongoose.Types.ObjectId(customerId) };
    if (mongoose.Types.ObjectId.isValid(idOrRequestId)) {
      filter.$or = [
        { _id: new mongoose.Types.ObjectId(idOrRequestId) },
        { requestId: idOrRequestId },
      ];
    } else {
      filter.requestId = idOrRequestId;
    }
    return ReturnExchangeRequest.findOne(filter).populate("originalOrder");
  },

  async findByIdempotencyKey(key: string): Promise<ReturnExchangeRequestDocument | null> {
    return ReturnExchangeRequest.findOne({ idempotencyKey: key });
  },

  async listCustomerRequests(
    customerId: string
  ): Promise<ReturnExchangeRequestDocument[]> {
    return ReturnExchangeRequest.find({
      customer: new mongoose.Types.ObjectId(customerId),
    })
      .populate("originalOrder", "orderNumber totalPaise createdAt payment.method payment.status")
      .sort({ createdAt: -1 });
  },

  async getActiveRequestedQtyMap(
    orderId: mongoose.Types.ObjectId,
    session?: mongoose.ClientSession
  ): Promise<Map<string, number>> {
    const query = ReturnExchangeRequest.find({
      originalOrder: orderId,
      internalStatus: { $nin: ["REJECTED", "CANCELLED"] },
    }).select("items");
    if (session) {
      query.session(session);
    }
    const activeDocs = await query;

    const map = new Map<string, number>();
    for (const doc of activeDocs) {
      for (const item of doc.items) {
        const key = `${item.productId.toString()}:${item.variantId.toString()}`;
        map.set(key, (map.get(key) ?? 0) + item.quantity);
      }
    }
    return map;
  },

  async findByReverseTrackingIdentifiers(params: {
    awb?: string;
    shipmentId?: string;
    shiprocketOrderId?: string;
  }): Promise<ReturnExchangeRequestDocument | null> {
    const ors: Record<string, unknown>[] = [];
    if (params.awb) ors.push({ returnAwb: params.awb });
    if (params.shipmentId) ors.push({ shiprocketReturnShipmentId: params.shipmentId });
    if (params.shiprocketOrderId) ors.push({ shiprocketReturnOrderId: params.shiprocketOrderId });
    if (ors.length === 0) return null;
    return ReturnExchangeRequest.findOne({ $or: ors });
  },

  async findByExchangeTrackingIdentifiers(params: {
    awb?: string;
    shipmentId?: string;
    shiprocketOrderId?: string;
  }): Promise<ReturnExchangeRequestDocument | null> {
    const ors: Record<string, unknown>[] = [];
    if (params.awb) ors.push({ exchangeAwb: params.awb });
    if (params.shipmentId) ors.push({ exchangeShipmentId: params.shipmentId });
    if (params.shiprocketOrderId) ors.push({ exchangeShiprocketOrderId: params.shiprocketOrderId });
    if (ors.length === 0) return null;
    return ReturnExchangeRequest.findOne({ $or: ors });
  },

  async findByRazorpayRefundId(
    refundId: string
  ): Promise<ReturnExchangeRequestDocument | null> {
    if (!refundId) return null;
    return ReturnExchangeRequest.findOne({ razorpayRefundId: refundId });
  },

  async listAdminRequests(filter: AdminReturnExchangeFilter) {
    const query: Record<string, unknown> = {};
    if (filter.requestType) query.requestType = filter.requestType;
    if (filter.internalStatus) query.internalStatus = filter.internalStatus;
    if (filter.shipmentStatus) query.shipmentStatus = filter.shipmentStatus;

    if (filter.dateFrom || filter.dateTo) {
      const createdAt: Record<string, Date> = {};
      if (filter.dateFrom) createdAt.$gte = new Date(filter.dateFrom);
      if (filter.dateTo) {
        const end = new Date(filter.dateTo);
        end.setHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      query.createdAt = createdAt;
    }

    if (filter.search?.trim()) {
      const q = filter.search.trim();
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      query.$or = [
        { requestId: regex },
        { returnAwb: regex },
        { exchangeAwb: regex },
        { "items.name": regex },
      ];
    }

    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      ReturnExchangeRequest.find(query)
        .populate("customer", "name email phone")
        .populate("originalOrder", "orderNumber totalPaise payment.method payment.status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ReturnExchangeRequest.countDocuments(query),
    ]);

    return { items, total, page, limit };
  },

  async getDashboardStats() {
    const [
      total,
      pendingReview,
      approved,
      reversePickupPending,
      itemsReceived,
      refundPending,
      exchangePending,
      completed,
    ] = await Promise.all([
      ReturnExchangeRequest.countDocuments({}),
      ReturnExchangeRequest.countDocuments({
        internalStatus: { $in: ["REQUESTED", "UNDER_REVIEW"] },
      }),
      ReturnExchangeRequest.countDocuments({ internalStatus: "APPROVED" }),
      ReturnExchangeRequest.countDocuments({
        internalStatus: { $in: ["REVERSE_PICKUP_PENDING", "REVERSE_PICKUP_BOOKED"] },
      }),
      ReturnExchangeRequest.countDocuments({
        internalStatus: { $in: ["RECEIVED_AT_WAREHOUSE", "QUALITY_CHECK"] },
      }),
      ReturnExchangeRequest.countDocuments({
        internalStatus: { $in: ["REFUND_PENDING", "REFUND_INITIATED"] },
      }),
      ReturnExchangeRequest.countDocuments({
        internalStatus: {
          $in: ["EXCHANGE_APPROVED", "EXCHANGE_SHIPMENT_PENDING", "EXCHANGE_SHIPPED"],
        },
      }),
      ReturnExchangeRequest.countDocuments({ internalStatus: "COMPLETED" }),
    ]);

    return {
      total,
      pendingReview,
      approved,
      reversePickupPending,
      itemsReceived,
      refundPending,
      exchangePending,
      completed,
    };
  },
};
