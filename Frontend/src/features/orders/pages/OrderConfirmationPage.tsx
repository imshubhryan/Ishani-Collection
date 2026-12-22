import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { accountService } from "../../account/services/account.service";
import type { CustomerOrder } from "../../account/types/account.types";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useStorefrontUi } from "../../shared/state/storefrontContext";
import {
  formatInr,
  formatPaiseToInr,
  formatQuantityWithUnit,
} from "../../shared/utils/formatCurrency";

export function OrderConfirmationPage(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const { lastOrder } = useStorefrontUi();
  const viewState = searchParams.get("state") ?? "ready";
  const orderIdParam = searchParams.get("orderId");

  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(orderIdParam));
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadOrder = useCallback(async (): Promise<void> => {
    if (!orderIdParam) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await accountService.getOrder(orderIdParam);
      if (mountedRef.current) {
        setOrder(res.order);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiError ? err.message : "Could not load order confirmation.");
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [orderIdParam]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  if (viewState === "loading" || loading) {
    return (
      <section aria-label="Loading order confirmation">
        <Skeleton variant="line" count={5} />
      </section>
    );
  }

  if (viewState === "error" || error) {
    return (
      <ErrorState
        title="Could not display order receipt"
        message={error ?? "Please retry loading your order reference."}
        onRetry={() => {
          if (orderIdParam) {
            void loadOrder();
          } else {
            setSearchParams({});
          }
        }}
        homeFallback
      />
    );
  }

  if (order) {
    const isPaid = order.payment.status === "paid";
    const isPendingVerification = order.payment.status === "verification_pending";
    const badgeVariant = isPaid
      ? "success"
      : isPendingVerification
        ? "warning"
        : order.payment.method === "cod"
          ? "primary"
          : "neutral";
    const badgeLabel = isPaid
      ? "Payment Verified & Order Confirmed"
      : isPendingVerification
        ? "Payment Verification Pending"
        : order.payment.method === "cod"
          ? "Cash on Delivery Confirmed"
          : `Payment Status: ${order.payment.status}`;

    return (
      <section
        aria-labelledby="order-confirm-title"
        style={{ maxWidth: "820px", margin: "0 auto" }}
      >
        <div className="ic-card">
          <div className="ic-card-emblem-wrap">
            <div className="ic-card-emblem-box">
              <img
                src={ishaniLogo}
                alt="Ishani Collection monogram"
                className="ic-card-emblem-img"
              />
            </div>
          </div>

          <header className="ic-card-header" style={{ textAlign: "center" }}>
            <div style={{ marginBottom: "var(--space-3)" }}>
              <Badge variant={badgeVariant}>{badgeLabel}</Badge>
            </div>
            <h1 id="order-confirm-title" className="ic-page-title">
              Thank you, {order.shippingAddress.fullName || "Valued Customer"}
            </h1>
            <p className="ic-card-subtitle">
              Order <strong>{order.orderNumber}</strong> &middot; Placed{" "}
              {new Date(order.createdAt).toLocaleString("en-IN")}
            </p>
          </header>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "var(--space-4)",
              padding: "var(--space-4)",
              border: "1px solid var(--color-border)",
              borderRadius: "var(--radius-sm)",
              backgroundColor: "var(--color-surface-subtle)",
              marginBottom: "var(--space-6)",
            }}
          >
            <div>
              <p className="ic-label" style={{ marginBottom: "4px" }}>
                Delivery Destination
              </p>
              <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
                {[
                  order.shippingAddress.line1,
                  order.shippingAddress.city,
                  order.shippingAddress.state,
                  order.shippingAddress.pincode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
            <div>
              <p className="ic-label" style={{ marginBottom: "4px" }}>
                Payment Reference
              </p>
              <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
                Method: {order.payment.method.toUpperCase()}
              </p>
              {order.payment.gatewayPaymentId ? (
                <p className="ic-helper" style={{ margin: "4px 0 0" }}>
                  Payment ID: {order.payment.gatewayPaymentId}
                </p>
              ) : null}
              {order.payment.gatewayOrderId ? (
                <p className="ic-helper" style={{ margin: "2px 0 0" }}>
                  Razorpay Order: {order.payment.gatewayOrderId}
                </p>
              ) : null}
            </div>
          </div>

          <h2 className="ic-label" style={{ marginBottom: "var(--space-3)" }}>
            Ordered Fabrics
          </h2>

          <div className="ic-cart-list" style={{ marginBottom: "var(--space-6)" }}>
            {order.items.map((item, idx) => (
              <div
                key={`${item.productId}-${item.variantId}-${String(idx)}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "var(--space-4)",
                  paddingBottom: "var(--space-3)",
                  borderBottom: "1px solid var(--color-border)",
                }}
              >
                <div>
                  <strong
                    style={{
                      display: "block",
                      fontFamily: "var(--font-serif)",
                      fontSize: "1.08rem",
                    }}
                  >
                    {item.name}
                  </strong>
                  <span className="ic-helper">
                    {item.colour} &middot; {item.quantity} {item.unit}
                  </span>
                </div>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatPaiseToInr(item.linePaise)}
                </strong>
              </div>
            ))}
          </div>

          <div className="ic-summary-row">
            <span>Subtotal</span>
            <strong>{formatPaiseToInr(order.subtotalPaise)}</strong>
          </div>
          {order.discountPaise > 0 ? (
            <div className="ic-summary-row">
              <span>Discount</span>
              <strong>-{formatPaiseToInr(order.discountPaise)}</strong>
            </div>
          ) : null}
          <div className="ic-summary-row">
            <span>Shipping</span>
            <strong>
              {order.shippingPaise === 0
                ? "Complimentary"
                : formatPaiseToInr(order.shippingPaise)}
            </strong>
          </div>
          <div className="ic-summary-row ic-summary-total">
            <span>Order Total</span>
            <span>{formatPaiseToInr(order.totalPaise)}</span>
          </div>

          <div
            style={{
              marginTop: "var(--space-6)",
              display: "flex",
              flexWrap: "wrap",
              gap: "var(--space-3)",
              justifyContent: "center",
            }}
          >
            <Button variant="primary" to="/shop">
              Continue Shopping
            </Button>
            <Button variant="secondary" to={`/account/orders/${order._id}`}>
              View Order Details
            </Button>
            <Button variant="text" to="/account/orders">
              View My Orders
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (viewState === "empty" || !lastOrder || lastOrder.items.length === 0) {
    return (
      <EmptyState
        eyebrow="No Active Receipt"
        title="No recent order to display"
        description="Browse our handloom collection or review your shopping bag to place an order."
        actionLabel="Explore Shop"
        actionTo="/shop"
      />
    );
  }

  return (
    <section
      aria-labelledby="order-confirm-title"
      style={{ maxWidth: "820px", margin: "0 auto" }}
    >
      <div className="ic-card">
        <div className="ic-card-emblem-wrap">
          <div className="ic-card-emblem-box">
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-card-emblem-img"
            />
          </div>
        </div>

        <header className="ic-card-header" style={{ textAlign: "center" }}>
          <div style={{ marginBottom: "var(--space-3)" }}>
            <Badge variant="success">Order Confirmed</Badge>
          </div>
          <h1 id="order-confirm-title" className="ic-page-title">
            Thank you, {lastOrder.recipientName}
          </h1>
          <p className="ic-card-subtitle">
            Reference <strong>{lastOrder.orderId}</strong> &middot; {lastOrder.placedAt}
          </p>
        </header>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "var(--space-4)",
            padding: "var(--space-4)",
            border: "1px solid var(--color-border)",
            borderRadius: "var(--radius-sm)",
            backgroundColor: "var(--color-surface-subtle)",
            marginBottom: "var(--space-6)",
          }}
        >
          <div>
            <p className="ic-label" style={{ marginBottom: "4px" }}>
              Delivery Destination
            </p>
            <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
              {lastOrder.addressSummary}
            </p>
          </div>
          <div>
            <p className="ic-label" style={{ marginBottom: "4px" }}>
              Payment Method
            </p>
            <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
              {lastOrder.paymentMethod}
            </p>
          </div>
        </div>

        <h2 className="ic-label" style={{ marginBottom: "var(--space-3)" }}>
          Reserved Fabrics &amp; Cut Lengths
        </h2>

        <div className="ic-cart-list" style={{ marginBottom: "var(--space-6)" }}>
          {lastOrder.items.map(({ product, quantity }) => (
            <div
              key={product.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "var(--space-4)",
                paddingBottom: "var(--space-3)",
                borderBottom: "1px solid var(--color-border)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
                <img
                  src={product.imageUrl}
                  alt={product.imageAlt}
                  style={{
                    width: "60px",
                    height: "78px",
                    objectFit: "cover",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--color-border)",
                  }}
                />
                <div>
                  <strong style={{ display: "block", fontFamily: "var(--font-serif)", fontSize: "1.08rem" }}>
                    {product.name}
                  </strong>
                  <span className="ic-helper">
                    {formatQuantityWithUnit(quantity, product.unitShort)} ({product.saleUnit})
                  </span>
                </div>
              </div>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                {formatInr(Math.round(product.priceInr * quantity))}
              </strong>
            </div>
          ))}
        </div>

        <div className="ic-summary-row ic-summary-total">
          <span>Order Total</span>
          <span>{formatInr(lastOrder.totalInr)}</span>
        </div>

        <div
          style={{
            marginTop: "var(--space-6)",
            display: "flex",
            flexWrap: "wrap",
            gap: "var(--space-3)",
            justifyContent: "center",
          }}
        >
          <Button variant="primary" to="/shop">
            Continue Shopping
          </Button>
          <Button variant="secondary" to="/account">
            View Member Account
          </Button>
        </div>
      </div>
    </section>
  );
}
