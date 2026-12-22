import type { ReactElement } from "react";
import { Button } from "../features/shared/components/Button";

export function NotFoundPage(): ReactElement {
  return (
    <section className="ic-auth-wrap" aria-labelledby="not-found-title">
      <div className="ic-card" style={{ textAlign: "center" }}>
        <p className="ic-eyebrow">404 &middot; Archive Error</p>
        <h1 id="not-found-title" className="ic-card-title">
          Page not found
        </h1>
        <p className="ic-card-subtitle">
          The page or fabric bolt you requested could not be located in the Ishani archive.
        </p>
        <div
          style={{
            marginTop: "var(--space-6)",
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-2)",
          }}
        >
          <Button variant="primary" fullWidth to="/">
            Return Home
          </Button>
          <Button variant="secondary" fullWidth to="/shop">
            Browse Fabrics
          </Button>
        </div>
      </div>
    </section>
  );
}
