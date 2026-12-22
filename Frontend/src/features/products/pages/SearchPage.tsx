import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import { getPublicProducts } from "../../shared/api/publicProducts.service";
import { getPublicCategories } from "../../shared/api/publicStore.service";
import { useDebouncedValue } from "../../shared/hooks/useDebounce";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { ProductCard } from "../../shared/components/ProductCard";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import type { FabricProduct } from "../types/product.types";

export function SearchPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const { wishlistIds, toggleWishlist, addToCart } = useStorefrontUi();
  const { showToast } = useToast();

  const initialQuery = searchParams.get("q") ?? "";
  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [categoryNames, setCategoryNames] = useState<string[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const viewState =
    searchParams.get("state") ?? (loadingProducts ? "loading" : loadError ? "error" : "ready");
  const [queryInput, setQueryInput] = useState(initialQuery);
  const debouncedQuery = useDebouncedValue(queryInput, 300);
  const [activeQuery, setActiveQuery] = useState(initialQuery);

  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (trimmed !== activeQuery) {
      setActiveQuery(trimmed);
      setSearchParams(trimmed ? { q: trimmed } : {}, { replace: true });
    }
  }, [debouncedQuery, activeQuery, setSearchParams]);

  useEffect(() => {
    let active = true;
    void getPublicCategories()
      .then((cats) => {
        if (active) {
          setCategoryNames(cats.map((cat) => cat.name.trim()).filter(Boolean));
        }
      })
      .catch(() => {
        if (active) {
          setCategoryNames([]);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setLoadError(false);
    void getPublicProducts(activeQuery.trim() ? { search: activeQuery.trim() } : false)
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
  }, [activeQuery]);

  const suggestedTerms = useMemo(() => {
    const seen = new Set<string>();
    const terms: string[] = [];
    const addTerm = (raw?: string) => {
      const val = (raw || "").trim();
      if (!val) return;
      const key = val.toLowerCase();
      if (!seen.has(key) && terms.length < 6) {
        seen.add(key);
        terms.push(val);
      }
    };
    categoryNames.forEach(addTerm);
    products.forEach((item) => {
      addTerm(item.weave);
      addTerm(item.category);
    });
    return terms;
  }, [categoryNames, products]);

  const results = useMemo(() => {
    const term = activeQuery.trim().toLowerCase();
    if (!term) {
      return products;
    }
    return products.filter((item) =>
      [
        item.name,
        item.category,
        item.weave,
        item.composition,
        item.origin,
        item.colorName,
        item.saleUnit,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [activeQuery, products]);

  const applyTerm = (nextTerm: string): void => {
    setQueryInput(nextTerm);
    setActiveQuery(nextTerm);
    setSearchParams(nextTerm ? { q: nextTerm } : {});
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    applyTerm(queryInput.trim());
  };

  return (
    <section aria-labelledby="search-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Archive Discovery</p>
          <h1 id="search-title" className="ic-page-title">
            Search Fabrics &amp; Weaves
          </h1>
          <p className="ic-card-subtitle">
            Search by textile name, craft cluster (Varanasi, Chanderi), colour, or sale unit.
          </p>
        </div>
      </header>

      <div className="ic-card" style={{ marginBottom: "var(--space-6)" }}>
        <form className="ic-search-bar-form" onSubmit={handleSubmit}>
          <div style={{ flex: 1 }}>
            <Input
              id="fabric-search-input"
              label="Search the Loom Archive"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search fabrics by weave, name, or colour"
            />
          </div>
          <Button type="submit" variant="primary">
            Search
          </Button>
          {activeQuery ? (
            <Button variant="secondary" onClick={() => applyTerm("")}>
              Clear
            </Button>
          ) : null}
        </form>

        {suggestedTerms.length > 0 ? (
          <div
            style={{
              marginTop: "var(--space-4)",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "var(--space-2)",
            }}
          >
            <span className="ic-helper">Popular searches:</span>
            {suggestedTerms.map((term) => (
              <button
                key={term}
                type="button"
                className={`ic-chip-btn ${
                  activeQuery.toLowerCase() === term.toLowerCase() ? "is-active" : ""
                }`}
                onClick={() => applyTerm(term)}
              >
                {term}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {viewState === "loading" ? (
        <Skeleton variant="card" count={3} />
      ) : viewState === "error" ? (
        <ErrorState
          title="Search temporarily unavailable"
          message="Please try your textile search again."
          onRetry={() => applyTerm("")}
        />
      ) : viewState === "empty" || results.length === 0 ? (
        <EmptyState
          eyebrow="Zero Matches"
          title={`No fabrics found for "${activeQuery}"`}
          description="Try searching by fabric type, weave, or reset to browse all textiles."
          actionLabel="Show All Fabrics"
          onAction={() => applyTerm("")}
        />
      ) : (
        <>
          <p className="ic-helper" style={{ marginBottom: "var(--space-4)" }}>
            {activeQuery
              ? `${results.length} matching ${results.length === 1 ? "textile" : "textiles"} for "${activeQuery}"`
              : `Showing all ${results.length} featured archive textiles`}
          </p>
          <div className="ic-catalog-grid">
            {results.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                wishlisted={wishlistIds.includes(product.id)}
                onToggleWishlist={(id) => {
                  const saved = toggleWishlist(id);
                  showToast(
                    saved
                      ? `${product.name} saved to wishlist.`
                      : `${product.name} removed from wishlist.`,
                    saved ? "success" : "info"
                  );
                }}
                actionSlot={
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={product.stockQuantity < product.minQuantity}
                    onClick={() => {
                      addToCart(product, product.minQuantity);
                      showToast(
                        `Added ${product.minQuantity} ${product.unitShort} of ${product.name} to bag.`,
                        "success"
                      );
                    }}
                  >
                    {product.stockQuantity < product.minQuantity
                      ? "Out of Stock"
                      : "Add to Bag"}
                  </Button>
                }
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
