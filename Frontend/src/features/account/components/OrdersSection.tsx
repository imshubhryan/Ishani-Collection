import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { MediaImage } from "../../shared/components/MediaImage";
import { Skeleton } from "../../shared/components/Skeleton";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { accountService } from "../services/account.service";
import type {
  CustomerOrder,
  CustomerOrderFilterStatus,
} from "../types/account.types";
import {
  getOrderDisplayStatus,
  getPaymentMethodLabel,
  getPaymentStatusLabel,
  hasTrackingData,
} from "../utils/orderPresentation";

const ORDER_FILTERS: ReadonlyArray<{
  id: CustomerOrderFilterStatus;
  label: string;
}> = [
  { id: "all", label: "All Orders" },
  { id: "processing", label: "Processing" },
  { id: "shipped", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];

export function OrdersSection(): ReactElement {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState<CustomerOrderFilterStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await accountService.listOrders(page, 10, {
        status: statusFilter,
        search: appliedSearch,
      });
      setOrders(res.items);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your orders.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, appliedSearch]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  if (loading && orders.length === 0) {
    return <Skeleton variant="table" count={4} />;
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load orders"
        message={error}
        onRetry={() => void loadOrders()}
      />
    );
  }

  const hasFilters = statusFilter !== "all" || appliedSearch.length > 0;

  return (
    <div className="ic-account-stack">
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "var(--space-3)",
          alignItems: "flex-end",
          justifyContent: "space-between",
        }}
      >
        <div className="ic-faq-chips" role="tablist" aria-label="Filter orders by status">
          {ORDER_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === f.id}
              className={`ic-chip ${statusFilter === f.id ? "is-active" : ""}`}
              onClick={() => {
                setStatusFilter(f.id);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={handleSearchSubmit}
          style={{ display: "flex", gap: "var(--space-2)", alignItems: "flex-end" }}
        >
          <Input
            id="order-number-search"
            label="Search Order #"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Enter order number"
          />
          <Button type="submit" variant="secondary" size="sm">
            Search
          </Button>
          {appliedSearch ? (
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => {
                setSearchInput("");
                setAppliedSearch("");
                setPage(1);
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          eyebrow="Orders"
          title={hasFilters ? "No matching orders" : "You have not placed any orders yet"}
          description={
            hasFilters
              ? "Try selecting All Orders or clearing your order number search."
              : "Once you place an order for handloom fabrics or pieces, it will appear here."
          }
          actionLabel={hasFilters ? "Reset Filters" : "Browse Fabrics"}
          actionTo={hasFilters ? undefined : "/shop"}
          onAction={
            hasFilters
              ? () => {
                  setStatusFilter("all");
                  setSearchInput("");
                  setAppliedSearch("");
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <div style={{ display: "grid", gap: "var(--space-3)" }}>
          {orders.map((order) => {
            const resolvedOrderId =
              order._id || (order as unknown as { id?: string }).id || "";
            const firstItem = order.items[0];
            const extraCount = Math.max(0, order.items.length - 1);
            const displayStatus = getOrderDisplayStatus(order);
            const showTrack = hasTrackingData(order);

            return (
              <article
                key={resolvedOrderId || order.orderNumber}
                className="ic-card"
                style={{
                  display: "grid",
                  gap: "var(--space-3)",
                }}
              >
                <div className="ic-row-between" style={{ flexWrap: "wrap", gap: "var(--space-2)" }}>
                  <div>
                    <Link
                      to={`/account/orders/${resolvedOrderId}`}
                      style={{ fontWeight: 600, color: "var(--color-text)" }}
                    >
                      Order #{order.orderNumber}
                    </Link>
                    <p className="ic-helper" style={{ margin: "2px 0 0" }}>
                      {new Date(order.createdAt).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center", flexWrap: "wrap" }}>
                    <Badge variant={displayStatus.variant}>{displayStatus.label}</Badge>
                    <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                      {formatPaiseToInr(order.totalPaise)}
                    </strong>
                  </div>
                </div>

                {firstItem ? (
                  <div
                    style={{
                      display: "flex",
                      gap: "var(--space-3)",
                      alignItems: "center",
                      borderTop: "1px solid var(--color-border)",
                      paddingTop: "var(--space-3)",
                    }}
                  >
                    {firstItem.image ? (
                      <MediaImage
                        src={firstItem.image}
                        alt={firstItem.name}
                        style={{
                          width: "56px",
                          height: "70px",
                          objectFit: "cover",
                          border: "1px solid var(--color-border)",
                          flexShrink: 0,
                        }}
                      />
                    ) : null}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: "block" }}>{firstItem.name}</strong>
                      <span className="ic-helper" style={{ display: "block" }}>
                        {firstItem.colour} &middot; {firstItem.quantity}{" "}
                        {firstItem.unit === "metre" ? "m" : firstItem.unit}
                        {extraCount > 0
                          ? ` + ${extraCount} more ${extraCount === 1 ? "item" : "items"}`
                          : ""}
                      </span>
                      <span className="ic-helper" style={{ display: "block" }}>
                        {getPaymentMethodLabel(order.payment.method)} &middot;{" "}
                        {getPaymentStatusLabel(order.payment.method, order.payment.status)}
                      </span>
                      {order.shipment?.status || order.shipment?.courierName || order.shipment?.awbCode ? (
                        <span className="ic-helper" style={{ display: "block" }}>
                          {order.shipment.status || "Shipment Created"}
                          {order.shipment.courierName ? ` · ${order.shipment.courierName}` : ""}
                          {order.shipment.awbCode ? ` · AWB: ${order.shipment.awbCode}` : ""}
                          {order.shipment.estimatedDeliveryDate
                            ? ` · ETD: ${order.shipment.estimatedDeliveryDate}`
                            : ""}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div
                  style={{
                    display: "flex",
                    gap: "var(--space-2)",
                    justifyContent: "flex-end",
                    flexWrap: "wrap",
                  }}
                >
                  {showTrack ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      to={`/account/orders/${resolvedOrderId}#tracking`}
                    >
                      Track Order
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    size="sm"
                    to={`/account/orders/${resolvedOrderId}`}
                  >
                    View Order Details
                  </Button>
                </div>
              </article>
            );
          })}

          {totalPages > 1 ? (
            <div className="ic-row-between" style={{ paddingTop: "var(--space-2)" }}>
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="ic-helper">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
