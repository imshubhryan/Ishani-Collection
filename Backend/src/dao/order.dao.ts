import mongoose from "mongoose";
import {
  Order,
  type OrderDocument,
  type OrderStatus,
  type PaymentStatus,
} from "../models/order.model";

export interface OrderListFilter {
  search?: string;
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  from?: Date;
  to?: Date;
}

const buildOrderMongoFilter = (
  filter: OrderListFilter
): Record<string, unknown> => {
  const query: Record<string, unknown> = {};

  if (filter.status) {
    query.status = filter.status;
  }

  if (filter.paymentStatus) {
    query["payment.status"] = filter.paymentStatus;
  }

  if (filter.search) {
    const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$or = [
      { orderNumber: { $regex: escaped, $options: "i" } },
      { "shippingAddress.fullName": { $regex: escaped, $options: "i" } },
      { "shippingAddress.phone": { $regex: escaped, $options: "i" } },
    ];
  }

  if (filter.from || filter.to) {
    const range: Record<string, Date> = {};
    if (filter.from) range.$gte = filter.from;
    if (filter.to) range.$lte = filter.to;
    query.createdAt = range;
  }

  return query;
};

export const orderDao = {
  async findPaginated(
    filter: OrderListFilter,
    page: number,
    limit: number
  ): Promise<{ items: OrderDocument[]; total: number }> {
    const query = buildOrderMongoFilter(filter);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Order.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("userId", "name email"),
      Order.countDocuments(query),
    ]);

    return { items, total };
  },

  findAllForExport(filter: OrderListFilter): Promise<OrderDocument[]> {
    const query = buildOrderMongoFilter(filter);
    return Order.find(query)
      .sort({ createdAt: -1 })
      .limit(2000)
      .populate("userId", "name email");
  },

  findById(
    id: string,
    session?: mongoose.ClientSession
  ): Promise<OrderDocument | null> {
    const query = Order.findById(id)
      .populate("userId", "name email")
      .populate("statusHistory.adminId", "name email");
    if (session) {
      query.session(session);
    }
    return query;
  },

  updateById(
    id: string,
    updates: Record<string, unknown>
  ): Promise<OrderDocument | null> {
    return Order.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    )
      .populate("userId", "name email")
      .populate("statusHistory.adminId", "name email");
  },

  async findByUserPaginated(
    userId: string,
    page: number,
    limit: number,
    options?: { status?: string; search?: string }
  ): Promise<{ items: OrderDocument[]; total: number }> {
    const query: Record<string, unknown> = { userId };
    if (options?.status && options.status !== "all") {
      if (options.status === "processing") {
        query.status = { $in: ["created", "paid", "packed"] };
      } else if (options.status === "shipped") {
        query.status = "shipped";
      } else if (options.status === "delivered") {
        query.status = "delivered";
      } else if (options.status === "cancelled") {
        query.status = { $in: ["cancelled", "return_requested", "returned"] };
      }
    }
    if (options?.search && options.search.trim()) {
      const escaped = options.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.orderNumber = { $regex: escaped, $options: "i" };
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Order.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .exec(),
      Order.countDocuments(query).exec(),
    ]);
    return { items, total };
  },

  findByUserAndId(
    userId: string,
    orderId: string
  ): Promise<OrderDocument | null> {
    if (!mongoose.isValidObjectId(orderId)) {
      return Promise.resolve(null);
    }
    return Order.findOne({ _id: orderId, userId }).exec();
  },
};
