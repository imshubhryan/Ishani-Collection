import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type { AdminInventoryRow } from "../types/admin.types";

const STOCK_FILTER_OPTIONS = [
  { label: "All Stock Levels", value: "all" },
  { label: "Low Stock", value: "low" },
  { label: "Out of Stock", value: "out" },
] as const;

export function AdminInventoryPage(): ReactElement {
  const { showToast } = useToast();

  const [items, setItems] = useState<AdminInventoryRow[]>([]);
  const [thresholdInput, setThresholdInput] = useState("5");
  const [lowStockThreshold, setLowStockThreshold] = useState(5);
  const [savingThreshold, setSavingThreshold] = useState(false);

  const [draftStock, setDraftStock] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInventory = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getInventory({
        page,
        limit: 20,
        search: search || undefined,
        stock: stockFilter,
      });
      setItems(res.items);
      setLowStockThreshold(res.lowStockThreshold);
      setThresholdInput(String(res.lowStockThreshold));
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);

      const initialDrafts: Record<string, string> = {};
      for (const row of res.items) {
        initialDrafts[`${row.productId}:${row.variantId}`] = String(row.stockQty);
      }
      setDraftStock(initialDrafts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load inventory.");
    } finally {
      setLoading(false);
    }
  }, [page, search, stockFilter]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleThresholdSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsed = Number(thresholdInput);
    if (!Number.isInteger(parsed) || parsed < 0) {
      showToast("Threshold must be a non-negative whole number.", "error");
      return;
    }

    setSavingThreshold(true);
    try {
      const res = await adminService.updateLowStockThreshold(parsed);
      setLowStockThreshold(res.lowStockThreshold);
      showToast(`Low-stock threshold updated to ${res.lowStockThreshold}.`, "success");
      await loadInventory();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update threshold.", "error");
    } finally {
      setSavingThreshold(false);
    }
  };

  const handleInlineStockSave = async (row: AdminInventoryRow): Promise<void> => {
    const key = `${row.productId}:${row.variantId}`;
    const nextQty = Number(draftStock[key]);
    if (Number.isNaN(nextQty) || nextQty < 0) {
      showToast("Stock quantity cannot be negative.", "error");
      return;
    }

    setSavingKey(key);
    try {
      await adminService.updateStock({
        productId: row.productId,
        variantId: row.variantId,
        stockQty: nextQty,
      });
      invalidatePublicProductsCache();
      showToast(`Updated stock for ${row.sku} to ${nextQty}.`, "success");
      await loadInventory();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Stock update failed.", "error");
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <section aria-labelledby="admin-inventory-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Stock Control</p>
          <h1 id="admin-inventory-title" className="ic-page-title">
            Inventory ({total} Variants)
          </h1>
          <p className="ic-card-subtitle">
            Every stock update and threshold change is written to the Audit Log.
          </p>
        </div>

        <form
          style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-2)" }}
          onSubmit={(e) => void handleThresholdSave(e)}
        >
          <div style={{ width: "160px" }}>
            <Input
              id="inv-threshold"
              label="Low-Stock Threshold"
              type="number"
              min="0"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" size="sm" loading={savingThreshold}>
            {savingThreshold ? "Saving..." : "Set Threshold"}
          </Button>
        </form>
      </header>

      <div className="ic-card" style={{ marginBottom: "var(--space-5)" }}>
        <form
          className="ic-admin-filter-grid"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          <Input
            id="inv-search"
            label="Search Product / Variant SKU / Colour"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by product name or SKU"
          />

          <Select
            id="inv-stock-filter"
            label="Stock State"
            options={STOCK_FILTER_OPTIONS}
            value={stockFilter}
            onChange={(e) => {
              setPage(1);
              setStockFilter(e.target.value as "all" | "low" | "out");
            }}
          />

          <div style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchInput("");
                setSearch("");
                setStockFilter("all");
                setPage(1);
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      </div>

      {loading && items.length === 0 ? (
        <Skeleton variant="table" count={6} />
      ) : error ? (
        <ErrorState title="Could not load inventory" message={error} onRetry={() => void loadInventory()} />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="Inventory"
          title="No variants match this filter"
          description="Try switching back to All Stock Levels or resetting your search."
          actionLabel="Show All Variants"
          onAction={() => {
            setSearchInput("");
            setSearch("");
            setStockFilter("all");
            setPage(1);
          }}
        />
      ) : (
        <div className="ic-card">
          {loading ? (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <span className="ic-refresh-pill" aria-live="polite">Updating inventory...</span>
            </div>
          ) : null}
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Colour</th>
                  <th>SKU</th>
                  <th>Status</th>
                  <th>Stock Qty</th>
                  <th>Update</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const key = `${row.productId}:${row.variantId}`;
                  const isOut = row.stockQty <= 0;
                  const isLow = row.stockQty > 0 && row.stockQty <= lowStockThreshold;
                  return (
                    <tr key={key}>
                      <td data-label="Product">
                        <strong>{row.productName}</strong>
                      </td>
                      <td data-label="Colour">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                          <span
                            style={{
                              width: "14px",
                              height: "14px",
                              borderRadius: "9999px",
                              backgroundColor: row.colourHex,
                              border: "1px solid var(--color-border-strong)",
                            }}
                            aria-hidden="true"
                          />
                          {row.colourName}
                        </span>
                      </td>
                      <td data-label="SKU">
                        <code>{row.sku}</code>
                      </td>
                      <td data-label="Status">
                        {isOut ? (
                          <Badge variant="error">Out of Stock</Badge>
                        ) : isLow ? (
                          <Badge variant="warning">Low Stock</Badge>
                        ) : (
                          <Badge variant="success">In Stock</Badge>
                        )}
                      </td>
                      <td data-label="Stock Qty">
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            aria-label={`Stock for ${row.sku}`}
                            className="ic-input"
                            style={{ width: "92px", minHeight: "38px" }}
                            value={draftStock[key] ?? String(row.stockQty)}
                            onChange={(e) =>
                              setDraftStock((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                          />
                          <span className="ic-helper">{row.saleUnit}</span>
                        </div>
                      </td>
                      <td data-label="Update">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={savingKey === key}
                          onClick={() => void handleInlineStockSave(row)}
                        >
                          {savingKey === key ? "Saving..." : "Save"}
                        </Button>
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
    </section>
  );
}
