import mongoose from "mongoose";
import { Order } from "../models/order.model";
import { UserModel } from "../models/user.model";

export interface CustomerListRow {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
  createdAt: Date;
  orderCount: number;
  totalSpentPaise: number;
}

const SPENT_STATUSES = ["paid", "packed", "shipped", "delivered"];

export const customerDao = {
  async findPaginated(
    search: string | undefined,
    status: "all" | "active" | "blocked",
    page: number,
    limit: number
  ): Promise<{ items: CustomerListRow[]; total: number }> {
    const match: Record<string, unknown> = { role: "user" };

    if (status === "active") {
      match.isActive = true;
    } else if (status === "blocked") {
      match.isActive = false;
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      match.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }

    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      UserModel.find(match)
        .select("name email emailVerified isActive createdAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      UserModel.countDocuments(match),
    ]);

    const userIds = users.map((u) => u._id);
    const orderStats =
      userIds.length > 0
        ? await Order.aggregate<{
            _id: mongoose.Types.ObjectId;
            orderCount: number;
            totalSpentPaise: number;
          }>([
            {
              $match: {
                userId: { $in: userIds },
                status: { $in: SPENT_STATUSES },
              },
            },
            {
              $group: {
                _id: "$userId",
                orderCount: { $sum: 1 },
                totalSpentPaise: { $sum: "$totalPaise" },
              },
            },
          ])
        : [];

    const statsByUser = new Map(
      orderStats.map((s) => [s._id.toString(), s])
    );

    return {
      items: users.map((u) => {
        const stats = statsByUser.get(u._id.toString());
        return {
          id: u._id.toString(),
          name: u.name,
          email: u.email,
          emailVerified: u.emailVerified,
          isActive: u.isActive,
          createdAt: u.createdAt,
          orderCount: stats?.orderCount ?? 0,
          totalSpentPaise: stats?.totalSpentPaise ?? 0,
        };
      }),
      total,
    };
  },

  async findCustomerById(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }
    return UserModel.findOne({ _id: id, role: "user" })
      .select("name email role emailVerified isActive createdAt updatedAt")
      .lean();
  },

  async findCustomerOrders(userId: string) {
    return Order.find({ userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("orderNumber status payment totalPaise createdAt items");
  },

  async getCustomerOrderTotals(userId: string): Promise<{
    ordersCount: number;
    totalSpentPaise: number;
  }> {
    if (!mongoose.isValidObjectId(userId)) {
      return { ordersCount: 0, totalSpentPaise: 0 };
    }
    const uid = new mongoose.Types.ObjectId(userId);
    const [row] = await Order.aggregate<{
      ordersCount: number;
      totalSpentPaise: number;
    }>([
      { $match: { userId: uid } },
      {
        $group: {
          _id: null,
          ordersCount: { $sum: 1 },
          totalSpentPaise: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ["$status", ["paid", "packed", "shipped", "delivered"]] },
                    { $ne: ["$payment.status", "refunded"] },
                  ],
                },
                {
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
                0,
              ],
            },
          },
        },
      },
    ]);

    return {
      ordersCount: row?.ordersCount ?? 0,
      totalSpentPaise: row?.totalSpentPaise ?? 0,
    };
  },

  async setCustomerActive(id: string, isActive: boolean) {
    return UserModel.findOneAndUpdate(
      { _id: id, role: "user" },
      { $set: { isActive } },
      { new: true }
    )
      .select("name email role emailVerified isActive createdAt updatedAt")
      .lean();
  },
};
