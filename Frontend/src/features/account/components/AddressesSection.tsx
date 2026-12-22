import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import {
  composeAddressLines,
  EMPTY_INDIAN_ADDRESS,
  IndianAddressFormFields,
  type IndianAddressFormValue,
} from "../../shared/components/IndianAddressFormFields";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { accountService } from "../services/account.service";
import type { AddressLabel, CustomerAddress } from "../types/account.types";

const normalizePhone = (raw: string): string => {
  const digits = raw.replace(/[\s\-()+]/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
};

export function AddressesSection(): ReactElement {
  const { showToast } = useToast();

  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerAddress | null>(null);
  const [addressForm, setAddressForm] = useState<IndianAddressFormValue>(EMPTY_INDIAN_ADDRESS);
  const [hydrationKey, setHydrationKey] = useState(0);
  const [label, setLabel] = useState<AddressLabel>("Home");
  const [isDefault, setIsDefault] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof IndianAddressFormValue, string>>
  >({});
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CustomerAddress | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAddresses = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await accountService.listAddresses();
      setAddresses(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load addresses.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAddresses();
  }, [loadAddresses]);

  const openCreate = (): void => {
    setEditing(null);
    setAddressForm(EMPTY_INDIAN_ADDRESS);
    setHydrationKey((k) => k + 1);
    setLabel("Home");
    setIsDefault(addresses.length === 0);
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  };

  const openEdit = (addr: CustomerAddress): void => {
    setEditing(addr);
    setAddressForm({
      fullName: addr.fullName,
      phone: addr.phone,
      pincode: addr.pincode,
      houseNumber: addr.houseNumber || addr.line1 || "",
      street: addr.street || "",
      locality: addr.locality || addr.line2 || "",
      postOffice: addr.postOffice || "",
      landmark: addr.landmark || "",
      city: addr.city,
      district: addr.district || "",
      state: addr.state,
      country: addr.country || "India",
    });
    setHydrationKey((k) => k + 1);
    setLabel(addr.label);
    setIsDefault(addr.isDefault);
    setFormError(null);
    setFieldErrors({});
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const normalizedPhone = normalizePhone(addressForm.phone);
    const nextErrors: Partial<Record<keyof IndianAddressFormValue, string>> = {};
    if (addressForm.fullName.trim().length < 2) {
      nextErrors.fullName = "Full name must be at least 2 characters.";
    }
    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      nextErrors.phone = "Enter a valid 10-digit Indian mobile number.";
    }
    if (!/^[1-9]\d{5}$/.test(addressForm.pincode.trim())) {
      nextErrors.pincode = "Enter a valid 6-digit Indian PIN code.";
    }
    if (addressForm.houseNumber.trim().length < 1) {
      nextErrors.houseNumber = "Enter house, flat, or building number.";
    }
    if (addressForm.street.trim().length < 2 && addressForm.houseNumber.trim().length < 3) {
      nextErrors.street = "Enter your street or road.";
    }
    if (addressForm.city.trim().length < 2) {
      nextErrors.city = "Enter your city.";
    }
    if (addressForm.state.trim().length < 2) {
      nextErrors.state = "Enter your state.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError(Object.values(nextErrors)[0] ?? "Please check the address fields.");
      return;
    }

    const { line1, line2 } = composeAddressLines(addressForm);
    const payload = {
      fullName: addressForm.fullName.trim(),
      phone: normalizedPhone,
      houseNumber: addressForm.houseNumber.trim(),
      street: addressForm.street.trim(),
      locality: addressForm.locality.trim(),
      postOffice: addressForm.postOffice.trim(),
      line1,
      line2,
      landmark: addressForm.landmark.trim(),
      city: addressForm.city.trim(),
      district: addressForm.district.trim(),
      state: addressForm.state.trim(),
      pincode: addressForm.pincode.trim(),
      country: addressForm.country.trim() || "India",
      label,
      isDefault,
    };

    setSaving(true);
    try {
      if (editing) {
        await accountService.updateAddress(editing._id, payload);
        showToast("Address updated.", "success");
      } else {
        await accountService.createAddress(payload);
        showToast("Address saved.", "success");
      }
      setFormOpen(false);
      await loadAddresses();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save address.");
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (id: string): Promise<void> => {
    try {
      await accountService.setDefaultAddress(id);
      showToast("Default address updated.", "success");
      await loadAddresses();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not update default.", "error");
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await accountService.deleteAddress(deleteTarget._id);
      showToast("Address removed.", "success");
      setDeleteTarget(null);
      await loadAddresses();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not delete address.", "error");
    } finally {
      setDeleting(false);
    }
  };

  if (loading && addresses.length === 0) {
    return <Skeleton variant="table" count={4} />;
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load saved addresses"
        message={error}
        onRetry={() => void loadAddresses()}
      />
    );
  }

  return (
    <div className="ic-admin-stack">
      <div className="ic-card">
        <div className="ic-row-between" style={{ flexWrap: "wrap", gap: "var(--space-2)" }}>
          <div>
            <p className="ic-eyebrow">Delivery Book</p>
            <h2 className="ic-card-title">Saved Addresses ({addresses.length}/10)</h2>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={openCreate}
            disabled={addresses.length >= 10}
          >
            + Add Address
          </Button>
        </div>
      </div>

      {formOpen ? (
        <form onSubmit={(e) => void handleSave(e)} className="ic-card ic-admin-stack" noValidate>
          <div className="ic-row-between">
            <h3 className="ic-card-title">{editing ? "Edit Address" : "New Address"}</h3>
            <Button type="button" variant="text" size="sm" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
          </div>

          {formError ? (
            <div className="ic-alert ic-alert-error" role="alert">
              {formError}
            </div>
          ) : null}

          <IndianAddressFormFields
            idPrefix="addr"
            value={addressForm}
            onChange={setAddressForm}
            fieldErrors={fieldErrors}
            onClearFieldError={(field) =>
              setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
            }
            disabled={saving}
            hydrationKey={hydrationKey}
          />

          <div className="ic-admin-filter-grid">
            <Select
              id="addr-label"
              label="Address Label"
              value={label}
              onChange={(e) => setLabel(e.target.value as AddressLabel)}
              options={[
                { label: "Home", value: "Home" },
                { label: "Work", value: "Work" },
                { label: "Other", value: "Other" },
              ]}
            />
          </div>



          <label style={{ display: "flex", alignItems: "center", gap: "var(--space-2)", fontSize: "var(--text-sm)" }}>
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            Set as default delivery address
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--space-2)" }}>
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              {saving ? "Saving..." : "Save Address"}
            </Button>
          </div>
        </form>
      ) : null}

      {addresses.length === 0 ? (
        <EmptyState
          eyebrow="No Saved Addresses"
          title="Add your delivery address"
          description="Save up to 10 Indian delivery addresses for faster checkout."
          actionLabel="+ Add Address"
          onAction={openCreate}
        />
      ) : (
        <div className="ic-admin-panels-grid">
          {addresses.map((addr) => (
            <article key={addr._id} className="ic-card ic-admin-stack" style={{ gap: "var(--space-3)" }}>
              <div className="ic-row-between">
                <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
                  <Badge variant="neutral">{addr.label}</Badge>
                  {addr.isDefault ? <Badge variant="primary">Default</Badge> : null}
                </div>
                <span className="ic-helper">{addr.phone}</span>
              </div>

              <div style={{ fontSize: "var(--text-sm)", lineHeight: 1.55 }}>
                <p style={{ margin: 0, fontWeight: 600 }}>{addr.fullName}</p>
                <p style={{ margin: 0 }}>{addr.line1}</p>
                {addr.line2 ? <p style={{ margin: 0 }}>{addr.line2}</p> : null}
                {addr.landmark ? <p style={{ margin: 0 }}>Near {addr.landmark}</p> : null}
                <p style={{ margin: 0 }}>
                  {addr.city}, {addr.state} — {addr.pincode}
                </p>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", marginTop: "auto" }}>
                <Button variant="secondary" size="sm" onClick={() => openEdit(addr)}>
                  Edit
                </Button>
                {!addr.isDefault ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSetDefault(addr._id)}
                  >
                    Set Default
                  </Button>
                ) : null}
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => setDeleteTarget(addr)}
                >
                  Delete
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete address?"
        description={
          deleteTarget
            ? `Remove ${deleteTarget.fullName} (${deleteTarget.pincode}) from your saved addresses?`
            : undefined
        }
        confirmLabel={deleting ? "Deleting..." : "Delete Address"}
        confirmDisabled={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
