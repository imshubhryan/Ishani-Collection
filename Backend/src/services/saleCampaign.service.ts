import mongoose from "mongoose";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import { emitStorefrontInvalidation } from "../realtime/socket";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Order } from "../models/order.model";
import { Product } from "../models/product.model";
import type {
  SaleCampaignDocument,
  SaleCampaignStatus,
  SaleDiscountType,
  SaleTargetType,
} from "../models/saleCampaign.model";
import { AppError } from "../types/common";
import type {
  SaleCampaignCreateBody,
  SaleCampaignListQuery,
  SaleCampaignUpdateBody,
} from "../validators/saleCampaign.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { calculateCampaignPrice } from "./salePricing.service";

export const computeDisplayStatus = (
  campaign: Pick<SaleCampaignDocument, "status" | "startsAt" | "endsAt">,
  now: Date = new Date()
): SaleCampaignStatus => {
  if (campaign.status === "draft" || campaign.status === "inactive") {
    return campaign.status;
  }
  if (now >= campaign.endsAt) {
    return "expired";
  }
  if (now < campaign.startsAt) {
    return "scheduled";
  }
  return campaign.status === "active" ? "active" : "scheduled";
};

const toDto = (doc: SaleCampaignDocument) => ({
  _id: doc._id.toString(),
  name: doc.name,
  description: doc.description,
  discountType: doc.discountType,
  discountValue: doc.discountValue,
  targetType: doc.targetType,
  productIds: (doc.productIds ?? []).map(String),
  categoryIds: (doc.categoryIds ?? []).map(String),
  collectionIds: (doc.collectionIds ?? []).map(String),
  startsAt: doc.startsAt,
  endsAt: doc.endsAt,
  status: doc.status,
  effectiveStatus: computeDisplayStatus(doc),
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const validateTargetsExist = async (
  targetType: SaleTargetType,
  productIds: string[],
  categoryIds: string[],
  collectionIds: string[],
  status: string
): Promise<void> => {
  if (status === "active") {
    if (targetType === "products" && productIds.length === 0) {
      throw new AppError(400, "Select at least one product before activating", "VALIDATION_ERROR");
    }
    if (targetType === "categories" && categoryIds.length === 0) {
      throw new AppError(400, "Select at least one category before activating", "VALIDATION_ERROR");
    }
    if (targetType === "collections" && collectionIds.length === 0) {
      throw new AppError(400, "Select at least one collection before activating", "VALIDATION_ERROR");
    }
  }

  if (targetType === "products" && productIds.length > 0) {
    const count = await Product.countDocuments({
      _id: { $in: productIds.map((id) => new mongoose.Types.ObjectId(id)) },
      isArchived: { $ne: true },
    }).exec();
    if (count !== productIds.length) {
      throw new AppError(400, "One or more selected products do not exist or are archived", "INVALID_TARGET");
    }
  }

  if (targetType === "categories" && categoryIds.length > 0) {
    const count = await Category.countDocuments({
      _id: { $in: categoryIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).exec();
    if (count !== categoryIds.length) {
      throw new AppError(400, "One or more selected categories do not exist", "INVALID_TARGET");
    }
  }

  if (targetType === "collections" && collectionIds.length > 0) {
    const count = await CollectionModel.countDocuments({
      _id: { $in: collectionIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).exec();
    if (count !== collectionIds.length) {
      throw new AppError(400, "One or more selected collections do not exist", "INVALID_TARGET");
    }
  }
};

const validateDiscountAndDates = (
  discountType: SaleDiscountType,
  discountValue: number,
  startsAt: Date,
  endsAt: Date
): void => {
  if (discountType === "percentage" && (discountValue < 1 || discountValue > 90)) {
    throw new AppError(400, "Percentage discount must be between 1% and 90%", "VALIDATION_ERROR");
  }
  if (discountType === "fixed" && discountValue < 100) {
    throw new AppError(400, "Fixed discount must be at least ₹1 (100 paise)", "VALIDATION_ERROR");
  }
  if (endsAt <= startsAt) {
    throw new AppError(400, "End date and time must be later than start date and time", "VALIDATION_ERROR");
  }
};

const buildAffectedProductsFilter = (campaign: {
  targetType: SaleTargetType;
  productIds: mongoose.Types.ObjectId[];
  categoryIds: mongoose.Types.ObjectId[];
  collectionIds: mongoose.Types.ObjectId[];
}): Record<string, unknown> => {
  const base: Record<string, unknown> = {
    isActive: true,
    isArchived: { $ne: true },
  };
  if (campaign.targetType === "products") {
    base._id = { $in: campaign.productIds };
  } else if (campaign.targetType === "categories") {
    base.category = { $in: campaign.categoryIds };
  } else if (campaign.targetType === "collections") {
    base.collections = { $in: campaign.collectionIds };
  }
  return base;
};

export const saleCampaignService = {
  async listCampaigns(query: SaleCampaignListQuery) {
    const { items, total } = await saleCampaignDao.findPaginated(
      { search: query.search, status: query.status },
      query.page,
      query.limit
    );
    return {
      items: items.map(toDto),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getCampaign(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid campaign ID", "INVALID_ID");
    }
    const doc = await saleCampaignDao.findById(id);
    if (!doc) {
      throw new AppError(404, "Sale campaign not found", "NOT_FOUND");
    }
    return toDto(doc);
  },

  async createCampaign(body: SaleCampaignCreateBody, ctx: AdminContext) {
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    validateDiscountAndDates(body.discountType, body.discountValue, startsAt, endsAt);

    const productIds = body.targetType === "products" ? [...new Set(body.productIds)] : [];
    const categoryIds = body.targetType === "categories" ? [...new Set(body.categoryIds)] : [];
    const collectionIds = body.targetType === "collections" ? [...new Set(body.collectionIds)] : [];

    await validateTargetsExist(
      body.targetType,
      productIds,
      categoryIds,
      collectionIds,
      body.status
    );

    const adminObjId = mongoose.isValidObjectId(ctx.adminId)
      ? new mongoose.Types.ObjectId(ctx.adminId)
      : null;

    const created = await saleCampaignDao.create({
      name: body.name,
      description: body.description ?? "",
      discountType: body.discountType,
      discountValue: body.discountValue,
      targetType: body.targetType,
      productIds: productIds.map((id) => new mongoose.Types.ObjectId(id)),
      categoryIds: categoryIds.map((id) => new mongoose.Types.ObjectId(id)),
      collectionIds: collectionIds.map((id) => new mongoose.Types.ObjectId(id)),
      startsAt,
      endsAt,
      status: body.status ?? "draft",
      isDeleted: false,
      createdBy: adminObjId,
      updatedBy: adminObjId,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "SALE_CAMPAIGN_CREATE",
      entityType: "sale_campaign",
      entityId: created._id.toString(),
      before: null,
      after: { name: created.name, status: created.status, targetType: created.targetType },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("sales");
    emitStorefrontInvalidation("products");
    return toDto(created);
  },

  async updateCampaign(id: string, body: SaleCampaignUpdateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid campaign ID", "INVALID_ID");
    }
    const existing = await saleCampaignDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Sale campaign not found", "NOT_FOUND");
    }

    const nextDiscountType = body.discountType ?? existing.discountType;
    const nextDiscountValue = body.discountValue ?? existing.discountValue;
    const nextStartsAt = body.startsAt ? new Date(body.startsAt) : existing.startsAt;
    const nextEndsAt = body.endsAt ? new Date(body.endsAt) : existing.endsAt;
    const nextTargetType = body.targetType ?? existing.targetType;
    const nextStatus = body.status ?? existing.status;

    validateDiscountAndDates(nextDiscountType, nextDiscountValue, nextStartsAt, nextEndsAt);

    const nextProductIds =
      nextTargetType === "products"
        ? [...new Set(body.productIds ?? existing.productIds.map(String))]
        : [];
    const nextCategoryIds =
      nextTargetType === "categories"
        ? [...new Set(body.categoryIds ?? existing.categoryIds.map(String))]
        : [];
    const nextCollectionIds =
      nextTargetType === "collections"
        ? [...new Set(body.collectionIds ?? existing.collectionIds.map(String))]
        : [];

    await validateTargetsExist(
      nextTargetType,
      nextProductIds,
      nextCategoryIds,
      nextCollectionIds,
      nextStatus
    );

    const updates: Record<string, unknown> = {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      discountType: nextDiscountType,
      discountValue: nextDiscountValue,
      targetType: nextTargetType,
      productIds: nextProductIds.map((pid) => new mongoose.Types.ObjectId(pid)),
      categoryIds: nextCategoryIds.map((cid) => new mongoose.Types.ObjectId(cid)),
      collectionIds: nextCollectionIds.map((cid) => new mongoose.Types.ObjectId(cid)),
      startsAt: nextStartsAt,
      endsAt: nextEndsAt,
      status: nextStatus,
      updatedBy: mongoose.isValidObjectId(ctx.adminId)
        ? new mongoose.Types.ObjectId(ctx.adminId)
        : null,
    };

    const updated = await saleCampaignDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Sale campaign not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "SALE_CAMPAIGN_UPDATE",
      entityType: "sale_campaign",
      entityId: id,
      before: { name: existing.name, status: existing.status },
      after: { name: updated.name, status: updated.status },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("sales");
    emitStorefrontInvalidation("products");
    return toDto(updated);
  },

  async updateStatus(
    id: string,
    status: "draft" | "scheduled" | "active" | "inactive",
    ctx: AdminContext
  ) {
    return this.updateCampaign(id, { status }, ctx);
  },

  async getAffectedProductsPreview(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid campaign ID", "INVALID_ID");
    }
    const campaign = await saleCampaignDao.findById(id);
    if (!campaign) {
      throw new AppError(404, "Sale campaign not found", "NOT_FOUND");
    }

    const filter = buildAffectedProductsFilter(campaign);
    const [totalCount, products] = await Promise.all([
      Product.countDocuments(filter).exec(),
      Product.find(filter)
        .select("_id name sku slug pricePaise saleUnit category")
        .populate("category", "name")
        .sort({ createdAt: -1 })
        .limit(50)
        .exec(),
    ]);

    return {
      totalCount,
      items: products.map((p) => {
        const calc = calculateCampaignPrice(p.pricePaise, campaign);
        return {
          _id: p._id.toString(),
          name: p.name,
          sku: p.sku,
          slug: p.slug,
          saleUnit: p.saleUnit,
          originalPricePaise: calc.originalPrice,
          salePricePaise: calc.salePrice,
          discountAmountPaise: calc.discountAmount,
          savingsPercent: calc.savingsPercent,
        };
      }),
    };
  },

  async deleteCampaign(id: string, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid campaign ID", "INVALID_ID");
    }
    const existing = await saleCampaignDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Sale campaign not found", "NOT_FOUND");
    }

    const orderCount = await Order.countDocuments({
      "items.saleCampaignId": new mongoose.Types.ObjectId(id),
    }).exec();

    if (orderCount > 0) {
      await saleCampaignDao.softDeleteById(
        id,
        new mongoose.Types.ObjectId(ctx.adminId)
      );
      await auditLogService.record({
        adminId: ctx.adminId,
        action: "SALE_CAMPAIGN_SOFT_DELETE",
        entityType: "sale_campaign",
        entityId: id,
        before: { name: existing.name, status: existing.status, orderCount },
        after: { isDeleted: true, status: "inactive" },
        ip: ctx.ip,
      });
      emitStorefrontInvalidation("sales");
      emitStorefrontInvalidation("products");
      return {
        action: "soft_deleted" as const,
        message: `Campaign archived to preserve ${orderCount} historical order(s).`,
      };
    }

    await saleCampaignDao.hardDeleteById(id);
    await auditLogService.record({
      adminId: ctx.adminId,
      action: "SALE_CAMPAIGN_DELETE",
      entityType: "sale_campaign",
      entityId: id,
      before: { name: existing.name, status: existing.status },
      after: null,
      ip: ctx.ip,
    });
    emitStorefrontInvalidation("sales");
    emitStorefrontInvalidation("products");
    return {
      action: "deleted" as const,
      message: "Sale campaign deleted.",
    };
  },
};
