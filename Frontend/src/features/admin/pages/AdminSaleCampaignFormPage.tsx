import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useUnsavedChangesGuard } from "../../shared/hooks/useUnsavedChangesGuard";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type {
  AdminCategory,
  AdminCollection,
  AdminProduct,
  SaleDiscountType,
  SaleTargetType,
} from "../types/admin.types";

const toDateTimeInput = (iso?: string): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function AdminSaleCampaignFormPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [discountType, setDiscountType] = useState<SaleDiscountType>("percentage");
  const [discountValueInput, setDiscountValueInput] = useState("15");
  const [targetType, setTargetType] = useState<SaleTargetType>("products");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>([]);
  const [startsAt, setStartsAt] = useState(() => toDateTimeInput(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState(() =>
    toDateTimeInput(new Date(Date.now() + 7 * 86400_000).toISOString())
  );
  const [status, setStatus] = useState<"draft" | "scheduled" | "active" | "inactive">("draft");

  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [collections, setCollections] = useState<AdminCollection[]>([]);
  const [productSearch, setProductSearch] = useState("");

  const [baselineSnapshot, setBaselineSnapshot] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        description,
        discountType,
        discountValueInput,
        targetType,
        selectedProductIds,
        selectedCategoryIds,
        selectedCollectionIds,
        startsAt,
        endsAt,
        status,
      }),
    [
      name,
      description,
      discountType,
      discountValueInput,
      targetType,
      selectedProductIds,
      selectedCategoryIds,
      selectedCollectionIds,
      startsAt,
      endsAt,
      status,
    ]
  );

  const isDirty = !loading && baselineSnapshot !== null && currentSnapshot !== baselineSnapshot;
  const navBlocker = useUnsavedChangesGuard(isDirty);

  const loadData = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const [prodRes, catRes, colRes, campRes] = await Promise.all([
        adminService.getProducts({ page: 1, limit: 100, status: "active" }),
        adminService.getCategories(),
        adminService.getCollections(),
        id ? adminService.getSaleCampaign(id) : Promise.resolve(null),
      ]);
      setProducts(prodRes.items);
      setCategories(catRes.items);
      setCollections(colRes.items);

      if (campRes?.campaign) {
        const c = campRes.campaign;
        setName(c.name);
        setDescription(c.description);
        setDiscountType(c.discountType);
        setDiscountValueInput(
          c.discountType === "percentage"
            ? String(c.discountValue)
            : String(Math.round(c.discountValue / 100))
        );
        setTargetType(c.targetType);
        setSelectedProductIds(c.productIds);
        setSelectedCategoryIds(c.categoryIds);
        setSelectedCollectionIds(c.collectionIds);
        setStartsAt(toDateTimeInput(c.startsAt));
        setEndsAt(toDateTimeInput(c.endsAt));
        const loadedDiscount =
          c.discountType === "percentage"
            ? String(c.discountValue)
            : String(c.discountValue / 100);
        const loadedStart = toDateTimeInput(c.startsAt);
        const loadedEnd = toDateTimeInput(c.endsAt);
        const loadedStatus = c.status === "expired" ? "inactive" : c.status;
        setStatus(loadedStatus);
        setBaselineSnapshot(
          JSON.stringify({
            name: c.name,
            description: c.description || "",
            discountType: c.discountType,
            discountValueInput: loadedDiscount,
            targetType: c.targetType,
            selectedProductIds: c.productIds,
            selectedCategoryIds: c.categoryIds,
            selectedCollectionIds: c.collectionIds,
            startsAt: loadedStart,
            endsAt: loadedEnd,
            status: loadedStatus,
          })
        );
      } else {
        setBaselineSnapshot(
          JSON.stringify({
            name: "",
            description: "",
            discountType: "percentage",
            discountValueInput: "15",
            targetType: "products",
            selectedProductIds: [],
            selectedCategoryIds: [],
            selectedCollectionIds: [],
            startsAt,
            endsAt,
            status: "draft",
          })
        );
      }
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load campaign editor.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const affectedPreview = useMemo(() => {
    const rawVal = Number(discountValueInput);
    const valPaiseOrPct =
      discountType === "percentage" ? Math.round(rawVal) : Math.round(rawVal * 100);

    const matched = products.filter((p) => {
      if (targetType === "all") return true;
      if (targetType === "products") return selectedProductIds.includes(p._id);
      if (targetType === "categories") {
        const catId = typeof p.category === "string" ? p.category : p.category?._id;
        return Boolean(catId && selectedCategoryIds.includes(catId));
      }
      if (targetType === "collections") {
        const cols = (p.collections ?? []).map((c) => (typeof c === "string" ? c : c._id));
        return cols.some((cid) => selectedCollectionIds.includes(cid));
      }
      return false;
    });

    return matched.map((p) => {
      const orig = p.pricePaise;
      let disc = 0;
      if (Number.isFinite(valPaiseOrPct) && valPaiseOrPct > 0) {
        disc =
          discountType === "percentage"
            ? Math.round((orig * valPaiseOrPct) / 100)
            : Math.min(orig, valPaiseOrPct);
      }
      return {
        _id: p._id,
        name: p.name,
        sku: p.sku,
        originalPaise: orig,
        salePaise: Math.max(0, orig - disc),
      };
    });
  }, [
    products,
    targetType,
    selectedProductIds,
    selectedCategoryIds,
    selectedCollectionIds,
    discountType,
    discountValueInput,
  ]);

  const toggleId = (list: string[], setList: (v: string[]) => void, targetId: string): void => {
    setList(list.includes(targetId) ? list.filter((x) => x !== targetId) : [...list, targetId]);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setFormError(null);

    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setFormError("Campaign name must be at least 2 characters.");
      return;
    }

    const parsed = Number(discountValueInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFormError("Discount value must be greater than 0.");
      return;
    }
    if (discountType === "percentage" && (parsed < 1 || parsed > 90)) {
      setFormError("Percentage discount must be between 1% and 90%.");
      return;
    }
    if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
      setFormError("End date and time must be later than start date and time.");
      return;
    }

    const payload = {
      name: cleanName,
      description: description.trim(),
      discountType,
      discountValue:
        discountType === "percentage" ? Math.round(parsed) : Math.round(parsed * 100),
      targetType,
      productIds: targetType === "products" ? selectedProductIds : [],
      categoryIds: targetType === "categories" ? selectedCategoryIds : [],
      collectionIds: targetType === "collections" ? selectedCollectionIds : [],
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      status,
    };

    setSaving(true);
    try {
      if (isEdit && id) {
        await adminService.updateSaleCampaign(id, payload);
        showToast("Sale campaign updated.", "success");
      } else {
        await adminService.createSaleCampaign(payload);
        showToast("Sale campaign created.", "success");
      }
      invalidatePublicProductsCache();
      setBaselineSnapshot(null);
      navigate("/admin/sale-campaigns");
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to save sale campaign.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Skeleton variant="detail" />;
  }

  if (loadError) {
    return (
      <ErrorState
        title="Could not load campaign editor"
        message={loadError}
        onRetry={() => void loadData()}
      />
    );
  }

  return (
    <section aria-labelledby="sale-campaign-form-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Marketing</p>
          <h1 id="sale-campaign-form-title" className="ic-page-title">
            {isEdit ? "Edit Sale Campaign" : "New Sale Campaign"}
          </h1>
        </div>
        <Button variant="secondary" size="sm" to="/admin/sale-campaigns">
          &larr; Back to Sale Campaigns
        </Button>
      </header>

      <form onSubmit={(e) => void handleSubmit(e)} className="ic-admin-stack" noValidate>
        {formError ? (
          <div className="ic-alert ic-alert-error" role="alert">
            {formError}
          </div>
        ) : null}

        <div className="ic-card ic-admin-stack">
          <h2 className="ic-card-title">Campaign Information</h2>
          <div className="ic-admin-filter-grid">
            <Input
              id="sc-name"
              label="Campaign Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter campaign name"
              required
            />
            <Select
              id="sc-status"
              label="Status"
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "draft" | "scheduled" | "active" | "inactive")
              }
              options={[
                { label: "Draft", value: "draft" },
                { label: "Scheduled", value: "scheduled" },
                { label: "Active", value: "active" },
                { label: "Inactive", value: "inactive" },
              ]}
            />
          </div>

          <Input
            id="sc-description"
            label="Internal Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="ic-admin-filter-grid">
            <Select
              id="sc-discount-type"
              label="Discount Type"
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as SaleDiscountType)}
              options={[
                { label: "Percentage (%)", value: "percentage" },
                { label: "Fixed Amount (₹)", value: "fixed" },
              ]}
            />
            <Input
              id="sc-discount-value"
              label={discountType === "percentage" ? "Discount (%)" : "Discount Amount (₹)"}
              type="number"
              min="1"
              max={discountType === "percentage" ? "90" : undefined}
              value={discountValueInput}
              onChange={(e) => setDiscountValueInput(e.target.value)}
              required
            />
          </div>

          <div className="ic-admin-filter-grid">
            <Input
              id="sc-starts-at"
              label="Start Date & Time"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
            <Input
              id="sc-ends-at"
              label="End Date & Time"
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="ic-card ic-admin-stack">
          <h2 className="ic-card-title">Product Targeting</h2>
          <Select
            id="sc-target-type"
            label="Targeting Mode"
            value={targetType}
            onChange={(e) => setTargetType(e.target.value as SaleTargetType)}
            options={[
              { label: "Selected Products", value: "products" },
              { label: "Selected Categories", value: "categories" },
              { label: "Selected Collections", value: "collections" },
              { label: "All Products", value: "all" },
            ]}
          />

          {targetType === "products" ? (
            <div className="ic-admin-stack">
              <Input
                id="sc-product-search"
                label="Search Products"
                placeholder="Search products by name or SKU"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
              />
              <div style={{ maxHeight: "240px", overflowY: "auto", display: "grid", gap: "8px" }}>
                {filteredProducts.map((p) => (
                  <label key={p._id} className="ic-filter-option">
                    <input
                      type="checkbox"
                      checked={selectedProductIds.includes(p._id)}
                      onChange={() =>
                        toggleId(selectedProductIds, setSelectedProductIds, p._id)
                      }
                    />
                    <span>
                      {p.name} ({p.sku}) — {formatPaiseToInr(p.pricePaise)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {targetType === "categories" ? (
            <div style={{ display: "grid", gap: "8px" }}>
              {categories.map((cat) => (
                <label key={cat._id} className="ic-filter-option">
                  <input
                    type="checkbox"
                    checked={selectedCategoryIds.includes(cat._id)}
                    onChange={() =>
                      toggleId(selectedCategoryIds, setSelectedCategoryIds, cat._id)
                    }
                  />
                  <span>{cat.name}</span>
                </label>
              ))}
            </div>
          ) : null}

          {targetType === "collections" ? (
            <div style={{ display: "grid", gap: "8px" }}>
              {collections.map((col) => (
                <label key={col._id} className="ic-filter-option">
                  <input
                    type="checkbox"
                    checked={selectedCollectionIds.includes(col._id)}
                    onChange={() =>
                      toggleId(selectedCollectionIds, setSelectedCollectionIds, col._id)
                    }
                  />
                  <span>{col.name}</span>
                </label>
              ))}
            </div>
          ) : null}
        </div>

        <div className="ic-card ic-admin-stack">
          <h2 className="ic-card-title">
            Affected Products Preview ({affectedPreview.length})
          </h2>
          {affectedPreview.length === 0 ? (
            <p className="ic-helper">No active products match the selected targets yet.</p>
          ) : (
            <div className="ic-admin-table-wrap">
              <table className="ic-admin-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>SKU</th>
                    <th>Original Price</th>
                    <th>Sale Price</th>
                  </tr>
                </thead>
                <tbody>
                  {affectedPreview.slice(0, 15).map((item) => (
                    <tr key={item._id}>
                      <td data-label="Product">{item.name}</td>
                      <td data-label="SKU">{item.sku}</td>
                      <td data-label="Original Price">{formatPaiseToInr(item.originalPaise)}</td>
                      <td data-label="Sale Price">
                        <strong>{formatPaiseToInr(item.salePaise)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="ic-row-between">
          <Button variant="secondary" to="/admin/sale-campaigns">
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Create Campaign"}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={navBlocker.state === "blocked"}
        title="Unsaved Campaign Changes"
        description="You have unsaved sale campaign changes. Stay on this page to save them, or discard your changes to leave."
        confirmLabel="Discard Changes"
        cancelLabel="Stay"
        onConfirm={() => navBlocker.proceed?.()}
        onClose={() => navBlocker.reset?.()}
      />
    </section>
  );
}
