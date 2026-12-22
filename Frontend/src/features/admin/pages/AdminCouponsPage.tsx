import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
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
import type { AdminCoupon, CouponType } from "../types/admin.types";

const toDateInputValue = (iso?: string): string => {
  if (!iso) return "";
  return iso.slice(0, 10);
};

export function AdminCouponsPage(): ReactElement {
  const { showToast } = useToast();

  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [isActiveFilter, setIsActiveFilter] = useState<"" | "true" | "false">("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCoupon | null>(null);

  const [code, setCode] = useState("");
  const [type, setType] = useState<CouponType>("percent");
  const [valueInput, setValueInput] = useState("10");
  const [maxDiscountRupees, setMaxDiscountRupees] = useState("");
  const [minOrderRupees, setMinOrderRupees] = useState("0");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [perUserLimit, setPerUserLimit] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCoupon | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadCoupons = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getCoupons({
        page,
        limit: 20,
        search: search || undefined,
        isActive: isActiveFilter || undefined,
      });
      setCoupons(res.items);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load coupons.");
    } finally {
      setLoading(false);
    }
  }, [page, search, isActiveFilter]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const openCreate = (): void => {
    setEditing(null);
    setCode("");
    setType("percent");
    setValueInput("10");
    setMaxDiscountRupees("");
    setMinOrderRupees("0");
    setStartsAt("");
    setEndsAt("");
    setUsageLimit("");
    setPerUserLimit("");
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (coupon: AdminCoupon): void => {
    setEditing(coupon);
    setCode(coupon.code);
    setType(coupon.type);
    setValueInput(
      coupon.type === "percent"
        ? String(coupon.value)
        : String(Math.round(coupon.value / 100))
    );
    setMaxDiscountRupees(
      coupon.maxDiscountPaise != null
        ? String(Math.round(coupon.maxDiscountPaise / 100))
        : ""
    );
    setMinOrderRupees(String(Math.round(coupon.minOrderPaise / 100)));
    setStartsAt(toDateInputValue(coupon.startsAt));
    setEndsAt(toDateInputValue(coupon.endsAt));
    setUsageLimit(coupon.usageLimit != null ? String(coupon.usageLimit) : "");
    setPerUserLimit(coupon.perUserLimit != null ? String(coupon.perUserLimit) : "");
    setIsActive(coupon.isActive);
    setModalOpen(true);
  };

  const handleSave = async (): Promise<void> => {
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length < 3) {
      showToast("Coupon code must be at least 3 characters.", "error");
      return;
    }

    const parsedValue = Number(valueInput);
    if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      showToast("Discount value must be greater than 0.", "error");
      return;
    }
    if (type === "percent" && parsedValue > 100) {
      showToast("Percentage discount cannot exceed 100%.", "error");
      return;
    }

    const minOrderNum = Number(minOrderRupees || "0");
    if (!Number.isFinite(minOrderNum) || minOrderNum < 0) {
      showToast("Minimum order amount must be 0 or greater.", "error");
      return;
    }

    const maxDiscNum = maxDiscountRupees.trim() ? Number(maxDiscountRupees) : null;
    if (maxDiscNum !== null && (!Number.isFinite(maxDiscNum) || maxDiscNum < 0)) {
      showToast("Max discount must be a valid non-negative number.", "error");
      return;
    }

    if (startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) {
      showToast("End date must be on or after start date.", "error");
      return;
    }

    const payload = {
      code: cleanCode,
      type,
      value: type === "percent" ? Math.round(parsedValue) : Math.round(parsedValue * 100),
      maxDiscountPaise: maxDiscNum !== null ? Math.round(maxDiscNum * 100) : null,
      minOrderPaise: Math.round(minOrderNum * 100),
      startsAt: startsAt ? new Date(`${startsAt}T00:00:00.000Z`).toISOString() : null,
      endsAt: endsAt ? new Date(`${endsAt}T23:59:59.999Z`).toISOString() : null,
      usageLimit: usageLimit.trim() ? Number(usageLimit) : null,
      perUserLimit: perUserLimit.trim() ? Number(perUserLimit) : null,
      isActive,
    };

    setSaving(true);
    try {
      if (editing) {
        await adminService.updateCoupon(editing._id, payload);
        showToast("Coupon updated.", "success");
      } else {
        await adminService.createCoupon(payload);
        showToast("Coupon created.", "success");
      }
      setModalOpen(false);
      await loadCoupons();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save coupon.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim().toUpperCase());
  };

  const handleDeleteConfirm = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await adminService.deleteCoupon(deleteTarget._id);
      showToast(res.message, "success");
      setDeleteTarget(null);
      setModalOpen(false);
      await loadCoupons();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not delete coupon.";
      setDeleteError(msg);
      showToast(msg, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="admin-coupons-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Promotions</p>
          <h1 id="admin-coupons-title" className="ic-page-title">
            Coupons
          </h1>
          <p className="ic-card-subtitle">
            Manage promotional discount codes and usage limits.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={openCreate}>
          + Create Coupon
        </Button>
      </header>

      <div className="ic-card">
        <form onSubmit={handleSearchSubmit} className="ic-admin-filter-grid">
          <Input
            id="coupon-search"
            label="Search Code"
            placeholder="Enter coupon code"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select
            id="coupon-status-filter"
            label="Status"
            value={isActiveFilter}
            onChange={(e) => {
              setPage(1);
              setIsActiveFilter(e.target.value as "" | "true" | "false");
            }}
            options={[
              { label: "All", value: "" },
              { label: "Active", value: "true" },
              { label: "Inactive", value: "false" },
            ]}
          />
          <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Apply
            </Button>
            {(search || isActiveFilter) && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setIsActiveFilter("");
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </form>
      </div>

      {loading && coupons.length === 0 ? (
        <Skeleton variant="table" count={5} />
      ) : error ? (
        <ErrorState
          title="Could not load coupons"
          message={error}
          onRetry={() => void loadCoupons()}
        />
      ) : coupons.length === 0 ? (
        <EmptyState
          title="No coupons found"
          description="Create a discount code to offer festive or first-order promotions."
          actionLabel="+ Create Coupon"
          onAction={openCreate}
        />
      ) : (
        <div className="ic-card">
          {loading ? (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <span className="ic-refresh-pill" aria-live="polite">Updating coupons...</span>
            </div>
          ) : null}
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Min Order</th>
                  <th>Usage</th>
                  <th>Validity</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {coupons.map((c) => (
                  <tr key={c._id}>
                    <td data-label="Code">
                      <strong>{c.code}</strong>
                    </td>
                    <td data-label="Discount">
                      {c.type === "percent" ? `${c.value}%` : formatPaiseToInr(c.value)}
                      {c.type === "percent" && c.maxDiscountPaise != null && (
                        <span className="ic-helper" style={{ marginLeft: "6px" }}>
                          (max {formatPaiseToInr(c.maxDiscountPaise)})
                        </span>
                      )}
                    </td>
                    <td data-label="Min Order">{formatPaiseToInr(c.minOrderPaise)}</td>
                    <td data-label="Usage">
                      {c.usedCount} / {c.usageLimit ?? "∞"}
                    </td>
                    <td data-label="Validity">
                      {c.startsAt ? new Date(c.startsAt).toLocaleDateString("en-IN") : "Any"} →{" "}
                      {c.endsAt ? new Date(c.endsAt).toLocaleDateString("en-IN") : "No expiry"}
                    </td>
                    <td data-label="Status">
                      <Badge variant={c.isActive ? "success" : "neutral"}>
                        {c.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                    <td data-label="Action">
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <Button variant="secondary" size="sm" onClick={() => openEdit(c)}>
                          Edit
                        </Button>
                        <Button
                          variant="text"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(c);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div
              className="ic-row-between"
              style={{
                marginTop: "var(--space-4)",
                paddingTop: "var(--space-4)",
                borderTop: "1px solid var(--color-border)",
              }}
            >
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
          )}
        </div>
      )}

      <ConfirmDialog
        open={modalOpen}
        title={editing ? `Edit ${editing.code}` : "Create Coupon"}
        confirmLabel={saving ? "Saving..." : "Save Coupon"}
        confirmDisabled={saving}
        confirmLoading={saving}
        onConfirm={() => void handleSave()}
        onClose={() => setModalOpen(false)}
      >
        <div className="ic-admin-stack" style={{ gap: "var(--space-3)" }}>
          <div className="ic-admin-filter-grid">
            <Input
              id="coupon-code"
              label="Coupon Code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Enter coupon code"
            />
            <Select
              id="coupon-type"
              label="Discount Type"
              value={type}
              onChange={(e) => setType(e.target.value as CouponType)}
              options={[
                { label: "Percentage (%)", value: "percent" },
                { label: "Flat Amount (INR)", value: "flat" },
              ]}
            />
          </div>
          <div className="ic-admin-filter-grid">
            <Input
              id="coupon-value"
              label={type === "percent" ? "Percentage (%)" : "Flat Discount (INR)"}
              type="number"
              min="1"
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
            />
            <Input
              id="coupon-max-discount"
              label="Max Discount (INR, optional)"
              type="number"
              min="0"
              value={maxDiscountRupees}
              onChange={(e) => setMaxDiscountRupees(e.target.value)}
              disabled={type === "flat"}
            />
          </div>
          <div className="ic-admin-filter-grid">
            <Input
              id="coupon-min-order"
              label="Min Order (INR)"
              type="number"
              min="0"
              value={minOrderRupees}
              onChange={(e) => setMinOrderRupees(e.target.value)}
            />
            <Input
              id="coupon-usage-limit"
              label="Global Limit"
              type="number"
              min="1"
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              placeholder="Leave blank for unlimited"
            />
            <Input
              id="coupon-per-user-limit"
              label="Per-User Limit"
              type="number"
              min="1"
              value={perUserLimit}
              onChange={(e) => setPerUserLimit(e.target.value)}
              placeholder="Leave blank for unlimited"
            />
          </div>
          <div className="ic-admin-filter-grid">
            <Input
              id="coupon-starts-at"
              label="Starts At (optional)"
              type="date"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            <Input
              id="coupon-ends-at"
              label="Ends At (optional)"
              type="date"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--text-sm)" }}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            Active (can be applied at checkout)
          </label>
          {editing ? (
            <div style={{ paddingTop: "var(--space-2)" }}>
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(editing);
                }}
              >
                Delete Coupon
              </Button>
            </div>
          ) : null}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Coupon"
        description={
          deleteTarget
            ? `Delete coupon "${deleteTarget.code}"? If this coupon has historical order usage, it will be deactivated instead of deleted to preserve order discounts and payment records.`
            : undefined
        }
        confirmLabel={deleting ? "Deleting..." : "Delete Coupon"}
        confirmDisabled={deleting}
        confirmLoading={deleting}
        onConfirm={() => void handleDeleteConfirm()}
        onClose={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        {deleteError ? (
          <div className="ic-alert ic-alert-error" role="alert">
            {deleteError}
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
