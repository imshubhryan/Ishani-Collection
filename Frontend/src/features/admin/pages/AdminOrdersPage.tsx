import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { ApiError, apiDownloadBlob } from "../../shared/api/apiClient";
import { AppIcon } from "../../shared/components/AppIcon";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Select } from "../../shared/components/Select";
import { Skeleton } from "../../shared/components/Skeleton";
import { useToast } from "../../shared/state/toastContext";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { adminService } from "../services/admin.service";
import type { AdminOrder, OrderStatus, PaymentStatus } from "../types/admin.types";

const ORDER_STATUS_OPTIONS = [
  { label: "All Statuses", value: "" },
  { label: "Created", value: "created" },
  { label: "Paid", value: "paid" },
  { label: "Packed", value: "packed" },
  { label: "Shipped", value: "shipped" },
  { label: "Delivered", value: "delivered" },
  { label: "Cancelled", value: "cancelled" },
  { label: "Return Requested", value: "return_requested" },
  { label: "Returned", value: "returned" },
] as const;

const PAYMENT_STATUS_OPTIONS = [
  { label: "All Payments", value: "" },
  { label: "Pending", value: "pending" },
  { label: "Processing", value: "processing" },
  { label: "Verification Pending", value: "verification_pending" },
  { label: "Paid", value: "paid" },
  { label: "Failed", value: "failed" },
  { label: "Cancelled", value: "cancelled" },
  { label: "Refund Initiated", value: "refund_initiated" },
  { label: "Partially Refunded", value: "partially_refunded" },
  { label: "Refunded", value: "refunded" },
] as const;

const getStatusBadgeVariant = (status: OrderStatus) => {
  if (status === "delivered") return "success";
  if (status === "cancelled" || status === "returned") return "error";
  if (status === "return_requested" || status === "created") return "warning";
  return "primary";
};

export function AdminOrdersPage(): ReactElement {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "">("");
  const [paymentFilter, setPaymentFilter] = useState<PaymentStatus | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const loadOrders = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminService.getOrders({
        page,
        limit: 15,
        search: search || undefined,
        status: statusFilter,
        paymentStatus: paymentFilter,
        from: from || undefined,
        to: to || undefined,
      });
      setOrders(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load orders.");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, paymentFilter, from, to]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleSearch = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleReset = (): void => {
    setSearchInput("");
    setSearch("");
    setStatusFilter("");
    setPaymentFilter("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  const exportUrl = adminService.getOrdersExportUrl({
    search: search || undefined,
    status: statusFilter,
    paymentStatus: paymentFilter,
    from: from || undefined,
    to: to || undefined,
  });

  return (
    <section aria-labelledby="admin-orders-title">
      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Fulfillment &amp; Dispatch</p>
          <h1 id="admin-orders-title" className="ic-page-title">
            Orders ({total})
          </h1>
          <p className="ic-card-subtitle">
            Search by order number, customer name, or phone; manage transitions, tracking, and refunds.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          loading={exportingCsv}
          disabled={exportingCsv}
          onClick={() => {
            if (exportingCsv) return;
            setExportingCsv(true);
            void apiDownloadBlob(exportUrl)
              .then((blob) => {
                const objectUrl = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = objectUrl;
                anchor.download = `ishani-orders-${new Date().toISOString().slice(0, 10)}.csv`;
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                URL.revokeObjectURL(objectUrl);
                showToast("Orders CSV exported.", "success");
              })
              .catch((err: unknown) => {
                showToast(
                  err instanceof Error ? err.message : "Could not export orders CSV.",
                  "error"
                );
              })
              .finally(() => {
                setExportingCsv(false);
              });
          }}
        >
          <AppIcon name="download-2-line" size={16} />
          <span>{exportingCsv ? "Exporting..." : "Export CSV"}</span>
        </Button>
      </header>

      <div className="ic-card" style={{ marginBottom: "var(--space-5)" }}>
        <form className="ic-admin-filter-grid" onSubmit={handleSearch}>
          <Input
            id="orders-search"
            label="Order # / Customer / Phone"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by order number or phone"
          />

          <Select
            id="orders-status"
            label="Order Status"
            options={ORDER_STATUS_OPTIONS}
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as OrderStatus | "");
            }}
          />

          <Select
            id="orders-payment"
            label="Payment"
            options={PAYMENT_STATUS_OPTIONS}
            value={paymentFilter}
            onChange={(e) => {
              setPage(1);
              setPaymentFilter(e.target.value as PaymentStatus | "");
            }}
          />

          <Input
            id="orders-from"
            label="From"
            type="date"
            value={from}
            onChange={(e) => {
              setPage(1);
              setFrom(e.target.value);
            }}
          />

          <Input
            id="orders-to"
            label="To"
            type="date"
            value={to}
            onChange={(e) => {
              setPage(1);
              setTo(e.target.value);
            }}
          />

          <div style={{ display: "flex", gap: "var(--space-2)" }}>
            <Button type="submit" variant="primary" size="sm">
              Search
            </Button>
            <Button variant="secondary" size="sm" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </form>
      </div>

      {loading && orders.length === 0 ? (
        <Skeleton variant="table" count={6} />
      ) : error ? (
        <ErrorState title="Could not load orders" message={error} onRetry={() => void loadOrders()} />
      ) : orders.length === 0 ? (
        <EmptyState
          eyebrow="Orders"
          title="No orders match your filters"
          description="Try clearing filters or run npm run seed:orders in development."
          actionLabel="Reset Filters"
          onAction={handleReset}
        />
      ) : (
        <div className="ic-card">
          {loading ? (
            <div style={{ marginBottom: "var(--space-3)" }}>
              <span className="ic-refresh-pill" aria-live="polite">Updating orders...</span>
            </div>
          ) : null}
          <div className="ic-admin-table-wrap">
            <table className="ic-admin-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Total</th>
                  <th>Date</th>
                  <th>Manage</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id}>
                    <td data-label="Order #">
                      <strong>{order.orderNumber}</strong>
                    </td>
                    <td data-label="Customer">
                      <div>
                        <strong style={{ display: "block" }}>{order.shippingAddress.fullName}</strong>
                        <span className="ic-helper">
                          {order.shippingAddress.phone} &middot; {order.shippingAddress.city}
                        </span>
                      </div>
                    </td>
                    <td data-label="Status">
                      <Badge variant={getStatusBadgeVariant(order.status)}>
                        {order.status}
                      </Badge>
                    </td>
                    <td data-label="Payment">
                      <Badge variant="neutral">
                        {order.payment.status} ({order.payment.method})
                      </Badge>
                    </td>
                    <td data-label="Total">
                      <strong>{formatPaiseToInr(order.totalPaise)}</strong>
                    </td>
                    <td data-label="Date">
                      {new Date(order.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td data-label="Manage">
                      <Button
                        variant="secondary"
                        size="sm"
                        to={`/admin/orders/${order._id}`}
                      >
                        View Detail
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ic-row-between" style={{ marginTop: "var(--space-5)" }}>
            <span className="ic-helper">
              Page {page} of {totalPages}
            </span>
            <div style={{ display: "flex", gap: "var(--space-2)" }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
