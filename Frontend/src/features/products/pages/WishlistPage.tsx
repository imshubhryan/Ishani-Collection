import { useEffect, useState, type ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import { getPublicProducts } from "../../shared/api/publicProducts.service";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { ProductCard } from "../../shared/components/ProductCard";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import type { FabricProduct } from "../types/product.types";

export function WishlistPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    wishlistIds,
    toggleWishlist,
    removeFromWishlist,
    clearWishlist,
    addToCart,
  } = useStorefrontUi();
  const { showToast } = useToast();

  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setLoadError(false);
    void getPublicProducts()
      .then((items) => {
        if (active) {
          setProducts(items);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingProducts(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const viewState =
    searchParams.get("state") ?? (loadingProducts ? "loading" : loadError ? "error" : "ready");
  const savedProducts = products.filter((item) =>
    wishlistIds.includes(item.id)
  );

  return (
    <section aria-labelledby="wishlist-title">
      <header className="ic-page-head">
        <div>
          <h1 id="wishlist-title" className="ic-page-title">
            Saved Wishlist
          </h1>
          <p className="ic-card-subtitle">
            Compare weaves and move fabrics directly to your bag with their per-unit minimum cut.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
          <Badge variant="primary">{savedProducts.length} Saved</Badge>
          {savedProducts.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={clearWishlist}>
              Clear Saved
            </Button>
          ) : null}
        </div>
      </header>

      {viewState === "loading" ? (
        <Skeleton variant="card" count={3} />
      ) : viewState === "error" ? (
        <ErrorState
          title="Could not load wishlist"
          message="Please retry to restore your saved fabrics."
          onRetry={() => setSearchParams({})}
        />
      ) : viewState === "empty" || savedProducts.length === 0 ? (
        <EmptyState
          eyebrow="Wishlist Empty"
          title="No saved fabrics right now"
          description="Tap the heart icon on any silk, mulmul, or brocade card to compare weaves here."
          actionLabel="Explore Fabrics"
          actionTo="/shop"
        />
      ) : (
        <div className="ic-catalog-grid">
          {savedProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              wishlisted
              onToggleWishlist={(id) => {
                toggleWishlist(id);
                showToast(`${product.name} removed from wishlist.`, "info");
              }}
              actionSlot={
                <div style={{ display: "flex", gap: "var(--space-2)" }}>
                  <Button
                    variant="primary"
                    size="sm"
                    fullWidth
                    onClick={() => {
                      addToCart(product, product.minQuantity);
                      void removeFromWishlist(product.id);
                      showToast(
                        `${product.name} moved to your shopping bag.`,
                        "success"
                      );
                    }}
                  >
                    Move to Bag
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void removeFromWishlist(product.id)}
                    aria-label={`Remove ${product.name}`}
                  >
                    Remove
                  </Button>
                </div>
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
