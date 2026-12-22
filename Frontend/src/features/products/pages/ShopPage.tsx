import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AppIcon } from "../../shared/components/AppIcon";
import { Button } from "../../shared/components/Button";
import { Chip } from "../../shared/components/Chip";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { ProductCard } from "../../shared/components/ProductCard";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import { getPublicProducts } from "../../shared/api/publicProducts.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import {
  useDocumentTitle,
  useStructuredData,
} from "../../shared/hooks/useDocumentTitle";
import { useFocusTrap } from "../../shared/hooks/useFocusTrap";
import {
  getPublicCategories,
  getPublicCollections,
  type PublicCategory,
  type PublicCollection,
} from "../../shared/api/publicStore.service";
import {
  OCCASION_FILTERS,
  SALE_UNIT_FILTERS,
  type FabricProduct,
} from "../types/product.types";

type SortKey = "featured" | "price-asc" | "price-desc" | "name-asc";

const SORT_OPTIONS = [
  { label: "Sort: Featured Archive", value: "featured" },
  { label: "Price: Low to High", value: "price-asc" },
  { label: "Price: High to Low", value: "price-desc" },
  { label: "Name: A to Z", value: "name-asc" },
] as const;

export function ShopPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const { wishlistIds, toggleWishlist, addToCart } = useStorefrontUi();
  const { showToast } = useToast();

  const [category, setCategory] = useState<string>(
    searchParams.get("category") ?? "All"
  );
  const [collectionSlug, setCollectionSlug] = useState<string>(
    searchParams.get("collection") ?? "All"
  );
  const [occasion, setOccasion] = useState<string>(
    searchParams.get("occasion") ?? "All"
  );
  const [saleUnit, setSaleUnit] = useState<string>("All");
  const [maxPrice, setMaxPrice] = useState<number>(8000);
  const [sortBy, setSortBy] = useState<SortKey>("featured");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [dbCategories, setDbCategories] = useState<PublicCategory[]>([]);
  const [dbCollections, setDbCollections] = useState<PublicCollection[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setCategory(searchParams.get("category") ?? "All");
    setCollectionSlug(searchParams.get("collection") ?? "All");
    setOccasion(searchParams.get("occasion") ?? "All");
  }, [searchParams]);

  const shopTitle =
    category !== "All"
      ? `${category} Fabrics — Ishani Collection`
      : occasion !== "All"
        ? `${occasion} Fabrics — Ishani Collection`
        : "Shop All Fabrics — Ishani Collection";
  const shopDesc =
    category !== "All"
      ? `Browse ${category} fabrics sold by the metre or piece at Ishani Collection.`
      : "Browse silk, cotton, georgette, organza, velvet, and embroidered women's fabrics by the metre or piece.";

  useDocumentTitle(shopTitle, shopDesc);
  useStructuredData("shop-breadcrumb", {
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
      ...(category !== "All"
        ? [
            {
              "@type": "ListItem",
              position: 3,
              name: category,
              item: `${window.location.origin}/shop?category=${encodeURIComponent(category)}`,
            },
          ]
        : []),
    ],
  });

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setLoadError(false);
    void Promise.all([
      getPublicProducts()
        .then((items) => {
          if (active) {
            setProducts(items);
          }
        })
        .catch(() => {
          if (active) {
            setLoadError(true);
          }
        }),
      getPublicCategories()
        .then((cats) => {
          if (active) setDbCategories(cats);
        })
        .catch(() => undefined),
      getPublicCollections()
        .then((cols) => {
          if (active) setDbCollections(cols);
        })
        .catch(() => undefined),
    ]).finally(() => {
      if (active) {
        setLoadingProducts(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubProducts = subscribeStorefrontSync(["products", "sales"], () => {
      void getPublicProducts(true)
        .then((items) => {
          if (active) setProducts(items);
        })
        .catch(() => undefined);
    });
    const unsubCategories = subscribeStorefrontSync(["categories"], () => {
      void getPublicCategories()
        .then((cats) => {
          if (active) setDbCategories(cats);
        })
        .catch(() => undefined);
    });
    const unsubCollections = subscribeStorefrontSync(["collections"], () => {
      void getPublicCollections()
        .then((cols) => {
          if (active) setDbCollections(cols);
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      unsubProducts();
      unsubCategories();
      unsubCollections();
    };
  }, []);

  const filterDrawerPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(drawerOpen, filterDrawerPanelRef, () => setDrawerOpen(false));

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  const viewState =
    searchParams.get("state") ?? (loadingProducts ? "loading" : loadError ? "error" : "ready");
  const queryTerm = (searchParams.get("q") ?? "").trim().toLowerCase();

  const filteredProducts = useMemo(() => {
    const matches = products.filter((item) => {
      if (
        category !== "All" &&
        item.category !== category &&
        item.categorySlug !== category
      ) {
        return false;
      }
      if (
        collectionSlug !== "All" &&
        !item.collectionSlugs?.includes(collectionSlug)
      ) {
        return false;
      }
      if (occasion !== "All" && item.occasion !== occasion) {
        return false;
      }
      if (saleUnit !== "All" && item.saleUnit !== saleUnit) {
        return false;
      }
      if (item.priceInr > maxPrice) {
        return false;
      }
      if (
        queryTerm &&
        ![
          item.name,
          item.category,
          item.weave,
          item.composition,
          item.origin,
          item.colorName,
        ]
          .join(" ")
          .toLowerCase()
          .includes(queryTerm)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...matches];
    if (sortBy === "price-asc") {
      sorted.sort((a, b) => a.priceInr - b.priceInr);
    } else if (sortBy === "price-desc") {
      sorted.sort((a, b) => b.priceInr - a.priceInr);
    } else if (sortBy === "name-asc") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    return sorted;
  }, [products, category, collectionSlug, occasion, saleUnit, maxPrice, sortBy, queryTerm]);

  const categoryOptions = useMemo(() => {
    const dynamic = dbCategories.map((c) => ({ label: c.name, value: c.slug }));
    return [{ label: "All", value: "All" }, ...dynamic];
  }, [dbCategories]);

  const collectionOptions = useMemo(() => {
    const dynamic = dbCollections.map((c) => ({ label: c.name, value: c.slug }));
    return [{ label: "All", value: "All" }, ...dynamic];
  }, [dbCollections]);

  const activeChips: Array<{ id: string; label: string; clear: () => void }> = [];
  if (category !== "All") {
    const matchedCat = dbCategories.find((c) => c.slug === category || c.name === category);
    activeChips.push({
      id: "cat",
      label: `Category: ${matchedCat?.name ?? category}`,
      clear: () => setCategory("All"),
    });
  }
  if (collectionSlug !== "All") {
    const matchedCol = dbCollections.find((c) => c.slug === collectionSlug);
    activeChips.push({
      id: "col",
      label: `Collection: ${matchedCol?.name ?? collectionSlug}`,
      clear: () => setCollectionSlug("All"),
    });
  }
  if (occasion !== "All") {
    activeChips.push({
      id: "occ",
      label: `Occasion: ${occasion}`,
      clear: () => setOccasion("All"),
    });
  }
  if (saleUnit !== "All") {
    activeChips.push({
      id: "unit",
      label: `Unit: ${saleUnit}`,
      clear: () => setSaleUnit("All"),
    });
  }
  if (maxPrice < 8000) {
    activeChips.push({
      id: "price",
      label: `Up to ₹${maxPrice.toLocaleString("en-IN")}`,
      clear: () => setMaxPrice(8000),
    });
  }

  const clearAllFilters = (): void => {
    setCategory("All");
    setCollectionSlug("All");
    setOccasion("All");
    setSaleUnit("All");
    setMaxPrice(8000);
    setSearchParams({});
  };

  const renderFilterControls = (): ReactElement => (
    <>
      <div className="ic-filter-group">
        <p className="ic-label">Fabric Category</p>
        {categoryOptions.map((opt) => (
          <label key={opt.value} className="ic-filter-option">
            <input
              type="radio"
              name="shop-category"
              checked={
                category === opt.value ||
                (opt.value !== "All" && category === opt.label)
              }
              onChange={() => setCategory(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>

      {dbCollections.length > 0 ? (
        <div className="ic-filter-group">
          <p className="ic-label">Collection</p>
          {collectionOptions.map((opt) => (
            <label key={opt.value} className="ic-filter-option">
              <input
                type="radio"
                name="shop-collection"
                checked={collectionSlug === opt.value}
                onChange={() => setCollectionSlug(opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      ) : null}

      <div className="ic-filter-group">
        <p className="ic-label">Occasion</p>
        {OCCASION_FILTERS.map((occ) => (
          <label key={occ} className="ic-filter-option">
            <input
              type="radio"
              name="shop-occasion"
              checked={occasion === occ}
              onChange={() => setOccasion(occ)}
            />
            <span>{occ}</span>
          </label>
        ))}
      </div>

      <div className="ic-filter-group">
        <p className="ic-label">Sold By Unit</p>
        {SALE_UNIT_FILTERS.map((unit) => (
          <label key={unit} className="ic-filter-option">
            <input
              type="radio"
              name="shop-unit"
              checked={saleUnit === unit}
              onChange={() => setSaleUnit(unit)}
            />
            <span>{unit}</span>
          </label>
        ))}
      </div>

      <div className="ic-filter-group">
        <label className="ic-label" htmlFor="shop-price-range">
          Max Rate: ₹{maxPrice.toLocaleString("en-IN")}
        </label>
        <input
          id="shop-price-range"
          type="range"
          min={1000}
          max={8000}
          step={500}
          value={maxPrice}
          onChange={(e) => setMaxPrice(Number(e.target.value))}
          style={{ width: "100%", accentColor: "var(--color-primary)" }}
        />
      </div>

      {activeChips.length > 0 ? (
        <Button variant="secondary" size="sm" fullWidth onClick={clearAllFilters}>
          Reset All Filters
        </Button>
      ) : null}
    </>
  );

  const activeCategoryLabel =
    category === "All"
      ? "The Fabric Archive"
      : categoryOptions.find((opt) => opt.value === category || opt.label === category)?.label ||
        category;

  return (
    <section aria-label="Shop Fabrics">
      <header className="ic-shop-editorial-head">
        <div className="ic-shop-editorial-head-left">
          <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb">
            <Link to="/">Home</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Shop</span>
          </nav>
          <h1 className="ic-shop-editorial-title">{activeCategoryLabel}</h1>
        </div>
        <p className="ic-shop-editorial-count">
          Showing {filteredProducts.length} of {products.length} curated fabrics
        </p>
      </header>

      <div className="ic-shop-mobile-bar">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
        >
          Filter Fabrics{activeChips.length > 0 ? ` (${activeChips.length})` : ""}
        </Button>

        <div className="ic-shop-sort-mobile">
          <Select
            id="shop-sort-mobile"
            aria-label="Sort fabrics"
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          />
        </div>
      </div>

      <div className="ic-shop-layout">
        <aside className="ic-filter-sidebar" aria-label="Fabric filters">
          {renderFilterControls()}
        </aside>

        <div>
          <div className="ic-shop-toolbar">
            <span className="ic-helper">
              Showing {filteredProducts.length} of {products.length} curated fabrics
            </span>
            <div className="ic-shop-toolbar-actions">
              <Button
                variant="secondary"
                size="sm"
                className="ic-shop-toolbar-filter-btn"
                onClick={() => setDrawerOpen(true)}
                aria-expanded={drawerOpen}
              >
                <AppIcon name="equalizer-line" size={16} />
                <span>Filter{activeChips.length > 0 ? ` (${activeChips.length})` : ""}</span>
              </Button>
              <div className="ic-shop-toolbar-sort">
                <Select
                  id="shop-sort-desktop"
                  aria-label="Sort fabrics"
                  options={SORT_OPTIONS}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                />
              </div>
            </div>
          </div>

          {activeChips.length > 0 ? (
            <div className="ic-active-chips" aria-label="Active filters">
              {activeChips.map((chip) => (
                <Chip
                  key={chip.id}
                  active
                  onRemove={chip.clear}
                  removeLabel={`Remove ${chip.label}`}
                >
                  {chip.label}
                </Chip>
              ))}
              <Button variant="text" size="sm" onClick={clearAllFilters}>
                Clear all
              </Button>
            </div>
          ) : null}

          {viewState === "loading" ? (
            <Skeleton variant="card" count={6} />
          ) : viewState === "error" ? (
            <ErrorState
              title="Catalogue temporarily unavailable"
              message="We could not refresh the fabric filters right now."
              onRetry={() => setSearchParams({})}
            />
          ) : viewState === "empty" || filteredProducts.length === 0 ? (
            <EmptyState
              eyebrow="No Matches"
              title="No fabrics match those filters"
              description="Try widening your maximum rate or clearing active weave filters."
              actionLabel="Clear All Filters"
              onAction={clearAllFilters}
            />
          ) : (
            <div className="ic-catalog-grid">
              {filteredProducts.map((product) => (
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
                          `Added ${product.minQuantity.toFixed(product.unitShort === "m" ? 1 : 0)} ${product.unitShort} to bag.`,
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
          )}
        </div>
      </div>

      {drawerOpen ? (
        <div
          className="ic-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Filter fabrics"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            ref={filterDrawerPanelRef}
            tabIndex={-1}
            className="ic-drawer-panel ic-bottom-sheet-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ic-row-between">
              <h2 className="ic-card-title" style={{ margin: 0 }}>
                Filter Fabrics
              </h2>
              <Button variant="text" size="sm" onClick={() => setDrawerOpen(false)}>
                Close
              </Button>
            </div>
            <div className="ic-bottom-sheet-scroll">{renderFilterControls()}</div>
            <div className="ic-bottom-sheet-actions">
              <Button
                variant="secondary"
                onClick={() => {
                  clearAllFilters();
                }}
              >
                Reset
              </Button>
              <Button
                variant="primary"
                onClick={() => setDrawerOpen(false)}
              >
                Apply ({filteredProducts.length})
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
