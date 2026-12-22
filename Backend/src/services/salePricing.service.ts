import type mongoose from "mongoose";
import { saleCampaignDao } from "../dao/saleCampaign.dao";
import type { IProduct, ProductDocument, SaleUnit } from "../models/product.model";
import type { SaleCampaignDocument, SaleDiscountType } from "../models/saleCampaign.model";

export interface ProductSalePricing {
  originalPrice: number;
  salePrice: number;
  discountType: SaleDiscountType | null;
  discountValue: number;
  discountAmount: number;
  savingsPercent: number;
  currency: "INR";
  saleUnit: string;
  campaignId: string | null;
  campaignName: string | null;
}

export interface CampaignEligibilityProduct {
  _id: mongoose.Types.ObjectId | string;
  pricePaise: number;
  saleUnit: SaleUnit;
  isActive: boolean;
  isArchived?: boolean;
  category: { _id?: mongoose.Types.ObjectId | string } | mongoose.Types.ObjectId | string | null;
  collections?: Array<{ _id?: mongoose.Types.ObjectId | string } | mongoose.Types.ObjectId | string>;
}

const formatSaleUnitLabel = (saleUnit: SaleUnit): string => {
  if (saleUnit === "piece" || saleUnit === "set") {
    return "per piece";
  }
  return "per metre";
};

const extractObjectIdString = (
  val: { _id?: mongoose.Types.ObjectId | string } | mongoose.Types.ObjectId | string | null | undefined
): string => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && "_id" in val && val._id) {
    return String(val._id);
  }
  return String(val);
};

export const isCampaignCurrentlyEligible = (
  campaign: Pick<SaleCampaignDocument, "status" | "isDeleted" | "startsAt" | "endsAt">,
  now: Date = new Date()
): boolean => {
  if (campaign.isDeleted) return false;
  if (campaign.status !== "active") return false;
  const started = !campaign.startsAt || campaign.startsAt <= now;
  const notEnded = !campaign.endsAt || now < campaign.endsAt;
  return started && notEnded;
};

export const doesCampaignTargetProduct = (
  campaign: Pick<
    SaleCampaignDocument,
    "targetType" | "productIds" | "categoryIds" | "collectionIds"
  >,
  product: CampaignEligibilityProduct
): boolean => {
  if (!product.isActive || product.isArchived) {
    return false;
  }

  if (campaign.targetType === "all") {
    return true;
  }

  const productIdStr = String(product._id);
  if (campaign.targetType === "products") {
    return (campaign.productIds ?? []).some((id) => String(id) === productIdStr);
  }

  if (campaign.targetType === "categories") {
    const catIdStr = extractObjectIdString(product.category);
    if (!catIdStr) return false;
    return (campaign.categoryIds ?? []).some((id) => String(id) === catIdStr);
  }

  if (campaign.targetType === "collections") {
    const productCols = new Set((product.collections ?? []).map((c) => extractObjectIdString(c)));
    return (campaign.collectionIds ?? []).some((id) => productCols.has(String(id)));
  }

  return false;
};

export const calculateCampaignPrice = (
  originalPricePaise: number,
  campaign: Pick<SaleCampaignDocument, "discountType" | "discountValue">
): {
  originalPrice: number;
  salePrice: number;
  discountAmount: number;
  savingsPercent: number;
} => {
  const originalPrice = Math.max(0, Math.round(originalPricePaise));
  if (originalPrice <= 0) {
    return { originalPrice: 0, salePrice: 0, discountAmount: 0, savingsPercent: 0 };
  }

  let discountAmount = 0;
  if (campaign.discountType === "percentage") {
    discountAmount = Math.round((originalPrice * campaign.discountValue) / 100);
  } else {
    discountAmount = Math.min(originalPrice, Math.round(campaign.discountValue));
  }

  discountAmount = Math.max(0, Math.min(originalPrice, discountAmount));
  const salePrice = Math.max(0, originalPrice - discountAmount);
  const savingsPercent =
    originalPrice > 0 ? Math.round((discountAmount / originalPrice) * 100) : 0;

  return {
    originalPrice,
    salePrice,
    discountAmount,
    savingsPercent,
  };
};

/**
 * Deterministic conflict resolution:
 * - Evaluates all eligible active campaigns matching the product.
 * - Selects the single campaign producing the lowest valid salePrice (< originalPrice).
 * - Tie-breaker on equal salePrice: earliest createdAt, then ascending _id.
 * - Never stacks discounts and never modifies base product.pricePaise.
 */
export const resolveEffectiveProductPricing = (
  product: CampaignEligibilityProduct,
  activeCampaigns: SaleCampaignDocument[],
  unitPriceOverridePaise?: number
): ProductSalePricing => {
  const basePrice = Math.max(0, Math.round(unitPriceOverridePaise ?? product.pricePaise));
  const saleUnit = formatSaleUnitLabel(product.saleUnit);

  let bestCampaign: SaleCampaignDocument | null = null;
  let bestCalc = {
    originalPrice: basePrice,
    salePrice: basePrice,
    discountAmount: 0,
    savingsPercent: 0,
  };

  const sortedCampaigns = [...activeCampaigns].sort((a, b) => {
    const tDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (tDiff !== 0) return tDiff;
    return String(a._id).localeCompare(String(b._id));
  });

  for (const campaign of sortedCampaigns) {
    if (!doesCampaignTargetProduct(campaign, product)) {
      continue;
    }
    const calc = calculateCampaignPrice(basePrice, campaign);
    if (calc.discountAmount <= 0 || calc.salePrice >= basePrice) {
      continue;
    }
    if (!bestCampaign || calc.salePrice < bestCalc.salePrice) {
      bestCampaign = campaign;
      bestCalc = calc;
    }
  }

  if (!bestCampaign) {
    return {
      originalPrice: basePrice,
      salePrice: basePrice,
      discountType: null,
      discountValue: 0,
      discountAmount: 0,
      savingsPercent: 0,
      currency: "INR",
      saleUnit,
      campaignId: null,
      campaignName: null,
    };
  }

  return {
    originalPrice: bestCalc.originalPrice,
    salePrice: bestCalc.salePrice,
    discountType: bestCampaign.discountType,
    discountValue: bestCampaign.discountValue,
    discountAmount: bestCalc.discountAmount,
    savingsPercent: bestCalc.savingsPercent,
    currency: "INR",
    saleUnit,
    campaignId: bestCampaign._id.toString(),
    campaignName: bestCampaign.name,
  };
};

export const salePricingService = {
  async getActiveEligibleCampaigns(now: Date = new Date()): Promise<SaleCampaignDocument[]> {
    return saleCampaignDao.findEligibleActive(now);
  },

  async resolvePricingForProducts(
    products: Array<ProductDocument | (IProduct & { _id: mongoose.Types.ObjectId })>,
    now: Date = new Date()
  ): Promise<Map<string, ProductSalePricing>> {
    const campaigns = await this.getActiveEligibleCampaigns(now);
    const result = new Map<string, ProductSalePricing>();
    for (const product of products) {
      const pricing = resolveEffectiveProductPricing(product, campaigns);
      result.set(String(product._id), pricing);
    }
    return result;
  },

  async resolvePricingForSingleProduct(
    product: ProductDocument | (IProduct & { _id: mongoose.Types.ObjectId }),
    now: Date = new Date(),
    unitPriceOverridePaise?: number
  ): Promise<ProductSalePricing> {
    const campaigns = await this.getActiveEligibleCampaigns(now);
    return resolveEffectiveProductPricing(product, campaigns, unitPriceOverridePaise);
  },
};
