import type { ISettings } from "../models/settings.model";

export const DEFAULT_SHIPPING_PROVIDER = "Shiprocket Lite";
export const DEFAULT_SHIPPING_FLAT_RATE_PAISE = 7900; // ₹79
export const DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE = 250000; // ₹2,500
export const DEFAULT_BASE_COURIER_COST_PAISE = 5000; // ₹50 planning assumption
export const PLATFORM_FEE_PAISE = 0; // Always ₹0
export const COD_SURCHARGE_PERCENT = 3; // 3% of (discounted product subtotal + shipping)

export interface ShippingCalculationInput {
  merchandiseSubtotalPaise: number;
  shippingFlatRatePaise?: number;
  freeShippingAbovePaise?: number;
  shippingProvider?: string;
  paymentMethod?: string;
}

export interface ShippingCalculationResult {
  merchandiseSubtotalPaise: number;
  shippingChargePaise: number;
  codCalculationBasePaise: number;
  codChargePaise: number;
  platformFeePaise: number;
  freeShippingThresholdPaise: number;
  shippingFlatRatePaise: number;
  isFreeShipping: boolean;
  remainingForFreeShippingPaise: number;
  shippingProvider: string;
}

function toNonNegativeIntPaise(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.round(value));
}

/**
 * Authoritative server-side shipping calculation in integer paise.
 * - Merchandise subtotal < threshold -> flat shipping charge (default ₹79 / 7900 paise)
 * - Merchandise subtotal >= threshold (or threshold === 0) -> free shipping (0 paise)
 * - Empty subtotal (<= 0) -> 0 paise
 * - Platform fee is always 0 paise (never added)
 * - Never includes shipping in the free-shipping threshold or double-charges GST
 */
export function calculateShippingBreakdown(
  input: ShippingCalculationInput
): ShippingCalculationResult {
  const merchandiseSubtotalPaise = Math.max(
    0,
    Math.round(Number.isFinite(input.merchandiseSubtotalPaise) ? input.merchandiseSubtotalPaise : 0)
  );
  const shippingFlatRatePaise = toNonNegativeIntPaise(
    input.shippingFlatRatePaise,
    DEFAULT_SHIPPING_FLAT_RATE_PAISE
  );
  const freeShippingThresholdPaise = toNonNegativeIntPaise(
    input.freeShippingAbovePaise,
    DEFAULT_FREE_SHIPPING_THRESHOLD_PAISE
  );
  const shippingProvider =
    typeof input.shippingProvider === "string" && input.shippingProvider.trim().length > 0
      ? input.shippingProvider.trim()
      : DEFAULT_SHIPPING_PROVIDER;

  if (merchandiseSubtotalPaise <= 0) {
    return {
      merchandiseSubtotalPaise: 0,
      shippingChargePaise: 0,
      codCalculationBasePaise: 0,
      codChargePaise: 0,
      platformFeePaise: PLATFORM_FEE_PAISE,
      freeShippingThresholdPaise,
      shippingFlatRatePaise,
      isFreeShipping: false,
      remainingForFreeShippingPaise: freeShippingThresholdPaise,
      shippingProvider,
    };
  }

  const isFreeShipping =
    freeShippingThresholdPaise === 0 ||
    merchandiseSubtotalPaise >= freeShippingThresholdPaise;

  const shippingChargePaise = isFreeShipping ? 0 : shippingFlatRatePaise;
  const isCod = (input.paymentMethod || "").trim().toLowerCase() === "cod";
  const codCalculationBasePaise = isCod
    ? merchandiseSubtotalPaise + shippingChargePaise
    : 0;
  // Applied once to (product subtotal + shipping), never recursively
  const codChargePaise =
    codCalculationBasePaise > 0
      ? Math.round((codCalculationBasePaise * COD_SURCHARGE_PERCENT) / 100)
      : 0;
  const remainingForFreeShippingPaise = isFreeShipping
    ? 0
    : Math.max(0, freeShippingThresholdPaise - merchandiseSubtotalPaise);

  return {
    merchandiseSubtotalPaise,
    shippingChargePaise,
    codCalculationBasePaise,
    codChargePaise,
    platformFeePaise: PLATFORM_FEE_PAISE,
    freeShippingThresholdPaise,
    shippingFlatRatePaise,
    isFreeShipping,
    remainingForFreeShippingPaise,
    shippingProvider,
  };
}

export function resolveShippingFromSettings(
  merchandiseSubtotalPaise: number,
  settings?: Pick<
    ISettings,
    "shippingFlatRatePaise" | "freeShippingAbovePaise" | "shippingProvider"
  > | null,
  paymentMethod?: string
): ShippingCalculationResult {
  return calculateShippingBreakdown({
    merchandiseSubtotalPaise,
    shippingFlatRatePaise: settings?.shippingFlatRatePaise,
    freeShippingAbovePaise: settings?.freeShippingAbovePaise,
    shippingProvider: settings?.shippingProvider,
    paymentMethod,
  });
}
