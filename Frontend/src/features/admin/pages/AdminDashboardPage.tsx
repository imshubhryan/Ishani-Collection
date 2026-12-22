import { useCallback, useEffect, useState, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { Badge } from "../../shared/components/Badge";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import { OrderStatusDonutChart } from "../components/OrderStatusDonutChart";
import { SalesTrendChart } from "../components/SalesTrendChart";
import { adminService } from "../services/admin.service";
import type { AdminDashboardSummary } from "../types/admin.types";

export function AdminDashboardPage(): ReactElement {
  const [data, setData] = useState<AdminDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const summary = await adminService.getDashboard();
      setData(summary);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not load admin dashboard metrics.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  return (
    <section aria-label="Dashboard overview">

      {loading && !data ? (
        <Skeleton variant="dashboard" />
      ) : error ? (
        <ErrorState
          title="Unable to load dashboard"
          message={error}
          onRetry={() => void loadDashboard()}
        />
      ) : !data ? (
        <EmptyState
          eyebrow="Dashboard"
          title="No metrics available"
          description="Dashboard metrics could not be retrieved."
          actionLabel="Reload"
          onAction={() => void loadDashboard()}
        />
      ) : (
        <div className="ic-admin-stack">
          <div className="ic-admin-kpi-grid">
            <article className="ic-admin-kpi-card">
              <span className="ic-label">Today&apos;s Revenue</span>
              <strong className="ic-admin-kpi-value">
                {formatPaiseToInr(data.today.revenuePaise)}
              </strong>
              <span className="ic-helper">{data.today.orders} paid/fulfilled orders today (UTC)</span>
            </article>

            <article className="ic-admin-kpi-card">
              <span className="ic-label">Last 7 Days</span>
              <strong className="ic-admin-kpi-value">
                {formatPaiseToInr(data.last7Days.revenuePaise)}
              </strong>
              <span className="ic-helper">{data.last7Days.orders} paid orders</span>
            </article>

            <article className="ic-admin-kpi-card">
              <span className="ic-label">Last 30 Days</span>
              <strong className="ic-admin-kpi-value">
                {formatPaiseToInr(data.last30Days.revenuePaise)}
              </strong>
              <span className="ic-helper">{data.last30Days.orders} paid orders</span>
            </article>

            <article className="ic-admin-kpi-card">
              <span className="ic-label">Pending Fulfillment</span>
              <strong className="ic-admin-kpi-value">
                {data.pendingOrdersCount}
              </strong>
              <span className="ic-helper">Created, paid, or packed</span>
            </article>
          </div>

          <div className="ic-admin-charts-grid">
            <SalesTrendChart
              series7={data.last7Days.dailySeries}
              series30={data.last30Days.dailySeries}
            />
            <OrderStatusDonutChart statusCounts={data.orderStatusCounts} />
          </div>

          <div className="ic-admin-panels-grid">
            <section className="ic-card" aria-labelledby="low-stock-title">
              <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
                <div>
                  <p className="ic-eyebrow">Inventory Alert</p>
                  <h2 id="low-stock-title" className="ic-card-title" style={{ margin: 0 }}>
                    Low-Stock Fabrics
                  </h2>
                </div>
                <Badge variant="warning">Threshold &le; {data.lowStockThreshold}</Badge>
              </div>

              {data.lowStockProducts.length === 0 ? (
                <p className="ic-card-subtitle">
                  No low-stock variants found. Stock alerts will appear once catalogue items fall below the threshold.
                </p>
              ) : (
                <ul className="ic-meta-list" style={{ margin: 0, borderBottom: 0 }}>
                  {data.lowStockProducts.map((variant) => (
                    <li key={`${variant.productId}-${variant.sku}`} className="ic-meta-item">
                      <div>
                        <strong style={{ display: "block" }}>{variant.name}</strong>
                        <span className="ic-helper">
                          {variant.colourName} &middot; {variant.sku}
                        </span>
                      </div>
                      <Badge variant={variant.stockQty === 0 ? "error" : "warning"}>
                        {variant.stockQty} left
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="ic-card" aria-labelledby="top-fabrics-title">
              <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
                <div>
                  <p className="ic-eyebrow">Best Performers</p>
                  <h2 id="top-fabrics-title" className="ic-card-title" style={{ margin: 0 }}>
                    Top-Selling Fabrics
                  </h2>
                </div>
                <Badge variant="primary">Top 5</Badge>
              </div>

              {data.topSellingFabrics.length === 0 ? (
                <p className="ic-card-subtitle">
                  No completed sales recorded yet. Top-selling fabrics will populate once orders are placed.
                </p>
              ) : (
                <ul className="ic-meta-list" style={{ margin: 0, borderBottom: 0 }}>
                  {data.topSellingFabrics.map((fabric) => (
                    <li key={fabric.productId} className="ic-meta-item">
                      <div>
                        <strong style={{ display: "block" }}>{fabric.name}</strong>
                        <span className="ic-helper">
                          {fabric.quantitySold} {fabric.unit} sold
                        </span>
                      </div>
                      <strong>{formatPaiseToInr(fabric.revenuePaise)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="ic-card" aria-labelledby="latest-orders-title">
            <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
              <div>
                <p className="ic-eyebrow">Recent Activity</p>
                <h2 id="latest-orders-title" className="ic-card-title" style={{ margin: 0 }}>
                  Latest Orders
                </h2>
              </div>
              <Badge variant="neutral">{data.latestOrders.length} Shown</Badge>
            </div>

            {data.latestOrders.length === 0 ? (
              <p className="ic-card-subtitle">
                No orders yet. Recent customer orders will appear here once placed.
              </p>
            ) : (
              <div className="ic-admin-table-wrap">
                <table className="ic-admin-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>Status</th>
                      <th>Payment</th>
                      <th>Total</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.latestOrders.map((order) => (
                      <tr key={order.id}>
                        <td data-label="Order">
                          <strong>{order.orderNumber}</strong>
                        </td>
                        <td data-label="Customer">{order.customerName}</td>
                        <td data-label="Status">
                          <Badge variant="primary">{order.status}</Badge>
                        </td>
                        <td data-label="Payment">
                          <Badge variant="neutral">{order.paymentStatus}</Badge>
                        </td>
                        <td data-label="Total">
                          <strong>{formatPaiseToInr(order.totalPaise)}</strong>
                        </td>
                        <td data-label="Date">
                          {new Date(order.createdAt).toLocaleDateString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
