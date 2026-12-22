import { useCallback, useEffect, useState, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { accountService } from "../services/account.service";
import type { CustomerWishlistItem } from "../types/account.types";

export function WishlistSection(): ReactElement {
  const { showToast } = useToast();
  const { removeFromWishlist } = useStorefrontUi();

  const [items, setItems] = useState<CustomerWishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [removingIds, setRemovingIds] = useState<string[]>([]);

  const loadWishlist = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await accountService.listWishlist();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load wishlist.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWishlist();
  }, [loadWishlist]);

  const handleRemove = async (productId: string): Promise<void> => {
    if (removingIds.includes(productId)) {
      return;
    }
    setRemovingIds((prev) => [...prev, productId]);
    try {
      const removed = await removeFromWishlist(productId);
      if (removed) {
        setItems((prev) => prev.filter((item) => item.productId._id !== productId));
        showToast("Removed from saved wishlist.", "success");
      }
    } finally {
      setRemovingIds((prev) => prev.filter((id) => id !== productId));
    }
  };

  if (loading) {
    return <Skeleton variant="card" count={3} />;
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load wishlist"
        message={error}
        onRetry={() => void loadWishlist()}
      />
    );
  }

  return (
    <div className="ic-admin-stack">
      <div className="ic-card">
        <p className="ic-eyebrow">Saved Fabrics</p>
        <h2 className="ic-card-title">Wishlist ({items.length})</h2>
      </div>

      {items.length === 0 ? (
        <EmptyState
          eyebrow="Wishlist Empty"
          title="No saved fabrics yet"
          description="Save your favourite fabrics while browsing so you can revisit them anytime."
          actionLabel="Explore Fabrics"
          actionTo="/shop"
        />
      ) : (
        <div className="ic-admin-panels-grid">
          {items.map((item) => {
            const prod = item.productId;
            const thumb = prod.variants?.[0]?.images?.[0]?.url;
            return (
              <article key={item._id} className="ic-card ic-admin-stack" style={{ gap: "var(--space-3)" }}>
                {thumb ? (
                  <img
                    src={thumb}
                    alt={prod.name}
                    style={{
                      width: "100%",
                      height: "180px",
                      objectFit: "cover",
                      borderRadius: "var(--radius-sm)",
                    }}
                  />
                ) : null}
                <div>
                  <h3 className="ic-card-title">{prod.name}</h3>
                  <p className="ic-card-subtitle">
                    {formatPaiseToInr(prod.pricePaise)} per {prod.saleUnit}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "var(--space-2)", marginTop: "auto" }}>
                  <Button to={`/products/${prod.slug}`} variant="secondary" size="sm">
                    View Fabric
                  </Button>
                  <Button
                    variant="text"
                    size="sm"
                    loading={removingIds.includes(prod._id)}
                    disabled={removingIds.includes(prod._id)}
                    onClick={() => void handleRemove(prod._id)}
                  >
                    {removingIds.includes(prod._id) ? "Removing..." : "Remove"}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
