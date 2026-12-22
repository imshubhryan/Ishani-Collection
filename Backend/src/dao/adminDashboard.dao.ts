import mongoose from "mongoose";

export interface DailySalesPoint {
  date: string;
  orders: number;
  revenuePaise: number;
}

export interface LowStockVariantRow {
  productId: string;
  name: string;
  sku: string;
  colourName: string;
  stockQty: number;
}

export interface LatestOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  totalPaise: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
}

export interface TopFabricRow {
  productId: string;
  name: string;
  unit: string;
  quantitySold: number;
  revenuePaise: number;
}

const REVENUE_STATUSES = ["paid", "packed", "shipped", "delivered"];
const PAID_REVENUE_PAYMENT_STATUSES = ["paid", "partially_refunded"];

export const buildPaidRevenueMatch = (
  sinceDate?: Date
): Record<string, unknown> => ({
  ...(sinceDate ? { createdAt: { $gte: sinceDate } } : {}),
  status: { $in: REVENUE_STATUSES },
  "payment.status": { $in: PAID_REVENUE_PAYMENT_STATUSES },
});
const PENDING_STATUSES = ["created", "paid", "packed"];
const ALL_ORDER_STATUSES = [
  "created",
  "paid",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "return_requested",
  "returned",
] as const;

export type OrderStatusCounts = Record<(typeof ALL_ORDER_STATUSES)[number], number>;

export const adminDashboardDao = {
  async getLowStockThreshold(): Promise<number> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return 5;
    }

    const doc = await db
      .collection<{ lowStockThreshold?: number }>("settings")
      .findOne({});
    return typeof doc?.lowStockThreshold === "number"
      ? doc.lowStockThreshold
      : 5;
  },

  async getDailySalesSince(sinceDate: Date): Promise<DailySalesPoint[]> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return [];
    }

    const rows = await db
      .collection("orders")
      .aggregate<{ _id: string; orders: number; revenuePaise: number }>([
        {
          $match: buildPaidRevenueMatch(sinceDate),
        },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
            },
            orders: { $sum: 1 },
            revenuePaise: {
              $sum: {
                $max: [
                  0,
                  {
                    $subtract: [
                      "$totalPaise",
                      { $ifNull: ["$payment.refundedPaise", 0] },
                    ],
                  },
                ],
              },
            },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();

    return rows.map((row) => ({
      date: row._id,
      orders: row.orders,
      revenuePaise: row.revenuePaise,
    }));
  },

  async getPendingOrdersCount(): Promise<number> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return 0;
    }

    return db
      .collection("orders")
      .countDocuments({ status: { $in: PENDING_STATUSES } });
  },

  async getOrderStatusCounts(): Promise<OrderStatusCounts> {
    const counts: OrderStatusCounts = {
      created: 0,
      paid: 0,
      packed: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
      return_requested: 0,
      returned: 0,
    };

    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return counts;
    }

    const rows = await db
      .collection("orders")
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray();

    for (const row of rows) {
      if (row._id in counts) {
        counts[row._id as keyof OrderStatusCounts] = row.count;
      }
    }

    return counts;
  },

  async getLatestOrders(limit = 6): Promise<LatestOrderRow[]> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return [];
    }

    const rows = await db
      .collection<{
        _id: mongoose.Types.ObjectId;
        orderNumber: string;
        shippingAddress?: { fullName?: string };
        totalPaise: number;
        status: string;
        payment?: { status?: string };
        createdAt: Date;
      }>("orders")
      .find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    return rows.map((row) => ({
      id: row._id.toString(),
      orderNumber: row.orderNumber ?? "—",
      customerName: row.shippingAddress?.fullName ?? "Customer",
      totalPaise: typeof row.totalPaise === "number" ? row.totalPaise : 0,
      status: row.status ?? "created",
      paymentStatus: row.payment?.status ?? "pending",
      createdAt: row.createdAt ?? new Date(),
    }));
  },

  async getLowStockVariants(
    threshold: number,
    limit = 8
  ): Promise<LowStockVariantRow[]> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return [];
    }

    const rows = await db
      .collection("products")
      .aggregate<{
        _id: mongoose.Types.ObjectId;
        name: string;
        sku: string;
        colourName: string;
        stockQty: number;
      }>([
        { $match: { isActive: true, isArchived: { $ne: true } } },
        { $unwind: "$variants" },
        { $match: { "variants.stockQty": { $lte: threshold } } },
        { $sort: { "variants.stockQty": 1 } },
        { $limit: limit },
        {
          $project: {
            _id: 1,
            name: 1,
            sku: "$variants.sku",
            colourName: "$variants.colourName",
            stockQty: "$variants.stockQty",
          },
        },
      ])
      .toArray();

    return rows.map((row) => ({
      productId: row._id.toString(),
      name: row.name,
      sku: row.sku,
      colourName: row.colourName,
      stockQty: row.stockQty,
    }));
  },

  async getTopSellingFabrics(limit = 5): Promise<TopFabricRow[]> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return [];
    }

    const rows = await db
      .collection("orders")
      .aggregate<{
        _id: string;
        name: string;
        unit: string;
        quantitySold: number;
        revenuePaise: number;
      }>([
        {
          $match: buildPaidRevenueMatch(),
        },
        {
          $addFields: {
            netRatio: {
              $cond: [
                { $gt: ["$totalPaise", 0] },
                {
                  $max: [
                    0,
                    {
                      $divide: [
                        {
                          $subtract: [
                            "$totalPaise",
                            { $ifNull: ["$payment.refundedPaise", 0] },
                          ],
                        },
                        "$totalPaise",
                      ],
                    },
                  ],
                },
                1,
              ],
            },
          },
        },
        { $unwind: "$items" },
        {
          $group: {
            _id: { $toString: "$items.productId" },
            name: { $first: "$items.name" },
            unit: { $first: "$items.unit" },
            quantitySold: { $sum: "$items.quantity" },
            revenuePaise: {
              $sum: {
                $round: [{ $multiply: ["$items.linePaise", "$netRatio"] }, 0],
              },
            },
          },
        },
        { $sort: { revenuePaise: -1 } },
        { $limit: limit },
      ])
      .toArray();

    return rows.map((row) => ({
      productId: row._id,
      name: row.name,
      unit: row.unit ?? "metre",
      quantitySold: row.quantitySold,
      revenuePaise: row.revenuePaise,
    }));
  },
};
