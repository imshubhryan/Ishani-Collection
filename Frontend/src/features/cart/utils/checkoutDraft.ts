export interface CheckoutDraft {
  fullName: string;
  phone: string;
  addressLine: string;
  city: string;
  stateName: string;
  pincode: string;
  paymentId: "upi" | "card" | "netbanking" | "cod";
  couponCode: string;
}

const CHECKOUT_DRAFT_KEY = "ishani_checkout_draft_v1";

export function sanitizeRedirectPath(raw?: string | null): string {
  if (!raw || typeof raw !== "string") {
    return "/";
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  return trimmed;
}

export function readCheckoutDraft(): CheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft>;
    if (!parsed || typeof parsed !== "object") return null;
    const paymentId =
      parsed.paymentId === "upi" ||
      parsed.paymentId === "card" ||
      parsed.paymentId === "netbanking" ||
      parsed.paymentId === "cod"
        ? parsed.paymentId
        : "upi";
    return {
      fullName: typeof parsed.fullName === "string" ? parsed.fullName : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      addressLine: typeof parsed.addressLine === "string" ? parsed.addressLine : "",
      city: typeof parsed.city === "string" ? parsed.city : "",
      stateName: typeof parsed.stateName === "string" && parsed.stateName ? parsed.stateName : "Delhi NCR",
      pincode: typeof parsed.pincode === "string" ? parsed.pincode : "",
      paymentId,
      couponCode: typeof parsed.couponCode === "string" ? parsed.couponCode : "",
    };
  } catch {
    return null;
  }
}

export function writeCheckoutDraft(draft: CheckoutDraft): void {
  try {
    sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCheckoutDraft(): void {
  try {
    sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function shouldHydrateSavedAddress(
  initialDraft: CheckoutDraft | null,
  hasUserEdited: boolean
): boolean {
  if (hasUserEdited) {
    return false;
  }
  if (!initialDraft) {
    return true;
  }
  return !(
    initialDraft.addressLine.trim() ||
    initialDraft.pincode.trim() ||
    initialDraft.city.trim()
  );
}

export interface CheckoutAddressInput {
  fullName: string;
  phone: string;
  addressLine: string;
  city: string;
  pincode: string;
}

export function validateCheckoutAddress(
  input: CheckoutAddressInput
): Partial<Record<keyof CheckoutAddressInput, string>> {
  const errors: Partial<Record<keyof CheckoutAddressInput, string>> = {};
  if (!input.fullName.trim()) {
    errors.fullName = "Recipient full name is required.";
  }
  if (!input.phone.trim()) {
    errors.phone = "Mobile number is required.";
  }
  if (!input.addressLine.trim()) {
    errors.addressLine = "Street address is required.";
  }
  if (!input.city.trim()) {
    errors.city = "City is required.";
  }
  if (!/^\d{6}$/.test(input.pincode.trim())) {
    errors.pincode = "Enter a valid 6-digit PIN code.";
  }
  return errors;
}
