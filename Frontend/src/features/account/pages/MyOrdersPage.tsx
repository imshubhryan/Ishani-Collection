import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { OrdersSection } from "../components/OrdersSection";

export function MyOrdersPage(): ReactElement {
  useDocumentTitle(
    "My Orders — Ishani Collection",
    "Track and manage your textile and fabric purchases."
  );

  return (
    <section className="ic-info-shell" aria-labelledby="my-orders-title">
      <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb" style={{ marginBottom: "12px" }}>
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <Link to="/account">My Profile</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">My Orders</span>
      </nav>

      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Order History</p>
          <h1 id="my-orders-title" className="ic-page-title">
            My Orders
          </h1>
          <p className="ic-helper" style={{ marginTop: "6px" }}>
            Track and manage your purchases.
          </p>
        </div>
      </header>

      <OrdersSection />
    </section>
  );
}
