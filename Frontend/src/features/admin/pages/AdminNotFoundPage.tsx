import type { ReactElement } from "react";
import { Button } from "../../shared/components/Button";

export function AdminNotFoundPage(): ReactElement {
  return (
    <section
      aria-labelledby="admin-not-found-title"
      style={{ padding: "var(--space-6) 0" }}
    >
      <div className="ic-card" style={{ maxWidth: "520px" }}>
        <h1 id="admin-not-found-title" className="ic-card-title">
          Admin page not found
        </h1>
        <p className="ic-card-subtitle">
          The requested admin route does not exist or has moved.
        </p>
        <div
          style={{
            marginTop: "var(--space-5)",
            display: "flex",
            gap: "var(--space-3)",
            flexWrap: "wrap",
          }}
        >
          <Button variant="primary" to="/admin">
            Go to Dashboard
          </Button>
          <Button variant="secondary" to="/admin/products">
            Open Products
          </Button>
          <Button variant="text" to="/">
            View Storefront
          </Button>
        </div>
      </div>
    </section>
  );
}
