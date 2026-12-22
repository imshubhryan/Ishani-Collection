import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import { ApiError } from "../../shared/api/apiClient";
import { invalidatePublicStoreCache } from "../../shared/api/publicStore.service";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Skeleton } from "../../shared/components/Skeleton";
import { useUnsavedChangesGuard } from "../../shared/hooks/useUnsavedChangesGuard";
import { useToast } from "../../shared/state/toastContext";
import { adminService } from "../services/admin.service";

interface SettingsFormState {
  storeName: string;
  supportEmail: string;
  whatsappNumber: string;
  supportHours: string;
  shippingProvider: string;
  baseCourierCostRupees: string;
  shippingFlatRupees: string;
  freeShippingAboveRupees: string;
  gstNumber: string;
  lowStockThreshold: string;
  instagram: string;
  facebook: string;
  pinterest: string;
  youtube: string;
}

const EMPTY_FORM: SettingsFormState = {
  storeName: "Ishani Collection",
  supportEmail: "",
  whatsappNumber: "",
  supportHours: "",
  shippingProvider: "Shiprocket Lite",
  baseCourierCostRupees: "50",
  shippingFlatRupees: "79",
  freeShippingAboveRupees: "2500",
  gstNumber: "",
  lowStockThreshold: "5",
  instagram: "",
  facebook: "",
  pinterest: "",
  youtube: "",
};

export type AdminSettingsSectionMode = "all" | "store" | "shipping";

export function AdminSettingsPage({
  sectionMode = "all",
}: {
  sectionMode?: AdminSettingsSectionMode;
} = {}): ReactElement {
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [codChargesStatus, setCodChargesStatus] = useState<"pending_verification" | "verified">("verified");

  const [form, setForm] = useState<SettingsFormState>(EMPTY_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState<SettingsFormState>(EMPTY_FORM);

  const loadSettings = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setSaveError(null);
    try {
      const { settings } = await adminService.getSettings();
      const loaded: SettingsFormState = {
        storeName: settings.storeName,
        supportEmail: settings.supportEmail,
        whatsappNumber: settings.whatsappNumber,
        supportHours: settings.supportHours,
        shippingProvider: settings.shippingProvider || "Shiprocket Lite",
        baseCourierCostRupees: String(
          Math.round((settings.baseCourierCostPaise ?? 5000) / 100)
        ),
        shippingFlatRupees: String(Math.round(settings.shippingFlatRatePaise / 100)),
        freeShippingAboveRupees: String(Math.round(settings.freeShippingAbovePaise / 100)),
        gstNumber: settings.gstNumber,
        lowStockThreshold: String(settings.lowStockThreshold),
        instagram: settings.socialLinks?.instagram ?? "",
        facebook: settings.socialLinks?.facebook ?? "",
        pinterest: settings.socialLinks?.pinterest ?? "",
        youtube: settings.socialLinks?.youtube ?? "",
      };
      setForm(loaded);
      setSavedSnapshot(loaded);
      setCodChargesStatus(settings.codChargesStatus ?? "verified");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load store settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(savedSnapshot),
    [form, savedSnapshot]
  );

  const navBlocker = useUnsavedChangesGuard(isDirty);

  const updateField = (key: keyof SettingsFormState, value: string): void => {
    setSaveError(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleDiscard = (): void => {
    setForm(savedSnapshot);
    setSaveError(null);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!isDirty || saving) {
      return;
    }

    setSaveError(null);
    if (form.storeName.trim().length < 2) {
      const msg = "Store name must be at least 2 characters.";
      setSaveError(msg);
      showToast(msg, "error");
      return;
    }

    const flatRate = Number(form.shippingFlatRupees || "0");
    const freeAbove = Number(form.freeShippingAboveRupees || "0");
    const baseCourierCost = Number(form.baseCourierCostRupees || "50");
    if (
      !Number.isFinite(flatRate) ||
      flatRate < 0 ||
      !Number.isFinite(freeAbove) ||
      freeAbove < 0 ||
      !Number.isFinite(baseCourierCost) ||
      baseCourierCost < 0
    ) {
      const msg = "Shipping rates must be 0 or greater.";
      setSaveError(msg);
      showToast(msg, "error");
      return;
    }

    setSaving(true);
    try {
      const normalized: SettingsFormState = {
        storeName: form.storeName.trim(),
        supportEmail: form.supportEmail.trim(),
        whatsappNumber: form.whatsappNumber.trim(),
        supportHours: form.supportHours.trim(),
        shippingProvider: form.shippingProvider.trim() || "Shiprocket Lite",
        baseCourierCostRupees: String(Math.round(baseCourierCost)),
        shippingFlatRupees: String(Math.round(flatRate)),
        freeShippingAboveRupees: String(Math.round(freeAbove)),
        gstNumber: form.gstNumber.trim(),
        lowStockThreshold: form.lowStockThreshold,
        instagram: form.instagram.trim(),
        facebook: form.facebook.trim(),
        pinterest: form.pinterest.trim(),
        youtube: form.youtube.trim(),
      };

      await adminService.updateSettings({
        storeName: normalized.storeName,
        supportEmail: normalized.supportEmail,
        whatsappNumber: normalized.whatsappNumber,
        supportHours: normalized.supportHours,
        shippingProvider: normalized.shippingProvider,
        baseCourierCostPaise: Math.round(baseCourierCost * 100),
        shippingFlatRatePaise: Math.round(flatRate * 100),
        freeShippingAbovePaise: Math.round(freeAbove * 100),
        platformFeePaise: 0,
        gstNumber: normalized.gstNumber,
        lowStockThreshold: Math.max(0, Math.round(Number(normalized.lowStockThreshold || "5"))),
        socialLinks: {
          instagram: normalized.instagram,
          facebook: normalized.facebook,
          pinterest: normalized.pinterest,
          youtube: normalized.youtube,
        },
      });
      setForm(normalized);
      setSavedSnapshot(normalized);
      invalidatePublicStoreCache();
      showToast("Store settings saved.", "success");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to save settings.";
      setSaveError(msg);
      showToast(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Skeleton variant="profile" />;
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load settings"
        message={error}
        onRetry={() => void loadSettings()}
      />
    );
  }

  return (
    <>
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="ic-admin-stack"
      style={sectionMode === "store" ? { maxWidth: "760px" } : { width: "100%" }}
      noValidate
    >
      {sectionMode !== "shipping" ? (
        <section className="ic-card ic-admin-stack" aria-labelledby="settings-store-heading">
        <div>
          <h2 id="settings-store-heading" className="ic-card-title">
            Store &amp; Support
          </h2>
          <p className="ic-card-subtitle">
            Storefront name and customer support contact details shown in the footer and help pages.
          </p>
        </div>
        <div className="ic-form">
          <Input
            id="setting-store-name"
            label="Store Name"
            value={form.storeName}
            onChange={(e) => updateField("storeName", e.target.value)}
            required
          />
          <Input
            id="setting-support-email"
            label="Support Email (optional)"
            type="email"
            value={form.supportEmail}
            onChange={(e) => updateField("supportEmail", e.target.value)}
            placeholder="Enter support email address"
          />
          <Input
            id="setting-whatsapp"
            label="WhatsApp Number (optional)"
            value={form.whatsappNumber}
            onChange={(e) => updateField("whatsappNumber", e.target.value)}
            placeholder="Enter WhatsApp support number"
          />
          <Input
            id="setting-support-hours"
            label="Support Hours (optional)"
            value={form.supportHours}
            onChange={(e) => updateField("supportHours", e.target.value)}
            placeholder="Enter customer support hours"
          />
        </div>
      </section>
      ) : null}

      {sectionMode !== "store" ? (
        <div className="ic-admin-panels-grid">
          <section className="ic-card ic-admin-stack" aria-labelledby="settings-shipping-heading">
            <div>
              <h2 id="settings-shipping-heading" className="ic-card-title">
                Shipping &amp; Courier Rules
              </h2>
              <p className="ic-card-subtitle">
                Configure shipping provider, customer delivery charges, and free shipping threshold.
              </p>
            </div>
            <div className="ic-form">
              <Input
                id="setting-shipping-provider"
                label="Shipping Provider"
                value={form.shippingProvider}
                onChange={(e) => updateField("shippingProvider", e.target.value)}
                placeholder="Enter shipping provider name"
              />
              <Input
                id="setting-base-courier-cost"
                label="Assumed Base Courier Cost (INR)"
                type="number"
                min="0"
                value={form.baseCourierCostRupees}
                onChange={(e) => updateField("baseCourierCostRupees", e.target.value)}
                helperText="Planning assumption only (₹50); actual Shiprocket courier invoices may vary by weight and zone."
              />
              <Input
                id="setting-shipping-flat"
                label="Customer Shipping Charge (INR)"
                type="number"
                min="0"
                value={form.shippingFlatRupees}
                onChange={(e) => updateField("shippingFlatRupees", e.target.value)}
                helperText="Applied when merchandise subtotal is below the free shipping threshold."
              />
              <Input
                id="setting-free-shipping"
                label="Free Shipping Threshold (INR)"
                type="number"
                min="0"
                value={form.freeShippingAboveRupees}
                onChange={(e) => updateField("freeShippingAboveRupees", e.target.value)}
                helperText="Set to 0 for complimentary shipping on all orders."
              />
            </div>
          </section>

          <section className="ic-card ic-admin-stack" aria-labelledby="settings-gst-heading">
            <div>
              <h2 id="settings-gst-heading" className="ic-card-title">
                Fees, COD &amp; GST Registration
              </h2>
              <p className="ic-card-subtitle">
                Platform fee policy, Cash on Delivery verification status, and store GST number.
              </p>
            </div>
            <div className="ic-form">
              <Input
                id="setting-platform-fee"
                label="Platform Fee (INR)"
                type="number"
                value="0"
                disabled
                helperText="Fixed at ₹0. No hidden handling or convenience fees are charged."
              />
              <div className="border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-sm text-[var(--color-text-muted)]">
                <strong className="text-[var(--color-text)]">COD Surcharge:</strong>{" "}
                {codChargesStatus === "verified" ? (
                  <>
                    3% of (discounted product subtotal + shipping) — verified and active at checkout.
                    Prepaid orders incur ₹0 COD surcharge.
                  </>
                ) : (
                  <>
                    Pending verification (3% of discounted product subtotal + shipping policy).
                  </>
                )}
              </div>
              <Input
                id="setting-gst"
                label="GST Number (optional)"
                value={form.gstNumber}
                onChange={(e) => updateField("gstNumber", e.target.value.toUpperCase())}
                placeholder="Enter 15-character GSTIN"
                helperText="Displayed on order invoices when configured."
              />
            </div>
          </section>
        </div>
      ) : null}

      {sectionMode !== "shipping" ? (
        <section className="ic-card ic-admin-stack" aria-labelledby="settings-social-heading">
        <div>
          <h2 id="settings-social-heading" className="ic-card-title">
            Social Links
          </h2>
          <p className="ic-card-subtitle">
            Optional social media profile URLs linked from the storefront footer.
          </p>
        </div>
        <div className="ic-form">
          <Input
            id="setting-instagram"
            label="Instagram URL (optional)"
            type="url"
            value={form.instagram}
            onChange={(e) => updateField("instagram", e.target.value)}
            placeholder="Enter Instagram profile URL"
          />
          <Input
            id="setting-facebook"
            label="Facebook URL (optional)"
            type="url"
            value={form.facebook}
            onChange={(e) => updateField("facebook", e.target.value)}
          />
          <Input
            id="setting-pinterest"
            label="Pinterest URL (optional)"
            type="url"
            value={form.pinterest}
            onChange={(e) => updateField("pinterest", e.target.value)}
          />
          <Input
            id="setting-youtube"
            label="YouTube URL (optional)"
            type="url"
            value={form.youtube}
            onChange={(e) => updateField("youtube", e.target.value)}
          />
        </div>
      </section>
      ) : null}

      {saveError ? (
        <div className="ic-alert ic-alert-error" role="alert">
          {saveError}
        </div>
      ) : null}

      <div className="ic-admin-actions-bar">
        <span className="ic-helper">
          {isDirty ? "You have unsaved changes." : "All settings are saved."}
        </span>
        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          <Button
            type="button"
            variant="secondary"
            disabled={!isDirty || saving}
            onClick={handleDiscard}
          >
            Discard Changes
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!isDirty || saving}
            loading={saving}
          >
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>
    </form>
    <ConfirmDialog
      open={navBlocker.state === "blocked"}
      title="Unsaved Settings Changes"
      description="You have unsaved store settings changes. Stay on this page to save them, or discard your changes to leave."
      confirmLabel="Discard Changes"
      cancelLabel="Stay"
      onConfirm={() => navBlocker.proceed?.()}
      onClose={() => navBlocker.reset?.()}
    />
    </>
  );
}
