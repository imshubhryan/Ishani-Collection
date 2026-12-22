import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactElement } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicProductsCache } from "../../shared/api/publicProducts.service";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useUnsavedChangesGuard } from "../../shared/hooks/useUnsavedChangesGuard";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";
import type {
  AdminCategory,
  AdminCollection,
  AdminProductVariant,
  SaleUnit,
  WorkType,
} from "../types/admin.types";

const WORK_TYPES: Array<{ label: string; value: WorkType }> = [
  { label: "Woven", value: "Woven" },
  { label: "Printed", value: "Printed" },
  { label: "Embroidered", value: "Embroidered" },
  { label: "Plain", value: "Plain" },
  { label: "Handwork", value: "Handwork" },
];

const SALE_UNITS: Array<{ label: string; value: SaleUnit }> = [
  { label: "Per Metre", value: "metre" },
  { label: "Per Piece", value: "piece" },
  { label: "Per Set", value: "set" },
];

const EMPTY_VARIANT = (): AdminProductVariant => ({
  colourName: "",
  colourHex: "#1F3B33",
  sku: "",
  stockQty: 10,
  images: [],
});

export function AdminProductFormPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [collections, setCollections] = useState<AdminCollection[]>([]);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [sku, setSku] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [workType, setWorkType] = useState<WorkType>("Woven");
  const [composition, setComposition] = useState("");
  const [width, setWidth] = useState('44"');
  const [care, setCare] = useState("Dry clean only");
  const [origin, setOrigin] = useState("");
  const [saleUnit, setSaleUnit] = useState<SaleUnit>("metre");
  const [minOrderQty, setMinOrderQty] = useState("1");
  const [orderStep, setOrderStep] = useState("0.5");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [priceRupees, setPriceRupees] = useState("");
  const [mrpRupees, setMrpRupees] = useState("");
  const [gstPercent, setGstPercent] = useState("5");
  const [tagsInput, setTagsInput] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [variants, setVariants] = useState<AdminProductVariant[]>([EMPTY_VARIANT()]);

  const [dragInfo, setDragInfo] = useState<{ variantIdx: number; imageIdx: number } | null>(null);
  const [uploadingVariantIdx, setUploadingVariantIdx] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState("");
  const [failedUploadsByVariant, setFailedUploadsByVariant] = useState<
    Record<number, Array<{ file: File; error: string }>>
  >({});
  const fileInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [baselineSnapshot, setBaselineSnapshot] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        name,
        slug,
        sku,
        description,
        categoryId,
        selectedCollections,
        workType,
        composition,
        width,
        care,
        origin,
        saleUnit,
        minOrderQty,
        orderStep,
        priceRupees,
        mrpRupees,
        gstPercent,
        tagsInput,
        isActive,
        isFeatured,
        variants,
      }),
    [
      name,
      slug,
      sku,
      description,
      categoryId,
      selectedCollections,
      workType,
      composition,
      width,
      care,
      origin,
      saleUnit,
      minOrderQty,
      orderStep,
      priceRupees,
      mrpRupees,
      gstPercent,
      tagsInput,
      isActive,
      isFeatured,
      variants,
    ]
  );

  const isDirty = !loading && baselineSnapshot !== null && currentSnapshot !== baselineSnapshot;
  const navBlocker = useUnsavedChangesGuard(isDirty);

  const loadInitialData = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const [catRes, colRes] = await Promise.all([
        adminService.getCategories(),
        adminService.getCollections(),
      ]);
      setCategories(catRes.items);
      setCollections(colRes.items);

      if (id) {
        const { product } = await adminService.getProduct(id);
        setName(product.name);
        setSlug(product.slug);
        setSku(product.sku);
        setDescription(product.description);
        const catId = typeof product.category === "object" ? product.category._id : product.category;
        setCategoryId(catId);
        setSelectedCollections(
          product.collections.map((c) => (typeof c === "object" ? c._id : c))
        );
        setWorkType(product.workType);
        setComposition(product.composition);
        setWidth(product.width);
        setCare(product.care);
        setOrigin(product.origin);
        setSaleUnit(product.saleUnit);
        setMinOrderQty(String(product.minOrderQty));
        setOrderStep(String(product.orderStep));
        setPriceRupees(String(product.pricePaise / 100));
        setMrpRupees(
          typeof product.mrpPaise === "number" ? String(product.mrpPaise / 100) : ""
        );
        setGstPercent(String(product.gstPercent));
        setTagsInput(product.tags.join(", "));
        setIsActive(product.isActive);
        setIsFeatured(product.isFeatured);
        const loadedVariants = product.variants.length > 0 ? product.variants : [EMPTY_VARIANT()];
        const loadedCollections = product.collections.map((c) => (typeof c === "object" ? c._id : c));
        setVariants(loadedVariants);
        setBaselineSnapshot(
          JSON.stringify({
            name: product.name,
            slug: product.slug,
            sku: product.sku,
            description: product.description,
            categoryId: catId,
            selectedCollections: loadedCollections,
            workType: product.workType,
            composition: product.composition,
            width: product.width,
            care: product.care,
            origin: product.origin,
            saleUnit: product.saleUnit,
            minOrderQty: String(product.minOrderQty),
            orderStep: String(product.orderStep),
            priceRupees: String(product.pricePaise / 100),
            mrpRupees: typeof product.mrpPaise === "number" ? String(product.mrpPaise / 100) : "",
            gstPercent: String(product.gstPercent),
            tagsInput: product.tags.join(", "),
            isActive: product.isActive,
            isFeatured: product.isFeatured,
            variants: loadedVariants,
          })
        );
      } else {
        const defaultCatId = catRes.items[0]?._id ?? "";
        if (defaultCatId) setCategoryId(defaultCatId);
        setBaselineSnapshot(
          JSON.stringify({
            name: "",
            slug: "",
            sku: "",
            description: "",
            categoryId: defaultCatId,
            selectedCollections: [],
            workType: "Woven",
            composition: "",
            width: '44"',
            care: "Dry clean only",
            origin: "",
            saleUnit: "metre",
            minOrderQty: "1",
            orderStep: "0.5",
            priceRupees: "",
            mrpRupees: "",
            gstPercent: "5",
            tagsInput: "",
            isActive: true,
            isFeatured: false,
            variants: [EMPTY_VARIANT()],
          })
        );
      }
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load form data.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const parsedPricePaise = Math.round((Number(priceRupees) || 0) * 100);
  const parsedMrpPaise = mrpRupees.trim()
    ? Math.round((Number(mrpRupees) || 0) * 100)
    : null;
  const liveMrpInvalid =
    parsedMrpPaise !== null && parsedMrpPaise < parsedPricePaise;

  const updateVariant = (
    idx: number,
    patch: Partial<AdminProductVariant>
  ): void => {
    setVariants((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const uploadVariantFiles = async (variantIdx: number, files: File[]): Promise<void> => {
    if (files.length === 0) return;
    setUploadingVariantIdx(variantIdx);
    setUploadProgress(0);
    const failures: Array<{ file: File; error: string }> = [];
    let successCount = 0;

    for (let idx = 0; idx < files.length; idx++) {
      const file = files[idx];
      setUploadStatusText(`Uploading ${idx + 1} of ${files.length}: ${file.name}`);
      try {
        const res = await adminService.uploadImages([file], (percent) => {
          const overall = Math.round(((idx + percent / 100) / files.length) * 100);
          setUploadProgress(overall);
        });
        if (res.images.length > 0) {
          setVariants((prev) =>
            prev.map((item, i) =>
              i === variantIdx
                ? { ...item, images: [...item.images, ...res.images] }
                : item
            )
          );
          successCount += res.images.length;
        }
      } catch (err) {
        failures.push({
          file,
          error: err instanceof ApiError ? err.message : "Image upload failed.",
        });
      }
    }

    setFailedUploadsByVariant((prev) => ({ ...prev, [variantIdx]: failures }));
    setUploadingVariantIdx(null);
    setUploadProgress(0);
    setUploadStatusText("");

    if (failures.length === 0) {
      showToast(`Uploaded ${successCount} image(s).`, "success");
    } else if (successCount > 0) {
      showToast(
        `${successCount} image(s) uploaded; ${failures.length} failed. Retry failed files below.`,
        "error"
      );
    } else {
      showToast("Image upload failed. Please retry.", "error");
    }
  };

  const handleUploadVariantImages = async (
    variantIdx: number,
    event: ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    const currentImages = variants[variantIdx]?.images ?? [];

    if (currentImages.length + files.length > 8) {
      showToast("Maximum 8 images allowed per variant.", "error");
      return;
    }

    const oversized = files.find((f) => f.size > 5 * 1024 * 1024);
    if (oversized) {
      showToast(`${oversized.name} exceeds 5 MB limit.`, "error");
      return;
    }

    await uploadVariantFiles(variantIdx, files);
  };

  const moveVariantImage = (variantIdx: number, fromIdx: number, toIdx: number): void => {
    const imgs = [...(variants[variantIdx]?.images ?? [])];
    if (toIdx < 0 || toIdx >= imgs.length || fromIdx === toIdx) return;
    const [moved] = imgs.splice(fromIdx, 1);
    if (!moved) return;
    imgs.splice(toIdx, 0, moved);
    updateVariant(variantIdx, { images: imgs });
  };

  const deleteVariantImage = (variantIdx: number, imageIdx: number): void => {
    const imgs = (variants[variantIdx]?.images ?? []).filter((_, idx) => idx !== imageIdx);
    updateVariant(variantIdx, { images: imgs });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);

    if (!name.trim() || !sku.trim() || !categoryId || !composition.trim() || !width.trim()) {
      setFormError("Please complete all required product, category, and textile fields.");
      return;
    }
    if (parsedPricePaise < 100) {
      setFormError("Selling price must be at least ₹1.");
      return;
    }
    if (liveMrpInvalid) {
      setFormError("MRP must be greater than or equal to selling price.");
      return;
    }
    if (variants.some((v) => !v.colourName.trim() || !v.sku.trim())) {
      setFormError("Every variant requires a colour name and SKU.");
      return;
    }

    const payload = {
      name: name.trim(),
      slug: slug.trim() || undefined,
      sku: sku.trim(),
      description: description.trim(),
      category: categoryId,
      collections: selectedCollections,
      workType,
      composition: composition.trim(),
      width: width.trim(),
      care: care.trim(),
      origin: origin.trim(),
      saleUnit,
      minOrderQty: Number(minOrderQty) || 1,
      orderStep: Number(orderStep) || 0.5,
      pricePaise: parsedPricePaise,
      mrpPaise: parsedMrpPaise,
      gstPercent: Number(gstPercent) || 5,
      variants,
      tags: tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      isActive,
      isFeatured,
    };

    setSaving(true);
    try {
      if (isEdit && id) {
        await adminService.updateProduct(id, payload);
        invalidatePublicProductsCache();
        showToast("Product updated.", "success");
      } else {
        await adminService.createProduct(payload);
        invalidatePublicProductsCache();
        showToast("Product created.", "success");
      }
      setBaselineSnapshot(null);
      navigate("/admin/products");
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to save product.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (): Promise<void> => {
    if (!id || deleting) return;
    setDeleting(true);
    try {
      const res = await adminService.deleteProduct(id);
      invalidatePublicProductsCache();
      showToast(res.message || "Product archived.", "success");
      setDeleteOpen(false);
      setBaselineSnapshot(null);
      navigate("/admin/products");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not delete product.", "error");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <Skeleton variant="detail" />;
  }

  if (loadError) {
    return (
      <ErrorState
        title="Could not load product editor"
        message={loadError}
        onRetry={() => void loadInitialData()}
      />
    );
  }

  return (
    <section aria-labelledby="product-form-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Catalogue Editor</p>
          <h1 id="product-form-title" className="ic-page-title">
            {isEdit ? "Edit Product" : "New Fabric Product"}
          </h1>
          <p className="ic-card-subtitle">
            Enter rupees below; prices are stored cleanly in integer paise.
          </p>
        </div>

        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          {isEdit ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving || deleting}
              onClick={() => setDeleteOpen(true)}
            >
              Delete Product
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" to="/admin/products">
            &larr; Back to Products
          </Button>
        </div>
      </header>

      <form className="ic-admin-stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {formError ? (
          <div className="ic-alert ic-alert-error" role="alert">
            {formError}
          </div>
        ) : null}

        <div className="ic-card">
          <header className="ic-card-header">
            <h2 className="ic-card-title">Basic Details &amp; Taxonomy</h2>
          </header>

          <div className="ic-form">
            <div className="ic-payment-grid">
              <Input
                id="pf-name"
                label="Product Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                id="pf-sku"
                label="Base SKU"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />
            </div>

            <div className="ic-payment-grid">
              <Input
                id="pf-slug"
                label="URL Slug (auto if blank)"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="Enter product URL slug"
              />
              <Select
                id="pf-category"
                label="Fabric Category"
                options={categories.map((c) => ({ label: c.name, value: c._id }))}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              />
            </div>

            <div className="ic-field">
              <label className="ic-label" htmlFor="pf-desc">
                Description
              </label>
              <textarea
                id="pf-desc"
                rows={3}
                className="ic-input"
                style={{ padding: "var(--space-3)" }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div>
              <p className="ic-label" style={{ marginBottom: "var(--space-2)" }}>
                Collections
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
                {collections.map((col) => {
                  const active = selectedCollections.includes(col._id);
                  return (
                    <button
                      key={col._id}
                      type="button"
                      className={`ic-chip-btn ${active ? "is-active" : ""}`}
                      onClick={() =>
                        setSelectedCollections((prev) =>
                          active ? prev.filter((x) => x !== col._id) : [...prev, col._id]
                        )
                      }
                    >
                      {col.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="ic-card">
          <header className="ic-card-header">
            <h2 className="ic-card-title">Textile Specifications</h2>
          </header>

          <div className="ic-form">
            <div className="ic-payment-grid">
              <Select
                id="pf-work"
                label="Work Type"
                options={WORK_TYPES}
                value={workType}
                onChange={(e) => setWorkType(e.target.value as WorkType)}
              />
              <Input
                id="pf-comp"
                label="Composition"
                value={composition}
                onChange={(e) => setComposition(e.target.value)}
                required
              />
            </div>

            <div className="ic-payment-grid">
              <Input
                id="pf-width"
                label="Width / Dimensions"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                required
              />
              <Input
                id="pf-origin"
                label="Origin Cluster"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="Enter weave origin"
              />
            </div>

            <div className="ic-payment-grid">
              <Input
                id="pf-care"
                label="Care Instructions"
                value={care}
                onChange={(e) => setCare(e.target.value)}
              />
              <Input
                id="pf-tags"
                label="Tags (comma separated)"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Enter tags separated by commas"
              />
            </div>
          </div>
        </div>

        <div className="ic-card">
          <header className="ic-card-header">
            <h2 className="ic-card-title">Pricing &amp; Selling Unit</h2>
          </header>

          <div className="ic-form">
            <div className="ic-payment-grid">
              <Select
                id="pf-unit"
                label="Sale Unit"
                options={SALE_UNITS}
                value={saleUnit}
                onChange={(e) => setSaleUnit(e.target.value as SaleUnit)}
              />
              <Input
                id="pf-gst"
                label="GST (%)"
                type="number"
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
              />
            </div>

            <div className="ic-payment-grid">
              <Input
                id="pf-min-qty"
                label="Minimum Order Qty"
                type="number"
                step="0.25"
                value={minOrderQty}
                onChange={(e) => setMinOrderQty(e.target.value)}
              />
              <Input
                id="pf-step"
                label="Increment Step"
                type="number"
                step="0.25"
                value={orderStep}
                onChange={(e) => setOrderStep(e.target.value)}
              />
            </div>

            <div className="ic-payment-grid">
              <Input
                id="pf-price"
                label="Selling Price (INR ₹)"
                type="number"
                min="1"
                step="0.01"
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                required
              />
              <Input
                id="pf-mrp"
                label="MRP (INR ₹, optional)"
                type="number"
                min="1"
                step="0.01"
                value={mrpRupees}
                onChange={(e) => setMrpRupees(e.target.value)}
                error={
                  liveMrpInvalid
                    ? "MRP must be greater than or equal to selling price."
                    : undefined
                }
              />
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-5)" }}>
              <label className="ic-filter-option">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span>Active on storefront</span>
              </label>
              <label className="ic-filter-option">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                />
                <span>Featured product</span>
              </label>
            </div>
          </div>
        </div>

        <div className="ic-card">
          <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
            <div>
              <h2 className="ic-card-title" style={{ margin: 0 }}>
                Colour Variants &amp; Cloudinary Images
              </h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setVariants((prev) => [...prev, EMPTY_VARIANT()])}
            >
              + Add Variant
            </Button>
          </div>

          <div className="ic-admin-stack">
            {variants.map((variant, vIdx) => (
              <div
                key={variant._id ?? `new-${vIdx}`}
                style={{
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius-sm)",
                  padding: "var(--space-4)",
                  backgroundColor: "var(--color-bg)",
                }}
              >
                <div className="ic-row-between" style={{ marginBottom: "var(--space-3)" }}>
                  <Badge variant="primary">Variant #{vIdx + 1}</Badge>
                  {variants.length > 1 ? (
                    <Button
                      variant="text"
                      size="sm"
                      onClick={() =>
                        setVariants((prev) => prev.filter((_, idx) => idx !== vIdx))
                      }
                    >
                      Remove Variant
                    </Button>
                  ) : null}
                </div>

                <div className="ic-payment-grid" style={{ marginBottom: "var(--space-4)" }}>
                  <Input
                    id={`var-name-${vIdx}`}
                    label="Colour Name"
                    value={variant.colourName}
                    onChange={(e) => updateVariant(vIdx, { colourName: e.target.value })}
                    required
                  />
                  <Input
                    id={`var-hex-${vIdx}`}
                    label="Colour Hex (#RRGGBB)"
                    value={variant.colourHex}
                    onChange={(e) => updateVariant(vIdx, { colourHex: e.target.value })}
                    required
                  />
                  <Input
                    id={`var-sku-${vIdx}`}
                    label="Variant SKU"
                    value={variant.sku}
                    onChange={(e) => updateVariant(vIdx, { sku: e.target.value })}
                    required
                  />
                  <Input
                    id={`var-stock-${vIdx}`}
                    label={`Stock Qty (${saleUnit})`}
                    type="number"
                    min="0"
                    step="0.5"
                    value={String(variant.stockQty)}
                    onChange={(e) =>
                      updateVariant(vIdx, { stockQty: Math.max(0, Number(e.target.value) || 0) })
                    }
                    required
                  />
                </div>

                <div>
                  <div className="ic-row-between" style={{ marginBottom: "var(--space-2)" }}>
                    <span className="ic-label">
                      Images ({variant.images.length}/8 &middot; max 5 MB each)
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={uploadingVariantIdx === vIdx || variant.images.length >= 8}
                      onClick={() => fileInputRefs.current[vIdx]?.click()}
                    >
                      {uploadingVariantIdx === vIdx ? `Uploading ${uploadProgress}%` : "Upload Images"}
                    </Button>
                    <input
                      ref={(el) => {
                        fileInputRefs.current[vIdx] = el;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      multiple
                      hidden
                      disabled={uploadingVariantIdx === vIdx || variant.images.length >= 8}
                      onChange={(e) => void handleUploadVariantImages(vIdx, e)}
                    />
                  </div>

                  {uploadingVariantIdx === vIdx ? (
                    <div className="ic-admin-upload-progress" aria-live="polite" style={{ marginBottom: "var(--space-3)" }}>
                      <div className="ic-admin-upload-progress-head">
                        <span>{uploadStatusText || "Uploading variant images..."}</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="ic-admin-upload-progress-track">
                        <div
                          className="ic-admin-upload-progress-fill"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {(failedUploadsByVariant[vIdx]?.length ?? 0) > 0 ? (
                    <div className="ic-alert ic-alert-error" role="alert" style={{ marginBottom: "var(--space-3)" }}>
                      <p style={{ margin: "0 0 6px" }}>
                        {failedUploadsByVariant[vIdx].length} image(s) failed:{" "}
                        {failedUploadsByVariant[vIdx].map((f) => `${f.file.name} (${f.error})`).join(", ")}
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={uploadingVariantIdx === vIdx}
                        onClick={() =>
                          void uploadVariantFiles(
                            vIdx,
                            failedUploadsByVariant[vIdx].map((f) => f.file)
                          )
                        }
                      >
                        Retry Failed ({failedUploadsByVariant[vIdx].length})
                      </Button>
                    </div>
                  ) : null}

                  {variant.images.length > 0 ? (
                    <div className="ic-admin-image-grid">
                      {variant.images.map((img, iIdx) => (
                        <div
                          key={img.publicId + String(iIdx)}
                          className="ic-admin-image-tile"
                          draggable
                          onDragStart={() => setDragInfo({ variantIdx: vIdx, imageIdx: iIdx })}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragInfo && dragInfo.variantIdx === vIdx) {
                              moveVariantImage(vIdx, dragInfo.imageIdx, iIdx);
                              setDragInfo(null);
                            }
                          }}
                        >
                          <img
                            src={img.url}
                            alt={`${variant.colourName || "Fabric"} view ${iIdx + 1}`}
                            className="ic-admin-image-thumb"
                          />
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "4px" }}>
                            {iIdx === 0 ? (
                              <Badge variant="primary">Main</Badge>
                            ) : (
                              <button
                                type="button"
                                className="ic-chip-btn"
                                onClick={() => moveVariantImage(vIdx, iIdx, 0)}
                              >
                                Set Main
                              </button>
                            )}
                            <button
                              type="button"
                              className="ic-chip-btn"
                              aria-label="Delete image"
                              onClick={() => deleteVariantImage(vIdx, iIdx)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="ic-helper">
                      Drag images to reorder once uploaded. First image is the main card photo.
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="ic-row-between">
          <Button variant="secondary" to="/admin/products">
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="lg" loading={saving}>
            {saving ? "Saving..." : isEdit ? "Save Product Changes" : "Create Product"}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete Product"
        description={`Delete (archive) "${name || "this product"}"${sku ? ` (SKU: ${sku})` : ""}? It will be removed from the storefront and new purchases while preserving historical order records.`}
        confirmLabel={deleting ? "Deleting..." : "Delete Product"}
        confirmDisabled={deleting}
        confirmLoading={deleting}
        onConfirm={() => void handleDeleteProduct()}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
      />
      <ConfirmDialog
        open={navBlocker.state === "blocked"}
        title="Unsaved Product Changes"
        description="You have unsaved product changes. Stay on this page to save them, or discard your changes to leave."
        confirmLabel="Discard Changes"
        cancelLabel="Stay"
        onConfirm={() => navBlocker.proceed?.()}
        onClose={() => navBlocker.reset?.()}
      />
    </section>
  );
}
