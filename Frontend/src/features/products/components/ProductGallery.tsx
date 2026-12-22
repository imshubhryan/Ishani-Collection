import { useCallback, useEffect, useRef, type ReactElement } from "react";
import { AppIcon } from "../../shared/components/AppIcon";
import { MediaImage } from "../../shared/components/MediaImage";

interface ProductGalleryProps {
  images: string[];
  productName: string;
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
}

export function ProductGallery({
  images,
  productName,
  selectedIndex,
  onSelectIndex,
}: ProductGalleryProps): ReactElement {
  const swipeRef = useRef<HTMLDivElement | null>(null);

  const safeImages = images.length > 0 ? images : ["/hero-desktop.webp"];
  const clampedIdx = Math.min(Math.max(0, selectedIndex), safeImages.length - 1);
  const activeImage = safeImages[clampedIdx] ?? safeImages[0];
  const hasMultiple = safeImages.length > 1;

  const goPrev = useCallback(() => {
    onSelectIndex((clampedIdx - 1 + safeImages.length) % safeImages.length);
  }, [clampedIdx, onSelectIndex, safeImages.length]);

  const goNext = useCallback(() => {
    onSelectIndex((clampedIdx + 1) % safeImages.length);
  }, [clampedIdx, onSelectIndex, safeImages.length]);

  useEffect(() => {
    if (swipeRef.current && swipeRef.current.clientWidth > 0) {
      swipeRef.current.scrollTo({
        left: clampedIdx * swipeRef.current.clientWidth,
        behavior: "smooth",
      });
    }
  }, [clampedIdx]);

  return (
    <div className="ic-pdp-gallery">
      {/* Desktop compact primary stage (no click/hover enlargement) */}
      <div className="ic-pdp-main-img-wrap">
        <MediaImage
          src={activeImage}
          alt={`${productName} — view ${clampedIdx + 1}`}
          className="ic-pdp-main-img"
          loading="eager"
          fetchPriority="high"
          width={760}
          height={900}
        />

        {hasMultiple ? (
          <>
            <button
              type="button"
              className="ic-pdp-nav-btn ic-pdp-nav-prev"
              aria-label="Previous image"
              onClick={goPrev}
            >
              <AppIcon name="arrow-left-s-line" size={18} />
            </button>
            <button
              type="button"
              className="ic-pdp-nav-btn ic-pdp-nav-next"
              aria-label="Next image"
              onClick={goNext}
            >
              <AppIcon name="arrow-right-s-line" size={18} />
            </button>
            <span className="ic-gallery-counter" aria-live="polite">
              {clampedIdx + 1} / {safeImages.length}
            </span>
          </>
        ) : null}
      </div>

      {/* Mobile full-width swipeable gallery */}
      <div className="ic-pdp-mobile-gallery-wrap">
        <div
          ref={swipeRef}
          className="ic-pdp-mobile-swipe"
          aria-label="Swipeable fabric gallery"
          onScroll={(event) => {
            const el = event.currentTarget;
            if (el.clientWidth > 0) {
              const idx = Math.round(el.scrollLeft / el.clientWidth);
              if (idx !== clampedIdx && idx >= 0 && idx < safeImages.length) {
                onSelectIndex(idx);
              }
            }
          }}
        >
          {safeImages.map((imgUrl, index) => (
            <div key={`swipe-${imgUrl}-${String(index)}`} className="ic-pdp-swipe-slide">
              <MediaImage
                src={imgUrl}
                alt={`${productName} view ${index + 1}`}
                className="ic-pdp-swipe-img"
                loading={index === 0 ? "eager" : "lazy"}
                fetchPriority={index === 0 ? "high" : undefined}
                width={760}
                height={900}
              />
            </div>
          ))}
        </div>

        {hasMultiple ? (
          <span className="ic-pdp-mobile-counter" aria-live="polite">
            {clampedIdx + 1} / {safeImages.length}
          </span>
        ) : null}
      </div>

      {hasMultiple ? (
        <div className="ic-pdp-dots" aria-hidden="true">
          {safeImages.map((_, index) => (
            <span
              key={`dot-${String(index)}`}
              className={`ic-pdp-dot ${index === clampedIdx ? "is-active" : ""}`}
            />
          ))}
        </div>
      ) : null}

      {hasMultiple ? (
        <div className="ic-pdp-thumbs" role="group" aria-label="Fabric angle previews">
          {safeImages.map((imgUrl, index) => (
            <button
              key={`${imgUrl}-${String(index)}`}
              type="button"
              className={`ic-pdp-thumb-btn ${index === clampedIdx ? "is-active" : ""}`}
              aria-label={`View image ${index + 1} of ${productName}`}
              aria-pressed={index === clampedIdx}
              onClick={() => onSelectIndex(index)}
            >
              <img
                src={imgUrl}
                alt={`${productName} thumbnail ${index + 1}`}
                className="ic-pdp-thumb-img"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
