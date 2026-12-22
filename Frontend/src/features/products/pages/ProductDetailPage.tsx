import { useEffect, useRef, useState, type ReactElement } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { formatPaiseToInr, getPublicSettings } from "../../shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import { AppIcon } from "../../shared/components/AppIcon";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { PriceBlock } from "../../shared/components/PriceBlock";
import { ProductCard } from "../../shared/components/ProductCard";
import { QuantityStepper } from "../../shared/components/QuantityStepper";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import {
  useDocumentTitle,
  useStructuredData,
} from "../../shared/hooks/useDocumentTitle";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import { formatInr, formatQuantityWithUnit } from "../../shared/utils/formatCurrency";
import {
  getPublicProductBySlug,
  getPublicProducts,
} from "../../shared/api/publicProducts.service";
import { ProductGallery } from "../components/ProductGallery";
import type { FabricProduct } from "../types/product.types";

function ProductDetailContent({
  product,
  relatedProducts,
}: {
  product: FabricProduct;
  relatedProducts: FabricProduct[];
}): ReactElement {
  const { wishlistIds, toggleWishlist, addToCart } = useStorefrontUi();
  const { showToast } = useToast();
  const navigate = useNavigate();

  useDocumentTitle(`${product.name} — Ishani Collection`, product.description);

  const productUrl = `${window.location.origin}/products/${product.slug}`;
  useStructuredData("product-schema", {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: product.galleryUrls,
    brand: {
      "@type": "Brand",
      name: "Ishani Collection",
    },
    offers: {
      "@type": "Offer",
      url: productUrl,
      priceCurrency: "INR",
      price: product.priceInr,
      availability:
        product.stockQuantity > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
    },
  });

  useStructuredData("product-breadcrumb", {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: `${window.location.origin}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Shop",
        item: `${window.location.origin}/shop`,
      },
      ...(product.category
        ? [
            {
              "@type": "ListItem",
              position: 3,
              name: product.category,
              item: `${window.location.origin}/shop?category=${encodeURIComponent(
                product.categorySlug || product.category
              )}`,
            },
          ]
        : []),
      {
        "@type": "ListItem",
        position: product.category ? 4 : 3,
        name: product.name,
        item: productUrl,
      },
    ],
  });

  const initialVariantIdx = (() => {
    if (!product.variants || product.variants.length === 0) return 0;
    const firstInStock = product.variants.findIndex((v) => v.stockQty >= product.minQuantity);
    return firstInStock >= 0 ? firstInStock : 0;
  })();

  const [selectedVariantIdx, setSelectedVariantIdx] = useState(initialVariantIdx);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [quantity, setQuantity] = useState<number>(product.minQuantity);
  const [addingToBag, setAddingToBag] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinResult, setPinResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [freeShippingPaise, setFreeShippingPaise] = useState<number | null>(null);
  const [showMobileStickyBar, setShowMobileStickyBar] = useState(false);

  const primaryCtaRef = useRef<HTMLDivElement | null>(null);
  const addLockTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void getPublicSettings()
      .then((s) => {
        if (active) {
          setFreeShippingPaise(s.freeShippingAbovePaise);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["settings"], () => {
      void getPublicSettings(true)
        .then((s) => {
          if (active) {
            setFreeShippingPaise(s.freeShippingAbovePaise);
          }
        })
        .catch(() => undefined);
    });
  }, []);

  useEffect(() => {
    const target = primaryCtaRef.current;
    if (!target || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowMobileStickyBar(!entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (addLockTimerRef.current !== null) {
        window.clearTimeout(addLockTimerRef.current);
      }
    };
  }, []);

  const activeVariant = product.variants?.[selectedVariantIdx];
  const effectiveProduct: FabricProduct = activeVariant
    ? {
        ...product,
        variantId: activeVariant.id,
        colorName: activeVariant.colourName,
        stockQuantity: activeVariant.stockQty,
        imageUrl: activeVariant.imageUrls[0] || product.imageUrl,
      }
    : product;

  const isOutOfStock = effectiveProduct.stockQuantity < product.minQuantity;

  const gallery =
    activeVariant && activeVariant.imageUrls.length > 0
      ? activeVariant.imageUrls
      : product.galleryUrls;
  const lineTotal = Math.round(product.priceInr * quantity);
  const isWishlisted = wishlistIds.includes(product.id);
  const related = relatedProducts.filter((item) => item.id !== product.id).slice(0, 4);

  const handleSelectVariant = (idx: number): void => {
    const nextVariant = product.variants?.[idx];
    if (!nextVariant || nextVariant.stockQty < product.minQuantity) {
      return;
    }
    setSelectedVariantIdx(idx);
    setSelectedImageIdx(0);
    setQuantity((prev) => Math.max(product.minQuantity, Math.min(nextVariant.stockQty, prev)));
  };

  const handleAdd = (): void => {
    if (isOutOfStock || addingToBag) return;
    setAddingToBag(true);
    addToCart(effectiveProduct, quantity);
    const label = `${formatQuantityWithUnit(quantity, product.unitShort)} of ${product.name}`;
    setAddedFeedback(`${label} added to your shopping bag.`);
    showToast(`${label} added to bag.`, "success");
    if (addLockTimerRef.current !== null) {
      window.clearTimeout(addLockTimerRef.current);
    }
    addLockTimerRef.current = window.setTimeout(() => {
      setAddingToBag(false);
    }, 350);
  };

  const handlePinCheck = (): void => {
    const trimmed = pinInput.trim();
    if (!/^[1-9][0-9]{5}$/.test(trimmed)) {
      setPinResult({
        ok: false,
        text: "Please enter a valid 6-digit Indian PIN code (e.g. 110001).",
      });
      return;
    }
    setPinResult({
      ok: true,
      text: `PIN ${trimmed} noted. Orders typically dispatch within 1–2 business days across India; final delivery timeline is confirmed at checkout.`,
    });
  };

  const specRows: Array<{ label: string; value: string }> = [
    ...(product.origin ? [{ label: "Origin Cluster", value: product.origin }] : []),
    ...(product.composition ? [{ label: "Composition", value: product.composition }] : []),
    ...(product.widthLabel ? [{ label: "Dimensions", value: product.widthLabel }] : []),
    ...(product.weave ? [{ label: "Craft & Weave", value: product.weave }] : []),
    { label: "Sale Unit", value: product.saleUnit },
    ...(effectiveProduct.colorName ? [{ label: "Colourway", value: effectiveProduct.colorName }] : []),
  ];

  const shippingPolicyText =
    freeShippingPaise === null
      ? "Pan-India insured dispatch."
      : freeShippingPaise > 0
        ? `Complimentary shipping on orders above ${formatPaiseToInr(freeShippingPaise)}.`
        : "Complimentary Pan-India shipping.";

  const eyebrowParts = [product.category, product.weave].filter(Boolean);

  return (
    <div className="ic-pdp-page-pad">
      <section className="ic-pdp-grid" aria-labelledby="pdp-title">
        <ProductGallery
          images={gallery}
          productName={product.name}
          selectedIndex={selectedImageIdx}
          onSelectIndex={setSelectedImageIdx}
        />

        <aside className="ic-pdp-summary">
          {/* 1. Breadcrumb */}
          <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb">
            <Link to="/">Home</Link>
            <span aria-hidden="true">/</span>
            <Link to="/shop">Shop</Link>
            {product.category ? (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  to={`/shop?category=${encodeURIComponent(
                    product.categorySlug || product.category
                  )}`}
                >
                  {product.category}
                </Link>
              </>
            ) : null}
            <span aria-hidden="true">/</span>
            <span aria-current="page">{product.name}</span>
          </nav>

          {/* 2. Category / Weave Kicker & 3. Title */}
          <header className="ic-pdp-head">
            {eyebrowParts.length > 0 ? (
              <p className="ic-pdp-kicker">{eyebrowParts.join(" · ")}</p>
            ) : null}
            <h1 id="pdp-title" className="ic-pdp-title">
              {product.name}
            </h1>
          </header>

          {/* 4-6. Authoritative Pricing & Sale Label */}
          <div className="ic-pdp-price-wrap">
            <PriceBlock
              priceInr={product.priceInr}
              originalPriceInr={product.originalPriceInr}
              saleLabel={product.saleLabel}
              unit={product.saleUnit}
              size="lg"
            />
            {product.hasActiveSale && product.saleCampaignName ? (
              <p className="ic-pdp-campaign-note">
                Part of <strong>{product.saleCampaignName}</strong>
              </p>
            ) : null}
          </div>

          {/* 7. Short Product Description */}
          {product.description ? (
            <p className="ic-pdp-description">{product.description}</p>
          ) : null}

          {/* 8. Variant / Colourway Selector */}
          {product.variants && product.variants.length > 0 ? (
            <div className="ic-pdp-variants" role="group" aria-label="Select colourway">
              <div className="ic-pdp-field-head">
                <span className="ic-pdp-field-label">Colourway</span>
                <span className="ic-pdp-field-value">{effectiveProduct.colorName}</span>
              </div>
              <div className="ic-pdp-variant-list">
                {product.variants.map((variant, idx) => {
                  const variantUnavailable = variant.stockQty < product.minQuantity;
                  const isSelected = idx === selectedVariantIdx;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      disabled={variantUnavailable}
                      className={`ic-pdp-variant-btn ${isSelected ? "is-selected" : ""} ${
                        variantUnavailable ? "is-unavailable" : ""
                      }`}
                      aria-pressed={isSelected}
                      aria-label={
                        variantUnavailable
                          ? `${variant.colourName} (Out of stock)`
                          : variant.colourName
                      }
                      onClick={() => handleSelectVariant(idx)}
                    >
                      <span
                        className="ic-pdp-variant-swatch"
                        style={{ backgroundColor: variant.colourHex }}
                        aria-hidden="true"
                      />
                      <span>{variant.colourName}</span>
                      {variantUnavailable ? (
                        <span className="ic-pdp-variant-oos">Out of stock</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* 9-10. Availability & Sale Unit */}
          <div className="ic-pdp-meta-strip">
            <span className={`ic-pdp-stock-pill ${isOutOfStock ? "is-out" : "is-in"}`}>
              <span className="ic-pdp-stock-dot" aria-hidden="true" />
              {isOutOfStock
                ? "Currently Out of Stock"
                : `In Stock · ${effectiveProduct.stockQuantity} ${product.unitShort} available`}
            </span>
            <span className="ic-pdp-unit-pill">Sold {product.saleUnit}</span>
          </div>

          {/* 11. Quantity Selector */}
          <div className="ic-pdp-qty-box">
            <div className="ic-pdp-field-head">
              <span className="ic-pdp-field-label">
                {product.unitShort === "m" ? "Select Cut Length" : "Select Quantity"}
              </span>
              <span className="ic-pdp-qty-rules">
                Min {product.minQuantity} {product.unitShort} · Step {product.stepQuantity}{" "}
                {product.unitShort}
              </span>
            </div>

            <div className="ic-pdp-qty-row">
              <QuantityStepper
                value={quantity}
                onChange={setQuantity}
                min={product.minQuantity}
                max={Math.max(product.minQuantity, effectiveProduct.stockQuantity)}
                step={product.stepQuantity}
                unitShort={product.unitShort}
                label={product.unitShort === "m" ? "Fabric length" : "Piece quantity"}
              />
              <div className="ic-pdp-line-total">
                <span className="ic-pdp-line-total-label">Line Total</span>
                <strong className="ic-pdp-line-total-val">{formatInr(lineTotal)}</strong>
              </div>
            </div>
          </div>

          {addedFeedback ? (
            <div className="ic-alert ic-alert-success" role="status">
              {addedFeedback}{" "}
              <Link to="/cart" className="ic-link">
                View Bag
              </Link>
            </div>
          ) : null}

          {/* 12-13. Add to Bag, Buy Now & Wishlist */}
          <div ref={primaryCtaRef} className="ic-pdp-cta-stack">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={isOutOfStock || addingToBag}
              loading={addingToBag}
              onClick={handleAdd}
            >
              {isOutOfStock
                ? "Out of Stock"
                : addingToBag
                  ? "Adding to Bag..."
                  : `Add ${formatQuantityWithUnit(quantity, product.unitShort)} to Bag — ${formatInr(lineTotal)}`}
            </Button>

            <div className="ic-pdp-secondary-actions">
              <Button
                variant="secondary"
                fullWidth
                disabled={isOutOfStock}
                onClick={() => {
                  if (isOutOfStock) return;
                  addToCart(effectiveProduct, quantity);
                  navigate("/checkout");
                }}
              >
                Buy Now
              </Button>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  const saved = toggleWishlist(product.id);
                  showToast(
                    saved
                      ? `${product.name} saved to wishlist.`
                      : `${product.name} removed from wishlist.`,
                    saved ? "success" : "info"
                  );
                }}
              >
                <AppIcon
                  name={isWishlisted ? "heart-fill" : "heart-line"}
                  size={16}
                />
                <span>{isWishlisted ? "Saved in Wishlist" : "Save to Wishlist"}</span>
              </Button>
            </div>
          </div>

          {/* 14-15. Delivery PIN Checker & Store Policy */}
          <div className="ic-pin-check-box">
            <label htmlFor="pdp-pin-input" className="ic-pdp-field-label">
              Delivery &amp; Dispatch Estimate
            </label>
            <div className="ic-pin-check-row">
              <input
                id="pdp-pin-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(event) => setPinInput(event.target.value)}
                placeholder="Enter your 6-digit PIN code"
                className="ic-pin-input"
              />
              <Button variant="secondary" size="sm" onClick={handlePinCheck}>
                Check
              </Button>
            </div>
            {pinResult ? (
              <p className={pinResult.ok ? "ic-pin-ok" : "ic-pin-err"} role="status">
                {pinResult.text}
              </p>
            ) : null}
            <p className="ic-pdp-policy-line">
              {shippingPolicyText} 7-day easy returns on uncut pieces; custom-cut metreage is
              final sale unless damaged.
            </p>
          </div>
        </aside>
      </section>

      {/* Below-the-fold Editorial Product Story & Specifications */}
      <section className="ic-pdp-story-band" aria-labelledby="pdp-story-title">
        <div className="ic-pdp-story-grid">
          <div className="ic-pdp-story-col">
            <p className="ic-eyebrow">Textile Provenance</p>
            <h2 id="pdp-story-title" className="ic-pdp-story-heading">
              Craftsmanship &amp; Care
            </h2>

            <div className="ic-pdp-accordions">
              {product.description ? (
                <details className="ic-pdp-accordion" open>
                  <summary className="ic-pdp-accordion-summary">
                    Product Story &amp; Weave
                  </summary>
                  <p className="ic-pdp-accordion-body">{product.description}</p>
                </details>
              ) : null}

              {product.careInstructions ? (
                <details className="ic-pdp-accordion" open>
                  <summary className="ic-pdp-accordion-summary">
                    Fabric Care &amp; Storage
                  </summary>
                  <p className="ic-pdp-accordion-body">{product.careInstructions}</p>
                </details>
              ) : null}

              <details className="ic-pdp-accordion">
                <summary className="ic-pdp-accordion-summary">
                  Shipping, Returns &amp; Support
                </summary>
                <p className="ic-pdp-accordion-body">
                  {shippingPolicyText} Orders typically dispatch within 1–2 business days.
                  7-day easy returns on uncut pieces and finished dupattas; custom-cut
                  metreage is final sale unless damaged.{" "}
                  <Link to="/contact" className="ic-link">
                    Contact Support
                  </Link>
                  .
                </p>
              </details>
            </div>
          </div>

          {specRows.length > 0 ? (
            <div className="ic-pdp-specs-col">
              <p className="ic-eyebrow">Technical Details</p>
              <h3 className="ic-pdp-specs-heading">Fabric Specifications</h3>
              <dl className="ic-pdp-spec-list">
                {specRows.map((row) => (
                  <div key={row.label} className="ic-pdp-spec-item">
                    <dt className="ic-pdp-spec-label">{row.label}</dt>
                    <dd className="ic-pdp-spec-val">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </section>

      {related.length > 0 ? (
        <section className="ic-section-band" aria-labelledby="related-fabrics-title">
          <div className="ic-section-head">
            <div>
              <p className="ic-eyebrow">Complementary Textiles</p>
              <h2 id="related-fabrics-title" className="ic-section-title">
                Pair With Other Weaves
              </h2>
            </div>
            <Button variant="text" to="/shop">
              Browse Shop &rarr;
            </Button>
          </div>

          <div className="ic-catalog-grid">
            {related.map((item) => (
              <ProductCard
                key={item.id}
                product={item}
                wishlisted={wishlistIds.includes(item.id)}
                onToggleWishlist={(id) => toggleWishlist(id)}
                actionSlot={
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={item.stockQuantity < item.minQuantity}
                    onClick={() => {
                      addToCart(item, item.minQuantity);
                      showToast(`Added ${item.name} to bag.`, "success");
                    }}
                  >
                    {item.stockQuantity < item.minQuantity ? "Out of Stock" : "Add to Bag"}
                  </Button>
                }
              />
            ))}
          </div>
        </section>
      ) : null}

      {showMobileStickyBar ? (
        <div className="ic-pdp-sticky-bar ic-sticky-mobile-cta" aria-label="Quick add bar">
          <div className="ic-pdp-sticky-info">
            <span className="ic-pdp-sticky-meta">
              {effectiveProduct.colorName ? `${effectiveProduct.colorName} · ` : ""}
              {formatQuantityWithUnit(quantity, product.unitShort)}
            </span>
            <strong className="ic-pdp-sticky-price">
              {isOutOfStock ? "Out of Stock" : formatInr(lineTotal)}
            </strong>
          </div>
          <Button
            variant="primary"
            size="md"
            disabled={isOutOfStock || addingToBag}
            onClick={handleAdd}
          >
            <AppIcon name="shopping-bag-3-line" size={18} />
            <span>{isOutOfStock ? "Out of Stock" : "Add to Bag"}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ProductDetailPage(): ReactElement {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [product, setProduct] = useState<FabricProduct | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<FabricProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    void Promise.all([
      slug ? getPublicProductBySlug(slug) : getPublicProducts().then((items) => items[0] ?? null),
      getPublicProducts(),
    ])
      .then(([found, all]) => {
        if (!active) return;
        setProduct(found);
        setRelatedProducts(all);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["products", "sales"], () => {
      void Promise.all([
        slug ? getPublicProductBySlug(slug) : getPublicProducts(true).then((items) => items[0] ?? null),
        getPublicProducts(true),
      ])
        .then(([found, all]) => {
          if (!active) return;
          setProduct(found);
          setRelatedProducts(all);
        })
        .catch(() => undefined);
    });
  }, [slug]);

  const viewState =
    searchParams.get("state") ?? (loading ? "loading" : loadError ? "error" : "ready");

  if (viewState === "loading") {
    return (
      <section aria-label="Loading fabric">
        <Skeleton variant="detail" />
      </section>
    );
  }

  if (viewState === "error") {
    return (
      <ErrorState
        title="Could not load fabric details"
        message="Unable to inspect weave specifications at the moment."
        onRetry={() => setSearchParams({})}
        homeFallback
      />
    );
  }

  if (viewState === "empty" || !product) {
    return (
      <EmptyState
        eyebrow="Not Found"
        title="That fabric is not in the archive"
        description="The requested loom bolt may have sold out or moved."
        actionLabel="Browse All Fabrics"
        actionTo="/shop"
      />
    );
  }

  return <ProductDetailContent key={product.id} product={product} relatedProducts={relatedProducts} />;
}
