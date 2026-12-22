import { useState, type ReactElement } from "react";
import { formatPaiseToInr } from "../../shared/utils/formatCurrency";
import type { DashboardDailyBucket } from "../types/admin.types";

interface SalesTrendChartProps {
  series7: DashboardDailyBucket[];
  series30: DashboardDailyBucket[];
}

export function SalesTrendChart({
  series7,
  series30,
}: SalesTrendChartProps): ReactElement {
  const [range, setRange] = useState<"7d" | "30d">("7d");
  const buckets = range === "7d" ? series7 : series30;

  const maxRevenue = Math.max(
    100,
    ...buckets.map((bucket) => bucket.revenuePaise)
  );
  const chartHeight = 170;
  const chartWidth = Math.max(320, buckets.length * 28);
  const barWidth = range === "7d" ? 26 : 14;
  const gap =
    buckets.length > 1
      ? (chartWidth - buckets.length * barWidth) / (buckets.length - 1)
      : 0;

  return (
    <section className="ic-card" aria-labelledby="sales-chart-title">
      <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
        <div>
          <p className="ic-eyebrow">Revenue Trend</p>
          <h2 id="sales-chart-title" className="ic-card-title" style={{ margin: 0 }}>
            {range === "7d" ? "Last 7 Days Sales" : "Last 30 Days Sales"}
          </h2>
        </div>

        <div className="ic-state-switcher" role="group" aria-label="Chart range">
          <button
            type="button"
            className={`ic-chip-btn ${range === "7d" ? "is-active" : ""}`}
            onClick={() => setRange("7d")}
          >
            7 Days
          </button>
          <button
            type="button"
            className={`ic-chip-btn ${range === "30d" ? "is-active" : ""}`}
            onClick={() => setRange("30d")}
          >
            30 Days
          </button>
        </div>
      </div>

      <div className="ic-admin-chart-scroll">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight + 28}`}
          className="ic-admin-svg-chart"
          role="img"
          aria-label={`Daily revenue bar chart for the last ${range === "7d" ? "7" : "30"} days`}
        >
          <line
            x1="0"
            y1={chartHeight}
            x2={chartWidth}
            y2={chartHeight}
            stroke="var(--color-border)"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1={chartHeight / 2}
            x2={chartWidth}
            y2={chartHeight / 2}
            stroke="var(--color-border)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {buckets.map((bucket, idx) => {
            const x = idx * (barWidth + gap);
            const rawHeight = Math.round(
              (bucket.revenuePaise / maxRevenue) * (chartHeight - 16)
            );
            const barHeight = bucket.revenuePaise > 0 ? Math.max(6, rawHeight) : 2;
            const y = chartHeight - barHeight;
            const showLabel =
              range === "7d" || idx === 0 || idx === buckets.length - 1 || idx % 5 === 0;

            return (
              <g key={bucket.date}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={barHeight}
                  rx="2"
                  fill={
                    bucket.revenuePaise > 0
                      ? "var(--color-primary)"
                      : "var(--color-border)"
                  }
                >
                  <title>
                    {bucket.label}: {formatPaiseToInr(bucket.revenuePaise)} ({bucket.orders} orders)
                  </title>
                </rect>
                {showLabel ? (
                  <text
                    x={x + barWidth / 2}
                    y={chartHeight + 18}
                    textAnchor="middle"
                    fill="var(--color-text-muted)"
                    fontSize="10"
                  >
                    {bucket.label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
