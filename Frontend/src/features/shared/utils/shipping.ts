export const COD_SURCHARGE_PERCENT = 3;

export function calculateShippingPaise(
  discountedSubtotalPaise: number,
  shippingFlatRatePaise: number,
  freeShippingAbovePaise: number
): number {
  if (discountedSubtotalPaise <= 0) {
    return 0;
  }
  if (freeShippingAbovePaise === 0) {
    return 0;
  }
  return discountedSubtotalPaise >= freeShippingAbovePaise ? 0 : shippingFlatRatePaise;
}

export function calculateCodSurchargePaise(
  discountedSubtotalPaise: number,
  shippingPaise: number,
  paymentMethod: string
): { codBasePaise: number; codChargePaise: number } {
  if (discountedSubtotalPaise <= 0 || paymentMethod.trim().toLowerCase() !== "cod") {
    return { codBasePaise: 0, codChargePaise: 0 };
  }
  const codBasePaise = discountedSubtotalPaise + shippingPaise;
  const codChargePaise = Math.round((codBasePaise * COD_SURCHARGE_PERCENT) / 100);
  return { codBasePaise, codChargePaise };
}

export function calculateShippingInr(
  discountedSubtotalInr: number,
  shippingFlatRatePaise: number,
  freeShippingAbovePaise: number
): number {
  const shippingPaise = calculateShippingPaise(
    Math.round(discountedSubtotalInr * 100),
    shippingFlatRatePaise,
    freeShippingAbovePaise
  );
  return Math.round(shippingPaise / 100);
}

export function calculateRemainingForFreeShippingInr(
  discountedSubtotalInr: number,
  freeShippingAbovePaise: number
): number {
  if (freeShippingAbovePaise <= 0) {
    return 0;
  }
  const freeThresholdInr = Math.round(freeShippingAbovePaise / 100);
  const safeSubtotal = Math.max(0, Math.round(discountedSubtotalInr));
  return Math.max(0, freeThresholdInr - safeSubtotal);
}
