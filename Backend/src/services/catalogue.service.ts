import mongoose from "mongoose";
import { adminDashboardDao } from "../dao/adminDashboard.dao";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";
import { productDao } from "../dao/product.dao";
import { Order } from "../models/order.model";
import type { IProductVariant } from "../models/product.model";
import { emitStorefrontInvalidation } from "../realtime/socket";
import { AppError } from "../types/common";
import { cleanupReplacedImage } from "./cloudinaryCleanup.helper";
import { clearLowStockAlertDedupe, mailerService } from "./mailer.service";
import { notificationService } from "./notification.service";
import type {
  BulkProductActionBody,
  CategoryBody,
  CategoryUpdateBody,
  CollectionBody,
  CollectionUpdateBody,
  InventoryQuery,
  ProductCreateBody,
  ProductListQuery,
  ProductUpdateBody,
  UpdateThresholdBody,
  UpdateVariantStockBody,
} from "../validators/catalogue.validator";
import { auditLogService } from "./auditLog.service";

export interface AdminContext {
  adminId: string;
  ip: string;
}

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";

const ensureUniqueSlug = async (
  base: string,
  existsFn: (slug: string) => Promise<boolean>
): Promise<string> => {
  let candidate = slugify(base);
  let suffix = 2;
  while (await existsFn(candidate)) {
    candidate = `${slugify(base)}-${suffix}`;
    suffix += 1;
  }
  return candidate;
};

export const catalogueService = {
  // ---- Categories ----
  async listCategories() {
    return categoryDao.findAll();
  },

  async createCategory(body: CategoryBody, ctx: AdminContext) {
    const slug = await ensureUniqueSlug(
      body.slug ?? body.name,
      async (candidate) => Boolean(await categoryDao.findBySlug(candidate))
    );

    const created = await categoryDao.create({
      name: body.name,
      slug,
      image: body.image ?? null,
      isActive: body.isActive ?? true,
      sortOrder: body.sortOrder ?? 0,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CATEGORY_CREATE",
      entityType: "category",
      entityId: created._id.toString(),
      before: null,
      after: { name: created.name, slug: created.slug, isActive: created.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("categories");
    return created;
  },

  async updateCategory(id: string, body: CategoryUpdateBody, ctx: AdminContext) {
    const existing = await categoryDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Category not found", "NOT_FOUND");
    }

    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.slug !== undefined) updates.slug = slugify(body.slug);
    if (body.image !== undefined) updates.image = body.image;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.sortOrder !== undefined) updates.sortOrder = body.sortOrder;

    const updated = await categoryDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Category not found", "NOT_FOUND");
    }

    const oldCategoryPublicId = existing.image?.publicId?.trim();
    const newCategoryPublicId = updated.image?.publicId?.trim();
    if (
      body.image !== undefined &&
      oldCategoryPublicId &&
      oldCategoryPublicId !== newCategoryPublicId
    ) {
      await cleanupReplacedImage({
        publicId: oldCategoryPublicId,
        entityType: "category",
        entityId: existing._id,
        deleteMode: "strict",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CATEGORY_UPDATE",
      entityType: "category",
      entityId: id,
      before: { name: existing.name, slug: existing.slug, isActive: existing.isActive },
      after: { name: updated.name, slug: updated.slug, isActive: updated.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("categories");
    emitStorefrontInvalidation("products");
    return updated;
  },

  async deleteCategory(id: string, ctx: AdminContext): Promise<void> {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid category ID", "INVALID_ID");
    }

    const existing = await categoryDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Category not found", "NOT_FOUND");
    }

    const productCount = await productDao.countByCategory(id);
    if (productCount > 0) {
      throw new AppError(
        409,
        `Cannot delete category "${existing.name}" because ${productCount} product(s) still reference it. Reassign or archive/remove those products first.`,
        "CATEGORY_IN_USE"
      );
    }

    const deleted = await categoryDao.deleteById(id);
    if (!deleted) {
      throw new AppError(404, "Category not found", "NOT_FOUND");
    }

    const publicId = existing.image?.publicId?.trim();
    if (publicId) {
      await cleanupReplacedImage({
        publicId,
        entityType: "category",
        entityId: existing._id,
        deleteMode: "strict",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CATEGORY_DELETE",
      entityType: "category",
      entityId: id,
      before: { name: existing.name, slug: existing.slug, isActive: existing.isActive },
      after: null,
      ip: ctx.ip,
    });
    emitStorefrontInvalidation("categories");
  },

  // ---- Collections ----
  async listCollections() {
    return collectionDao.findAll();
  },

  async createCollection(body: CollectionBody, ctx: AdminContext) {
    const slug = await ensureUniqueSlug(
      body.slug ?? body.name,
      async (candidate) => Boolean(await collectionDao.findBySlug(candidate))
    );

    const created = await collectionDao.create({
      name: body.name,
      slug,
      description: body.description ?? "",
      banner: body.banner ?? null,
      isActive: body.isActive ?? true,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COLLECTION_CREATE",
      entityType: "collection",
      entityId: created._id.toString(),
      before: null,
      after: { name: created.name, slug: created.slug, isActive: created.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("collections");
    return created;
  },

  async updateCollection(id: string, body: CollectionUpdateBody, ctx: AdminContext) {
    const existing = await collectionDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Collection not found", "NOT_FOUND");
    }

    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.slug !== undefined) updates.slug = slugify(body.slug);
    if (body.description !== undefined) updates.description = body.description;
    if (body.banner !== undefined) updates.banner = body.banner;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const updated = await collectionDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Collection not found", "NOT_FOUND");
    }

    const oldBannerPublicId = existing.banner?.publicId?.trim();
    const newBannerPublicId = updated.banner?.publicId?.trim();
    if (
      body.banner !== undefined &&
      oldBannerPublicId &&
      oldBannerPublicId !== newBannerPublicId
    ) {
      await cleanupReplacedImage({
        publicId: oldBannerPublicId,
        entityType: "collection",
        entityId: existing._id,
        deleteMode: "strict",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COLLECTION_UPDATE",
      entityType: "collection",
      entityId: id,
      before: { name: existing.name, slug: existing.slug, isActive: existing.isActive },
      after: { name: updated.name, slug: updated.slug, isActive: updated.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("collections");
    emitStorefrontInvalidation("products");
    return updated;
  },

  async deleteCollection(id: string, ctx: AdminContext): Promise<void> {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid collection ID", "INVALID_ID");
    }

    const existing = await collectionDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Collection not found", "NOT_FOUND");
    }

    const productCount = await productDao.countByCollection(id);
    if (productCount > 0) {
      throw new AppError(
        409,
        `Cannot delete collection "${existing.name}" because ${productCount} product(s) are assigned to it. Remove this collection from those products first.`,
        "COLLECTION_IN_USE"
      );
    }

    const deleted = await collectionDao.deleteById(id);
    if (!deleted) {
      throw new AppError(404, "Collection not found", "NOT_FOUND");
    }

    const bannerPublicId = existing.banner?.publicId?.trim();
    if (bannerPublicId) {
      await cleanupReplacedImage({
        publicId: bannerPublicId,
        entityType: "collection",
        entityId: existing._id,
        deleteMode: "strict",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "COLLECTION_DELETE",
      entityType: "collection",
      entityId: id,
      before: { name: existing.name, slug: existing.slug, isActive: existing.isActive },
      after: null,
      ip: ctx.ip,
    });
    emitStorefrontInvalidation("collections");
  },

  // ---- Products ----
  async listProducts(query: ProductListQuery) {
    const lowStockThreshold = await adminDashboardDao.getLowStockThreshold();
    const { items, total } = await productDao.findPaginated(
      {
        search: query.search,
        category: query.category,
        status: query.status,
        stock: query.stock,
        lowStockThreshold,
      },
      query.page,
      query.limit
    );

    return {
      items,
      lowStockThreshold,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getProductById(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid product ID", "INVALID_ID");
    }
    const product = await productDao.findById(id);
    if (!product) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }
    return product;
  },

  async createProduct(body: ProductCreateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(body.category)) {
      throw new AppError(400, "Invalid category ID", "INVALID_CATEGORY");
    }

    const category = await categoryDao.findById(body.category);
    if (!category) {
      throw new AppError(404, "Selected category not found", "CATEGORY_NOT_FOUND");
    }

    const slug = await ensureUniqueSlug(
      body.slug ?? body.name,
      async (candidate) => Boolean(await productDao.findBySlug(candidate))
    );

    const collectionIds = body.collections
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const variants: IProductVariant[] = body.variants.map((variant) => ({
      _id:
        variant._id && mongoose.isValidObjectId(variant._id)
          ? new mongoose.Types.ObjectId(variant._id)
          : new mongoose.Types.ObjectId(),
      colourName: variant.colourName,
      colourHex: variant.colourHex,
      sku: variant.sku,
      stockQty: variant.stockQty,
      images: variant.images,
    }));

    const created = await productDao.create({
      name: body.name,
      slug,
      description: body.description,
      category: new mongoose.Types.ObjectId(body.category),
      collections: collectionIds,
      workType: body.workType,
      composition: body.composition,
      width: body.width,
      care: body.care,
      origin: body.origin,
      saleUnit: body.saleUnit,
      minOrderQty: body.minOrderQty,
      orderStep: body.orderStep,
      pricePaise: body.pricePaise,
      mrpPaise: body.mrpPaise ?? null,
      gstPercent: body.gstPercent,
      sku: body.sku,
      variants,
      tags: body.tags,
      isActive: body.isActive,
      isFeatured: body.isFeatured,
      isArchived: false,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "PRODUCT_CREATE",
      entityType: "product",
      entityId: created._id.toString(),
      before: null,
      after: {
        name: created.name,
        sku: created.sku,
        pricePaise: created.pricePaise,
        variantCount: created.variants.length,
      },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return productDao.findById(created._id.toString());
  },

  async updateProduct(id: string, body: ProductUpdateBody, ctx: AdminContext) {
    const existing = await productDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const effectivePrice = body.pricePaise ?? existing.pricePaise;
    const effectiveMrp =
      body.mrpPaise !== undefined ? body.mrpPaise : existing.mrpPaise;
    if (typeof effectiveMrp === "number" && effectiveMrp < effectivePrice) {
      throw new AppError(
        400,
        "MRP must be greater than or equal to selling price",
        "VALIDATION_ERROR",
        { mrpPaise: ["MRP must be greater than or equal to selling price"] }
      );
    }

    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.slug !== undefined) updates.slug = slugify(body.slug);
    if (body.description !== undefined) updates.description = body.description;
    if (body.category !== undefined) {
      if (!mongoose.isValidObjectId(body.category)) {
        throw new AppError(400, "Invalid category ID", "INVALID_CATEGORY");
      }
      updates.category = new mongoose.Types.ObjectId(body.category);
    }
    if (body.collections !== undefined) {
      updates.collections = body.collections
        .filter((cid) => mongoose.isValidObjectId(cid))
        .map((cid) => new mongoose.Types.ObjectId(cid));
    }
    if (body.workType !== undefined) updates.workType = body.workType;
    if (body.composition !== undefined) updates.composition = body.composition;
    if (body.width !== undefined) updates.width = body.width;
    if (body.care !== undefined) updates.care = body.care;
    if (body.origin !== undefined) updates.origin = body.origin;
    if (body.saleUnit !== undefined) updates.saleUnit = body.saleUnit;
    if (body.minOrderQty !== undefined) updates.minOrderQty = body.minOrderQty;
    if (body.orderStep !== undefined) updates.orderStep = body.orderStep;
    if (body.pricePaise !== undefined) updates.pricePaise = body.pricePaise;
    if (body.mrpPaise !== undefined) updates.mrpPaise = body.mrpPaise;
    if (body.gstPercent !== undefined) updates.gstPercent = body.gstPercent;
    if (body.sku !== undefined) updates.sku = body.sku;
    if (body.tags !== undefined) updates.tags = body.tags;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.isFeatured !== undefined) updates.isFeatured = body.isFeatured;
    let removedPublicIds: string[] = [];
    if (body.variants !== undefined) {
      const nextPublicIds = new Set(
        body.variants.flatMap((v) => v.images.map((img) => img.publicId).filter(Boolean))
      );
      removedPublicIds = Array.from(
        new Set(
          existing.variants
            .flatMap((v) => v.images.map((img) => img.publicId).filter(Boolean))
            .filter((pid) => !nextPublicIds.has(pid))
        )
      );

      updates.variants = body.variants.map((variant) => ({
        _id:
          variant._id && mongoose.isValidObjectId(variant._id)
            ? new mongoose.Types.ObjectId(variant._id)
            : new mongoose.Types.ObjectId(),
        colourName: variant.colourName,
        colourHex: variant.colourHex,
        sku: variant.sku,
        stockQty: variant.stockQty,
        images: variant.images,
      }));
    }

    const updated = await productDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    // Clean up removed Cloudinary images only after MongoDB update commits
    for (const pid of removedPublicIds) {
      await cleanupReplacedImage({
        publicId: pid,
        entityType: "product",
        entityId: existing._id,
        deleteMode: "strict",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "PRODUCT_UPDATE",
      entityType: "product",
      entityId: id,
      before: {
        name: existing.name,
        sku: existing.sku,
        pricePaise: existing.pricePaise,
        isActive: existing.isActive,
      },
      after: {
        name: updated.name,
        sku: updated.sku,
        pricePaise: updated.pricePaise,
        isActive: updated.isActive,
      },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return updated;
  },

  async setProductVisibility(id: string, isActive: boolean, ctx: AdminContext) {
    const existing = await productDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const updated = await productDao.updateById(id, { isActive });
    await auditLogService.record({
      adminId: ctx.adminId,
      action: isActive ? "PRODUCT_SHOW" : "PRODUCT_HIDE",
      entityType: "product",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return updated;
  },

  async archiveProduct(id: string, ctx: AdminContext) {
    const existing = await productDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const updated = await productDao.updateById(id, {
      isArchived: true,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "PRODUCT_ARCHIVE",
      entityType: "product",
      entityId: id,
      before: { isArchived: existing.isArchived, isActive: existing.isActive },
      after: { isArchived: true, isActive: existing.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return updated;
  },

  async deleteProduct(id: string, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid product ID", "INVALID_ID");
    }

    const existing = await productDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const orderReferenceCount = await Order.countDocuments({
      "items.productId": new mongoose.Types.ObjectId(id),
    }).exec();

    const updated = existing.isArchived
      ? existing
      : await productDao.updateById(id, { isArchived: true });

    if (!existing.isArchived) {
      await auditLogService.record({
        adminId: ctx.adminId,
        action: "PRODUCT_DELETE",
        entityType: "product",
        entityId: id,
        before: { isArchived: existing.isArchived, isActive: existing.isActive, sku: existing.sku },
        after: { isArchived: true, isActive: existing.isActive, orderReferenceCount },
        ip: ctx.ip,
      });
      emitStorefrontInvalidation("products");
    }

    return {
      product: updated ?? existing,
      archived: true,
      orderReferenceCount,
      message:
        orderReferenceCount > 0
          ? `Product archived to preserve ${orderReferenceCount} historical order(s).`
          : "Product archived and hidden from the storefront.",
    };
  },

  async restoreProduct(id: string, ctx: AdminContext) {
    const existing = await productDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }
    if (!existing.isArchived) {
      throw new AppError(400, "Product is not archived", "NOT_ARCHIVED");
    }

    const updated = await productDao.updateById(id, {
      isArchived: false,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "PRODUCT_RESTORE",
      entityType: "product",
      entityId: id,
      before: { isArchived: true, isActive: existing.isActive },
      after: { isArchived: false, isActive: existing.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return updated;
  },

  async duplicateProduct(id: string, ctx: AdminContext) {
    const source = await productDao.findById(id);
    if (!source) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const copyName = `${source.name} (Copy)`;
    const slug = await ensureUniqueSlug(
      `${source.slug}-copy`,
      async (candidate) => Boolean(await productDao.findBySlug(candidate))
    );
    const suffix = Date.now().toString().slice(-4);

    const categoryId =
      typeof source.category === "object" && "_id" in source.category
        ? source.category._id
        : source.category;

    const collectionIds = source.collections.map((col) =>
      typeof col === "object" && "_id" in col ? col._id : col
    );

    const created = await productDao.create({
      name: copyName,
      slug,
      description: source.description,
      category: categoryId,
      collections: collectionIds,
      workType: source.workType,
      composition: source.composition,
      width: source.width,
      care: source.care,
      origin: source.origin,
      saleUnit: source.saleUnit,
      minOrderQty: source.minOrderQty,
      orderStep: source.orderStep,
      pricePaise: source.pricePaise,
      mrpPaise: source.mrpPaise ?? null,
      gstPercent: source.gstPercent,
      sku: `${source.sku}-COPY-${suffix}`,
      variants: source.variants.map((variant, idx) => ({
        _id: new mongoose.Types.ObjectId(),
        colourName: variant.colourName,
        colourHex: variant.colourHex,
        sku: `${variant.sku}-COPY-${suffix}-${idx + 1}`,
        stockQty: variant.stockQty,
        images: variant.images.map((img) => ({
          url: img.url,
          publicId: img.publicId,
        })),
      })),
      tags: [...source.tags],
      isActive: false,
      isFeatured: false,
      isArchived: false,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "PRODUCT_DUPLICATE",
      entityType: "product",
      entityId: created._id.toString(),
      before: { sourceProductId: id },
      after: { name: created.name, sku: created.sku, isActive: false },
      ip: ctx.ip,
    });

    return productDao.findById(created._id.toString());
  },

  async bulkUpdateProducts(body: BulkProductActionBody, ctx: AdminContext) {
    let updates: Record<string, unknown> = {};
    if (body.action === "hide") {
      updates = { isActive: false };
    } else if (body.action === "show") {
      updates = { isActive: true, isArchived: false };
    } else if (body.action === "change_category" && body.categoryId) {
      if (!mongoose.isValidObjectId(body.categoryId)) {
        throw new AppError(400, "Invalid category ID", "INVALID_CATEGORY");
      }
      updates = { category: new mongoose.Types.ObjectId(body.categoryId) };
    }

    const modifiedCount = await productDao.bulkUpdate(body.ids, updates);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: `PRODUCT_BULK_${body.action.toUpperCase()}`,
      entityType: "product",
      entityId: body.ids.join(","),
      before: null,
      after: { count: modifiedCount, ...updates },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("products");
    return { modifiedCount };
  },

  // ---- Inventory ----
  async listInventory(query: InventoryQuery) {
    const lowStockThreshold = await adminDashboardDao.getLowStockThreshold();
    const { items, total } = await productDao.findInventoryPaginated(
      {
        search: query.search,
        stock: query.stock,
        lowStockThreshold,
      },
      query.page,
      query.limit
    );

    return {
      items,
      lowStockThreshold,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async updateVariantStock(body: UpdateVariantStockBody, ctx: AdminContext) {
    if (
      !mongoose.isValidObjectId(body.productId) ||
      !mongoose.isValidObjectId(body.variantId)
    ) {
      throw new AppError(400, "Invalid product or variant ID", "INVALID_ID");
    }

    const existing = await productDao.findById(body.productId);
    if (!existing) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const targetVariant = existing.variants.find(
      (v) => v._id.toString() === body.variantId
    );
    if (!targetVariant) {
      throw new AppError(404, "Variant not found", "NOT_FOUND");
    }

    const previousStock = targetVariant.stockQty;
    await productDao.updateVariantStock(
      body.productId,
      body.variantId,
      body.stockQty
    );

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "INVENTORY_STOCK_UPDATE",
      entityType: "inventory",
      entityId: `${body.productId}:${body.variantId}`,
      before: { sku: targetVariant.sku, stockQty: previousStock },
      after: { sku: targetVariant.sku, stockQty: body.stockQty },
      ip: ctx.ip,
    });

    const threshold = await adminDashboardDao.getLowStockThreshold();
    if (body.stockQty > threshold) {
      clearLowStockAlertDedupe(body.productId, body.variantId);
    } else if (previousStock > threshold && body.stockQty <= threshold) {
      void mailerService
        .sendAdminLowStockAlertEmail({
          productId: body.productId,
          variantId: body.variantId,
          productName: existing.name,
          sku: targetVariant.sku,
          colour: targetVariant.colourName,
          currentStock: body.stockQty,
          threshold,
        })
        .catch(() => {});
    }
    if (body.stockQty <= threshold) {
      void notificationService.notifyStockAlert({
        productId: body.productId,
        productTitle: existing.name,
        variantId: body.variantId,
        sku: targetVariant.sku,
        stockQty: body.stockQty,
        threshold,
      });
    }

    emitStorefrontInvalidation("products");
    return {
      productId: body.productId,
      variantId: body.variantId,
      stockQty: body.stockQty,
    };
  },

  async updateLowStockThreshold(body: UpdateThresholdBody, ctx: AdminContext) {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      throw new AppError(503, "Database not connected", "DB_UNAVAILABLE");
    }

    const previous = await adminDashboardDao.getLowStockThreshold();
    await db
      .collection("settings")
      .updateOne(
        {},
        { $set: { lowStockThreshold: body.lowStockThreshold, updatedAt: new Date() } },
        { upsert: true }
      );

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "INVENTORY_THRESHOLD_UPDATE",
      entityType: "settings",
      entityId: "lowStockThreshold",
      before: { lowStockThreshold: previous },
      after: { lowStockThreshold: body.lowStockThreshold },
      ip: ctx.ip,
    });

    return { lowStockThreshold: body.lowStockThreshold };
  },
};
