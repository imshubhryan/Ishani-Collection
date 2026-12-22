import mongoose from "mongoose";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import {
  Product,
  type IProduct,
  type ProductDocument,
} from "../models/product.model";

export interface ProductListFilter {
  search?: string;
  category?: string;
  status: "all" | "active" | "hidden" | "archived";
  stock: "all" | "low" | "out";
  lowStockThreshold: number;
}

export interface InventoryListFilter {
  search?: string;
  stock: "all" | "low" | "out";
  lowStockThreshold: number;
}

export interface InventoryVariantRow {
  productId: string;
  productName: string;
  productSlug: string;
  saleUnit: string;
  isActive: boolean;
  variantId: string;
  colourName: string;
  colourHex: string;
  sku: string;
  stockQty: number;
}

export const productDao = {
  async findPaginated(
    filter: ProductListFilter,
    page: number,
    limit: number
  ): Promise<{ items: ProductDocument[]; total: number }> {
    const query: Record<string, unknown> = {};

    if (filter.status === "active") {
      query.isActive = true;
      query.isArchived = false;
    } else if (filter.status === "hidden") {
      query.isActive = false;
      query.isArchived = false;
    } else if (filter.status === "archived") {
      query.isArchived = true;
    }

    if (filter.category && mongoose.isValidObjectId(filter.category)) {
      query.category = new mongoose.Types.ObjectId(filter.category);
    }

    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { sku: { $regex: escaped, $options: "i" } },
        { "variants.sku": { $regex: escaped, $options: "i" } },
        { tags: { $regex: escaped, $options: "i" } },
      ];
    }

    if (filter.stock === "out") {
      query.variants = { $elemMatch: { stockQty: { $lte: 0 } } };
    } else if (filter.stock === "low") {
      query.variants = {
        $elemMatch: { stockQty: { $gt: 0, $lte: filter.lowStockThreshold } },
      };
    }

    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Product.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("category", "name slug")
        .populate("collections", "name slug"),
      Product.countDocuments(query),
    ]);

    return { items, total };
  },

  findById(id: string): Promise<ProductDocument | null> {
    return Product.findById(id)
      .populate("category", "name slug")
      .populate("collections", "name slug");
  },

  findBySlug(slug: string): Promise<ProductDocument | null> {
    return Product.findOne({ slug });
  },

  countByCategory(categoryId: string): Promise<number> {
    return Product.countDocuments({
      category: new mongoose.Types.ObjectId(categoryId),
    }).exec();
  },

  countByCollection(collectionId: string): Promise<number> {
    return Product.countDocuments({
      collections: new mongoose.Types.ObjectId(collectionId),
    }).exec();
  },

  create(
    data: Omit<IProduct, "createdAt" | "updatedAt">
  ): Promise<ProductDocument> {
    return Product.create(data);
  },

  updateById(
    id: string,
    updates: Record<string, unknown>
  ): Promise<ProductDocument | null> {
    return Product.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    )
      .populate("category", "name slug")
      .populate("collections", "name slug");
  },

  async bulkUpdate(
    ids: string[],
    updates: Record<string, unknown>
  ): Promise<number> {
    const objectIds = ids
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    if (objectIds.length === 0) {
      return 0;
    }

    const result = await Product.updateMany(
      { _id: { $in: objectIds } },
      { $set: updates }
    );
    return result.modifiedCount;
  },

  async findInventoryPaginated(
    filter: InventoryListFilter,
    page: number,
    limit: number
  ): Promise<{ items: InventoryVariantRow[]; total: number }> {
    const pipeline: mongoose.PipelineStage[] = [
      { $match: { isArchived: false } },
      { $unwind: "$variants" },
    ];

    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      pipeline.push({
        $match: {
          $or: [
            { name: { $regex: escaped, $options: "i" } },
            { "variants.sku": { $regex: escaped, $options: "i" } },
            { "variants.colourName": { $regex: escaped, $options: "i" } },
          ],
        },
      });
    }

    if (filter.stock === "out") {
      pipeline.push({ $match: { "variants.stockQty": { $lte: 0 } } });
    } else if (filter.stock === "low") {
      pipeline.push({
        $match: {
          "variants.stockQty": { $gt: 0, $lte: filter.lowStockThreshold },
        },
      });
    }

    const skip = (page - 1) * limit;

    const [result] = await Product.aggregate<{
      rows: Array<{
        _id: mongoose.Types.ObjectId;
        name: string;
        slug: string;
        saleUnit: string;
        isActive: boolean;
        variantId: mongoose.Types.ObjectId;
        colourName: string;
        colourHex: string;
        sku: string;
        stockQty: number;
      }>;
      totalCount: Array<{ count: number }>;
    }>([
      ...pipeline,
      { $sort: { "variants.stockQty": 1, name: 1 } },
      {
        $facet: {
          rows: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 1,
                name: 1,
                slug: 1,
                saleUnit: 1,
                isActive: 1,
                variantId: "$variants._id",
                colourName: "$variants.colourName",
                colourHex: "$variants.colourHex",
                sku: "$variants.sku",
                stockQty: "$variants.stockQty",
              },
            },
          ],
          totalCount: [{ $count: "count" }],
        },
      },
    ]);

    const rows = result?.rows ?? [];
    const total = result?.totalCount?.[0]?.count ?? 0;

    return {
      items: rows.map((row) => ({
        productId: row._id.toString(),
        productName: row.name,
        productSlug: row.slug,
        saleUnit: row.saleUnit,
        isActive: row.isActive,
        variantId: row.variantId.toString(),
        colourName: row.colourName,
        colourHex: row.colourHex,
        sku: row.sku,
        stockQty: row.stockQty,
      })),
      total,
    };
  },

  async updateVariantStock(
    productId: string,
    variantId: string,
    stockQty: number
  ): Promise<ProductDocument | null> {
    return Product.findOneAndUpdate(
      {
        _id: productId,
        "variants._id": variantId,
      },
      {
        $set: { "variants.$.stockQty": stockQty },
      },
      { new: true }
    );
  },

  async findPublicActive(opts?: {
    page?: number;
    limit?: number;
    search?: string;
    category?: string;
    collection?: string;
    minPricePaise?: number;
    maxPricePaise?: number;
    sort?: string;
  }): Promise<{ items: ProductDocument[]; total: number }> {
    const query: Record<string, unknown> = {
      isActive: true,
      isArchived: { $ne: true },
    };

    if (opts?.search) {
      const escaped = opts.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { description: { $regex: escaped, $options: "i" } },
        { tags: { $regex: escaped, $options: "i" } },
        { origin: { $regex: escaped, $options: "i" } },
      ];
    }

    if (opts?.category) {
      if (mongoose.isValidObjectId(opts.category)) {
        query.category = new mongoose.Types.ObjectId(opts.category);
      } else {
        const cat = await Category.findOne({
          slug: opts.category.trim().toLowerCase(),
          isActive: true,
        }).select("_id");
        if (!cat) {
          return { items: [], total: 0 };
        }
        query.category = cat._id;
      }
    }

    if (opts?.collection) {
      if (mongoose.isValidObjectId(opts.collection)) {
        query.collections = new mongoose.Types.ObjectId(opts.collection);
      } else {
        const col = await CollectionModel.findOne({
          slug: opts.collection.trim().toLowerCase(),
          isActive: true,
        }).select("_id");
        if (!col) {
          return { items: [], total: 0 };
        }
        query.collections = col._id;
      }
    }

    if (
      typeof opts?.minPricePaise === "number" ||
      typeof opts?.maxPricePaise === "number"
    ) {
      const priceRange: Record<string, number> = {};
      if (typeof opts.minPricePaise === "number") {
        priceRange.$gte = opts.minPricePaise;
      }
      if (typeof opts.maxPricePaise === "number") {
        priceRange.$lte = opts.maxPricePaise;
      }
      query.pricePaise = priceRange;
    }

    const sortSpec: Record<string, 1 | -1> =
      opts?.sort === "price-asc"
        ? { pricePaise: 1 }
        : opts?.sort === "price-desc"
          ? { pricePaise: -1 }
          : opts?.sort === "newest"
            ? { createdAt: -1 }
            : { isFeatured: -1, createdAt: -1 };

    const page = Math.max(opts?.page ?? 1, 1);
    const limit = Math.min(Math.max(opts?.limit ?? 60, 1), 100);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Product.find(query)
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .populate("category", "name slug")
        .populate("collections", "name slug"),
      Product.countDocuments(query),
    ]);

    return { items, total };
  },

  findPublicBySlug(slug: string): Promise<ProductDocument | null> {
    return Product.findOne({
      slug: slug.trim().toLowerCase(),
      isActive: true,
      isArchived: { $ne: true },
    })
      .populate("category", "name slug")
      .populate("collections", "name slug");
  },
};
