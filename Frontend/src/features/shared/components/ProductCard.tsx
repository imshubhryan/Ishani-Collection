import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import type { FabricProduct } from "../../products/types/product.types";
import { AppIcon } from "./AppIcon";
import { MediaImage } from "./MediaImage";
import { PriceBlock } from "./PriceBlock";

export interface ProductCardProps {
  product: FabricProduct;
  wishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  actionSlot?: ReactElement;
}

export function ProductCard({
  product,
  wishlisted = false,
  onToggleWishlist,
  actionSlot,
}: ProductCardProps): ReactElement {
  const secondaryImageUrl = product.galleryUrls.find(
    (url) => typeof url === "string" && url.trim().length > 0 && url !== product.imageUrl
  );

  return (
    <article className="ic-product-card">
      <div className="ic-product-media-wrap">
        <Link
          to={`/products/${product.slug}`}
          className="ic-product-media-link"
          aria-label={`View ${product.name}`}
        >
          <MediaImage
            src={product.imageUrl}
            alt={product.imageAlt}
            className="ic-product-media ic-product-media-primary"
            loading="lazy"
            width={480}
            height={600}
          />
          {secondaryImageUrl ? (
            <MediaImage
              src={secondaryImageUrl}
              alt={`${product.name} detail view`}
              className="ic-product-media ic-product-media-secondary"
              loading="lazy"
              width={480}
              height={600}
            />
          ) : null}
        </Link>

        {onToggleWishlist ? (
          <button
            type="button"
            className={`ic-wishlist-toggle ${wishlisted ? "is-active" : ""}`}
            aria-label={
              wishlisted
                ? `Remove ${product.name} from wishlist`
                : `Save ${product.name} to wishlist`
            }
            aria-pressed={wishlisted}
            onClick={() => onToggleWishlist(product.id)}
          >
            <AppIcon name={wishlisted ? "heart-fill" : "heart-line"} size={16} />
          </button>
        ) : null}
      </div>

      <div className="ic-product-body">
        <div className="ic-product-head-row">
          <h3 className="ic-product-title">
            <Link to={`/products/${product.slug}`} className="ic-product-title-link">
              {product.name}
            </Link>
          </h3>

          <div className="ic-product-price-row">
            <PriceBlock
              priceInr={product.priceInr}
              originalPriceInr={product.originalPriceInr}
              saleLabel={product.saleLabel}
              unit={product.saleUnit}
              size="sm"
            />
          </div>
        </div>

        {actionSlot ? <div className="ic-product-action">{actionSlot}</div> : null}
      </div>
    </article>
  );
}
