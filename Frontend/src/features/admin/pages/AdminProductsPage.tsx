import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { useDebouncedValue } from "../../shared/hooks/useDebounce";
import { AppIcon } from "../../shared/components/AppIcon";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type { AdminCategory, AdminProduct } from "../types/admin.types";

const STATUS_OPTIONS = [
  { label: "All Statuses", value: "all" },
  { label: "Active", value: "active" },
  { label: "Hidden", value: "hidden" },
  { label: "Archived", value: "archived" },
] as const;

const STOCK_OPTIONS = [
  { label: "All Stock Levels", value: "all" },
  { label: "Low Stock", value: "low" },
  { label: "Out of Stock", value: "out" },
] as const;

export function AdminProductsPage(): ReactElement {
  const { showToast } = useToast();

  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [lowStockThreshold, setLowStockThreshold] = useState(5);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "hidden" | "archived">("all");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  const [bulkLoading, setBulkLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AdminProduct | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<AdminProduct | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const busyIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const queryEpochRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markBusy = (id: string, busy: boolean): void => {
    if (busy) {
      busyIdsRef.current.add(id);
    } else {
      busyIdsRef.current.delete(id);
    }
    if (mountedRef.current) {
      setBusyIds(new Set(busyIdsRef.current));
    }
  };

  const loadCategories = useCallback(async (): Promise<void> => {
    try {
      const res = await adminService.getCategories();
      setCategories(res.items);
      if (res.items[0]) {
        setBulkCategoryId((prev) => prev || res.items[0]._id);
      }
    } catch {
      // Categories list failure is handled on product load if needed
    }
  }, []);

  const loadProducts = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getProducts({
        page,
        limit: 15,
        search: search || undefined,
        category: categoryFilter || undefined,
        status: statusFilter,
        stock: stockFilter,
      });
      setProducts(res.items);
      setLowStockThreshold(res.lowStockThreshold);
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load products.");
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryFilter, statusFilter, stockFilter]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const debouncedSearchInput = useDebouncedValue(searchInput, 300);

  useEffect(() => {
    const trimmed = debouncedSearchInput.trim();
    if (trimmed !== search) {
      setPage(1);
      setSearch(trimmed);
    }
  }, [debouncedSearchInput, search]);

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = (): void => {
    if (selectedIds.length === products.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(products.map((p) => p._id));
    }
  };

  const handleVisibility = async (product: AdminProduct): Promise<void> => {
    if (busyIdsRef.current.has(product._id)) {
      return;
    }
    const prevActive = product.isActive;
    const nextActive = !prevActive;
    const epochAtStart = queryEpochRef.current;

    markBusy(product._id, true);
    setProducts((prev) =>
      prev.map((p) => (p._id === product._id ? { ...p, isActive: nextActive } : p))
    );

    try {
      await adminService.toggleProductVisibility(product._id, nextActive);
      invalidatePublicProductsCache();
      if (!mountedRef.current) return;
      showToast(
        nextActive ? `${product.name} is now active.` : `${product.name} hidden.`,
        "success"
      );
      if (statusFilter === "active" || statusFilter === "hidden") {
        await loadProducts();
      }
    } catch (err) {
      if (mountedRef.current && queryEpochRef.current === epochAtStart) {
        setProducts((prev) =>
          prev.map((p) => (p._id === product._id ? { ...p, isActive: prevActive } : p))
        );
        showToast(err instanceof ApiError ? err.message : "Could not update visibility.", "error");
      }
    } finally {
      markBusy(product._id, false);
    }
  };

  const handleDuplicate = async (product: AdminProduct): Promise<void> => {
    if (busyIdsRef.current.has(product._id)) return;
    markBusy(product._id, true);
    try {
      await adminService.duplicateProduct(product._id);
      invalidatePublicProductsCache();
      if (!mountedRef.current) return;
      showToast(`Duplicated "${product.name}" as hidden draft.`, "success");
      await loadProducts();
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof ApiError ? err.message : "Could not duplicate product.", "error");
      }
    } finally {
      markBusy(product._id, false);
    }
  };

  const handleArchiveConfirm = async (): Promise<void> => {
    if (!archiveTarget || busyIdsRef.current.has(archiveTarget._id)) return;
    const target = archiveTarget;
    markBusy(target._id, true);
    try {
      const res = await adminService.deleteProduct(target._id);
      invalidatePublicProductsCache();
      if (!mountedRef.current) return;
      showToast(res.message || `"${target.name}" archived.`, "success");
      setArchiveTarget(null);
      await loadProducts();
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof ApiError ? err.message : "Could not delete product.", "error");
      }
    } finally {
      markBusy(target._id, false);
    }
  };

  const handleRestoreConfirm = async (): Promise<void> => {
    if (!restoreTarget || busyIdsRef.current.has(restoreTarget._id)) return;
    const target = restoreTarget;
    markBusy(target._id, true);
    try {
      const res = await adminService.restoreProduct(target._id);
      invalidatePublicProductsCache();
      if (!mountedRef.current) return;
      const statusLabel = res.product.isActive ? "Active" : "Hidden";
      showToast(`"${target.name}" restored (${statusLabel}).`, "success");
      setRestoreTarget(null);
      await loadProducts();
    } catch (err) {
      if (mountedRef.current) {
        showToast(err instanceof ApiError ? err.message : "Could not restore product.", "error");
      }
    } finally {
      markBusy(target._id, false);
    }
  };

  const handleBulk = async (action: "hide" | "show" | "change_category"): Promise<void> => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    try {
      const res = await adminService.bulkProductAction({
        ids: selectedIds,
        action,
        categoryId: action === "change_category" ? bulkCategoryId : undefined,
      });
      invalidatePublicProductsCache();
      showToast(`Updated ${res.modifiedCount} product(s).`, "success");
      await loadProducts();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Bulk action failed.", "error");
    } finally {
      setBulkLoading(false);
    }
  };

  const categoryOptions = [
    { label: "All Categories", value: "" },
    ...categories.map((cat) => ({ label: cat.name, value: cat._id })),
  ];

  return (
    <section aria-labelledby="admin-products-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Catalogue Management</p>
          <h1 id="admin-products-title" className="ic-page-title">
            Products ({total})
          </h1>
          <p className="ic-card-subtitle">
            Manage fabric bolts, piece pricing in rupees, variants, and visibility.
          </p>
        </div>

        <Button variant="primary" size="sm" to="/admin/products/new">
          <AppIcon name="add-line" size={16} />
          <span>New Product</span>
        </Button>
      </header>

      <div className="ic-admin-audit-tabs" role="tablist" aria-label="Product status filter">
        {STATUS_OPTIONS.map((opt) => (
          <Button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={statusFilter === opt.value}
            variant={statusFilter === opt.value ? "primary" : "secondary"}
            size="sm"
            onClick={() => {
              setPage(1);
              setStatusFilter(opt.value);
            }}
          >
            {opt.value === "all" ? "All Products" : opt.label}
          </Button>
        ))}
      </div>

      <div className="ic-card" style={{ marginBottom: "var(--space-5)" }}>
        <form className="ic-admin-filter-grid" onSubmit={handleSearchSubmit}>
          <Input
            id="prod-search"
            label="Search Name / SKU / Tag"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search products by name or SKU"
          />

          <Select
            id="prod-cat-filter"
            label="Category"
            options={categoryOptions}
            value={categoryFilter}
            onChange={(e) => {
              setPage(1);
              setCategoryFilter(e.target.value);
            }}
          />

          <Select
            id="prod-status-filter"
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as "all" | "active" | "hidden" | "archived");
            }}
          />

          <Select
            id="prod-stock-filter"
            label="Stock"
            options={STOCK_OPTIONS}
            value={stockFilter}
            onChange={(e) => {
              setPage(1);
              setStockFilter(e.target.value as "all" | "low" | "out");
            }}
          />

          <div style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Search
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchInput("");
                setSearch("");
                setCategoryFilter("");
                setStatusFilter("all");
                setStockFilter("all");
                setPage(1);
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      </div>

      {selectedIds.length > 0 ? (
        <div
          className="ic-card"
          style={{
            marginBottom: "var(--space-4)",
            backgroundColor: "var(--color-primary-tint)",
            borderColor: "var(--color-primary-border)",
          }}
        >
          <div className="ic-row-between">
            <strong>{selectedIds.length} product(s) selected</strong>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", alignItems: "center" }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={bulkLoading}
                onClick={() => void handleBulk("show")}
              >
                Bulk Show
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={bulkLoading}
                onClick={() => void handleBulk("hide")}
              >
                Bulk Hide
              </Button>
              {categories.length > 0 ? (
                <>
                  <div style={{ minWidth: "170px" }}>
                    <Select
                      id="bulk-cat-select"
                      aria-label="Target category"
                      options={categories.map((c) => ({ label: c.name, value: c._id }))}
                      value={bulkCategoryId}
                      onChange={(e) => setBulkCategoryId(e.target.value)}
                    />
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={bulkLoading || !bulkCategoryId}
                    onClick={() => void handleBulk("change_category")}
                  >
                    Move Category
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {loading && products.length === 0 ? (
        <Skeleton variant="table" count={6} />
      ) : error ? (
        <ErrorState title="Could not load products" message={error} onRetry={() => void loadProducts()} />
      ) : products.length === 0 ? (
        <EmptyState
          eyebrow="Catalogue"
          title="No products match your filters"
          description="Create a new fabric product or run the catalogue seed script."
          actionLabel="Create Product"
          actionTo="/admin/products/new"
        />
      ) : (
        <div className="ic-card">
          {loading ? (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <span className="ic-refresh-pill" aria-live="polite">Updating products...</span>
            </div>
          ) : null}
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all products"
                      checked={selectedIds.length === products.length && products.length > 0}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Price / Unit</th>
                  <th>Stock</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const totalStock = product.variants.reduce((sum, v) => sum + v.stockQty, 0);
                  const hasOut = product.variants.some((v) => v.stockQty <= 0);
                  const hasLow = product.variants.some(
                    (v) => v.stockQty > 0 && v.stockQty <= lowStockThreshold
                  );
                  const catName =
                    product.category &&
                    typeof product.category === "object" &&
                    "name" in product.category
                      ? product.category.name
                      : "—";

                  return (
                    <tr key={product._id}>
                      <td data-label="Select">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.name}`}
                          checked={selectedIds.includes(product._id)}
                          onChange={() => toggleSelect(product._id)}
                        />
                      </td>
                      <td data-label="Product">
                        <div>
                          <strong style={{ display: "block" }}>{product.name}</strong>
                          <span className="ic-helper">
                            {product.sku} &middot; {product.variants.length} variant(s)
                          </span>
                        </div>
                      </td>
                      <td data-label="Category">{catName}</td>
                      <td data-label="Price / Unit">
                        <strong>{formatPaiseToInr(product.pricePaise)}</strong>
                        <span className="ic-helper" style={{ display: "block" }}>
                          per {product.saleUnit}
                        </span>
                      </td>
                      <td data-label="Stock">
                        <Badge variant={hasOut ? "error" : hasLow ? "warning" : "success"}>
                          {totalStock} {product.saleUnit}
                        </Badge>
                      </td>
                      <td data-label="Status" className="ic-admin-status-cell">
                        {product.isArchived ? (
                          <Badge variant="error">Archived</Badge>
                        ) : product.isActive ? (
                          <Badge variant="success">Active</Badge>
                        ) : (
                          <Badge variant="warning">Hidden</Badge>
                        )}
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                          <Button
                            variant="secondary"
                            size="sm"
                            to={`/admin/products/${product._id}/edit`}
                          >
                            Edit
                          </Button>
                          {!product.isArchived ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busyIds.has(product._id)}
                              onClick={() => void handleVisibility(product)}
                            >
                              {product.isActive ? "Hide" : "Show"}
                            </Button>
                          ) : null}
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyIds.has(product._id)}
                            onClick={() => void handleDuplicate(product)}
                          >
                            Duplicate
                          </Button>
                          {!product.isArchived ? (
                            <Button
                              variant="text"
                              size="sm"
                              disabled={busyIds.has(product._id)}
                              onClick={() => setArchiveTarget(product)}
                            >
                              Delete
                            </Button>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busyIds.has(product._id)}
                              onClick={() => setRestoreTarget(product)}
                            >
                              Restore
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="ic-row-between" style={{ marginTop: "var(--space-5)" }}>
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
        </div>
      )}

      <ConfirmDialog
        open={archiveTarget !== null}
        title="Delete Product"
        description={
          archiveTarget
            ? `Delete (archive) "${archiveTarget.name}" (SKU: ${archiveTarget.sku})? It will be removed from the storefront and new purchases while preserving historical order records.`
            : undefined
        }
        confirmLabel={
          archiveTarget && busyIds.has(archiveTarget._id)
            ? "Deleting..."
            : "Delete Product"
        }
        confirmDisabled={Boolean(archiveTarget && busyIds.has(archiveTarget._id))}
        confirmLoading={Boolean(archiveTarget && busyIds.has(archiveTarget._id))}
        onConfirm={() => void handleArchiveConfirm()}
        onClose={() => {
          if (!archiveTarget || !busyIds.has(archiveTarget._id)) setArchiveTarget(null);
        }}
      />

      <ConfirmDialog
        open={restoreTarget !== null}
        title="Restore Product"
        description={
          restoreTarget
            ? `Restore "${restoreTarget.name}"? It will return to the products listing with its previous ${restoreTarget.isActive ? "Active" : "Hidden"} status preserved.`
            : undefined
        }
        confirmLabel={
          restoreTarget && busyIds.has(restoreTarget._id)
            ? "Restoring..."
            : "Restore Product"
        }
        confirmDisabled={Boolean(restoreTarget && busyIds.has(restoreTarget._id))}
        confirmLoading={Boolean(restoreTarget && busyIds.has(restoreTarget._id))}
        onConfirm={() => void handleRestoreConfirm()}
        onClose={() => {
          if (!restoreTarget || !busyIds.has(restoreTarget._id)) setRestoreTarget(null);
        }}
      />
    </section>
  );
}
