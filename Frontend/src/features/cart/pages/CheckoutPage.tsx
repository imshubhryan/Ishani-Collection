import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAppSelector } from "../../../app/hooks";
import { accountService } from "../../account/services/account.service";
import type { CustomerAddress } from "../../account/types/account.types";
import { paymentApiService } from "../../payments/paymentApi.service";
import { openRazorpayCheckout } from "../../payments/razorpayClient";
import { ApiError } from "../../shared/api/apiClient";
import {
  lookupIndianPincode,
  type PostOfficeOption,
} from "../../shared/api/publicPincode.service";
import {
  checkShippingServiceability,
  getPublicSettings,
  type ShippingServiceabilityResponse,
} from "../../shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import {
  clearCheckoutDraft,
  readCheckoutDraft,
  shouldHydrateSavedAddress,
  validateCheckoutAddress,
  writeCheckoutDraft,
  type CheckoutAddressInput,
} from "../utils/checkoutDraft";
import {
  calculateCodSurchargePaise,
  calculateRemainingForFreeShippingInr,
  calculateShippingPaise,
} from "../../shared/utils/shipping";
import { focusFirstInvalidField } from "../../shared/utils/formFocus";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import {
  formatInr,
  formatPaiseToInr,
  formatQuantityWithUnit,
} from "../../shared/utils/formatCurrency";

const PAYMENT_METHODS = [
  {
    id: "upi",
    title: "UPI Instant Pay",
    subtitle: "GPay, PhonePe, BHIM or any UPI ID",
  },
  {
    id: "card",
    title: "Credit or Debit Card",
    subtitle: "Visa, Mastercard, RuPay",
  },
  {
    id: "netbanking",
    title: "Net Banking",
    subtitle: "HDFC, ICICI, SBI & major banks",
  },
  {
    id: "cod",
    title: "Cash on Delivery",
    subtitle: "3% COD fee applies on order + shipping",
  },
] as const;

export function CheckoutPage(): ReactElement {
  const { user } = useAppSelector((state) => state.auth);
  const { cartItems, setLastOrder, clearCart, revalidateCartPrices } = useStorefrontUi();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const viewState = searchParams.get("state") ?? "ready";

  const [initialDraft] = useState(() => readCheckoutDraft());
  const [fullName, setFullName] = useState(initialDraft?.fullName || user?.name || "");
  const [phone, setPhone] = useState(initialDraft?.phone || user?.phone || "");
  const [addressLine, setAddressLine] = useState(initialDraft?.addressLine || "");
  const [locality, setLocality] = useState("");
  const [postOffice, setPostOffice] = useState("");
  const [landmark, setLandmark] = useState("");
  const [city, setCity] = useState(initialDraft?.city || "");
  const [district, setDistrict] = useState("");
  const [stateName, setStateName] = useState(initialDraft?.stateName || "Delhi NCR");
  const [pincode, setPincode] = useState(initialDraft?.pincode || "");
  const [postOffices, setPostOffices] = useState<PostOfficeOption[]>([]);
  const [pinLookupLoading, setPinLookupLoading] = useState(false);
  const [pinLookupError, setPinLookupError] = useState<string | null>(null);
  const manualPostalEditsRef = useRef<Set<"city" | "district" | "state" | "locality">>(new Set());
  const lastLookedUpPinRef = useRef<string>("");
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(Boolean(user));
  const [serviceability, setServiceability] = useState<ShippingServiceabilityResponse | null>(null);
  const [serviceabilityLoading, setServiceabilityLoading] = useState(false);
  const [serviceabilityError, setServiceabilityError] = useState<string | null>(null);

  const [selectedAddressId, setSelectedAddressId] = useState<string>("new");
  const [freeShippingPaise, setFreeShippingPaise] = useState<number | null>(null);
  const [shippingFlatPaise, setShippingFlatPaise] = useState<number | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [paymentId, setPaymentId] = useState<
    "upi" | "card" | "netbanking" | "cod"
  >(initialDraft?.paymentId || "upi");

  useEffect(() => {
    const trimmed = pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(trimmed)) {
      setServiceability(null);
      setServiceabilityError(null);
      setServiceabilityLoading(false);
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      setServiceabilityLoading(true);
      setServiceabilityError(null);
      void checkShippingServiceability(trimmed, paymentId === "cod")
        .then((res) => {
          if (active) setServiceability(res);
        })
        .catch((err) => {
          if (active) {
            setServiceability(null);
            setServiceabilityError(
              err instanceof ApiError ? err.message : "Could not check pincode serviceability."
            );
          }
        })
        .finally(() => {
          if (active) setServiceabilityLoading(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pincode, paymentId]);

  useEffect(() => {
    const cleanPin = pincode.trim();
    if (!cleanPin || cleanPin.length < 6) {
      setPostOffices([]);
      setPinLookupError(null);
      setPinLookupLoading(false);
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setPostOffices([]);
      setPinLookupLoading(false);
      setPinLookupError("Enter a valid 6-digit Indian PIN code.");
      return;
    }
    if (lastLookedUpPinRef.current === cleanPin) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPinLookupLoading(true);
      setPinLookupError(null);
      void lookupIndianPincode(cleanPin, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          lastLookedUpPinRef.current = res.pincode;
          setPostOffices(res.postOffices);
          if (!manualPostalEditsRef.current.has("city") && res.city) {
            setCity(res.city);
          }
          if (!manualPostalEditsRef.current.has("district")) {
            setDistrict(res.district ?? "");
          }
          if (!manualPostalEditsRef.current.has("state") && res.state) {
            setStateName(res.state);
          }
          if (res.postOffices.length === 1) {
            setPostOffice(res.postOffices[0].name);
            if (!manualPostalEditsRef.current.has("locality")) {
              setLocality(res.postOffices[0].name);
            }
          } else {
            setPostOffice("");
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setPostOffices([]);
          setPinLookupError(
            err instanceof ApiError
              ? err.message
              : "Postal lookup is unavailable. Please enter city, district, and state manually."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setPinLookupLoading(false);
          }
        });
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pincode]);
  const [couponCode, setCouponCode] = useState(initialDraft?.couponCode || "");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountInr: number;
  } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof CheckoutAddressInput, string>>
  >({});
  const hasUserEditedRef = useRef(false);
  const draftStateRef = useRef({
    fullName,
    phone,
    addressLine,
    city,
    stateName,
    pincode,
    paymentId,
    couponCode,
  });
  draftStateRef.current = {
    fullName,
    phone,
    addressLine,
    city,
    stateName,
    pincode,
    paymentId,
    couponCode,
  };

  useEffect(() => {
    if (!hasUserEditedRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      writeCheckoutDraft(draftStateRef.current);
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [fullName, phone, addressLine, city, stateName, pincode, paymentId, couponCode]);

  useEffect(() => {
    let active = true;
    setSettingsStatus("loading");
    void getPublicSettings()
      .then((s) => {
        if (active) {
          setFreeShippingPaise(s.freeShippingAbovePaise);
          setShippingFlatPaise(s.shippingFlatRatePaise);
          setSettingsStatus("loaded");
        }
      })
      .catch(() => {
        if (active) {
          setSettingsStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubSettings = subscribeStorefrontSync(["settings"], () => {
      void getPublicSettings(true)
        .then((s) => {
          if (active) {
            setFreeShippingPaise(s.freeShippingAbovePaise);
            setShippingFlatPaise(s.shippingFlatRatePaise);
            setSettingsStatus("loaded");
          }
        })
        .catch(() => undefined);
    });
    const unsubProducts = subscribeStorefrontSync(["products", "sales"], () => {
      if (cartItems.length === 0) return;
      void revalidateCartPrices()
        .then((changed) => {
          if (active && changed) {
            showToast("Bag pricing updated to reflect current store changes.", "info");
          }
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      unsubSettings();
      unsubProducts();
    };
  }, [cartItems.length, revalidateCartPrices, showToast]);

  const applySavedAddress = (addr: CustomerAddress): void => {
    setSelectedAddressId(addr._id);
    setFullName(addr.fullName);
    setPhone(addr.phone);
    setAddressLine(
      [addr.houseNumber, addr.street].filter(Boolean).join(", ") ||
        [addr.line1, addr.line2].filter(Boolean).join(", ")
    );
    setLocality(addr.locality || "");
    setPostOffice(addr.postOffice || "");
    setLandmark(addr.landmark || "");
    setCity(addr.city);
    setDistrict(addr.district || "");
    setStateName(addr.state || "Delhi NCR");
    lastLookedUpPinRef.current = addr.pincode;
    manualPostalEditsRef.current.clear();
    setPostOffices([]);
    setPinLookupError(null);
    setPincode(addr.pincode);
  };

  useEffect(() => {
    if (!user) {
      setAddressesLoading(false);
      return;
    }
    let active = true;
    setAddressesLoading(true);
    void accountService
      .listAddresses()
      .then((res) => {
        if (!active || !res.items?.length) {
          return;
        }
        setSavedAddresses(res.items);
        const preferred = res.items.find((a) => a.isDefault) ?? res.items[0];
        if (preferred && shouldHydrateSavedAddress(initialDraft, hasUserEditedRef.current)) {
          applySavedAddress(preferred);
        }
      })
      .catch(() => {
        // Ignore address fetch failure; user can still enter manually.
      })
      .finally(() => {
        if (active) {
          setAddressesLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  const subtotalPaise = cartItems.reduce(
    (sum, item) => sum + Math.round(item.product.priceInr * 100 * item.quantity),
    0
  );
  const subtotal = Math.round(subtotalPaise / 100);
  const discountPaise = appliedCoupon
    ? Math.min(subtotalPaise, Math.round(appliedCoupon.discountInr * 100))
    : 0;
  const discountInr = Math.round(discountPaise / 100);
  const discountedSubtotalPaise = Math.max(0, subtotalPaise - discountPaise);
  const discountedSubtotal = Math.round(discountedSubtotalPaise / 100);
  const shippingPaise =
    settingsStatus === "loaded" &&
    shippingFlatPaise !== null &&
    freeShippingPaise !== null
      ? calculateShippingPaise(
          discountedSubtotalPaise,
          shippingFlatPaise,
          freeShippingPaise
        )
      : 0;
  const { codChargePaise } = calculateCodSurchargePaise(
    discountedSubtotalPaise,
    shippingPaise,
    paymentId
  );
  const remainingForFreeShipping =
    settingsStatus === "loaded" && freeShippingPaise !== null
      ? calculateRemainingForFreeShippingInr(discountedSubtotal, freeShippingPaise)
      : 0;
  const totalPaise = discountedSubtotalPaise + shippingPaise + codChargePaise;

  useEffect(() => {
    let active = true;
    void revalidateCartPrices().then((changed) => {
      if (active && changed) {
        showToast(
          "Sale pricing in your bag was updated to reflect current active campaigns.",
          "info"
        );
      }
    });
    return () => {
      active = false;
    };
  }, [revalidateCartPrices, showToast]);

  const hasSaleDiscountInCart = cartItems.some((item) => Boolean(item.product.hasActiveSale));

  useEffect(() => {
    if (hasSaleDiscountInCart && appliedCoupon) {
      setAppliedCoupon(null);
      setCouponError("Promo coupons cannot be combined with active Sale Campaign discounts.");
    }
  }, [hasSaleDiscountInCart, appliedCoupon]);

  const handleApplyCoupon = async (): Promise<void> => {
    const trimmed = couponCode.trim().toUpperCase();
    setCouponError(null);
    if (!trimmed) {
      setAppliedCoupon(null);
      return;
    }
    if (hasSaleDiscountInCart) {
      setAppliedCoupon(null);
      setCouponError("Promo coupons cannot be combined with active Sale Campaign discounts.");
      return;
    }
    if (!user) {
      setCouponError("Please sign in to apply a coupon code.");
      return;
    }
    setCouponLoading(true);
    try {
      const res = await paymentApiService.validateCoupon(trimmed, subtotal * 100);
      const nextDiscountInr = Math.round(res.discountPaise / 100);
      setAppliedCoupon({ code: res.code, discountInr: nextDiscountInr });
      setCouponCode(res.code);
      showToast(`Coupon ${res.code} applied.`, "success");
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err instanceof ApiError ? err.message : "Could not apply coupon.");
    } finally {
      setCouponLoading(false);
    }
  };

  const runRazorpayFlow = async (
    orderId: string,
    razorpayConfig: NonNullable<
      Awaited<ReturnType<typeof paymentApiService.createCheckoutOrder>>["razorpay"]
    >
  ): Promise<void> => {
    const outcome = await openRazorpayCheckout(razorpayConfig);

    if (outcome.status === "dismissed") {
      await paymentApiService.recordRazorpayFailure({
        orderId,
        razorpay_order_id: razorpayConfig.orderId,
        reason: "Checkout closed before payment completion",
        dismissed: true,
      });
      setErrorMsg(
        "Payment was cancelled before completion. Your order is saved — you can retry payment below."
      );
      showToast("Payment window closed.", "info");
      return;
    }

    if (outcome.status === "failed") {
      await paymentApiService.recordRazorpayFailure({
        orderId,
        razorpay_order_id: razorpayConfig.orderId,
        razorpay_payment_id: outcome.paymentId,
        reason: outcome.reason,
        dismissed: false,
      });
      setErrorMsg(
        `${outcome.reason} You can retry payment safely without placing a duplicate order.`
      );
      showToast("Payment failed. Please retry.", "error");
      return;
    }

    const verified = await paymentApiService.verifyRazorpayPayment({
      orderId,
      razorpay_order_id: outcome.response.razorpay_order_id,
      razorpay_payment_id: outcome.response.razorpay_payment_id,
      razorpay_signature: outcome.response.razorpay_signature,
    });

    const chosenPayment =
      PAYMENT_METHODS.find((m) => m.id === paymentId)?.title ?? "Razorpay";

    setLastOrder({
      orderId: verified.order.orderNumber,
      placedAt: "Payment verified via Razorpay",
      recipientName: fullName.trim(),
      addressSummary: `${addressLine.trim()}, ${city.trim()}, ${stateName} ${pincode.trim()}`,
      paymentMethod: chosenPayment,
      items: cartItems,
      subtotalInr: Math.round(verified.order.subtotalPaise / 100),
      shippingInr: Math.round(verified.order.shippingPaise / 100),
      totalInr: Math.round(verified.order.totalPaise / 100),
    });
    clearCart();
    clearCheckoutDraft();
    setPendingOrderId(null);

    if (verified.status === "verification_pending") {
      showToast("Payment verification is pending.", "info");
      navigate(`/order-confirmation?orderId=${verified.order._id}&pending=1`);
    } else {
      showToast("Payment verified. Order confirmed.", "success");
      navigate(`/order-confirmation?orderId=${verified.order._id}`);
    }
  };

  const handlePlaceOrder = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (!user) {
      writeCheckoutDraft({
        fullName,
        phone,
        addressLine,
        city,
        stateName,
        pincode,
        paymentId,
        couponCode,
      });
      navigate("/login", {
        state: {
          from: "/checkout",
          notice:
            "Please sign in or create an account to place your order. Your bag and entered shipping details are saved.",
        },
      });
      return;
    }

    const formEl = event.currentTarget;
    const errors = validateCheckoutAddress({
      fullName,
      phone,
      addressLine,
      city,
      pincode,
    });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMsg("Please fill in your complete shipping address and a valid 6-digit PIN code.");
      requestAnimationFrame(() => {
        focusFirstInvalidField(formEl);
      });
      return;
    }
    setFieldErrors({});

    setSubmitting(true);
    try {
      if (pendingOrderId && paymentId !== "cod") {
        const retryRes = await paymentApiService.retryOrderPayment(pendingOrderId);
        if (retryRes.razorpay) {
          await runRazorpayFlow(retryRes.order._id, retryRes.razorpay);
        }
        return;
      }

      const res = await paymentApiService.createCheckoutOrder({
        items: cartItems.map(({ product, quantity }) => ({
          productId: product.id,
          slug: product.slug,
          variantId: product.variantId,
          colour: product.colorName,
          quantity,
        })),
        shippingAddress: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          line1: addressLine.trim(),
          line2: [locality.trim(), postOffice.trim()].filter(Boolean).join(", "),
          locality: locality.trim(),
          postOffice: postOffice.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          district: district.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          country: "India",
        },
        paymentMethod: paymentId,
        couponCode: couponCode.trim() || null,
      });

      if (!res.paymentRequired) {
        setLastOrder({
          orderId: res.order.orderNumber,
          placedAt: "Cash on Delivery confirmed",
          recipientName: fullName.trim(),
          addressSummary: `${addressLine.trim()}, ${city.trim()}, ${stateName} ${pincode.trim()}`,
          paymentMethod: "Cash on Delivery",
          items: cartItems,
          subtotalInr: Math.round(res.order.subtotalPaise / 100),
          shippingInr: Math.round(res.order.shippingPaise / 100),
          totalInr: Math.round(res.order.totalPaise / 100),
        });
        clearCart();
        clearCheckoutDraft();
        showToast("Order placed with Cash on Delivery.", "success");
        navigate(`/order-confirmation?orderId=${res.order._id}`);
        return;
      }

      setPendingOrderId(res.order._id);
      if (res.razorpay) {
        await runRazorpayFlow(res.order._id, res.razorpay);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Unable to process checkout. Please try again."
      );
      showToast("Checkout error. Please review the message.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="checkout-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Secure Checkout &middot; Razorpay Secured</p>
          <h1 id="checkout-title" className="ic-page-title">
            Delivery &amp; Payment
          </h1>
          <p className="ic-card-subtitle">
            Complete your order securely with Razorpay (UPI, Cards, Net Banking) or Cash on Delivery.
          </p>
        </div>
        <Badge variant="primary">3 Steps &middot; Verified Checkout</Badge>
      </header>

      {viewState === "loading" ? (
        <Skeleton variant="checkout" />
      ) : viewState === "error" ? (
        <ErrorState
          title="Unable to initialize checkout"
          message="Please retry loading your delivery and payment summary."
          onRetry={() => setSearchParams({})}
        />
      ) : viewState === "empty" || cartItems.length === 0 ? (
        <EmptyState
          eyebrow="No Items"
          title="Add fabrics before checking out"
          description="Your shopping bag is currently empty."
          actionLabel="Browse Shop"
          actionTo="/shop"
        />
      ) : (
        <form className="ic-cart-layout" onSubmit={(e) => void handlePlaceOrder(e)} noValidate>
          <div className="ic-account-stack">
            {!user ? (
              <div className="ic-alert" role="status">
                <span>
                  You can review your bag and shipping details as a guest. To place your order, please{" "}
                </span>
                <Link
                  to="/login"
                  state={{ from: "/checkout" }}
                  onClick={() =>
                    writeCheckoutDraft({
                      fullName,
                      phone,
                      addressLine,
                      city,
                      stateName,
                      pincode,
                      paymentId,
                      couponCode,
                    })
                  }
                  style={{ fontWeight: 600, textDecoration: "underline" }}
                >
                  sign in
                </Link>
                <span> or </span>
                <Link
                  to="/register"
                  state={{ from: "/checkout" }}
                  onClick={() =>
                    writeCheckoutDraft({
                      fullName,
                      phone,
                      addressLine,
                      city,
                      stateName,
                      pincode,
                      paymentId,
                      couponCode,
                    })
                  }
                  style={{ fontWeight: 600, textDecoration: "underline" }}
                >
                  create an account
                </Link>
                <span> (your bag and entered details stay saved).</span>
              </div>
            ) : null}

            {errorMsg ? (
              <div className="ic-alert ic-alert-error" role="alert">
                {errorMsg}
              </div>
            ) : null}

            <div className="ic-card">
              <header className="ic-card-header">
                <p className="ic-eyebrow">Step 1 of 3</p>
                <h2 className="ic-card-title">Shipping Address</h2>
              </header>

              {addressesLoading ? (
                <div style={{ marginBottom: "var(--space-4)" }}>
                  <Skeleton variant="line" count={2} />
                </div>
              ) : savedAddresses.length > 0 ? (
                <div className="ic-saved-address-bar" role="radiogroup" aria-label="Saved shipping addresses">
                  {savedAddresses.map((addr) => (
                    <button
                      key={addr._id}
                      type="button"
                      role="radio"
                      aria-checked={selectedAddressId === addr._id}
                      className={`ic-saved-address-chip ${
                        selectedAddressId === addr._id ? "is-selected" : ""
                      }`}
                      onClick={() => applySavedAddress(addr)}
                    >
                      <strong>{addr.label || "Saved"}</strong>
                      <span>
                        {addr.line1}, {addr.city} {addr.pincode}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedAddressId === "new"}
                    className={`ic-saved-address-chip ${
                      selectedAddressId === "new" ? "is-selected" : ""
                    }`}
                    onClick={() => {
                      setSelectedAddressId("new");
                      setFullName(user?.name ?? "");
                      setPhone(user?.phone ?? "");
                      setAddressLine("");
                      setCity("");
                      setPincode("");
                    }}
                  >
                    <strong>New Address</strong>
                    <span>Enter another delivery location</span>
                  </button>
                </div>
              ) : null}

              <div className="ic-form">
                <Input
                  id="checkout-name"
                  label="Recipient Full Name"
                  value={fullName}
                  error={fieldErrors.fullName}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setFullName(e.target.value);
                    if (fieldErrors.fullName) {
                      setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                    }
                  }}
                  required
                />

                <Input
                  id="checkout-phone"
                  label="Mobile Number"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  error={fieldErrors.phone}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setPhone(e.target.value);
                    if (fieldErrors.phone) {
                      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                    }
                  }}
                  required
                />

                <Input
                  id="checkout-address"
                  label="Street Address / Apartment"
                  value={addressLine}
                  error={fieldErrors.addressLine}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setAddressLine(e.target.value);
                    if (fieldErrors.addressLine) {
                      setFieldErrors((prev) => ({ ...prev, addressLine: undefined }));
                    }
                  }}
                  required
                />

                <div className="ic-payment-grid">
                  <Input
                    id="checkout-city"
                    label="City"
                    value={city}
                    error={fieldErrors.city}
                    onChange={(e) => {
                      hasUserEditedRef.current = true;
                      manualPostalEditsRef.current.add("city");
                      setCity(e.target.value);
                      if (fieldErrors.city) {
                        setFieldErrors((prev) => ({ ...prev, city: undefined }));
                      }
                    }}
                    required
                  />
                  <Input
                    id="checkout-district"
                    label="District"
                    value={district}
                    onChange={(e) => {
                      hasUserEditedRef.current = true;
                      manualPostalEditsRef.current.add("district");
                      setDistrict(e.target.value);
                    }}
                    placeholder="District"
                  />
                </div>

                <div className="ic-payment-grid">
                  <Input
                    id="checkout-locality"
                    label="Area / Locality"
                    value={locality}
                    onChange={(e) => {
                      hasUserEditedRef.current = true;
                      manualPostalEditsRef.current.add("locality");
                      setLocality(e.target.value);
                    }}
                    placeholder="Locality or neighbourhood"
                  />
                  <Input
                    id="checkout-landmark"
                    label="Landmark (optional)"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Nearby landmark"
                  />
                </div>

                <div className="ic-payment-grid">
                  <Input
                    id="checkout-state"
                    label="State / Region"
                    value={stateName}
                    onChange={(e) => {
                      manualPostalEditsRef.current.add("state");
                      setStateName(e.target.value);
                    }}
                    required
                  />
                  <Input
                    id="checkout-country"
                    label="Country"
                    value="India"
                    readOnly
                    disabled
                  />
                </div>

                <Input
                  id="checkout-pincode"
                  label="PIN Code"
                  inputMode="numeric"
                  maxLength={6}
                  value={pincode}
                  error={fieldErrors.pincode}
                  helperText={
                    pinLookupLoading
                      ? "Looking up Indian postal details..."
                      : postOffices.length === 1
                        ? `Detected Post Office: ${postOffices[0].name}`
                        : "Enter 6 digits to auto-detect city, district, and state."
                  }
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 6);
                    if (digitsOnly !== pincode) {
                      lastLookedUpPinRef.current = "";
                      manualPostalEditsRef.current.delete("city");
                      manualPostalEditsRef.current.delete("district");
                      manualPostalEditsRef.current.delete("state");
                      manualPostalEditsRef.current.delete("locality");
                      setPostOffice("");
                    }
                    setPincode(digitsOnly);
                    if (fieldErrors.pincode) {
                      setFieldErrors((prev) => ({ ...prev, pincode: undefined }));
                    }
                  }}
                  required
                />

                {postOffices.length > 1 ? (
                  <Select
                    id="checkout-post-office"
                    label="Post Office / Locality"
                    value={postOffice}
                    options={[
                      { value: "", label: "Select post office / locality" },
                      ...postOffices.map((po) => ({
                        value: po.name,
                        label: `${po.name}${po.branchType ? ` (${po.branchType})` : ""}`,
                      })),
                    ]}
                    onChange={(e) => {
                      const chosen = e.target.value;
                      setPostOffice(chosen);
                      if (chosen && !manualPostalEditsRef.current.has("locality")) {
                        setLocality(chosen);
                      }
                    }}
                    helperText={`${postOffices.length} post offices found for PIN ${pincode}. Please select yours.`}
                  />
                ) : null}

                {pinLookupError ? (
                  <div className="ic-alert ic-alert-error" role="status">
                    {pinLookupError}
                  </div>
                ) : null}

                {serviceabilityLoading ? (
                  <p className="ic-helper" role="status" style={{ margin: 0 }}>
                    Checking delivery serviceability for {pincode.trim()}...
                  </p>
                ) : serviceabilityError ? (
                  <p className="ic-helper" role="alert" style={{ margin: 0, color: "var(--color-error, #991b1b)" }}>
                    {serviceabilityError}
                  </p>
                ) : serviceability?.configured && serviceability.serviceable === false ? (
                  <div className="ic-alert ic-alert-error" role="alert">
                    Delivery via Shiprocket is currently unavailable for PIN code {serviceability.pincode}.
                  </div>
                ) : serviceability?.configured && serviceability.serviceable === true ? (
                  <div
                    className="ic-helper"
                    role="status"
                    style={{
                      margin: 0,
                      padding: "var(--space-2) var(--space-3)",
                      border: "1px solid var(--color-border)",
                      borderRadius: "var(--radius-sm)",
                    }}
                  >
                    {(() => {
                      const preferred =
                        serviceability.couriers.find(
                          (c) => c.courierCompanyId === serviceability.recommendedCourierId
                        ) ?? serviceability.couriers[0];
                      const codSupported = serviceability.couriers.some((c) => c.codAvailable);
                      return (
                        <span>
                          Deliverable to <strong>{serviceability.pincode}</strong>
                          {preferred?.courierName ? ` via ${preferred.courierName}` : ""}
                          {preferred?.etd ? ` · Estimated delivery: ${preferred.etd}` : ""}
                          {paymentId === "cod"
                            ? codSupported
                              ? " · COD available"
                              : " · COD unavailable for this PIN code"
                            : ""}
                        </span>
                      );
                    })()}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="ic-card">
              <header className="ic-card-header">
                <p className="ic-eyebrow">Step 2 of 3</p>
                <h2 className="ic-card-title">Cutting &amp; Packaging</h2>
              </header>
              <p className="ic-card-subtitle">
                Every metre-based bolt is cut continuously in a single piece and wrapped in unbleached muslin cloth before insured dispatch.
              </p>
            </div>

            <div className="ic-card">
              <header className="ic-card-header">
                <p className="ic-eyebrow">Step 3 of 3</p>
                <h2 className="ic-card-title">Payment Method</h2>
              </header>

              <div className="ic-payment-grid" role="radiogroup" aria-label="Payment method">
                {PAYMENT_METHODS.map((method) => {
                  const selected = paymentId === method.id;
                  return (
                    <label
                      key={method.id}
                      className={`ic-radio-card ${selected ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="payment-method"
                        value={method.id}
                        checked={selected}
                        onChange={() => setPaymentId(method.id)}
                      />
                      <div>
                        <strong style={{ display: "block", fontSize: "var(--text-sm)" }}>
                          {method.title}
                        </strong>
                        <span className="ic-helper">{method.subtitle}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <aside className="ic-summary-panel" aria-label="Checkout summary">
            <h2 className="ic-card-title" style={{ margin: 0 }}>
              Order Summary
            </h2>

            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
              {cartItems.map(({ product, quantity }) => (
                <div
                  key={product.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "var(--space-2)",
                    paddingBottom: "var(--space-2)",
                    borderBottom: "1px solid var(--color-border)",
                    fontSize: "var(--text-xs)",
                  }}
                >
                  <div>
                    <strong style={{ display: "block", color: "var(--color-text)" }}>
                      {product.name}
                    </strong>
                    <span className="ic-helper">
                      {formatQuantityWithUnit(quantity, product.unitShort)} &middot;{" "}
                      {product.saleUnit}
                    </span>
                  </div>
                  <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                    {formatInr(Math.round(product.priceInr * quantity))}
                  </strong>
                </div>
              ))}
            </div>

            <div className="ic-summary-row">
              <span>Subtotal</span>
              <strong>{formatInr(subtotal)}</strong>
            </div>

            {discountInr > 0 && appliedCoupon ? (
              <div className="ic-summary-row" style={{ color: "var(--color-success)" }}>
                <span>Discount ({appliedCoupon.code})</span>
                <strong>&minus;{formatInr(discountInr)}</strong>
              </div>
            ) : null}

            <div className="ic-summary-row">
              <span>Shipping</span>
              <strong>
                {settingsStatus === "loading"
                  ? "Calculating..."
                  : settingsStatus === "error"
                    ? "Unavailable (calculated by server)"
                    : shippingPaise === 0
                      ? "FREE"
                      : formatPaiseToInr(shippingPaise)}
              </strong>
            </div>

            {codChargePaise > 0 ? (
              <div className="ic-summary-row">
                <span>COD Fee (3%)</span>
                <strong>{formatPaiseToInr(codChargePaise)}</strong>
              </div>
            ) : null}

            {settingsStatus === "loaded" &&
            freeShippingPaise !== null &&
            freeShippingPaise > 0 &&
            remainingForFreeShipping > 0 ? (
              <p className="ic-helper" style={{ margin: 0 }} data-testid="checkout-free-shipping-hint">
                Add {formatInr(remainingForFreeShipping)} more for free shipping.
              </p>
            ) : null}

            <div className="ic-summary-row ic-summary-total">
              <span>Total Payable</span>
              <span>{formatPaiseToInr(totalPaise)}</span>
            </div>

            <div>
              <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "flex-end" }}>
                <div style={{ flex: 1 }}>
                  <Input
                    id="checkout-coupon"
                    label="Coupon Code (optional)"
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      setCouponError(null);
                      if (appliedCoupon && e.target.value.trim().toUpperCase() !== appliedCoupon.code) {
                        setAppliedCoupon(null);
                      }
                    }}
                    placeholder="Enter coupon code"
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={couponLoading}
                  onClick={() => void handleApplyCoupon()}
                >
                  {couponLoading ? "Applying..." : "Apply"}
                </Button>
              </div>
              {couponError ? (
                <p className="ic-helper" style={{ color: "var(--color-error)", marginTop: "4px" }} role="alert">
                  {couponError}
                </p>
              ) : null}
            </div>

            <Button type="submit" variant="primary" size="lg" fullWidth loading={submitting}>
              {submitting
                ? paymentId === "cod"
                  ? "Placing Order..."
                  : "Initializing Razorpay..."
                : pendingOrderId && paymentId !== "cod"
                  ? "Retry Razorpay Payment"
                  : paymentId === "cod"
                    ? "Place COD Order"
                    : "Pay Now with Razorpay"}
            </Button>

            <Button variant="text" fullWidth to="/cart">
              &larr; Return to Bag
            </Button>
          </aside>
        </form>
      )}
    </section>
  );
}
