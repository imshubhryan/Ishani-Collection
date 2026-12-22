import { useCallback, useEffect, useState, type ReactElement } from "react";
import { getPublicCategories, type PublicCategory } from "../../shared/api/publicStore.service";
import { getPublicSaleProducts } from "../../shared/api/publicProducts.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { ProductCard } from "../../shared/components/ProductCard";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import { useToast } from "../../shared/state/toastContext";
import type { FabricProduct } from "../types/product.types";

type SaleSort = "featured" | "price-asc" | "price-desc" | "newest";

export function SalePage(): ReactElement {
  const { addToCart, wishlistIds, toggleWishlist } = useStorefrontUi();
  const { showToast } = useToast();

  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [sort, setSort] = useState<SaleSort>("featured");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSaleProducts = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [saleRes, cats] = await Promise.all([
        getPublicSaleProducts({
          page,
          limit: 16,
          category: selectedCategory || undefined,
          sort,
        }),
        getPublicCategories().catch((): PublicCategory[] => []),
      ]);
      setProducts(saleRes.items);
      setTotalPages(saleRes.pagination.totalPages);
      setCategories(cats);
    } catch {
      setError("Could not load sale items right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [page, selectedCategory, sort]);

  useEffect(() => {
    void loadSaleProducts();
  }, [loadSaleProducts]);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["products", "sales", "categories"], () => {
      void Promise.all([
        getPublicSaleProducts({
          page,
          limit: 16,
          category: selectedCategory || undefined,
          sort,
        }),
        getPublicCategories().catch((): PublicCategory[] => []),
      ])
        .then(([saleRes, cats]) => {
          if (!active) return;
          setProducts(saleRes.items);
          setTotalPages(saleRes.pagination.totalPages);
          setCategories(cats);
        })
        .catch(() => undefined);
    });
  }, [page, selectedCategory, sort]);

  return (
    <section aria-labelledby="sale-page-title" className="ic-page-section">
      <div className="ic-container">
        <header className="ic-page-head">
          <div>
            <p className="ic-eyebrow">Limited Seasonal Selection</p>
            <h1 id="sale-page-title" className="ic-page-title">
              The Sale Edit
            </h1>
            <p className="ic-card-subtitle">
              Discover selected pieces at special prices.
            </p>
          </div>

          <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
            {categories.length > 0 ? (
              <Select
                id="sale-category-filter"
                label="Category"
                value={selectedCategory}
                onChange={(e) => {
                  setPage(1);
                  setSelectedCategory(e.target.value);
                }}
                options={[
                  { label: "All Categories", value: "" },
                  ...categories.map((c) => ({ label: c.name, value: c.slug })),
                ]}
              />
            ) : null}
            <Select
              id="sale-sort-select"
              label="Sort"
              value={sort}
              onChange={(e) => {
                setPage(1);
                setSort(e.target.value as SaleSort);
              }}
              options={[
                { label: "Featured", value: "featured" },
                { label: "Price: Low to High", value: "price-asc" },
                { label: "Price: High to Low", value: "price-desc" },
                { label: "Newest", value: "newest" },
              ]}
            />
          </div>
        </header>

        {loading && products.length === 0 ? (
          <Skeleton variant="card" count={8} />
        ) : error ? (
          <ErrorState
            title="Could not load The Sale Edit"
            message={error}
            onRetry={() => void loadSaleProducts()}
          />
        ) : products.length === 0 ? (
          <EmptyState
            eyebrow="No Active Sale Items"
            title="No sale items are currently available"
            description="Explore our full handloom catalogue for new weaves and signature fabrics."
            actionLabel="Browse All Fabrics"
            actionTo="/shop"
          />
        ) : (
          <>
            <div className="ic-catalog-grid">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  wishlisted={wishlistIds.includes(product.id)}
                  onToggleWishlist={(id) => void toggleWishlist(id)}
                  actionSlot={
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      disabled={product.stockQuantity <= 0}
                      onClick={() => {
                        addToCart(product, product.minQuantity);
                        showToast(`${product.name} added to bag.`, "success");
                      }}
                    >
                      {product.stockQuantity <= 0 ? "Out of Stock" : "Add to Bag"}
                    </Button>
                  }
                />
              ))}
            </div>

            {totalPages > 1 ? (
              <div className="ic-row-between" style={{ marginTop: "var(--space-6)" }}>
                <span className="ic-helper">
                  Page {page} of {totalPages}
                </span>
                <div style={{ display: "flex", gap: "var(--space-2)" }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
