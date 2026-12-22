import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useParams } from "react-router-dom";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { ApiError } from "../../shared/api/apiClient";
import { Button } from "../../shared/components/Button";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type { AdminOrder } from "../types/admin.types";

export function AdminOrderPrintPage({
  mode,
}: {
  mode: "invoice" | "packing-slip";
}): ReactElement {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getOrder(id);
      setOrder(res.order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load document.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Skeleton variant="line" count={6} />;
  if (error || !order) {
    return (
      <ErrorState
        title="Could not load printable document"
        message={error ?? "Order not found"}
        onRetry={() => void load()}
      />
    );
  }

  const isInvoice = mode === "invoice";

  return (
    <section className="ic-print-sheet" aria-labelledby="print-doc-title">
      <div className="ic-row-between no-print" style={{ marginBottom: "var(--space-5)" }}>
        <Button variant="secondary" size="sm" to={`/admin/orders/${order._id}`}>
          &larr; Back to Order
        </Button>
        <Button variant="primary" size="sm" onClick={() => window.print()}>
          Print {isInvoice ? "Invoice" : "Packing Slip"}
        </Button>
      </div>

      <div className="ic-card">
        <div className="ic-row-between" style={{ paddingBottom: "var(--space-5)", borderBottom: "1px solid var(--color-border)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-brand-logo"
            />
            <div>
              <h1 id="print-doc-title" className="ic-card-title" style={{ margin: 0 }}>
                {isInvoice ? "Tax Invoice" : "Packing Slip"}
              </h1>
              <p className="ic-helper">Ishani Collection &middot; Fine Women&apos;s Fabrics</p>
            </div>
          </div>

          <div style={{ textAlign: "right" }}>
            <strong style={{ display: "block" }}>{order.orderNumber}</strong>
            <span className="ic-helper">
              Date: {new Date(order.createdAt).toLocaleDateString("en-IN")}
            </span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)", margin: "var(--space-5) 0" }}>
          <div>
            <p className="ic-label">Ship To</p>
            <p style={{ margin: "4px 0 0", fontSize: "var(--text-sm)" }}>
              <strong>{order.shippingAddress.fullName}</strong>
              <br />
              {order.shippingAddress.line1}
              {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
              <br />
              {order.shippingAddress.city}, {order.shippingAddress.state}{" "}
              {order.shippingAddress.pincode}
              <br />
              Phone: {order.shippingAddress.phone}
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <p className="ic-label">Dispatch Details</p>
            <p style={{ margin: "4px 0 0", fontSize: "var(--text-sm)" }}>
              Status: {order.status}
              <br />
              {isInvoice ? `Payment: ${order.payment.method} (${order.payment.status})` : "Inspection: Backlit loom check"}
            </p>
          </div>
        </div>

        <table className="ic-admin-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Colour</th>
              <th>Cut / Qty</th>
              {isInvoice ? <th>Rate</th> : null}
              {isInvoice ? <th>Amount</th> : null}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item, idx) => (
              <tr key={`${item.variantId}-${idx}`}>
                <td data-label="Item">{item.name}</td>
                <td data-label="Colour">{item.colour}</td>
                <td data-label="Qty">
                  {item.quantity} {item.unit}
                </td>
                {isInvoice ? (
                  <td data-label="Rate">{formatPaiseToInr(item.unitPricePaise)}</td>
                ) : null}
                {isInvoice ? (
                  <td data-label="Amount">{formatPaiseToInr(item.linePaise)}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>

        {isInvoice ? (
          <div style={{ maxWidth: "320px", marginLeft: "auto", marginTop: "var(--space-5)", display: "grid", gap: "6px" }}>
            <div className="ic-summary-row">
              <span>Subtotal</span>
              <span>{formatPaiseToInr(order.subtotalPaise)}</span>
            </div>
            <div className="ic-summary-row">
              <span>Shipping</span>
              <span>{formatPaiseToInr(order.shippingPaise)}</span>
            </div>
            <div className="ic-summary-row">
              <span>Included GST</span>
              <span>{formatPaiseToInr(order.taxPaise)}</span>
            </div>
            <div className="ic-summary-row ic-summary-total">
              <span>Total</span>
              <span>{formatPaiseToInr(order.totalPaise)}</span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
