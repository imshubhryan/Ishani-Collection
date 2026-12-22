import { env } from "../config/env";
import { productDao } from "../dao/product.dao";
import { Category } from "../models/category.model";
import { Product, type IProduct, type ProductDocument } from "../models/product.model";
import { AppError } from "../types/common";
import type { PublicProductListQuery } from "../validators/public.validator";
import type { PublicSaleProductsQuery } from "../validators/saleCampaign.validator";
import {
  calculateCampaignPrice,
  doesCampaignTargetProduct,
  resolveEffectiveProductPricing,
  salePricingService,
  type ProductSalePricing,
} from "./salePricing.service";

export interface PublicProductVariant {
  _id: string;
  colourName: string;
  colourHex: string;
  sku: string;
  stockQty: number;
  images: Array<{ url: string }>;
}

export interface PublicProductDto {
  _id: string;
  slug: string;
  name: string;
  description: string;
  category: { _id: string; name: string; slug: string } | string | null;
  collections: Array<{ _id: string; name: string; slug: string } | string>;
  workType: string;
  composition: string;
  width: string;
  care: string;
  origin: string;
  saleUnit: IProduct["saleUnit"];
  minOrderQty: number;
  orderStep: number;
  pricePaise: number;
  mrpPaise: number | null;
  gstPercent: number;
  sku: string;
  isFeatured: boolean;
  tags: string[];
  variants: PublicProductVariant[];
  pricing: ProductSalePricing;
}

export const toPublicProduct = (
  doc: ProductDocument,
  pricing?: ProductSalePricing
): PublicProductDto => ({
  _id: doc._id.toString(),
  slug: doc.slug,
  name: doc.name,
  description: doc.description,
  category: doc.category as unknown as PublicProductDto["category"],
  collections: (doc.collections ?? []) as unknown as PublicProductDto["collections"],
  workType: doc.workType,
  composition: doc.composition,
  width: doc.width,
  care: doc.care,
  origin: doc.origin,
  saleUnit: doc.saleUnit,
  minOrderQty: doc.minOrderQty,
  orderStep: doc.orderStep,
  pricePaise: doc.pricePaise,
  mrpPaise: doc.mrpPaise ?? null,
  gstPercent: doc.gstPercent,
  sku: doc.sku,
  isFeatured: doc.isFeatured,
  tags: doc.tags ?? [],
  variants: (doc.variants ?? []).map((v) => ({
    _id: v._id.toString(),
    colourName: v.colourName,
    colourHex: v.colourHex,
    sku: v.sku,
    stockQty: v.stockQty,
    images: (v.images ?? []).map((img) => ({
      url: img.url,
    })),
  })),
  pricing:
    pricing ??
    resolveEffectiveProductPricing(doc, []),
});

export const publicProductService = {
  async listProducts(query: PublicProductListQuery) {
    const { items, total } = await productDao.findPublicActive({
      page: query.page,
      limit: query.limit,
      search: query.search,
      category: query.category,
      collection: query.collection,
      minPricePaise: query.minPricePaise,
      maxPricePaise: query.maxPricePaise,
      sort: query.sort,
    });

    const pricingMap = await salePricingService.resolvePricingForProducts(items);

    return {
      items: items.map((doc) => toPublicProduct(doc, pricingMap.get(doc._id.toString()))),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getProductBySlug(rawSlug: string): Promise<PublicProductDto> {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug || slug.length > 160 || !/^[a-z0-9-]+$/.test(slug)) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const product = await productDao.findPublicBySlug(slug);
    if (!product) {
      throw new AppError(404, "Product not found", "NOT_FOUND");
    }

    const pricing = await salePricingService.resolvePricingForSingleProduct(product);
    return toPublicProduct(product, pricing);
  },

  async listSaleProducts(query: PublicSaleProductsQuery) {
    const now = new Date();
    const activeCampaigns = await salePricingService.getActiveEligibleCampaigns(now);
    if (activeCampaigns.length === 0) {
      return {
        items: [],
        pagination: {
          page: query.page,
          limit: query.limit,
          total: 0,
          totalPages: 1,
        },
      };
    }

    const hasAllCampaign = activeCampaigns.some((c) => c.targetType === "all");
    const mongoFilter: Record<string, unknown> = {
      isActive: true,
      isArchived: { $ne: true },
    };

    if (!hasAllCampaign) {
      const orTargets: Array<Record<string, unknown>> = [];
      const productIds = activeCampaigns.flatMap((c) =>
        c.targetType === "products" ? c.productIds : []
      );
      const categoryIds = activeCampaigns.flatMap((c) =>
        c.targetType === "categories" ? c.categoryIds : []
      );
      const collectionIds = activeCampaigns.flatMap((c) =>
        c.targetType === "collections" ? c.collectionIds : []
      );
      if (productIds.length > 0) orTargets.push({ _id: { $in: productIds } });
      if (categoryIds.length > 0) orTargets.push({ category: { $in: categoryIds } });
      if (collectionIds.length > 0) orTargets.push({ collections: { $in: collectionIds } });

      if (orTargets.length === 0) {
        return {
          items: [],
          pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
        };
      }
      mongoFilter.$or = orTargets;
    }

    if (query.category) {
      const catDoc = await Category.findOne({
        slug: query.category.trim().toLowerCase(),
        isActive: true,
      })
        .select("_id")
        .exec();
      if (!catDoc) {
        return {
          items: [],
          pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
        };
      }
      mongoFilter.category = catDoc._id;
    }

    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      mongoFilter.$and = [
        {
          $or: [
            { name: { $regex: escaped, $options: "i" } },
            { tags: { $regex: escaped, $options: "i" } },
            { composition: { $regex: escaped, $options: "i" } },
          ],
        },
      ];
    }

    const matchingDocs = await Product.find(mongoFilter)
      .populate("category", "name slug")
      .populate("collections", "name slug")
      .exec();

    const discounted = matchingDocs
      .map((doc) => ({
        doc,
        pricing: resolveEffectiveProductPricing(doc, activeCampaigns),
      }))
      .filter((entry) => entry.pricing.discountAmount > 0);

    discounted.sort((a, b) => {
      if (query.sort === "price-asc") {
        return a.pricing.salePrice - b.pricing.salePrice;
      }
      if (query.sort === "price-desc") {
        return b.pricing.salePrice - a.pricing.salePrice;
      }
      if (query.sort === "newest") {
        return b.doc.createdAt.getTime() - a.doc.createdAt.getTime();
      }
      if (a.doc.isFeatured !== b.doc.isFeatured) {
        return a.doc.isFeatured ? -1 : 1;
      }
      return b.doc.createdAt.getTime() - a.doc.createdAt.getTime();
    });

    const total = discounted.length;
    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const skip = (query.page - 1) * query.limit;
    const pageItems = discounted
      .slice(skip, skip + query.limit)
      .map((entry) => toPublicProduct(entry.doc, entry.pricing));

    return {
      items: pageItems,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  },

  async getActiveSaleSummary() {
    const now = new Date();
    const campaigns = await salePricingService.getActiveEligibleCampaigns(now);
    if (campaigns.length === 0) {
      return { hasActiveSale: false, activeCampaignCount: 0, campaigns: [] };
    }

    const activeProducts = await Product.find({
      isActive: true,
      isArchived: { $ne: true },
    })
      .select("_id pricePaise saleUnit isActive isArchived category collections")
      .lean()
      .exec();

    const eligibleCampaigns = campaigns.filter((campaign) =>
      activeProducts.some((product) => {
        if (!doesCampaignTargetProduct(campaign, product)) {
          return false;
        }
        return calculateCampaignPrice(product.pricePaise, campaign).discountAmount > 0;
      })
    );

    return {
      hasActiveSale: eligibleCampaigns.length > 0,
      activeCampaignCount: eligibleCampaigns.length,
      campaigns: eligibleCampaigns.map((c) => ({
        _id: c._id.toString(),
        name: c.name,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
      })),
    };
  },

  async buildSitemapXml(siteUrl = env.CLIENT_URL): Promise<string> {
    const products = await Product.find({
      isActive: true,
      isArchived: { $ne: true },
    })
      .select("slug updatedAt")
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    return renderSitemapXml(siteUrl, products);
  },
};

const STATIC_PUBLIC_ROUTES: Array<{ path: string; changefreq: string; priority: string }> = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/shop", changefreq: "daily", priority: "0.9" },
  { path: "/about", changefreq: "monthly", priority: "0.6" },
  { path: "/contact", changefreq: "monthly", priority: "0.6" },
  { path: "/faq", changefreq: "monthly", priority: "0.6" },
  { path: "/shipping-policy", changefreq: "monthly", priority: "0.5" },
  { path: "/return-policy", changefreq: "monthly", priority: "0.5" },
  { path: "/privacy-policy", changefreq: "yearly", priority: "0.4" },
  { path: "/terms", changefreq: "yearly", priority: "0.4" },
];

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export const renderSitemapXml = (
  siteUrl: string,
  products: Array<{ slug: string; updatedAt?: Date | string | null }>
): string => {
  const base = siteUrl.replace(/\/+$/, "");
  const seen = new Set<string>();
  const urlNodes: string[] = [];

  for (const route of STATIC_PUBLIC_ROUTES) {
    const loc = `${base}${route.path}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    urlNodes.push(
      `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <changefreq>${route.changefreq}</changefreq>\n    <priority>${route.priority}</priority>\n  </url>`
    );
  }

  for (const prod of products) {
    const slug = prod.slug?.trim().toLowerCase();
    if (!slug) continue;
    const loc = `${base}/products/${encodeURIComponent(slug)}`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    const lastmodDate = prod.updatedAt ? new Date(prod.updatedAt) : null;
    const lastmodTag =
      lastmodDate && !Number.isNaN(lastmodDate.getTime())
        ? `\n    <lastmod>${lastmodDate.toISOString().slice(0, 10)}</lastmod>`
        : "";
    urlNodes.push(
      `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlNodes.join("\n")}\n</urlset>\n`;
};
