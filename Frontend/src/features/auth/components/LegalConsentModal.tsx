import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { ApiError } from "../../shared/api/apiClient";
import { getPublicContentPage, type PublicContentPage } from "../../shared/api/publicStore.service";
import { AppIcon } from "../../shared/components/AppIcon";
import { Button } from "../../shared/components/Button";
import { ErrorState } from "../../shared/components/ErrorState";
import { Skeleton } from "../../shared/components/Skeleton";
import { CmsSectionRenderer } from "../../store/components/CmsSectionRenderer";

export type LegalDocSlug = "terms" | "privacy-policy";

interface LegalConsentModalProps {
  slug: LegalDocSlug | null;
  acceptedVersion?: string | null;
  alreadyAccepted?: boolean;
  onClose: () => void;
  onAccept: (slug: LegalDocSlug, version: string | null) => void;
}

export function deriveCmsVersion(page: PublicContentPage): string | null {
  const raw = page.publishedAt || page.updatedAt;
  return raw ? new Date(raw).toISOString().slice(0, 10) : null;
}

export function LegalConsentModal({
  slug,
  alreadyAccepted = false,
  onClose,
  onAccept,
}: LegalConsentModalProps): ReactElement | null {
  const [page, setPage] = useState<PublicContentPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const loadDoc = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    setPage(null);
    try {
      const data = await getPublicContentPage(slug);
      setPage(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "This legal document is not currently published or could not be loaded."
      );
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    void loadDoc();
  }, [slug, loadDoc]);

  useEffect(() => {
    if (!slug) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const handleKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [slug, onClose]);

  if (!slug) return null;

  const fallbackTitle = slug === "terms" ? "Terms & Conditions" : "Privacy Policy";
  const hasContent = Boolean(
    page &&
      ((page.sections && page.sections.length > 0) ||
        (page.body && page.body.trim().length > 0))
  );
  const canAccept = !loading && !error && hasContent;
  const docVersion = page ? deriveCmsVersion(page) : null;

  return (
    <div
      className="ic-legal-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ic-legal-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
      >
        <header className="ic-legal-modal-header">
          <div>
            <p className="ic-legal-modal-kicker">
              {docVersion ? `Published ${docVersion}` : "Legal Document"}
            </p>
            <h2 id="legal-modal-title" className="ic-legal-modal-title">
              {page?.title || fallbackTitle}
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="ic-legal-modal-close"
            aria-label={`Close ${fallbackTitle}`}
            onClick={onClose}
          >
            <AppIcon name="close-line" size={20} />
          </button>
        </header>

        <div className="ic-legal-modal-body" tabIndex={0}>
          {loading ? (
            <Skeleton variant="card" count={2} />
          ) : error || !hasContent ? (
            <ErrorState
              title="Document Unavailable"
              message={
                error ||
                "This document is currently empty or unpublished and cannot be accepted."
              }
              onRetry={() => void loadDoc()}
            />
          ) : (
            <>
              {page?.sections && page.sections.length > 0 ? (
                <CmsSectionRenderer sections={page.sections} />
              ) : null}
              {page?.body && page.body.trim().length > 0 ? (
                <div className="ic-cms-block">
                  <p className="ic-cms-prose">{page.body}</p>
                </div>
              ) : null}
            </>
          )}
        </div>

        <footer className="ic-legal-modal-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canAccept}
            onClick={() => {
              if (!canAccept) return;
              onAccept(slug, docVersion);
            }}
          >
            {alreadyAccepted
              ? `Accepted ${fallbackTitle}`
              : `Accept ${fallbackTitle}`}
          </Button>
        </footer>
      </div>
    </div>
  );
}
