export type SaleUnit = "per metre" | "per piece";

export const OCCASION_FILTERS = [
  "All",
  "Bridal & Festive",
  "Daywear & Work",
  "Everyday Classic",
] as const;

export const SALE_UNIT_FILTERS = ["All", "per metre", "per piece"] as const;

export interface ProductVariantOption {
  id: string;
  colourName: string;
  colourHex: string;
  stockQty: number;
  imageUrls: string[];
}

export interface FabricProduct {
  id: string;
  variantId?: string;
  slug: string;
  name: string;
  category: string;
  categorySlug?: string;
  collectionSlugs?: string[];
  weave: string;
  composition: string;
  origin: string;
  widthLabel: string;
  saleUnit: SaleUnit;
  unitShort: "m" | "pc";
  priceInr: number;
  originalPriceInr?: number;
  hasActiveSale?: boolean;
  saleLabel?: string;
  saleCampaignName?: string;
  minQuantity: number;
  stepQuantity: number;
  stockQuantity: number;
  colorName: string;
  occasion: "Bridal & Festive" | "Daywear & Work" | "Everyday Classic";
  badge?: string;
  imageUrl: string;
  imageAlt: string;
  galleryUrls: string[];
  variants?: ProductVariantOption[];
  description: string;
  careInstructions: string;
}

export interface CartItem {
  product: FabricProduct;
  quantity: number;
}
