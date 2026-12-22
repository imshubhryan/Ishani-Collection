import { useEffect, useRef, useState, type ReactElement } from "react";
import { ApiError } from "../api/apiClient";
import {
  lookupIndianPincode,
  type PostOfficeOption,
} from "../api/publicPincode.service";
import { Input } from "./Input";
import { Select } from "./Select";

export interface IndianAddressFormValue {
  fullName: string;
  phone: string;
  pincode: string;
  houseNumber: string;
  street: string;
  locality: string;
  postOffice: string;
  landmark: string;
  city: string;
  district: string;
  state: string;
  country: string;
}

export const EMPTY_INDIAN_ADDRESS: IndianAddressFormValue = {
  fullName: "",
  phone: "",
  pincode: "",
  houseNumber: "",
  street: "",
  locality: "",
  postOffice: "",
  landmark: "",
  city: "",
  district: "",
  state: "",
  country: "India",
};

export function composeAddressLines(value: IndianAddressFormValue): {
  line1: string;
  line2: string;
} {
  const line1 = [value.houseNumber.trim(), value.street.trim()]
    .filter(Boolean)
    .join(", ");
  const line2 = [value.locality.trim(), value.postOffice.trim()]
    .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
    .join(", ");
  return { line1, line2 };
}

interface IndianAddressFormFieldsProps {
  idPrefix: string;
  value: IndianAddressFormValue;
  onChange: (
    updater:
      | IndianAddressFormValue
      | ((prev: IndianAddressFormValue) => IndianAddressFormValue)
  ) => void;
  fieldErrors?: Partial<Record<keyof IndianAddressFormValue, string>>;
  onClearFieldError?: (field: keyof IndianAddressFormValue) => void;
  disabled?: boolean;
  /** Increment when loading an existing saved address to skip clearing its locality */
  hydrationKey?: string | number;
}

const PIN_RE = /^[1-9]\d{5}$/;

export function IndianAddressFormFields({
  idPrefix,
  value,
  onChange,
  fieldErrors = {},
  onClearFieldError,
  disabled = false,
  hydrationKey = 0,
}: IndianAddressFormFieldsProps): ReactElement {
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [postOffices, setPostOffices] = useState<PostOfficeOption[]>([]);
  const manualEditsRef = useRef<Set<keyof IndianAddressFormValue>>(new Set());
  const lastLookedUpPinRef = useRef<string>("");
  const prevHydrationKeyRef = useRef<string | number>(hydrationKey);

  // Reset manual-edit tracking when a saved address is hydrated
  useEffect(() => {
    if (prevHydrationKeyRef.current !== hydrationKey) {
      prevHydrationKeyRef.current = hydrationKey;
      manualEditsRef.current.clear();
      setPostOffices([]);
      setLookupError(null);
      lastLookedUpPinRef.current = PIN_RE.test(value.pincode.trim())
        ? value.pincode.trim()
        : "";
    }
  }, [hydrationKey, value.pincode]);

  useEffect(() => {
    const cleanPin = value.pincode.trim();
    if (!cleanPin) {
      setPostOffices([]);
      setLookupError(null);
      setLookupLoading(false);
      lastLookedUpPinRef.current = "";
      return;
    }

    if (cleanPin.length < 6) {
      setPostOffices([]);
      setLookupError(null);
      setLookupLoading(false);
      return;
    }

    if (!PIN_RE.test(cleanPin)) {
      setPostOffices([]);
      setLookupLoading(false);
      setLookupError("Enter a valid 6-digit Indian PIN code (cannot start with 0).");
      return;
    }

    if (lastLookedUpPinRef.current === cleanPin) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLookupLoading(true);
      setLookupError(null);
      void lookupIndianPincode(cleanPin, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          lastLookedUpPinRef.current = res.pincode;
          setPostOffices(res.postOffices);
          onChange((prev) => {
            if (prev.pincode.trim() !== cleanPin) return prev;
            const singleOffice =
              res.postOffices.length === 1 ? res.postOffices[0] : null;
            return {
              ...prev,
              city: manualEditsRef.current.has("city") ? prev.city : res.city || prev.city,
              district: manualEditsRef.current.has("district")
                ? prev.district
                : res.district ?? "",
              state: manualEditsRef.current.has("state")
                ? prev.state
                : res.state || prev.state,
              postOffice: singleOffice ? singleOffice.name : "",
              locality:
                singleOffice && !manualEditsRef.current.has("locality")
                  ? singleOffice.name
                  : prev.locality,
            };
          });
          onClearFieldError?.("city");
          onClearFieldError?.("district");
          onClearFieldError?.("state");
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setPostOffices([]);
          setLookupError(
            err instanceof ApiError
              ? err.message
              : "Could not look up this PIN code. You can enter city, district, and state manually."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLookupLoading(false);
          }
        });
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value.pincode, onChange, onClearFieldError]);

  const setField = (
    field: keyof IndianAddressFormValue,
    nextVal: string,
    markManual = false
  ): void => {
    if (markManual) {
      manualEditsRef.current.add(field);
    }
    onChange((prev) => ({ ...prev, [field]: nextVal }));
    onClearFieldError?.(field);
  };

  const handlePincodeChange = (raw: string): void => {
    const digitsOnly = raw.replace(/\D/g, "").slice(0, 6);
    if (digitsOnly !== value.pincode) {
      lastLookedUpPinRef.current = "";
      manualEditsRef.current.delete("city");
      manualEditsRef.current.delete("district");
      manualEditsRef.current.delete("state");
      manualEditsRef.current.delete("locality");
      onChange((prev) => ({
        ...prev,
        pincode: digitsOnly,
        postOffice: "",
      }));
      onClearFieldError?.("pincode");
      onClearFieldError?.("postOffice");
    }
  };

  const handlePostOfficeSelect = (selectedName: string): void => {
    const matched = postOffices.find((po) => po.name === selectedName);
    onChange((prev) => ({
      ...prev,
      postOffice: selectedName,
      locality: manualEditsRef.current.has("locality")
        ? prev.locality
        : selectedName || prev.locality,
      district:
        matched?.district && !manualEditsRef.current.has("district")
          ? matched.district
          : prev.district,
      state:
        matched?.state && !manualEditsRef.current.has("state")
          ? matched.state
          : prev.state,
    }));
    onClearFieldError?.("postOffice");
    onClearFieldError?.("locality");
  };

  return (
    <div className="ic-form">
      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-fullname`}
          label="Full Name"
          value={value.fullName}
          error={fieldErrors.fullName}
          onChange={(e) => setField("fullName", e.target.value)}
          placeholder="Enter recipient full name"
          disabled={disabled}
          required
        />
        <Input
          id={`${idPrefix}-phone`}
          label="Mobile Number (10 digits)"
          type="tel"
          inputMode="tel"
          value={value.phone}
          error={fieldErrors.phone}
          onChange={(e) => setField("phone", e.target.value)}
          placeholder="10-digit Indian mobile number"
          disabled={disabled}
          required
        />
      </div>

      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-pincode`}
          label="PIN Code"
          inputMode="numeric"
          maxLength={6}
          value={value.pincode}
          error={fieldErrors.pincode}
          onChange={(e) => handlePincodeChange(e.target.value)}
          placeholder="6-digit Indian PIN code"
          helperText={
            lookupLoading
              ? "Looking up Indian postal details..."
              : postOffices.length === 1
                ? `Detected: ${postOffices[0].name}${value.district || postOffices[0].district ? `, ${value.district || postOffices[0].district}` : ""}`
                : "Enter 6 digits to auto-detect city, state, and localities."
          }
          disabled={disabled}
          required
        />

        {postOffices.length > 1 ? (
          <Select
            id={`${idPrefix}-post-office`}
            label="Post Office / Locality"
            value={value.postOffice}
            error={fieldErrors.postOffice}
            disabled={disabled}
            options={[
              { value: "", label: "Select post office / locality" },
              ...postOffices.map((po) => ({
                value: po.name,
                label: `${po.name}${po.branchType ? ` (${po.branchType})` : ""}`,
              })),
            ]}
            onChange={(e) => handlePostOfficeSelect(e.target.value)}
            helperText={`${postOffices.length} post offices found for PIN ${value.pincode}. Please choose yours.`}
          />
        ) : (
          <Input
            id={`${idPrefix}-country`}
            label="Country"
            value={value.country || "India"}
            onChange={(e) => setField("country", e.target.value, true)}
            disabled={disabled}
          />
        )}
      </div>

      {lookupError ? (
        <div className="ic-alert ic-alert-error" role="status">
          {lookupError}
        </div>
      ) : null}

      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-house`}
          label="House / Flat / Building No."
          value={value.houseNumber}
          error={fieldErrors.houseNumber}
          onChange={(e) => setField("houseNumber", e.target.value)}
          placeholder="Flat 4B, Heritage Enclave"
          disabled={disabled}
          required
        />
        <Input
          id={`${idPrefix}-street`}
          label="Street / Road"
          value={value.street}
          error={fieldErrors.street}
          onChange={(e) => setField("street", e.target.value)}
          placeholder="MG Road, Sector 12"
          disabled={disabled}
          required
        />
      </div>

      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-locality`}
          label="Area / Locality"
          value={value.locality}
          error={fieldErrors.locality}
          onChange={(e) => setField("locality", e.target.value, true)}
          placeholder="Neighbourhood or locality"
          disabled={disabled}
        />
        <Input
          id={`${idPrefix}-landmark`}
          label="Landmark (optional)"
          value={value.landmark}
          error={fieldErrors.landmark}
          onChange={(e) => setField("landmark", e.target.value)}
          placeholder="Near metro station or temple"
          disabled={disabled}
        />
      </div>

      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-city`}
          label="City / Town"
          value={value.city}
          error={fieldErrors.city}
          onChange={(e) => setField("city", e.target.value, true)}
          placeholder="City"
          disabled={disabled}
          required
        />
        <Input
          id={`${idPrefix}-district`}
          label="District"
          value={value.district}
          error={fieldErrors.district}
          onChange={(e) => setField("district", e.target.value, true)}
          placeholder="District"
          disabled={disabled}
          required
        />
      </div>

      <div className="ic-account-form-grid">
        <Input
          id={`${idPrefix}-state`}
          label="State"
          value={value.state}
          error={fieldErrors.state}
          onChange={(e) => setField("state", e.target.value, true)}
          placeholder="State"
          disabled={disabled}
          required
        />
        {postOffices.length > 1 ? (
          <Input
            id={`${idPrefix}-country`}
            label="Country"
            value={value.country || "India"}
            onChange={(e) => setField("country", e.target.value, true)}
            disabled={disabled}
          />
        ) : null}
      </div>
    </div>
  );
}
