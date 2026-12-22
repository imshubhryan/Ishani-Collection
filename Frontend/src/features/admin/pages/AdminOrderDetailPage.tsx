import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { useParams } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type { AdminOrder, OrderStatus } from "../types/admin.types";

const ALLOWED_NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  created: ["paid", "cancelled"],
  paid: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  return_requested: ["returned"],
  cancelled: [],
  returned: [],
};

const getAllowedNextStatuses = (
  status: OrderStatus,
  paymentMethod?: string
): OrderStatus[] => {
  if (paymentMethod === "cod") {
    const codTransitions: Record<OrderStatus, OrderStatus[]> = {
      created: ["packed", "cancelled"],
      paid: ["packed", "cancelled"],
      packed: ["shipped", "cancelled"],
      shipped: ["delivered"],
      delivered: [],
      return_requested: ["returned"],
      cancelled: [],
      returned: [],
    };
    return codTransitions[status];
  }
  return ALLOWED_NEXT_STATUSES[status];
};

export function AdminOrderDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();

  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [nextStatus, setNextStatus] = useState<OrderStatus | "">("");
  const [statusNote, setStatusNote] = useState("");
  const [confirmStatusOpen, setConfirmStatusOpen] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);

  const [courier, setCourier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [savingTracking, setSavingTracking] = useState(false);

  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundRupees, setRefundRupees] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [savingRefund, setSavingRefund] = useState(false);

  const [codCollectOpen, setCodCollectOpen] = useState(false);
  const [codCollectNote, setCodCollectNote] = useState("");
  const [savingCodCollect, setSavingCodCollect] = useState(false);

  const [shiprocketBusy, setShiprocketBusy] = useState(false);
  const [cancelShipmentOpen, setCancelShipmentOpen] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const loadOrder = useCallback(async (): Promise<void> => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getOrder(id);
      setOrder(res.order);
      setLastUpdatedAt(new Date().toLocaleTimeString("en-IN"));
      setNextStatus("");
      setCourier(res.order.tracking?.courier ?? "");
      setTrackingNumber(res.order.tracking?.trackingNumber ?? "");
      setTrackingUrl(res.order.tracking?.trackingUrl ?? "");
      setNotes(res.order.notes ?? "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load order.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const applyStatusUpdate = async (): Promise<void> => {
    if (!order || !nextStatus || savingStatus) return;
    setSavingStatus(true);
    try {
      const res = await adminService.updateOrderStatus(order._id, {
        status: nextStatus,
        note: statusNote.trim(),
      });
      setOrder(res.order);
      setStatusNote("");
      setNextStatus("");
      setConfirmStatusOpen(false);
      showToast(`Order moved to ${res.order.status}.`, "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConfirmStatusOpen(false);
        void loadOrder();
      }
      showToast(err instanceof ApiError ? err.message : "Failed to update status.", "error");
    } finally {
      setSavingStatus(false);
    }
  };

  const handleStatusSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!nextStatus) return;
    if (nextStatus === "cancelled" || nextStatus === "returned") {
      setConfirmStatusOpen(true);
      return;
    }
    void applyStatusUpdate();
  };

  const handleTrackingSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!order || savingTracking) return;
    setSavingTracking(true);
    try {
      const res = await adminService.updateOrderTracking(order._id, {
        courier: courier.trim(),
        trackingNumber: trackingNumber.trim(),
        trackingUrl: trackingUrl.trim(),
      });
      setOrder(res.order);
      showToast("Tracking details saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to update tracking.", "error");
    } finally {
      setSavingTracking(false);
    }
  };

  const handleNotesSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!order || savingNotes) return;
    setSavingNotes(true);
    try {
      const res = await adminService.updateOrderNotes(order._id, notes);
      setOrder(res.order);
      showToast("Internal notes saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to save notes.", "error");
    } finally {
      setSavingNotes(false);
    }
  };

  const handleCreateShiprocketShipment = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.createShiprocketShipment(order._id);
      setOrder(res.order);
      setCourier(res.order.tracking?.courier ?? "");
      setTrackingNumber(res.order.tracking?.trackingNumber ?? "");
      setTrackingUrl(res.order.tracking?.trackingUrl ?? "");
      showToast(
        res.created
          ? "Shiprocket Lite shipment created."
          : "Existing Shiprocket shipment loaded.",
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : "Failed to create Shiprocket shipment.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleSyncShiprocketTracking = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.syncShiprocketTracking(order._id);
      setOrder(res.order);
      setCourier(res.order.tracking?.courier ?? "");
      setTrackingNumber(res.order.tracking?.trackingNumber ?? "");
      setTrackingUrl(res.order.tracking?.trackingUrl ?? "");
      showToast("Shiprocket tracking synced.", "success");
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : "Failed to sync Shiprocket tracking.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleAssignShiprocketAwb = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.assignShiprocketAwb(order._id);
      setOrder(res.order);
      setCourier(res.order.tracking?.courier ?? "");
      setTrackingNumber(res.order.tracking?.trackingNumber ?? "");
      setTrackingUrl(res.order.tracking?.trackingUrl ?? "");
      showToast(
        res.created ? "AWB assigned via Shiprocket." : "AWB already assigned.",
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Failed to assign AWB.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleGenerateShiprocketLabel = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.generateShiprocketLabel(order._id);
      setOrder(res.order);
      showToast("Shipping label ready.", "success");
      if (res.labelUrl) {
        window.open(res.labelUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Failed to generate shipping label.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleGenerateShiprocketManifest = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.generateShiprocketManifest(order._id);
      setOrder(res.order);
      showToast("Manifest generated.", "success");
      if (res.manifestUrl) {
        window.open(res.manifestUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Failed to generate manifest.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleCancelShiprocketShipment = async (): Promise<void> => {
    if (!order || shiprocketBusy) return;
    setShiprocketBusy(true);
    try {
      const res = await adminService.cancelShiprocketShipment(order._id);
      setOrder(res.order);
      setCancelShipmentOpen(false);
      showToast(
        res.cancelled ? "Shiprocket shipment cancelled." : "Shipment already cancelled.",
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Failed to cancel shipment.",
        "error"
      );
      void loadOrder();
    } finally {
      setShiprocketBusy(false);
    }
  };

  const handleRefundSubmit = async (): Promise<void> => {
    if (!order || savingRefund) return;
    const amountPaise = Math.round((Number(refundRupees) || 0) * 100);
    if (amountPaise < 100 || refundReason.trim().length < 3) {
      showToast("Enter a refund amount of at least ₹1 and a reason (min 3 characters).", "error");
      return;
    }
    if (amountPaise > remainingRefundablePaise) {
      showToast("Refund amount exceeds the remaining refundable balance.", "error");
      return;
    }

    setSavingRefund(true);
    try {
      const res = await adminService.refundOrder(order._id, {
        amountPaise,
        reason: refundReason.trim(),
      });
      setOrder(res.order);
      setRefundOpen(false);
      setRefundRupees("");
      setRefundReason("");
      showToast("Refund recorded cleanly.", "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setRefundOpen(false);
        void loadOrder();
      }
      showToast(err instanceof ApiError ? err.message : "Refund failed.", "error");
    } finally {
      setSavingRefund(false);
    }
  };

  const handleCodCollectSubmit = async (): Promise<void> => {
    if (!order || savingCodCollect) return;
    setSavingCodCollect(true);
    try {
      const res = await adminService.collectCodPayment(order._id, codCollectNote.trim());
      setOrder(res.order);
      setCodCollectOpen(false);
      setCodCollectNote("");
      showToast("COD cash collection confirmed.", "success");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setCodCollectOpen(false);
        void loadOrder();
      }
      showToast(
        err instanceof ApiError ? err.message : "Could not confirm COD collection.",
        "error"
      );
    } finally {
      setSavingCodCollect(false);
    }
  };

  if (loading) return <Skeleton variant="detail" />;
  if (error || !order) {
    return (
      <ErrorState
        title="Could not load order"
        message={error ?? "Order not found"}
        onRetry={() => void loadOrder()}
      />
    );
  }

  const isShiprocketManaged = Boolean(
    order.shipment?.shipmentId || order.shipment?.shiprocketOrderId
  );
  const isShiprocketCancelled = order.shipment?.status === "CANCELLED";
  const hasShiprocketAwb = Boolean(order.shipment?.awbCode);
  const rawAllowedNext = getAllowedNextStatuses(order.status, order.payment.method);
  const allowedNext = isShiprocketManaged
    ? rawAllowedNext.filter((s) => {
        if (s !== "shipped" && s !== "delivered") return true;
        if (isShiprocketCancelled || !hasShiprocketAwb) return false;
        const shipStatus = (order.shipment?.status || "").toUpperCase();
        if (s === "delivered") return shipStatus === "DELIVERED";
        return ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"].includes(shipStatus);
      })
    : rawAllowedNext;
  const remainingRefundablePaise = Math.max(
    0,
    order.totalPaise - (order.payment.refundedPaise ?? 0)
  );
  const canRefund =
    (order.payment.status === "paid" || order.payment.status === "partially_refunded") &&
    remainingRefundablePaise > 0;
  const isCodOrder = order.payment.method === "cod";
  const canConfirmCodCollection =
    isCodOrder &&
    order.payment.status === "pending" &&
    order.status !== "cancelled" &&
    order.status !== "returned";
  const paymentStatusLabel = isCodOrder
    ? order.payment.status === "pending"
      ? "Pending Collection"
      : order.payment.status === "paid"
        ? "Collected"
        : order.payment.status.replace(/_/g, " ")
    : order.payment.status.replace(/_/g, " ");

  return (
    <section aria-labelledby="order-detail-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Order Detail</p>
          <h1 id="order-detail-title" className="ic-page-title">
            {order.orderNumber}
          </h1>
          <p className="ic-card-subtitle">
            Placed on {new Date(order.createdAt).toLocaleString("en-IN")}
            {lastUpdatedAt ? ` · Last updated ${lastUpdatedAt}` : ""}
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadOrder()}
            disabled={loading}
          >
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            to={`/admin/orders/${order._id}/invoice`}
          >
            Print Invoice
          </Button>
          <Button
            variant="secondary"
            size="sm"
            to={`/admin/orders/${order._id}/packing-slip`}
          >
            Packing Slip
          </Button>
          <Button variant="text" size="sm" to="/admin/orders">
            &larr; All Orders
          </Button>
        </div>
      </header>

      <div className="ic-admin-stack">
        <div className="ic-admin-panels-grid">
          <div className="ic-card">
            <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
              <div>
                <p className="ic-eyebrow">Order Status &amp; Fulfilment</p>
                <h2 className="ic-card-title" style={{ margin: 0 }}>
                  {order.status}
                </h2>
              </div>
              <Badge variant="primary">{order.payment.status}</Badge>
            </div>

            {isShiprocketManaged && isShiprocketCancelled ? (
              <p className="ic-helper" style={{ color: "var(--color-error, #991b1b)", marginBottom: "var(--space-3)" }}>
                Shiprocket shipment is CANCELLED. This order cannot be marked as shipped or delivered.
              </p>
            ) : isShiprocketManaged && !hasShiprocketAwb ? (
              <p className="ic-helper" style={{ marginBottom: "var(--space-3)" }}>
                Shiprocket AWB is pending. Dispatch and delivery transitions are driven by Shiprocket tracking once AWB is assigned.
              </p>
            ) : null}
            {allowedNext.length > 0 ? (
              <form className="ic-form" onSubmit={handleStatusSubmit}>
                <Select
                  id="od-next-status"
                  label="Transition To"
                  options={[
                    { label: "Select next status", value: "" },
                    ...allowedNext.map((s) => ({ label: s, value: s })),
                  ]}
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as OrderStatus | "")}
                />
                <Input
                  id="od-status-note"
                  label="Status Note (optional)"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Add dispatch or packing notes"
                />
                <Button type="submit" variant="primary" disabled={savingStatus || !nextStatus}>
                  {savingStatus ? "Updating..." : "Update Order Status"}
                </Button>
              </form>
            ) : (
              <p className="ic-card-subtitle">
                {order.status === "delivered"
                  ? "Order is delivered. Customer return or exchange requests originate from the Return & Exchange process and are managed in Returns & Exchanges."
                  : `No manual status transitions are available for this order (${order.status}).`}
              </p>
            )}
          </div>

          <div className="ic-card">
            <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
              <div>
                <p className="ic-eyebrow">Payment &amp; Refund</p>
                <h2 className="ic-card-title" style={{ margin: 0 }}>
                  {formatPaiseToInr(order.totalPaise)}
                </h2>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
                {canConfirmCodCollection ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setCodCollectOpen(true)}
                  >
                    Confirm COD Collection
                  </Button>
                ) : null}
                {canRefund ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setRefundRupees(String(remainingRefundablePaise / 100));
                      setRefundOpen(true);
                    }}
                  >
                    Record Refund
                  </Button>
                ) : null}
              </div>
            </div>

            <ul className="ic-meta-list" style={{ margin: 0, borderBottom: 0 }}>
              <li className="ic-meta-item">
                <span className="ic-meta-label">Method</span>
                <span>{order.payment.method.toUpperCase()}</span>
              </li>
              <li className="ic-meta-item">
                <span className="ic-meta-label">Shipping Charge</span>
                <span>
                  {order.shippingPaise === 0 ? "FREE" : formatPaiseToInr(order.shippingPaise)}
                </span>
              </li>
              {(order.codChargePaise ?? 0) > 0 ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">COD Surcharge (3%)</span>
                  <span>
                    {formatPaiseToInr(order.codChargePaise ?? 0)} (Base:{" "}
                    {formatPaiseToInr(order.codCalculationBasePaise ?? 0)})
                  </span>
                </li>
              ) : null}
              <li className="ic-meta-item">
                <span className="ic-meta-label">Payment Status</span>
                <Badge
                  variant={
                    isCodOrder && order.payment.status === "paid"
                      ? "success"
                      : isCodOrder && order.payment.status === "pending"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {paymentStatusLabel}
                </Badge>
              </li>
              {order.payment.gatewayOrderId ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">Razorpay Order ID</span>
                  <span style={{ fontFamily: "monospace", fontSize: "12px" }}>
                    {order.payment.gatewayOrderId}
                  </span>
                </li>
              ) : null}
              {order.payment.gatewayPaymentId ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">Razorpay Payment ID</span>
                  <span style={{ fontFamily: "monospace", fontSize: "12px" }}>
                    {order.payment.gatewayPaymentId}
                  </span>
                </li>
              ) : null}
              {order.payment.paidAt ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">Paid At</span>
                  <span>{new Date(order.payment.paidAt).toLocaleString("en-IN")}</span>
                </li>
              ) : null}
              {order.payment.failureReason ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">Failure Reason</span>
                  <span style={{ color: "var(--color-error)" }}>{order.payment.failureReason}</span>
                </li>
              ) : null}
              <li className="ic-meta-item">
                <span className="ic-meta-label">Refunded</span>
                <strong>{formatPaiseToInr(order.payment.refundedPaise ?? 0)}</strong>
              </li>
              {order.payment.lastRefundId ? (
                <li className="ic-meta-item">
                  <span className="ic-meta-label">Refund Reference</span>
                  <span style={{ fontFamily: "monospace", fontSize: "12px" }}>
                    {order.payment.lastRefundId} ({order.payment.lastRefundStatus || "processed"})
                  </span>
                </li>
              ) : null}
              <li className="ic-meta-item">
                <span className="ic-meta-label">Shipping To</span>
                <span style={{ textAlign: "right" }}>
                  {order.shippingAddress.fullName}, {order.shippingAddress.city} ({order.shippingAddress.pincode})
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="ic-card">
          <h2 className="ic-card-title">Items Snapshot</h2>
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Fabric</th>
                  <th>Colour</th>
                  <th>Quantity &amp; Unit</th>
                  <th>Rate</th>
                  <th>Line Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={`${item.variantId}-${idx}`}>
                    <td data-label="Fabric">
                      <strong>{item.name}</strong>
                    </td>
                    <td data-label="Colour">{item.colour}</td>
                    <td data-label="Qty">
                      {item.quantity} {item.unit}
                    </td>
                    <td data-label="Rate">{formatPaiseToInr(item.unitPricePaise)}</td>
                    <td data-label="Total">
                      <strong>{formatPaiseToInr(item.linePaise)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ic-admin-panels-grid">
          <div className="ic-card ic-form">
            <h2 className="ic-card-title" style={{ margin: 0 }}>
              Shipping &amp; Tracking
            </h2>

            {!isShiprocketManaged ? (
              <form className="ic-form" onSubmit={(e) => void handleTrackingSave(e)}>
                <p className="ic-helper" style={{ margin: 0 }}>
                  Manual fulfillment tracking (for orders not booked via Shiprocket).
                </p>
                <Input
                  id="od-courier"
                  label="Courier Partner"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  required
                />
                <Input
                  id="od-track-no"
                  label="Tracking Number"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  required
                />
                <Input
                  id="od-track-url"
                  label="Tracking URL (optional)"
                  type="url"
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                />
                <Button type="submit" variant="secondary" disabled={savingTracking}>
                  {savingTracking ? "Saving..." : "Save Tracking"}
                </Button>
              </form>
            ) : null}

            <div
              style={{
                borderTop: !isShiprocketManaged ? "1px solid var(--color-border)" : "none",
                paddingTop: !isShiprocketManaged ? "var(--space-3)" : 0,
                marginTop: !isShiprocketManaged ? "var(--space-2)" : 0,
                display: "grid",
                gap: "var(--space-2)",
              }}
            >
              <strong style={{ fontSize: "var(--text-sm)" }}>
                Shiprocket Lite Fulfillment ({order.shippingProvider || "Shiprocket Lite"})
              </strong>
              {order.shipment?.shipmentId || order.shipment?.shiprocketOrderId ? (
                <div className="ic-helper" style={{ display: "grid", gap: "2px" }}>
                  <span>Shiprocket Order ID: {order.shipment.shiprocketOrderId || "—"}</span>
                  <span>Shipment ID: {order.shipment.shipmentId || "—"}</span>
                  <span>AWB Code: {order.shipment.awbCode || "Pending AWB"}</span>
                  <span>Courier: {order.shipment.courierName || "Pending"}</span>
                  <span>Status: {order.shipment.status || "NEW"}</span>
                </div>
              ) : (
                <p className="ic-helper" style={{ margin: 0 }}>
                  No Shiprocket shipment created yet.
                </p>
              )}
              {order.shipment?.lastError ? (
                <p className="ic-helper" style={{ margin: 0, color: "var(--color-error, #991b1b)" }}>
                  Last error: {order.shipment.lastError}
                </p>
              ) : null}
              <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
                {!(order.shipment?.shipmentId || order.shipment?.shiprocketOrderId) ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={
                      shiprocketBusy ||
                      order.status === "cancelled" ||
                      order.status === "returned"
                    }
                    loading={shiprocketBusy}
                    onClick={() => void handleCreateShiprocketShipment()}
                  >
                    Create Shiprocket Shipment
                  </Button>
                ) : (
                  <>
                    {!order.shipment?.awbCode && order.shipment?.status !== "CANCELLED" ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={shiprocketBusy || !order.shipment?.shipmentId}
                        loading={shiprocketBusy}
                        onClick={() => void handleAssignShiprocketAwb()}
                      >
                        Assign AWB
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        shiprocketBusy ||
                        !(order.shipment?.awbCode || order.shipment?.shipmentId)
                      }
                      loading={shiprocketBusy}
                      onClick={() => void handleSyncShiprocketTracking()}
                    >
                      Sync Tracking
                    </Button>
                    {order.shipment?.shipmentId && order.shipment?.status !== "CANCELLED" ? (
                      <>
                        {order.shipment?.labelUrl ? (
                          <a
                            href={order.shipment.labelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ic-btn ic-btn-secondary ic-btn-sm"
                          >
                            Download Label
                          </a>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={shiprocketBusy}
                            onClick={() => void handleGenerateShiprocketLabel()}
                          >
                            Generate Label
                          </Button>
                        )}
                        {order.shipment?.manifestUrl ? (
                          <a
                            href={order.shipment.manifestUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ic-btn ic-btn-secondary ic-btn-sm"
                          >
                            View Manifest
                          </a>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={shiprocketBusy}
                            onClick={() => void handleGenerateShiprocketManifest()}
                          >
                            Generate Manifest
                          </Button>
                        )}
                      </>
                    ) : null}
                    {order.status !== "delivered" && order.shipment?.status !== "CANCELLED" ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={shiprocketBusy}
                        onClick={() => setCancelShipmentOpen(true)}
                      >
                        Cancel Shipment
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>

          <form className="ic-card ic-form" onSubmit={(e) => void handleNotesSave(e)}>
            <h2 className="ic-card-title" style={{ margin: 0 }}>
              Internal Order Notes
            </h2>
            <label htmlFor="admin-order-notes" className="ic-label">
              Notes
            </label>
            <textarea
              id="admin-order-notes"
              rows={4}
              maxLength={2000}
              aria-label="Internal notes"
              className="ic-input"
              style={{ padding: "var(--space-3)" }}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Button type="submit" variant="secondary" loading={savingNotes}>
              {savingNotes ? "Saving..." : "Save Notes"}
            </Button>
          </form>
        </div>

        <div className="ic-card">
          <h2 className="ic-card-title">Status Timeline</h2>
          <ul className="ic-meta-list" style={{ margin: 0, borderBottom: 0 }}>
            {order.statusHistory.map((entry, idx) => (
              <li key={entry.at + String(idx)} className="ic-meta-item">
                <div>
                  <Badge variant="primary">{entry.status}</Badge>{" "}
                  <span style={{ marginLeft: "8px" }}>{entry.note}</span>
                </div>
                <span className="ic-helper">
                  {new Date(entry.at).toLocaleString("en-IN")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <ConfirmDialog
        open={confirmStatusOpen}
        title={`Confirm Order ${nextStatus}`}
        description={`Moving this order to "${nextStatus}" will automatically return the ordered fabric quantities back into product inventory.`}
        confirmLabel={savingStatus ? "Updating..." : `Yes, Mark ${nextStatus}`}
        confirmDisabled={savingStatus}
        confirmLoading={savingStatus}
        onConfirm={() => void applyStatusUpdate()}
        onClose={() => {
          if (!savingStatus) setConfirmStatusOpen(false);
        }}
      />

      <ConfirmDialog
        open={refundOpen}
        title="Issue Razorpay Refund"
        description={`Remaining refundable paid balance: ${formatPaiseToInr(remainingRefundablePaise)}`}
        confirmLabel={savingRefund ? "Processing Refund..." : "Issue Refund"}
        confirmDisabled={savingRefund}
        confirmLoading={savingRefund}
        onConfirm={() => void handleRefundSubmit()}
        onClose={() => {
          if (!savingRefund) setRefundOpen(false);
        }}
      >
        <div className="ic-form">
          <Input
            id="od-refund-amt"
            label="Refund Amount (INR ₹)"
            type="number"
            min="1"
            step="0.01"
            value={refundRupees}
            onChange={(e) => setRefundRupees(e.target.value)}
          />
          <Input
            id="od-refund-reason"
            label="Reason"
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            placeholder="Enter cancellation reason"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={codCollectOpen}
        title="Confirm COD Collection"
        description={`Confirm that cash of ${formatPaiseToInr(order.totalPaise)} has been collected for order ${order.orderNumber}. This marks payment as paid and records the collection timestamp.`}
        confirmLabel={savingCodCollect ? "Confirming..." : "Confirm Collection"}
        confirmDisabled={savingCodCollect}
        confirmLoading={savingCodCollect}
        onConfirm={() => void handleCodCollectSubmit()}
        onClose={() => {
          if (!savingCodCollect) setCodCollectOpen(false);
        }}
      >
        <div className="ic-form">
          <Input
            id="od-cod-note"
            label="Collection Note (optional)"
            value={codCollectNote}
            onChange={(e) => setCodCollectNote(e.target.value)}
            placeholder="Add payment collection notes"
          />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={cancelShipmentOpen}
        title="Cancel Shiprocket Shipment"
        description={`Cancel the Shiprocket shipment${order.shipment?.awbCode ? ` (AWB: ${order.shipment.awbCode})` : ""} for order ${order.orderNumber}? This cannot be undone if the courier has already picked up the parcel.`}
        confirmLabel={shiprocketBusy ? "Cancelling..." : "Cancel Shipment"}
        confirmDisabled={shiprocketBusy}
        confirmLoading={shiprocketBusy}
        onConfirm={() => void handleCancelShiprocketShipment()}
        onClose={() => {
          if (!shiprocketBusy) setCancelShipmentOpen(false);
        }}
      />
    </section>
  );
}
