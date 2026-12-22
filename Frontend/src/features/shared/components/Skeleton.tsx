import type { ReactElement } from "react";

export type SkeletonVariant =
  | "home"
  | "card"
  | "line"
  | "detail"
  | "dashboard"
  | "table"
  | "banner-grid"
  | "cart"
  | "checkout"
  | "profile";

export interface SkeletonProps {
  variant?: SkeletonVariant;
  count?: number;
}

export function Skeleton({
  variant = "card",
  count = 4,
}: SkeletonProps): ReactElement {
  if (variant === "home") {
    return (
      <div className="ic-home-stack" aria-busy="true" aria-label="Loading storefront">
        <div className="ic-hero-editorial" style={{ minHeight: "380px" }}>
          <div className="ic-hero-content">
            <div className="ic-skeleton-lines">
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "42%" }} />
              <div className="ic-skeleton-block ic-skeleton-title" style={{ width: "85%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "70%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "48%", height: "44px" }} />
            </div>
          </div>
          <div className="ic-hero-media">
            <div className="ic-skeleton-block" style={{ width: "100%", height: "100%", minHeight: "260px" }} />
          </div>
        </div>
        <div className="ic-catalog-grid">
          {Array.from({ length: count }, (_, idx) => (
            <div key={idx} className="ic-skeleton-card">
              <div className="ic-skeleton-block ic-skeleton-thumb" />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "55%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "85%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "40%" }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === "line") {
    return (
      <div className="ic-skeleton-lines" aria-busy="true" aria-label="Loading content">
        {Array.from({ length: count }, (_, idx) => (
          <div key={idx} className="ic-skeleton-block ic-skeleton-line" />
        ))}
      </div>
    );
  }

  if (variant === "detail") {
    return (
      <div className="ic-skeleton-detail" aria-busy="true" aria-label="Loading fabric details">
        <div className="ic-skeleton-block ic-skeleton-media" />
        <div className="ic-skeleton-lines">
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "45%" }} />
          <div className="ic-skeleton-block ic-skeleton-title" />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "60%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "48px" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "48px" }} />
        </div>
      </div>
    );
  }

  if (variant === "dashboard") {
    return (
      <div className="ic-admin-stack" aria-busy="true" aria-label="Loading dashboard">
        <div className="ic-admin-kpi-grid">
          {Array.from({ length: 4 }, (_, idx) => (
            <div key={idx} className="ic-admin-kpi-card">
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "55%" }} />
              <div className="ic-skeleton-block ic-skeleton-title" style={{ width: "75%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "40%" }} />
            </div>
          ))}
        </div>
        <div className="ic-admin-charts-row">
          <div className="ic-card">
            <div className="ic-skeleton-block" style={{ height: "220px" }} />
          </div>
          <div className="ic-card">
            <div className="ic-skeleton-block" style={{ height: "220px" }} />
          </div>
        </div>
        <div className="ic-card">
          <div className="ic-skeleton-lines">
            {Array.from({ length: 5 }, (_, idx) => (
              <div key={idx} className="ic-skeleton-block ic-skeleton-table-row" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "table") {
    return (
      <div className="ic-card" aria-busy="true" aria-label="Loading table">
        <div className="ic-skeleton-lines">
          <div className="ic-skeleton-block ic-skeleton-table-head" />
          {Array.from({ length: Math.max(count, 5) }, (_, idx) => (
            <div key={idx} className="ic-skeleton-block ic-skeleton-table-row" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === "banner-grid") {
    return (
      <div className="ic-admin-banners-grid" aria-busy="true" aria-label="Loading banners">
        {Array.from({ length: count }, (_, idx) => (
          <div key={idx} className="ic-admin-banner-card">
            <div className="ic-skeleton-block" style={{ aspectRatio: "16 / 9", width: "100%" }} />
            <div className="ic-admin-banner-body">
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "65%" }} />
              <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "45%" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === "cart") {
    return (
      <div className="ic-skeleton-detail" aria-busy="true" aria-label="Loading shopping bag">
        <div className="ic-skeleton-lines">
          {Array.from({ length: Math.max(count, 3) }, (_, idx) => (
            <div key={idx} className="ic-card ic-skeleton-cart-row">
              <div className="ic-skeleton-block ic-skeleton-cart-thumb" />
              <div className="ic-skeleton-lines" style={{ flex: 1 }}>
                <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "60%" }} />
                <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "40%" }} />
                <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "30%" }} />
              </div>
            </div>
          ))}
        </div>
        <div className="ic-card ic-skeleton-lines">
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "50%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" />
          <div className="ic-skeleton-block ic-skeleton-line" />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
        </div>
      </div>
    );
  }

  if (variant === "checkout") {
    return (
      <div className="ic-skeleton-detail" aria-busy="true" aria-label="Loading checkout">
        <div className="ic-card ic-skeleton-lines">
          <div className="ic-skeleton-block ic-skeleton-title" style={{ width: "45%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
        </div>
        <div className="ic-card ic-skeleton-lines">
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "55%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
        </div>
      </div>
    );
  }

  if (variant === "profile") {
    return (
      <div className="ic-card ic-skeleton-lines" aria-busy="true" aria-label="Loading profile">
        <div style={{ display: "flex", alignItems: "center", gap: "var(--space-3)" }}>
          <div
            className="ic-skeleton-block"
            style={{ width: "76px", height: "76px", borderRadius: "9999px", flexShrink: 0 }}
          />
          <div className="ic-skeleton-lines" style={{ flex: 1 }}>
            <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "50%" }} />
            <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "70%" }} />
          </div>
        </div>
        <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
        <div className="ic-skeleton-block ic-skeleton-line" style={{ height: "44px" }} />
      </div>
    );
  }

  return (
    <div className="ic-catalog-grid" aria-busy="true" aria-label="Loading fabrics">
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="ic-skeleton-card">
          <div className="ic-skeleton-block ic-skeleton-thumb" />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "55%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "85%" }} />
          <div className="ic-skeleton-block ic-skeleton-line" style={{ width: "40%" }} />
        </div>
      ))}
    </div>
  );
}
