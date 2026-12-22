import mongoose from "mongoose";
import { couponDao } from "../dao/coupon.dao";
import type { ICoupon } from "../models/coupon.model";
import { CouponUsage } from "../models/couponUsage.model";
import { Order } from "../models/order.model";
import { AppError } from "../types/common";
import type {
  CouponCreateBody,
  CouponListQuery,
  CouponUpdateBody,
} from "../validators/phase4.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";

export interface CouponValidationContext {
  subtotalPaise: number;
  userUsageCount?: number;
  now?: Date;
}

export interface CouponValidationResult {
  valid: boolean;
  code: string;
  discountPaise: number;
  reason?: string;
}

export const evaluateCouponRules = (
  coupon: Pick<
    ICoupon,
    | "code"
    | "type"
    | "value"
    | "maxDiscountPaise"
    | "minOrderPaise"
    | "startsAt"
    | "endsAt"
    | "usageLimit"
    | "perUserLimit"
    | "usedCount"
    | "isActive"
  >,
  ctx: CouponValidationContext
): CouponValidationResult => {
  const now = ctx.now ?? new Date();
  const subtotal = Math.max(0, Math.round(ctx.subtotalPaise));

  if (!coupon.isActive) {
    return { valid: false, code: coupon.code, discountPaise: 0, reason: "Coupon is inactive" };
  }

  if (coupon.startsAt && now < coupon.startsAt) {
    return { valid: false, code: coupon.code, discountPaise: 0, reason: "Coupon is not active yet" };
  }

  if (coupon.endsAt && now > coupon.endsAt) {
    return { valid: false, code: coupon.code, discountPaise: 0, reason: "Coupon has expired" };
  }

  if (
    typeof coupon.usageLimit === "number" &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return { valid: false, code: coupon.code, discountPaise: 0, reason: "Coupon usage limit reached" };
  }

  if (
    typeof coupon.perUserLimit === "number" &&
    typeof ctx.userUsageCount === "number" &&
    ctx.userUsageCount >= coupon.perUserLimit
  ) {
    return { valid: false, code: coupon.code, discountPaise: 0, reason: "Per-user coupon limit reached" };
  }

  if (subtotal < coupon.minOrderPaise) {
    return {
      valid: false,
      code: coupon.code,
      discountPaise: 0,
      reason: `Minimum order of ${(coupon.minOrderPaise / 100).toFixed(0)} INR required`,
    };
  }

  let rawDiscount =
    coupon.type === "percent"
      ? Math.round((subtotal * coupon.value) / 100)
      : coupon.value;

  if (
    coupon.type === "percent" &&
    typeof coupon.maxDiscountPaise === "number" &&
    coupon.maxDiscountPaise >= 0
  ) {
    rawDiscount = Math.min(rawDiscount, coupon.maxDiscountPaise);
  }

  const discountPaise = Math.max(0, Math.min(rawDiscount, subtotal));

  return {
    valid: true,
    code: coupon.code,
    discountPaise,
  };
};

export const couponService = {
  async listCoupons(query: CouponListQuery) {
    const { items, total } = await couponDao.findPaginated(
      query.search,
      query.page,
      query.limit,
      query.isActive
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

  async createCoupon(body: CouponCreateBody, ctx: AdminContext) {
    const existing = await couponDao.findByCode(body.code);
    if (existing) {
      throw new AppError(409, "Coupon code already exists", "DUPLICATE_COUPON");
    }

    const created = await couponDao.create({
      code: body.code.toUpperCase(),
      type: body.type,
      value: body.value,
      maxDiscountPaise: body.maxDiscountPaise ?? null,
      minOrderPaise: body.minOrderPaise ?? 0,
      startsAt: body.startsAt ? new Date(body.startsAt) : null,
      endsAt: body.endsAt ? new Date(body.endsAt) : null,
      usageLimit: body.usageLimit ?? null,
      perUserLimit: body.perUserLimit ?? null,
      isActive: body.isActive ?? true,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COUPON_CREATE",
      entityType: "coupon",
      entityId: created._id.toString(),
      before: null,
      after: { code: created.code, type: created.type, value: created.value },
      ip: ctx.ip,
    });

    return created;
  },

  async updateCoupon(id: string, body: CouponUpdateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid coupon ID", "INVALID_ID");
    }
    const existing = await couponDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Coupon not found", "NOT_FOUND");
    }

    const nextType = body.type ?? existing.type;
    const nextValue = body.value ?? existing.value;
    if (nextType === "percent" && (nextValue < 1 || nextValue > 100)) {
      throw new AppError(400, "Percent discount must be between 1 and 100", "VALIDATION_ERROR");
    }
    if (nextType === "flat" && nextValue < 100) {
      throw new AppError(400, "Flat discount must be at least ₹1 (100 paise)", "VALIDATION_ERROR");
    }

    const updates: Record<string, unknown> = {};
    if (body.code !== undefined) updates.code = body.code.toUpperCase();
    if (body.type !== undefined) updates.type = body.type;
    if (body.value !== undefined) updates.value = body.value;
    if (body.maxDiscountPaise !== undefined) updates.maxDiscountPaise = body.maxDiscountPaise;
    if (body.minOrderPaise !== undefined) updates.minOrderPaise = body.minOrderPaise;
    if (body.startsAt !== undefined) updates.startsAt = body.startsAt ? new Date(body.startsAt) : null;
    if (body.endsAt !== undefined) updates.endsAt = body.endsAt ? new Date(body.endsAt) : null;
    if (body.usageLimit !== undefined) updates.usageLimit = body.usageLimit;
    if (body.perUserLimit !== undefined) updates.perUserLimit = body.perUserLimit;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const updated = await couponDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Coupon not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COUPON_UPDATE",
      entityType: "coupon",
      entityId: id,
      before: { code: existing.code, isActive: existing.isActive, value: existing.value },
      after: { code: updated.code, isActive: updated.isActive, value: updated.value },
      ip: ctx.ip,
    });

    return updated;
  },

  async deleteCoupon(id: string, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid coupon ID", "INVALID_ID");
    }

    const existing = await couponDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Coupon not found", "NOT_FOUND");
    }

    const [usageCount, orderCount] = await Promise.all([
      CouponUsage.countDocuments({ couponCode: existing.code }).exec(),
      Order.countDocuments({ couponCode: existing.code }).exec(),
    ]);

    const hasUsageHistory = usageCount > 0 || orderCount > 0 || existing.usedCount > 0;

    if (hasUsageHistory) {
      const updated = existing.isActive
        ? await couponDao.updateById(id, { isActive: false })
        : existing;

      if (existing.isActive) {
        await auditLogService.record({
          adminId: ctx.adminId,
          action: "COUPON_DISABLE",
          entityType: "coupon",
          entityId: id,
          before: { code: existing.code, isActive: existing.isActive, usedCount: existing.usedCount },
          after: { code: existing.code, isActive: false, usageCount, orderCount },
          ip: ctx.ip,
        });
      }

      return {
        action: "disabled" as const,
        coupon: updated ?? existing,
        message:
          "Coupon has historical usage and was deactivated instead of deleted to preserve order history.",
      };
    }

    const deleted = await couponDao.deleteById(id);
    if (!deleted) {
      throw new AppError(404, "Coupon not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COUPON_DELETE",
      entityType: "coupon",
      entityId: id,
      before: { code: existing.code, isActive: existing.isActive, value: existing.value },
      after: null,
      ip: ctx.ip,
    });

    return {
      action: "deleted" as const,
      coupon: null,
      message: "Coupon deleted.",
    };
  },

  async validateCoupon(input: {
    code: string;
    subtotalPaise: number;
    userId?: string;
    now?: Date;
  }): Promise<CouponValidationResult> {
    const normalized = input.code.trim().toUpperCase();
    const coupon = await couponDao.findByCode(normalized);
    if (!coupon) {
      return { valid: false, code: normalized, discountPaise: 0, reason: "Coupon not found" };
    }

    let userUsageCount = 0;
    if (input.userId && mongoose.isValidObjectId(input.userId)) {
      userUsageCount = await Order.countDocuments({
        userId: input.userId,
        couponCode: normalized,
        status: { $ne: "cancelled" },
      });
    }

    return evaluateCouponRules(coupon, {
      subtotalPaise: input.subtotalPaise,
      userUsageCount,
      now: input.now,
    });
  },
};
