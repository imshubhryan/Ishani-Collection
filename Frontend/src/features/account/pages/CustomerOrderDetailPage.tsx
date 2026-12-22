import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { Link, useParams } from "react-router-dom";
import { paymentApiService } from "../../payments/paymentApi.service";
import { openRazorpayCheckout } from "../../payments/razorpayClient";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { MediaImage } from "../../shared/components/MediaImage";
import { Skeleton } from "../../shared/components/Skeleton";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { accountService } from "../services/account.service";
import type { CustomerOrder, CustomerOrderTracking } from "../types/account.types";
import {
  buildOrderTrackingSteps,
  getOrderDisplayStatus,
  getPaymentMethodLabel,
  getPaymentStatusLabel,
} from "../utils/orderPresentation";

const CANCELABLE_STATUSES = new Set(["created", "paid", "packed"]);

export function CustomerOrderDetailPage(): ReactElement {
  const { orderId = "" } = useParams();
  const { showToast } = useToast();

  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [tracking, setTracking] = useState<CustomerOrderTracking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [refreshingTracking, setRefreshingTracking] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  useDocumentTitle(
    order ? `Order #${order.orderNumber} — Ishani Collection` : "Order Details — Ishani Collection"
  );

  const loadOrder = useCallback(async (): Promise<void> => {
    if (!orderId) {
      setError("Invalid order ID.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [orderRes, trackingRes] = await Promise.all([
        accountService.getOrder(orderId),
        accountService.getOrderTracking(orderId).catch(() => null),
      ]);
      setOrder(orderRes.order);
      setTracking(trackingRes?.tracking ?? null);
      setLastUpdatedAt(new Date().toLocaleTimeString("en-IN"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load order details.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const timelineSteps = useMemo(
    () => (order ? buildOrderTrackingSteps(order, tracking) : []),
    [order, tracking]
  );

  const handleCancelOrder = async (): Promise<void> => {
    if (!order) return;
    setCancelling(true);
    try {
      const res = await accountService.cancelOrder(order._id, cancelReason.trim());
      setOrder(res.order);
      const refreshedTracking = await accountService.getOrderTracking(order._id).catch(() => null);
      if (refreshedTracking) setTracking(refreshedTracking.tracking);
      setCancelOpen(false);
      setCancelReason("");
      showToast("Order cancelled and stock restored.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not cancel order.", "error");
    } finally {
      setCancelling(false);
    }
  };

  const handleRefreshTracking = async (): Promise<void> => {
    if (!order || refreshingTracking) return;
    setRefreshingTracking(true);
    try {
      const res = await accountService.refreshOrderTracking(order._id);
      setOrder(res.order);
      setTracking(res.tracking);
      setLastUpdatedAt(new Date().toLocaleTimeString("en-IN"));
      showToast("Tracking status refreshed.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not refresh tracking.", "error");
    } finally {
      setRefreshingTracking(false);
    }
  };

  const handleRetryPayment = async (): Promise<void> => {
    if (!order || retryingPayment) return;
    setRetryingPayment(true);
    try {
      const init = await paymentApiService.retryOrderPayment(order._id);
      if (!init.razorpay) {
        showToast("Unable to initialize Razorpay payment.", "error");
        return;
      }
      const outcome = await openRazorpayCheckout(init.razorpay);
      if (outcome.status === "dismissed") {
        const failRes = await paymentApiService.recordRazorpayFailure({
          orderId: order._id,
          razorpay_order_id: init.razorpay.orderId,
          reason: "Checkout closed before completion",
          dismissed: true,
        });
        setOrder(failRes.order);
        showToast("Payment window closed.", "info");
        return;
      }
      if (outcome.status === "failed") {
        const failRes = await paymentApiService.recordRazorpayFailure({
          orderId: order._id,
          razorpay_order_id: init.razorpay.orderId,
          razorpay_payment_id: outcome.paymentId,
          reason: outcome.reason,
          dismissed: false,
        });
        setOrder(failRes.order);
        showToast(outcome.reason, "error");
        return;
      }
      const verified = await paymentApiService.verifyRazorpayPayment({
        orderId: order._id,
        razorpay_order_id: outcome.response.razorpay_order_id,
        razorpay_payment_id: outcome.response.razorpay_payment_id,
        razorpay_signature: outcome.response.razorpay_signature,
      });
      setOrder(verified.order);
      showToast("Payment verified successfully.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Payment retry failed.", "error");
    } finally {
      setRetryingPayment(false);
    }
  };

  if (loading) {
    return (
      <section className="ic-info-shell" aria-label="Loading order details">
        <Skeleton variant="profile" count={4} />
      </section>
    );
  }

  if (error || !order) {
    return (
      <section className="ic-info-shell">
        <ErrorState
          title="Order not found"
          message={error || "We could not find this order in your account."}
          onRetry={() => void loadOrder()}
          homeFallback
        />
      </section>
    );
  }

  const displayStatus = getOrderDisplayStatus(order);
  const courierName =
    tracking?.shipment?.courierName ||
    tracking?.tracking?.courier ||
    order.shipment?.courierName ||
    order.tracking?.courier ||
    "";
  const awbNumber =
    tracking?.shipment?.awbCode ||
    tracking?.tracking?.trackingNumber ||
    order.shipment?.awbCode ||
    order.tracking?.trackingNumber ||
    "";
  const trackingUrl =
    tracking?.shipment?.trackingUrl ||
    tracking?.tracking?.trackingUrl ||
    order.shipment?.trackingUrl ||
    order.tracking?.trackingUrl ||
    "";
  const shipmentStatus =
    tracking?.shipment?.status || order.shipment?.status || "";
  const estimatedDeliveryDate =
    tracking?.shipment?.estimatedDeliveryDate || order.shipment?.estimatedDeliveryDate || "";
  const shipmentScans =
    tracking?.shipment?.shipmentStatusHistory ??
    order.shipment?.shipmentStatusHistory ??
    [];
  const hasTracking = Boolean(awbNumber || shipmentStatus || shipmentScans.length > 0);
  const canCancel = CANCELABLE_STATUSES.has(order.status);
  const canRetryOnline =
    order.payment.method !== "cod" &&
    order.status === "created" &&
    ["pending", "failed", "cancelled"].includes(order.payment.status);

  return (
    <section className="ic-info-shell" aria-labelledby="order-detail-title">
      <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb" style={{ marginBottom: "12px" }}>
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <Link to="/account">My Profile</Link>
        <span aria-hidden="true">/</span>
        <Link to="/account/orders">My Orders</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">#{order.orderNumber}</span>
      </nav>

      {/* A. Order Summary Header */}
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Order Summary</p>
          <h1 id="order-detail-title" className="ic-page-title">
            Order #{order.orderNumber}
          </h1>
          <p className="ic-helper" style={{ marginTop: "6px" }}>
            Placed on{" "}
            {new Date(order.createdAt).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            {lastUpdatedAt ? ` · Last updated ${lastUpdatedAt}` : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
          <Badge variant={displayStatus.variant}>{displayStatus.label}</Badge>
          <Button variant="secondary" size="sm" onClick={() => void loadOrder()} disabled={loading}>
            Refresh
          </Button>
          <Button variant="secondary" size="sm" to="/account/orders">
            All Orders
          </Button>
        </div>
      </header>

      <div className="ic-account-stack">
        {/* F. Shipment Information & Real Order Tracking Timeline */}
        <section id="tracking" className="ic-card ic-account-stack" aria-labelledby="tracking-heading">
          <div className="ic-row-between">
            <div>
              <h2 id="tracking-heading" className="ic-card-title" style={{ margin: 0 }}>
                Order &amp; Shipment Tracking
              </h2>
              <p className="ic-helper" style={{ marginTop: "4px" }}>
                Live status updates recorded for your order.
              </p>
            </div>
            {hasTracking ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={refreshingTracking}
                disabled={refreshingTracking}
                onClick={() => void handleRefreshTracking()}
              >
                {refreshingTracking ? "Refreshing..." : "Refresh Tracking"}
              </Button>
            ) : null}
            {trackingUrl ? (
              <a
                href={trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ic-btn ic-btn-secondary ic-btn-sm"
              >
                Track with Courier
              </a>
            ) : null}
          </div>

          {estimatedDeliveryDate ? (
            <p className="ic-helper" style={{ margin: "0 0 var(--space-3)" }}>
              Estimated Delivery: <strong>{estimatedDeliveryDate}</strong>
            </p>
          ) : null}

          {/* Real Stepper Timeline */}
          <ol
            aria-label="Order tracking timeline"
            style={{
              listStyle: "none",
              margin: 0,
              padding: 0,
              display: "grid",
              gap: "var(--space-3)",
            }}
          >
            {timelineSteps.map((step) => (
              <li
                key={step.key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "var(--space-3)",
                  padding: "var(--space-3)",
                  border: "1px solid var(--color-border)",
                  backgroundColor: step.current
                    ? "var(--color-bg)"
                    : "var(--color-surface)",
                  opacity: step.completed ? 1 : 0.6,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "var(--space-2)" }}>
                  <Badge variant={step.completed ? (step.key === "cancelled" ? "error" : "success") : "neutral"}>
                    {step.completed ? "Done" : "Pending"}
                  </Badge>
                  <strong>{step.label}</strong>
                </div>
                <span className="ic-helper" style={{ margin: 0 }}>
                  {step.timestamp
                    ? new Date(step.timestamp).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—"}
                </span>
              </li>
            ))}
          </ol>

          {hasTracking ? (
            <div className="ic-account-grid-2" style={{ paddingTop: "var(--space-2)" }}>
              <div>
                <p className="ic-meta-label">Courier Partner</p>
                <p style={{ margin: 0 }}>{courierName || order.shippingProvider || "Shiprocket Lite"}</p>
              </div>
              <div>
                <p className="ic-meta-label">AWB / Tracking Number</p>
                <p style={{ margin: 0 }}>{awbNumber || "Pending assignment"}</p>
              </div>
              <div>
                <p className="ic-meta-label">Shipment Status</p>
                <p style={{ margin: 0 }}>{shipmentStatus || displayStatus.label}</p>
              </div>
              {tracking?.shipment?.lastSyncedAt ? (
                <div>
                  <p className="ic-meta-label">Last Updated</p>
                  <p style={{ margin: 0 }}>
                    {new Date(tracking.shipment.lastSyncedAt).toLocaleString("en-IN")}
                  </p>
                </div>
              ) : null}
            </div>
          ) : order.status !== "cancelled" ? (
            <p className="ic-helper" style={{ margin: 0 }}>
              Tracking information will be available once your order has been shipped.
            </p>
          ) : null}

          {shipmentScans.length > 0 ? (
            <div className="ic-account-stack" style={{ paddingTop: "var(--space-2)" }}>
              <h3 className="ic-cms-h3" style={{ margin: 0 }}>
                Tracking Events
              </h3>
              <ul className="ic-cms-list" style={{ margin: 0 }}>
                {shipmentScans.map((scan, idx) => (
                  <li key={`${scan.status}-${String(idx)}`}>
                    <strong>{scan.status}</strong>
                    {scan.location ? ` · ${scan.location}` : ""}
                    {scan.activity ? ` — ${scan.activity}` : ""}
                    {scan.at ? ` (${new Date(scan.at).toLocaleString("en-IN")})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {/* B. Ordered Products (Immutable Snapshots) */}
        <section className="ic-card ic-account-stack" aria-labelledby="ordered-items-heading">
          <h2 id="ordered-items-heading" className="ic-card-title" style={{ margin: 0 }}>
            Ordered Items ({order.items.length})
          </h2>
          <div style={{ display: "grid", gap: "var(--space-3)" }}>
            {order.items.map((item, idx) => (
              <div
                key={`${item.productId}-${item.variantId}-${String(idx)}`}
                style={{
                  display: "flex",
                  gap: "var(--space-3)",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  paddingBottom: "var(--space-3)",
                  borderBottom:
                    idx < order.items.length - 1 ? "1px solid var(--color-border)" : "none",
                }}
              >
                <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center", flex: "1 1 240px" }}>
                  {item.image ? (
                    <MediaImage
                      src={item.image}
                      alt={item.name}
                      style={{
                        width: "64px",
                        height: "80px",
                        objectFit: "cover",
                        border: "1px solid var(--color-border)",
                      }}
                    />
                  ) : null}
                  <div>
                    <strong style={{ display: "block" }}>{item.name}</strong>
                    <span className="ic-helper" style={{ display: "block" }}>
                      Colourway: {item.colour} &middot; Qty: {item.quantity}{" "}
                      {item.unit === "metre" ? "m" : item.unit}
                    </span>
                    <span className="ic-helper" style={{ display: "block" }}>
                      Unit price: {formatPaiseToInr(item.unitPricePaise)}
                      {item.discountPerUnitPaise && item.discountPerUnitPaise > 0
                        ? ` (Saved ${formatPaiseToInr(item.discountPerUnitPaise)}/unit)`
                        : ""}
                    </span>
                  </div>
                </div>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatPaiseToInr(item.linePaise)}
                </strong>
              </div>
            ))}
          </div>
        </section>

        {/* C, D, E: Price Breakdown, Delivery Address & Payment Info */}
        <div className="ic-account-grid-2">
          <section className="ic-card ic-account-stack" aria-labelledby="price-breakdown-heading">
            <h2 id="price-breakdown-heading" className="ic-card-title" style={{ margin: 0 }}>
              Price Breakdown
            </h2>
            <div className="ic-summary-row">
              <span>Subtotal</span>
              <strong>{formatPaiseToInr(order.subtotalPaise)}</strong>
            </div>
            {order.discountPaise > 0 ? (
              <div className="ic-summary-row" style={{ color: "var(--color-success)" }}>
                <span>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span>
                <strong>&minus;{formatPaiseToInr(order.discountPaise)}</strong>
              </div>
            ) : null}
            <div className="ic-summary-row">
              <span>Shipping</span>
              <strong>
                {order.shippingPaise === 0 ? "FREE" : formatPaiseToInr(order.shippingPaise)}
              </strong>
            </div>
            {(order.codChargePaise ?? 0) > 0 ? (
              <div className="ic-summary-row">
                <span>COD Fee (3%)</span>
                <strong>{formatPaiseToInr(order.codChargePaise ?? 0)}</strong>
              </div>
            ) : null}
            {order.taxPaise > 0 ? (
              <div className="ic-summary-row">
                <span>Tax / GST</span>
                <strong>{formatPaiseToInr(order.taxPaise)}</strong>
              </div>
            ) : null}
            {order.platformFeePaise && order.platformFeePaise > 0 ? (
              <div className="ic-summary-row">
                <span>Platform Fee</span>
                <strong>{formatPaiseToInr(order.platformFeePaise)}</strong>
              </div>
            ) : null}
            <div className="ic-summary-row ic-summary-total">
              <span>Order Total</span>
              <span>{formatPaiseToInr(order.totalPaise)}</span>
            </div>
          </section>

          <div className="ic-account-stack">
            <section className="ic-card ic-account-stack" aria-labelledby="delivery-address-heading">
              <h2 id="delivery-address-heading" className="ic-card-title" style={{ margin: 0 }}>
                Delivery Address
              </h2>
              <p className="ic-cms-prose" style={{ margin: 0 }}>
                <strong>{order.shippingAddress.fullName}</strong>
                <br />
                {order.shippingAddress.line1}
                {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
                <br />
                {order.shippingAddress.city}, {order.shippingAddress.state} —{" "}
                {order.shippingAddress.pincode}
                <br />
                Phone: {order.shippingAddress.phone}
              </p>
            </section>

            <section className="ic-card ic-account-stack" aria-labelledby="payment-info-heading">
              <h2 id="payment-info-heading" className="ic-card-title" style={{ margin: 0 }}>
                Payment Information
              </h2>
              <div className="ic-summary-row">
                <span>Method</span>
                <strong>{getPaymentMethodLabel(order.payment.method)}</strong>
              </div>
              <div className="ic-summary-row">
                <span>Status</span>
                <strong style={{ textTransform: "capitalize" }}>
                  {getPaymentStatusLabel(order.payment.method, order.payment.status)}
                </strong>
              </div>
              {order.payment.gatewayPaymentId ? (
                <div className="ic-summary-row">
                  <span>Transaction Reference</span>
                  <strong>{order.payment.gatewayPaymentId}</strong>
                </div>
              ) : null}
            </section>
          </div>
        </div>

        {/* Phase 6: Eligible Order Actions */}
        <section className="ic-card ic-row-between" aria-label="Order actions">
          <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
            {canRetryOnline ? (
              <Button
                variant="primary"
                loading={retryingPayment}
                onClick={() => void handleRetryPayment()}
              >
                Complete Payment
              </Button>
            ) : null}
            {canCancel ? (
              <Button variant="secondary" onClick={() => setCancelOpen(true)}>
                Cancel Order
              </Button>
            ) : null}
            <Button
              variant="secondary"
              to={`/contact?order=${encodeURIComponent(order.orderNumber)}`}
            >
              Contact Support
            </Button>
          </div>
          <Link to="/return-policy" className="ic-link">
            Returns &amp; Exchanges Policy
          </Link>
        </section>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title={`Cancel Order #${order.orderNumber}?`}
        description="Your ordered fabric quantities will be returned to inventory. If you paid online, refund processing follows our store policy."
        confirmLabel={cancelling ? "Cancelling..." : "Yes, Cancel Order"}
        confirmDisabled={cancelling}
        confirmLoading={cancelling}
        onConfirm={() => void handleCancelOrder()}
        onClose={() => setCancelOpen(false)}
      >
        <Input
          id="customer-order-cancel-reason"
          label="Reason (optional)"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="Share your cancellation reason (optional)"
        />
      </ConfirmDialog>
    </section>
  );
}
