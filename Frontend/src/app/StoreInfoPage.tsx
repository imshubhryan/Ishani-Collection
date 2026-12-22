import { useCallback, useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../features/shared/api/apiClient";
import {
  formatPaiseToInr,
  getPublicContentPage,
  getPublicSettings,
  type PublicContentPage,
  type PublicStoreSettings,
} from "../features/shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../features/shared/api/storefrontSync";
import { Button } from "../features/shared/components/Button";
import { EmptyState } from "../features/shared/components/EmptyState";
import { ErrorState } from "../features/shared/components/ErrorState";
import { Skeleton } from "../features/shared/components/Skeleton";
import { useDocumentTitle } from "../features/shared/hooks/useDocumentTitle";
import { CmsSectionRenderer } from "../features/store/components/CmsSectionRenderer";

export type InfoPageKind =
  | "about"
  | "shipping"
  | "returns"
  | "privacy"
  | "terms";

const SLUG_BY_KIND: Record<InfoPageKind, string> = {
  about: "about",
  shipping: "shipping-policy",
  returns: "return-exchange-policy",
  privacy: "privacy-policy",
  terms: "terms",
};

const FALLBACK_LABELS: Record<InfoPageKind, { eyebrow: string; title: string }> = {
  about: { eyebrow: "Our Loom Story", title: "About Ishani Collection" },
  shipping: { eyebrow: "Delivery & Dispatch", title: "Shipping & Dispatch" },
  returns: { eyebrow: "Returns & Exchanges", title: "Returns & Exchanges" },
  privacy: { eyebrow: "Privacy & Data", title: "Privacy Policy" },
  terms: { eyebrow: "Terms & Conditions", title: "Terms of Service" },
};

export function StoreInfoPage({ kind }: { kind: InfoPageKind }): ReactElement {
  const slug = SLUG_BY_KIND[kind];
  const labels = FALLBACK_LABELS[kind];

  const [page, setPage] = useState<PublicContentPage | null>(null);
  const [settings, setSettings] = useState<PublicStoreSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useDocumentTitle(
    page?.metaTitle || `${page?.title ?? labels.title} — Ishani Collection`,
    page?.metaDescription || undefined
  );

  const loadContent = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [pageData, storeSettings] = await Promise.all([
        getPublicContentPage(slug),
        kind === "shipping" ? getPublicSettings().catch(() => null) : Promise.resolve(null),
      ]);
      setPage(pageData);
      setSettings(storeSettings);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load page content.");
    } finally {
      setLoading(false);
    }
  }, [slug, kind]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["cms", "settings"], () => {
      void Promise.all([
        getPublicContentPage(slug),
        kind === "shipping" ? getPublicSettings(true).catch(() => null) : Promise.resolve(null),
      ])
        .then(([pageData, storeSettings]) => {
          if (!active) return;
          setPage(pageData);
          setSettings(storeSettings);
        })
        .catch(() => undefined);
    });
  }, [slug, kind]);

  if (loading) {
    return (
      <section className="ic-info-shell" aria-label={`Loading ${labels.title}`}>
        <Skeleton variant="line" count={6} />
      </section>
    );
  }

  if (error) {
    return (
      <ErrorState
        title={`Could not load ${labels.title}`}
        message={error}
        onRetry={() => void loadContent()}
        homeFallback
      />
    );
  }

  const hasCmsBody = Boolean(
    page && ((page.sections && page.sections.length > 0) || page.body.trim())
  );

  const hideBrowseCta = kind === "about" || kind === "privacy" || kind === "terms";

  if (!hasCmsBody) {
    return (
      <EmptyState
        eyebrow={labels.eyebrow}
        title={labels.title}
        description={
          hideBrowseCta
            ? "This page has not been published yet. Please check back soon."
            : "This page has not been published yet. Please check back soon or browse our fabric collection."
        }
        actionLabel={hideBrowseCta ? undefined : "Browse Fabrics"}
        actionTo={hideBrowseCta ? undefined : "/shop"}
      />
    );
  }

  const updatedDate = page?.updatedAt
    ? new Date(page.updatedAt).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <section className="ic-info-shell" aria-labelledby="info-page-title">
      <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb" style={{ marginBottom: "12px" }}>
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{page?.title || labels.title}</span>
      </nav>

      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">{labels.eyebrow}</p>
          <h1 id="info-page-title" className="ic-page-title">
            {page?.title || labels.title}
          </h1>
          {updatedDate ? (
            <p className="ic-helper" style={{ marginTop: "6px" }}>
              Last updated: {updatedDate}
            </p>
          ) : null}
        </div>
        {kind !== "about" && kind !== "privacy" && kind !== "terms" ? (
          <Button variant="secondary" size="sm" to="/shop">
            Browse Fabrics
          </Button>
        ) : null}
      </header>

      <div className="ic-account-stack">
        {kind === "shipping" && settings ? (
          <aside className="ic-cms-highlight" aria-label="Configured shipping rates">
            <h2 className="ic-cms-h3">Configured Shipping Rates</h2>
            <p className="ic-cms-prose" style={{ margin: 0 }}>
              {settings.freeShippingAbovePaise === 0
                ? "Complimentary Pan-India shipping on all orders."
                : `Flat shipping charge of ${formatPaiseToInr(settings.shippingFlatRatePaise)} for orders below ${formatPaiseToInr(settings.freeShippingAbovePaise)}; free shipping on orders at or above ${formatPaiseToInr(settings.freeShippingAbovePaise)}.`}
              {" "}Platform fee: ₹0 (no hidden handling or convenience fees). Fulfilled via{" "}
              {settings.shippingProvider || "Shiprocket Lite"}.
            </p>
          </aside>
        ) : null}

        <CmsSectionRenderer sections={page?.sections} fallbackBody={page?.body || ""} />
      </div>
    </section>
  );
}
