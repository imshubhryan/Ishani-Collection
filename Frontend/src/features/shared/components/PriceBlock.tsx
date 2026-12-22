import type { ReactElement } from "react";
import type { SaleUnit } from "../../products/types/product.types";
import { formatInr } from "../utils/formatCurrency";

export interface PriceBlockProps {
  priceInr: number;
  originalPriceInr?: number;
  saleLabel?: string;
  unit: SaleUnit;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function PriceBlock({
  priceInr,
  originalPriceInr,
  saleLabel,
  unit,
  size = "md",
  className,
}: PriceBlockProps): ReactElement {
  const showOriginal =
    typeof originalPriceInr === "number" && originalPriceInr > priceInr;

  return (
    <div
      className={[
        "ic-price-block",
        `ic-price-${size}`,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className={`ic-price-current ${showOriginal ? "is-sale" : ""}`}>
        {formatInr(priceInr)}
      </span>
      <span className="ic-price-unit">{unit}</span>
      {showOriginal ? (
        <span
          className="ic-price-original"
          aria-label={`Original price ${formatInr(originalPriceInr)}`}
        >
          {formatInr(originalPriceInr)}
        </span>
      ) : null}
      {showOriginal && saleLabel ? (
        <span className="ic-price-discount-badge">{saleLabel}</span>
      ) : null}
    </div>
  );
}
