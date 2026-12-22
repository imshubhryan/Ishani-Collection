import assert from "node:assert/strict";
import test from "node:test";
import {
  clearCheckoutDraft,
  readCheckoutDraft,
  sanitizeRedirectPath,
  shouldHydrateSavedAddress,
  validateCheckoutAddress,
  writeCheckoutDraft,
} from "./checkoutDraft.ts";

test("Auth Policy: sanitizeRedirectPath preserves safe internal routes and blocks open redirects", () => {
  assert.equal(sanitizeRedirectPath("/checkout"), "/checkout");
  assert.equal(sanitizeRedirectPath("/account?tab=orders"), "/account?tab=orders");
  assert.equal(sanitizeRedirectPath("https://evil.example"), "/");
  assert.equal(sanitizeRedirectPath("//evil.example"), "/");
  assert.equal(sanitizeRedirectPath(undefined), "/");
});

test("Auth Policy: guest checkout draft persists across login and clears after order", () => {
  const store = new Map<string, string>();
  const origSessionStorage = (globalThis as { sessionStorage?: unknown }).sessionStorage;

  (globalThis as { sessionStorage: unknown }).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    writeCheckoutDraft({
      fullName: "Meera Nair",
      phone: "9876543210",
      addressLine: "12 Silk Market",
      city: "Jaipur",
      stateName: "Rajasthan",
      pincode: "302001",
      paymentId: "cod",
      couponCode: "FESTIVE10",
    });

    const restored = readCheckoutDraft();
    assert.ok(restored);
    assert.equal(restored.fullName, "Meera Nair");
    assert.equal(restored.pincode, "302001");
    assert.equal(restored.paymentId, "cod");
    assert.equal(restored.couponCode, "FESTIVE10");

    clearCheckoutDraft();
    assert.equal(readCheckoutDraft(), null);
  } finally {
    (globalThis as { sessionStorage?: unknown }).sessionStorage = origSessionStorage;
  }
});

test("P1 Checkout Validation: validates empty, malformed PIN, and valid address", () => {
  const emptyErrors = validateCheckoutAddress({
    fullName: "",
    phone: "",
    addressLine: "",
    city: "",
    pincode: "",
  });
  assert.ok(emptyErrors.fullName);
  assert.ok(emptyErrors.pincode);

  const badPinErrors = validateCheckoutAddress({
    fullName: "Meera Nair",
    phone: "9876543210",
    addressLine: "12 Silk Market",
    city: "Jaipur",
    pincode: "123",
  });
  assert.equal(badPinErrors.fullName, undefined);
  assert.equal(badPinErrors.pincode, "Enter a valid 6-digit PIN code.");

  const validErrors = validateCheckoutAddress({
    fullName: "Meera Nair",
    phone: "9876543210",
    addressLine: "12 Silk Market",
    city: "Jaipur",
    pincode: "302001",
  });
  assert.deepEqual(validErrors, {});
});

test("P1 Checkout Draft: handles corrupted stored drafts safely and blocks stale saved-address hydration", () => {
  const store = new Map<string, string>();
  const origSessionStorage = (globalThis as { sessionStorage?: unknown }).sessionStorage;

  (globalThis as { sessionStorage: unknown }).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    store.set("ishani_checkout_draft_v1", "{not-valid-json");
    assert.equal(readCheckoutDraft(), null);

    assert.equal(shouldHydrateSavedAddress(null, false), true);
    assert.equal(shouldHydrateSavedAddress(null, true), false);
    assert.equal(
      shouldHydrateSavedAddress(
        {
          fullName: "Meera",
          phone: "9876543210",
          addressLine: "12 Silk Market",
          city: "Jaipur",
          stateName: "Rajasthan",
          pincode: "302001",
          paymentId: "upi",
          couponCode: "",
        },
        false
      ),
      false
    );
  } finally {
    (globalThis as { sessionStorage?: unknown }).sessionStorage = origSessionStorage;
  }
});
