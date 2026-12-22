import { NEUTRAL_MEDIA_PLACEHOLDER } from "../utils/mediaPlaceholder";
import type { FabricProduct, SaleUnit } from "../../products/types/product.types";
import { ApiError, apiRequest } from "./apiClient";
import { registerStorefrontCacheInvalidator } from "./storefrontSync";

interface RawPublicProduct {
  _id: string;
  slug: string;
  name: string;
  description?: string;
  category?: { name?: string; slug?: string } | string | null;
  collections?: Array<{ name?: string; slug?: string } | string>;
  workType?: string;
  composition?: string;
  width?: string;
  care?: string;
  origin?: string;
  saleUnit?: string;
  minOrderQty?: number;
  orderStep?: number;
  pricePaise?: number;
  mrpPaise?: number | null;
  isFeatured?: boolean;
  pricing?: {
    originalPrice: number;
    salePrice: number;
    discountType: "percentage" | "fixed" | null;
    discountValue: number;
    discountAmount: number;
    savingsPercent: number;
    campaignId?: string | null;
    campaignName?: string | null;
  };
  variants?: Array<{
    _id?: string;
    colourName?: string;
    colourHex?: string;
    stockQty?: number;
    images?: Array<{ url?: string }>;
  }>;
}

export interface PublicProductsQuery {
  force?: boolean;
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  collection?: string;
  minPricePaise?: number;
  maxPricePaise?: number;
  sort?: "featured" | "price-asc" | "price-desc" | "newest";
}

const mapCategoryLabel = (
  raw: RawPublicProduct["category"]
): { name: string; slug?: string } => {
  if (typeof raw === "object" && raw !== null && raw.name?.trim()) {
    return {
      name: raw.name.trim(),
      slug: raw.slug?.trim(),
    };
  }
  return { name: "Handloom" };
};

const mapOccasion = (
  collections?: RawPublicProduct["collections"]
): FabricProduct["occasion"] => {
  const names = (collections ?? [])
    .map((c) => (typeof c === "object" && c !== null ? c.name ?? "" : ""))
    .join(" ")
    .toLowerCase();
  if (names.includes("bridal") || names.includes("festive") || names.includes("wedding")) {
    return "Bridal & Festive";
  }
  if (names.includes("daywear") || names.includes("work")) {
    return "Daywear & Work";
  }
  return "Everyday Classic";
};

export function mapPublicProduct(raw: RawPublicProduct): FabricProduct {
  const primaryVariant = raw.variants?.[0];
  const isPerPiece = raw.saleUnit === "piece" || raw.saleUnit === "set";
  const saleUnit: SaleUnit = isPerPiece ? "per piece" : "per metre";
  const unitShort: "m" | "pc" = isPerPiece ? "pc" : "m";
  const basePricePaise = raw.pricePaise ?? 0;
  const activePricing =
    raw.pricing &&
    raw.pricing.discountAmount > 0 &&
    raw.pricing.salePrice < raw.pricing.originalPrice
      ? raw.pricing
      : null;

  const priceInr = Math.round(
    (activePricing ? activePricing.salePrice : basePricePaise) / 100
  );
  const originalPriceInr = activePricing
    ? Math.round(activePricing.originalPrice / 100)
    : typeof raw.mrpPaise === "number" && raw.mrpPaise > basePricePaise
      ? Math.round(raw.mrpPaise / 100)
      : undefined;
  const hasActiveSale = Boolean(activePricing);
  const saleLabel = activePricing
    ? activePricing.discountType === "percentage"
      ? `${activePricing.discountValue}% OFF`
      : activePricing.savingsPercent > 0
        ? `${activePricing.savingsPercent}% OFF`
        : `₹${Math.round(activePricing.discountAmount / 100)} OFF`
    : undefined;
  const saleCampaignName = activePricing?.campaignName ?? undefined;

  const variantImages = (raw.variants ?? [])
    .flatMap((v) => v.images ?? [])
    .map((img) => img.url)
    .filter((url): url is string => Boolean(url && url.trim()));
  const galleryUrls = variantImages.length > 0 ? variantImages : [NEUTRAL_MEDIA_PLACEHOLDER];

  const mappedVariants = (raw.variants ?? [])
    .filter((v): v is NonNullable<typeof v> & { _id: string } => Boolean(v?._id))
    .map((v) => ({
      id: v._id,
      colourName: v.colourName || "Natural",
      colourHex: v.colourHex || "#d2c8b8",
      stockQty: typeof v.stockQty === "number" ? v.stockQty : 0,
      imageUrls: (v.images ?? [])
        .map((img) => img.url)
        .filter((url): url is string => Boolean(url && url.trim())),
    }));

  const cat = mapCategoryLabel(raw.category);
  const collectionSlugs = (raw.collections ?? [])
    .map((c) => (typeof c === "object" && c !== null ? c.slug?.trim() : undefined))
    .filter((s): s is string => Boolean(s));

  return {
    id: raw._id,
    variantId: primaryVariant?._id,
    slug: raw.slug,
    name: raw.name,
    category: cat.name,
    categorySlug: cat.slug,
    collectionSlugs,
    weave: raw.workType || "Handloom",
    composition: raw.composition || "Pure Handloom",
    origin: raw.origin || "India",
    widthLabel: raw.width || '44"',
    saleUnit,
    unitShort,
    priceInr,
    originalPriceInr,
    hasActiveSale,
    saleLabel,
    saleCampaignName,
    minQuantity: raw.minOrderQty ?? 1,
    stepQuantity: raw.orderStep ?? (isPerPiece ? 1 : 0.5),
    stockQuantity: primaryVariant?.stockQty ?? 0,
    colorName: primaryVariant?.colourName || "Natural",
    occasion: mapOccasion(raw.collections),
    badge: raw.isFeatured ? "Featured" : undefined,
    imageUrl: galleryUrls[0],
    imageAlt: raw.name,
    galleryUrls,
    variants: mappedVariants.length > 0 ? mappedVariants : undefined,
    description: raw.description || "",
    careInstructions: raw.care || "Dry clean recommended.",
  };
}

const DEFAULT_PRODUCTS_CACHE_TTL_MS = 45_000;
let productsCacheTtlMs = DEFAULT_PRODUCTS_CACHE_TTL_MS;
let cachedProducts: FabricProduct[] | null = null;
let cachedProductsAt = 0;
let inFlightProducts: Promise<FabricProduct[]> | null = null;

export function setProductsCacheTtlForTests(ttlMs = DEFAULT_PRODUCTS_CACHE_TTL_MS): void {
  productsCacheTtlMs = ttlMs;
}

export function invalidatePublicProductsCache(): void {
  cachedProducts = null;
  cachedProductsAt = 0;
}

registerStorefrontCacheInvalidator("products", invalidatePublicProductsCache);
registerStorefrontCacheInvalidator("sales", invalidatePublicProductsCache);

export async function getPublicProducts(
  arg: boolean | PublicProductsQuery = false
): Promise<FabricProduct[]> {
  const opts: PublicProductsQuery = typeof arg === "boolean" ? { force: arg } : arg;
  const hasFilters = Boolean(
    opts.search ||
      opts.category ||
      opts.collection ||
      typeof opts.minPricePaise === "number" ||
      typeof opts.maxPricePaise === "number" ||
      (opts.sort && opts.sort !== "featured") ||
      (opts.page && opts.page > 1) ||
      opts.limit
  );

  if (
    !hasFilters &&
    !opts.force &&
    cachedProducts &&
    Date.now() - cachedProductsAt < productsCacheTtlMs
  ) {
    return cachedProducts;
  }
  if (!hasFilters && !opts.force && inFlightProducts) {
    return inFlightProducts;
  }

  const params = new URLSearchParams();
  if (opts.page) params.set("page", String(opts.page));
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.search) params.set("search", opts.search);
  if (opts.category) params.set("category", opts.category);
  if (opts.collection) params.set("collection", opts.collection);
  if (typeof opts.minPricePaise === "number") {
    params.set("minPricePaise", String(opts.minPricePaise));
  }
  if (typeof opts.maxPricePaise === "number") {
    params.set("maxPricePaise", String(opts.maxPricePaise));
  }
  if (opts.sort) params.set("sort", opts.sort);

  const qs = params.toString();
  const url = qs ? `/api/public/products?${qs}` : "/api/public/products";

  const request = apiRequest<{ items?: RawPublicProduct[] }>(url, { method: "GET" }).then(
    (res) => {
      const items = (res.items ?? []).map(mapPublicProduct);
      if (!hasFilters) {
        cachedProducts = items;
        cachedProductsAt = Date.now();
      }
      return items;
    }
  );

  if (!hasFilters) {
    inFlightProducts = request.finally(() => {
      inFlightProducts = null;
    });
    return inFlightProducts;
  }

  return request;
}

export async function getPublicSaleProducts(opts: {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  sort?: "featured" | "price-asc" | "price-desc" | "newest";
} = {}): Promise<{
  items: FabricProduct[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const params = new URLSearchParams();
  if (opts.page) params.set("page", String(opts.page));
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.search) params.set("search", opts.search);
  if (opts.category) params.set("category", opts.category);
  if (opts.sort) params.set("sort", opts.sort);

  const qs = params.toString();
  const res = await apiRequest<{
    items?: RawPublicProduct[];
    pagination?: { page: number; limit: number; total: number; totalPages: number };
  }>(qs ? `/api/public/sale-products?${qs}` : "/api/public/sale-products", {
    method: "GET",
  });

  return {
    items: (res.items ?? []).map(mapPublicProduct),
    pagination: res.pagination ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
}

const SALE_CAMPAIGNS_CHANGED_EVENT = "ishani:sale-campaigns-changed";
const SALE_CAMPAIGNS_CHANNEL = "ishani-sale-campaigns";

export function notifySaleCampaignsChanged(): void {
  invalidatePublicProductsCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SALE_CAMPAIGNS_CHANGED_EVENT));
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(SALE_CAMPAIGNS_CHANNEL);
      ch.postMessage({ type: "changed" });
      ch.close();
    } catch {
      // Ignore BroadcastChannel failures
    }
  }
}

export function subscribeSaleCampaignsChanged(listener: () => void): () => void {
  const onEvent = () => listener();
  if (typeof window !== "undefined") {
    window.addEventListener(SALE_CAMPAIGNS_CHANGED_EVENT, onEvent);
  }
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(SALE_CAMPAIGNS_CHANNEL);
      channel.onmessage = () => listener();
    } catch {
      channel = null;
    }
  }
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener(SALE_CAMPAIGNS_CHANGED_EVENT, onEvent);
    }
    if (channel) {
      channel.close();
    }
  };
}

export interface ActiveSaleCampaignSummary {
  _id: string;
  name: string;
  startsAt?: string;
  endsAt?: string;
}

export async function getActiveSaleStatus(): Promise<{
  hasActiveSale: boolean;
  activeCampaignCount: number;
  campaigns: ActiveSaleCampaignSummary[];
}> {
  const res = await apiRequest<{
    hasActiveSale?: boolean;
    activeCampaignCount?: number;
    campaigns?: ActiveSaleCampaignSummary[];
  }>("/api/public/sale-campaigns/active", { method: "GET" });
  return {
    hasActiveSale: Boolean(res.hasActiveSale),
    activeCampaignCount: res.activeCampaignCount ?? 0,
    campaigns: Array.isArray(res.campaigns) ? res.campaigns : [],
  };
}

export async function getPublicProductBySlug(
  slug: string
): Promise<FabricProduct | null> {
  try {
    const res = await apiRequest<{ product?: RawPublicProduct }>(
      `/api/public/products/${encodeURIComponent(slug)}`,
      { method: "GET" }
    );
    return res.product ? mapPublicProduct(res.product) : null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}
