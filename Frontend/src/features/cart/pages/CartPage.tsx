import { useEffect, useState, type ReactElement } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  formatPaiseToInr,
  getPublicSettings,
} from "../../shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import {
  calculateRemainingForFreeShippingInr,
  calculateShippingInr,
} from "../../shared/utils/shipping";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { MediaImage } from "../../shared/components/MediaImage";
import { PriceBlock } from "../../shared/components/PriceBlock";
import { QuantityStepper } from "../../shared/components/QuantityStepper";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import {
  formatInr,
  formatQuantityWithUnit,
} from "../../shared/utils/formatCurrency";

export function CartPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    cartItems,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    revalidateCartPrices,
    toggleWishlist,
    wishlistIds,
  } = useStorefrontUi();
  const { showToast } = useToast();
  const [freeShippingPaise, setFreeShippingPaise] = useState<number | null>(null);
  const [shippingFlatPaise, setShippingFlatPaise] = useState<number | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<"loading" | "loaded" | "error">("loading");

  useEffect(() => {
    let active = true;
    setSettingsStatus("loading");
    void getPublicSettings()
      .then((s) => {
        if (active) {
          setFreeShippingPaise(s.freeShippingAbovePaise);
          setShippingFlatPaise(s.shippingFlatRatePaise);
          setSettingsStatus("loaded");
        }
      })
      .catch(() => {
        if (active) {
          setSettingsStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubSettings = subscribeStorefrontSync(["settings"], () => {
      void getPublicSettings(true)
        .then((s) => {
          if (active) {
            setFreeShippingPaise(s.freeShippingAbovePaise);
            setShippingFlatPaise(s.shippingFlatRatePaise);
            setSettingsStatus("loaded");
          }
        })
        .catch(() => undefined);
    });
    const unsubProducts = subscribeStorefrontSync(["products", "sales"], () => {
      if (cartItems.length === 0) return;
      void revalidateCartPrices()
        .then((changed) => {
          if (active && changed) {
            showToast("Bag pricing updated to reflect current store changes.", "info");
          }
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      unsubSettings();
      unsubProducts();
    };
  }, [cartItems.length, revalidateCartPrices, showToast]);

  useEffect(() => {
    if (cartItems.length === 0) return;
    let active = true;
    void revalidateCartPrices().then((changed) => {
      if (active && changed) {
        showToast(
          "Sale pricing in your bag was updated to reflect current active campaigns.",
          "info"
        );
      }
    });
    return () => {
      active = false;
    };
    // Revalidate once when opening the bag
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revalidateCartPrices, showToast]);

  const viewState = searchParams.get("state") ?? "ready";
  const subtotal = cartItems.reduce(
    (sum, item) => sum + Math.round(item.product.priceInr * item.quantity),
    0
  );
  const shipping =
    settingsStatus === "loaded" &&
    shippingFlatPaise !== null &&
    freeShippingPaise !== null
      ? calculateShippingInr(subtotal, shippingFlatPaise, freeShippingPaise)
      : 0;
  const remainingForFreeShipping =
    settingsStatus === "loaded" && freeShippingPaise !== null
      ? calculateRemainingForFreeShippingInr(subtotal, freeShippingPaise)
      : 0;
  const total = subtotal + shipping;

  return (
    <section aria-labelledby="cart-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Shopping Bag</p>
          <h1 id="cart-title" className="ic-page-title">
            Your Fabric Bag
          </h1>
          <p className="ic-card-subtitle">
            Verify cut lengths (per metre) and piece counts before checkout.{" "}
            {settingsStatus === "loaded" && freeShippingPaise !== null
              ? freeShippingPaise > 0
                ? `Free shipping over ${formatPaiseToInr(freeShippingPaise)}.`
                : "Complimentary Pan-India shipping."
              : "Shipping calculated at checkout."}
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
          <Badge variant="primary">
            {cartItems.length} {cartItems.length === 1 ? "Item" : "Items"}
          </Badge>
          {cartItems.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={clearCart}>
              Clear Bag
            </Button>
          ) : null}
        </div>
      </header>

      {viewState === "loading" ? (
        <Skeleton variant="cart" count={3} />
      ) : viewState === "error" ? (
        <ErrorState
          title="Could not load your shopping bag"
          message="Please retry to review your selected fabric lengths."
          onRetry={() => setSearchParams({})}
        />
      ) : viewState === "empty" || cartItems.length === 0 ? (
        <EmptyState
          eyebrow="Bag Empty"
          title="Your fabric bag is empty"
          description="Select an heirloom silk, organic mulmul, or handwoven dupatta to begin cutting."
          actionLabel="Explore Fabrics"
          actionTo="/shop"
        />
      ) : (
        <div className="ic-cart-layout">
          <div className="ic-cart-list">
            {cartItems.map(({ product, quantity }) => {
              const lineTotal = Math.round(product.priceInr * quantity);
              const isSaved = wishlistIds.includes(product.id);
              return (
                <article key={product.id} className="ic-cart-row">
                  <Link to={`/products/${product.slug}`} className="ic-cart-thumb-link">
                    <MediaImage
                      src={product.imageUrl}
                      alt={product.imageAlt}
                      className="ic-cart-thumb"
                      loading="lazy"
                    />
                  </Link>

                  <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
                    <div className="ic-row-between">
                      <div>
                        <p className="ic-product-weave">
                          {product.weave} &middot; {product.colorName} &middot; {product.widthLabel}
                        </p>
                        <h2
                          style={{
                            margin: 0,
                            fontFamily: "var(--font-serif)",
                            fontSize: "1.2rem",
                            fontWeight: 500,
                          }}
                        >
                          <Link
                            to={`/products/${product.slug}`}
                            className="ic-product-title-link"
                          >
                            {product.name}
                          </Link>
                        </h2>
                      </div>
                      <strong
                        style={{
                          fontSize: "var(--text-base)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {formatInr(lineTotal)}
                      </strong>
                    </div>

                    <PriceBlock
                      priceInr={product.priceInr}
                      originalPriceInr={product.originalPriceInr}
                      unit={product.saleUnit}
                      size="sm"
                    />

                    <div
                      className="ic-row-between"
                      style={{ marginTop: "var(--space-2)" }}
                    >
                      <div>
                        <span className="ic-helper" style={{ display: "block", marginBottom: "4px" }}>
                          Selected {product.unitShort === "m" ? "length" : "quantity"}:{" "}
                          <strong>{formatQuantityWithUnit(quantity, product.unitShort)}</strong>
                        </span>
                        <QuantityStepper
                          value={quantity}
                          onChange={(next) => updateCartQuantity(product.id, next)}
                          min={product.minQuantity}
                          max={product.stockQuantity}
                          step={product.stepQuantity}
                          unitShort={product.unitShort}
                          label={product.name}
                        />
                      </div>

                      <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                        {!isSaved ? (
                          <Button
                            variant="text"
                            size="sm"
                            onClick={() => {
                              toggleWishlist(product.id);
                              showToast(
                                `${product.name} saved to wishlist.`,
                                "success"
                              );
                            }}
                          >
                            Save for Later
                          </Button>
                        ) : null}
                        <Button
                          variant="text"
                          size="sm"
                          onClick={() => {
                            removeFromCart(product.id);
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <aside className="ic-summary-panel" aria-label="Order summary">
            <details className="ic-summary-collapse" open>
              <summary className="ic-summary-toggle">
                <span>Order Summary</span>
                <strong>{formatInr(total)}</strong>
              </summary>
              <div className="ic-summary-body">
                <div className="ic-summary-row">
                  <span>Fabric Subtotal</span>
                  <strong>{formatInr(subtotal)}</strong>
                </div>

                <div className="ic-summary-row">
                  <span>Shipping</span>
                  <strong>
                    {settingsStatus === "loading"
                      ? "Calculating..."
                      : settingsStatus === "error"
                        ? "Confirmed at checkout"
                        : shipping === 0
                          ? "FREE"
                          : formatInr(shipping)}
                  </strong>
                </div>

                {settingsStatus === "loaded" && freeShippingPaise !== null && freeShippingPaise > 0 ? (
                  <p className="ic-helper" style={{ margin: 0 }} data-testid="free-shipping-progress">
                    {remainingForFreeShipping > 0
                      ? `Add ${formatInr(remainingForFreeShipping)} more for free shipping.`
                      : `Free shipping unlocked (orders ${formatInr(Math.round(freeShippingPaise / 100))}+).`}
                  </p>
                ) : null}

                <div className="ic-summary-row ic-summary-total">
                  <span>Estimated Total</span>
                  <span>{formatInr(total)}</span>
                </div>

                <p className="ic-helper">
                  Each length is inspected over a backlit loom table prior to cutting.
                </p>
              </div>
            </details>

            <Button variant="primary" size="lg" fullWidth to="/checkout">
              Proceed to Checkout
            </Button>

            <Button variant="secondary" fullWidth to="/shop">
              Continue Shopping
            </Button>
          </aside>

          <div className="ic-pdp-sticky-bar ic-sticky-mobile-cta" aria-label="Mobile checkout bar">
            <div>
              <span className="ic-helper" style={{ display: "block" }}>
                Total ({cartItems.length} {cartItems.length === 1 ? "item" : "items"})
              </span>
              <strong style={{ fontSize: "var(--text-base)" }}>{formatInr(total)}</strong>
            </div>
            <Button variant="primary" size="md" to="/checkout">
              Proceed to Checkout
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
