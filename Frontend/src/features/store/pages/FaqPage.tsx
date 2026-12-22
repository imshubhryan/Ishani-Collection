import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../../shared/api/apiClient";
import { getPublicProducts } from "../../shared/api/publicProducts.service";
import {
  getPublicContentPage,
  getPublicFaqs,
  type PublicContentPage,
  type PublicFaq,
} from "../../shared/api/publicStore.service";
import { subscribeStorefrontSync } from "../../shared/api/storefrontSync";
import { AppIcon } from "../../shared/components/AppIcon";
import { Button } from "../../shared/components/Button";
import { EmptyState } from "../../shared/components/EmptyState";
import { ErrorState } from "../../shared/components/ErrorState";
import { Input } from "../../shared/components/Input";
import { Skeleton } from "../../shared/components/Skeleton";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import type { FabricProduct } from "../../products/types/product.types";
import { CmsSectionRenderer } from "../components/CmsSectionRenderer";

const BASE_FAQ_CATEGORIES = [
  "Ordering & Shopping",
  "Fabric & Cut Guide",
  "Payments",
  "Shipping & Dispatch",
  "Returns & Exchanges",
  "Orders & Tracking",
] as const;

export function FaqPage(): ReactElement {
  const [faqs, setFaqs] = useState<PublicFaq[]>([]);
  const [cmsPage, setCmsPage] = useState<PublicContentPage | null>(null);
  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [openKey, setOpenKey] = useState<string | null>(null);

  useDocumentTitle(
    cmsPage?.metaTitle || "FAQs & Cut Guide — Ishani Collection",
    cmsPage?.metaDescription ||
      "Answers on ordering by the metre or piece, fabric weaves, cut lengths, shipping, returns, and care."
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [faqList, pageData, productList] = await Promise.all([
        getPublicFaqs(),
        getPublicContentPage("faqs"),
        getPublicProducts().catch(() => [] as FabricProduct[]),
      ]);
      setFaqs(faqList);
      setCmsPage(pageData);
      setProducts(productList);
      if (faqList.length > 0) {
        setOpenKey(`faq-${faqList[0].order}-${faqList[0].question}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load FAQs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["cms", "products"], () => {
      void Promise.all([
        getPublicFaqs(),
        getPublicContentPage("faqs"),
        getPublicProducts(true).catch(() => [] as FabricProduct[]),
      ])
        .then(([faqList, pageData, productList]) => {
          if (!active) return;
          setFaqs(faqList);
          setCmsPage(pageData);
          setProducts(productList);
        })
        .catch(() => undefined);
    });
  }, []);

  const availableCategories = useMemo(() => {
    const known = new Set<string>(BASE_FAQ_CATEGORIES);
    const extras: string[] = [];
    for (const item of faqs) {
      const cat = (item.category || "Ordering & Shopping").trim();
      if (cat && !known.has(cat)) {
        known.add(cat);
        extras.push(cat);
      }
    }
    return ["All", ...BASE_FAQ_CATEGORIES, ...extras];
  }, [faqs]);

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return faqs.filter((item) => {
      const catMatch =
        selectedCategory === "All" || (item.category || "Ordering & Shopping") === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
      );
    });
  }, [faqs, search, selectedCategory]);

  const metreSamples = useMemo(
    () => products.filter((p) => p.saleUnit === "per metre"),
    [products]
  );
  const pieceSamples = useMemo(
    () => products.filter((p) => p.saleUnit === "per piece"),
    [products]
  );

  if (loading) {
    return (
      <section className="ic-info-shell" aria-label="Loading FAQs">
        <Skeleton variant="line" count={6} />
      </section>
    );
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load FAQs & Cut Guide"
        message={error}
        onRetry={() => void loadData()}
        homeFallback
      />
    );
  }

  return (
    <section className="ic-info-shell" aria-labelledby="faq-page-title">
      <nav aria-label="Breadcrumb" className="ic-pdp-breadcrumb" style={{ marginBottom: "12px" }}>
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">FAQs &amp; Cut Guide</span>
      </nav>

      <header className="ic-page-head">
        <div>
          <p className="ic-eyebrow">Textile Guidance</p>
          <h1 id="faq-page-title" className="ic-page-title">
            {cmsPage?.title || "FAQs & Cut Guide"}
          </h1>
        </div>
        <Button variant="secondary" size="sm" to="/contact">
          Contact Us
        </Button>
      </header>

      {cmsPage && (cmsPage.sections?.length || cmsPage.body.trim()) ? (
        <div style={{ marginBottom: "28px" }}>
          <CmsSectionRenderer sections={cmsPage.sections} fallbackBody={cmsPage.body} />
        </div>
      ) : null}

      {/* Cut Guide based on real catalogue unit types */}
      <section className="ic-cut-guide-card" aria-labelledby="cut-guide-title">
        <p className="ic-eyebrow">How Purchasing Works</p>
        <h2 id="cut-guide-title" className="ic-cms-h2">
          Per-Metre &amp; Per-Piece Cut Guide
        </h2>
        <div className="ic-cut-guide-grid">
          <div className="ic-cut-guide-col">
            <h3 className="ic-cms-h3">Per-Metre Fabrics</h3>
            <p className="ic-cms-prose">
              Running yardage is priced per metre and cut continuously in one length to match your
              garment requirement. Each product page displays its exact minimum cut length and
              step increment before you add to bag.
            </p>
            {metreSamples.length > 0 ? (
              <p className="ic-helper">
                Example in catalogue: <strong>{metreSamples[0].name}</strong> (Min{" "}
                {metreSamples[0].minQuantity} m · Step {metreSamples[0].stepQuantity} m).
              </p>
            ) : null}
          </div>
          <div className="ic-cut-guide-col">
            <h3 className="ic-cms-h3">Per-Piece Editions</h3>
            <p className="ic-cms-prose">
              Finished dupattas, stoles, and curated textile pieces are sold by whole unit count.
              Your line total multiplies the selected quantity by the unit price (or active sale
              price when applicable).
            </p>
            {pieceSamples.length > 0 ? (
              <p className="ic-helper">
                Example in catalogue: <strong>{pieceSamples[0].name}</strong> (Min{" "}
                {pieceSamples[0].minQuantity} pc · Step {pieceSamples[0].stepQuantity} pc).
              </p>
            ) : null}
          </div>
        </div>
      </section>

      {/* Search & Category Filter */}
      <div className="ic-faq-controls">
        <div style={{ maxWidth: "360px", width: "100%" }}>
          <Input
            id="faq-search"
            label="Search questions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search FAQs by topic or keyword"
          />
        </div>
        <div className="ic-faq-chips" role="tablist" aria-label="FAQ categories">
          {availableCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat}
              className={`ic-chip ${selectedCategory === cat ? "is-active" : ""}`}
              onClick={() => {
                setSelectedCategory(cat);
                setOpenKey(null);
              }}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Accordion List */}
      {filteredFaqs.length === 0 ? (
        <EmptyState
          eyebrow="No Matching FAQs"
          title={faqs.length === 0 ? "FAQs are being updated" : "No questions match your filter"}
          description={
            faqs.length === 0
              ? "Our team has not published FAQs yet. Please contact us directly for assistance."
              : "Try another category or clear your search term."
          }
          actionLabel={faqs.length === 0 ? "Contact Us" : "Reset Filters"}
          actionTo={faqs.length === 0 ? "/contact" : undefined}
          onAction={
            faqs.length === 0
              ? undefined
              : () => {
                  setSearch("");
                  setSelectedCategory("All");
                }
          }
        />
      ) : (
        <div className="ic-faq-list" role="region" aria-label="Frequently asked questions">
          {filteredFaqs.map((faq, idx) => {
            const key = `faq-${faq.order}-${faq.question}`;
            const domId = `faq-panel-${String(idx)}`;
            const isOpen = openKey === key;
            return (
              <div key={key} className="ic-faq-item">
                <button
                  type="button"
                  className="ic-faq-trigger"
                  aria-expanded={isOpen}
                  aria-controls={domId}
                  id={`btn-${domId}`}
                  onClick={() => setOpenKey(isOpen ? null : key)}
                >
                  <div>
                    <span className="ic-faq-cat-label">
                      {faq.category || "Ordering & Shopping"}
                    </span>
                    <span className="ic-faq-q">{faq.question}</span>
                  </div>
                  <AppIcon name={isOpen ? "subtract-line" : "add-line"} size={18} />
                </button>
                {isOpen ? (
                  <div
                    id={domId}
                    role="region"
                    aria-labelledby={`btn-${domId}`}
                    className="ic-faq-panel"
                  >
                    <p className="ic-cms-prose" style={{ margin: 0, whiteSpace: "pre-line" }}>
                      {faq.answer}
                    </p>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
