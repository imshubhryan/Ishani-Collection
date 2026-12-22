import { Coupon, type CouponDocument, type ICoupon } from "../models/coupon.model";

export const couponDao = {
  async findPaginated(
    search: string | undefined,
    page: number,
    limit: number,
    isActive?: boolean
  ): Promise<{ items: CouponDocument[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.code = { $regex: escaped, $options: "i" };
    }
    if (typeof isActive === "boolean") {
      query.isActive = isActive;
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Coupon.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Coupon.countDocuments(query),
    ]);

    return { items, total };
  },

  findById(id: string): Promise<CouponDocument | null> {
    return Coupon.findById(id);
  },

  findByCode(code: string): Promise<CouponDocument | null> {
    return Coupon.findOne({ code: code.trim().toUpperCase() });
  },

  create(
    data: Omit<ICoupon, "usedCount" | "createdAt" | "updatedAt">
  ): Promise<CouponDocument> {
    return Coupon.create({ ...data, usedCount: 0 });
  },

  updateById(
    id: string,
    updates: Record<string, unknown>
  ): Promise<CouponDocument | null> {
    return Coupon.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );
  },

  deleteById(id: string): Promise<CouponDocument | null> {
    return Coupon.findByIdAndDelete(id);
  },
};
