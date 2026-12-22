import type { ReactElement } from "react";
import type { OrderStatus } from "../types/admin.types";

interface OrderStatusDonutChartProps {
  statusCounts: Record<OrderStatus, number>;
}

interface StatusSliceConfig {
  key: OrderStatus;
  label: string;
  color: string;
}

const STATUS_SLICES: readonly StatusSliceConfig[] = [
  { key: "created", label: "Pending", color: "#A16207" },
  { key: "paid", label: "Paid", color: "#44403C" },
  { key: "packed", label: "Packed", color: "#1C1917" },
  { key: "shipped", label: "Shipped", color: "#78716C" },
  { key: "delivered", label: "Delivered", color: "#1F6B4E" },
  { key: "return_requested", label: "Return Requested", color: "#9A5B13" },
  { key: "returned", label: "Returned", color: "#57534E" },
  { key: "cancelled", label: "Cancelled", color: "#B42318" },
] as const;

export function OrderStatusDonutChart({
  statusCounts,
}: OrderStatusDonutChartProps): ReactElement {
  const slices = STATUS_SLICES.map((slice) => ({
    ...slice,
    count: statusCounts[slice.key] ?? 0,
  }));

  const totalCount = slices.reduce((sum, item) => sum + item.count, 0);
  const radius = 64;
  const circumference = 2 * Math.PI * radius;

  const segments = slices.reduce<
    Array<StatusSliceConfig & { count: number; pct: number; dashLength: number; offset: number }>
  >((acc, item) => {
    const prevUsed = acc.reduce((sum, seg) => sum + seg.dashLength, 0);
    const pct = totalCount > 0 ? Math.round((item.count / totalCount) * 100) : 0;
    const dashLength = totalCount > 0 ? (item.count / totalCount) * circumference : 0;
    acc.push({
      ...item,
      pct,
      dashLength,
      offset: -prevUsed,
    });
    return acc;
  }, []);

  return (
    <section className="ic-card ic-donut-card" aria-labelledby="order-donut-title">
      <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
        <div>
          <p className="ic-eyebrow">Fulfillment Mix</p>
          <h2 id="order-donut-title" className="ic-card-title" style={{ margin: 0 }}>
            Order Status Distribution
          </h2>
        </div>
        <span className="ic-helper">{totalCount} Orders</span>
      </div>

      {totalCount === 0 ? (
        <div className="ic-donut-empty">
          <p className="ic-card-subtitle" style={{ margin: 0 }}>
            No orders recorded yet. Status distribution will appear once orders are placed.
          </p>
        </div>
      ) : (
        <div className="ic-donut-layout">
          <div className="ic-donut-svg-wrap">
            <svg
              viewBox="0 0 180 180"
              className="ic-donut-svg"
              role="img"
              aria-label={`Order status distribution across ${totalCount} orders`}
            >
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke="var(--color-surface-subtle)"
                strokeWidth="22"
              />
              {segments.map((seg) =>
                seg.count > 0 ? (
                  <circle
                    key={seg.key}
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="22"
                    strokeDasharray={`${seg.dashLength} ${circumference}`}
                    strokeDashoffset={seg.offset}
                    transform="rotate(-90 90 90)"
                  >
                    <title>
                      {seg.label}: {seg.count} ({seg.pct}%)
                    </title>
                  </circle>
                ) : null
              )}
              <text
                x="90"
                y="86"
                textAnchor="middle"
                fill="var(--color-primary)"
                fontSize="24"
                fontWeight="700"
              >
                {totalCount}
              </text>
              <text
                x="90"
                y="106"
                textAnchor="middle"
                fill="var(--color-text-muted)"
                fontSize="11"
              >
                Total Orders
              </text>
            </svg>
          </div>

          <ul className="ic-donut-legend">
            {segments.map((seg) => (
              <li key={seg.key} className="ic-donut-legend-item">
                <span className="ic-donut-legend-left">
                  <span
                    className="ic-donut-swatch"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span className="ic-donut-legend-label">{seg.label}</span>
                </span>
                <span className="ic-donut-legend-val">
                  <strong>{seg.count}</strong> ({seg.pct}%)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
