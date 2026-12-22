import { useCallback, useEffect, useState, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { ConfirmDialog } from "../../shared/components/ConfirmDialog";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { useParams } from "react-router-dom";
import { adminService } from "../services/admin.service";
import type { AdminCustomerDetailResponse } from "../types/admin.types";

export function AdminCustomerDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<AdminCustomerDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [updating, setUpdating] = useState(false);

  const loadCustomer = useCallback(async (): Promise<void> => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getCustomer(id);
      setDetail(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load customer.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  const handleToggleBlock = async (): Promise<void> => {
    if (!detail) return;
    setUpdating(true);
    try {
      const nextActive = !detail.customer.isActive;
      const res = await adminService.setCustomerBlock(detail.customer.id, nextActive);
      setDetail((prev) => (prev ? { ...prev, customer: res.customer } : prev));
      showToast(
        nextActive ? "Customer unblocked." : "Customer blocked and active sessions revoked.",
        "success"
      );
      setConfirmOpen(false);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Failed to update customer status.",
        "error"
      );
    } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return <Skeleton variant="profile" />;
  }

  if (error || !detail) {
    return (
      <ErrorState
        title="Could not load customer"
        message={error ?? "Customer not found."}
        onRetry={() => void loadCustomer()}
      />
    );
  }

  const { customer, orders, totalSpentPaise, ordersCount } = detail;

  return (
    <section aria-labelledby="customer-detail-title" className="ic-admin-stack">
      <header className="ic-page-head">
        <div>
          <Button to="/admin/customers" variant="text" size="sm">
            ← Back to Customers
          </Button>
          <h1 id="customer-detail-title" className="ic-page-title">
            {customer.name}
          </h1>
          <p className="ic-card-subtitle">{customer.email}</p>
        </div>
        <Button
          variant={customer.isActive ? "secondary" : "primary"}
          onClick={() => setConfirmOpen(true)}
          disabled={updating}
        >
          {customer.isActive ? "Block Customer" : "Unblock Customer"}
        </Button>
      </header>

      <div className="ic-admin-kpi-grid">
        <div className="ic-admin-kpi-card">
          <p className="ic-eyebrow">Account Status</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", marginTop: "var(--space-2)" }}>
            <Badge variant={customer.isActive ? "success" : "error"}>
              {customer.isActive ? "Active" : "Blocked"}
            </Badge>
            <Badge variant={customer.emailVerified ? "success" : "warning"}>
              {customer.emailVerified ? "Email Verified" : "Unverified"}
            </Badge>
          </div>
        </div>
        <div className="ic-admin-kpi-card">
          <p className="ic-eyebrow">Total Orders</p>
          <p className="ic-admin-kpi-value">{ordersCount}</p>
        </div>
        <div className="ic-admin-kpi-card">
          <p className="ic-eyebrow">Total Spent</p>
          <p className="ic-admin-kpi-value">{formatPaiseToInr(totalSpentPaise)}</p>
        </div>
      </div>

      <div className="ic-card">
        <header className="ic-card-header">
          <h2 className="ic-card-title">Order History</h2>
        </header>
        {orders.length === 0 ? (
          <p className="ic-card-subtitle">
            This customer has not placed any orders yet.
          </p>
        ) : (
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id}>
                    <td data-label="Order #">
                      <strong>{order.orderNumber}</strong>
                    </td>
                    <td data-label="Date">
                      {new Date(order.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td data-label="Status">
                      <Badge variant="primary">{order.status.replace(/_/g, " ")}</Badge>
                    </td>
                    <td data-label="Payment">{order.payment.status.replace(/_/g, " ")}</td>
                    <td data-label="Total">
                      <strong>{formatPaiseToInr(order.totalPaise)}</strong>
                    </td>
                    <td data-label="Action">
                      <Button to={`/admin/orders/${order._id}`} variant="text" size="sm">
                        View Order
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={customer.isActive ? "Block customer?" : "Unblock customer?"}
        description={
          customer.isActive
            ? `Blocking ${customer.name} will prevent them from signing in and immediately revoke all their active sessions.`
            : `Unblocking ${customer.name} will allow them to sign in again.`
        }
        confirmLabel={
          updating ? "Updating..." : customer.isActive ? "Block Customer" : "Unblock Customer"
        }
        confirmDisabled={updating}
        confirmLoading={updating}
        onConfirm={() => void handleToggleBlock()}
        onClose={() => setConfirmOpen(false)}
      />
    </section>
  );
}
