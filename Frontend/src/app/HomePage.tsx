import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { useSearchParams } from "react-router-dom";
import banarasiImg from "../assets/fabrics/banarasi-brocade.webp";
import maheshwariImg from "../assets/fabrics/maheshwari-linen.webp";
import { NEUTRAL_MEDIA_PLACEHOLDER } from "../features/shared/utils/mediaPlaceholder";
import type { FabricProduct } from "../features/products/types/product.types";
import { getPublicProducts } from "../features/shared/api/publicProducts.service";
import {
  formatPaiseToInr,
  getPublicBanners,
  getPublicCategories,
  getPublicCollections,
  getPublicSettings,
  subscribeNewsletter,
  type PublicBanner,
  type PublicCategory,
  type PublicCollection,
} from "../features/shared/api/publicStore.service";
import { ApiError } from "../features/shared/api/apiClient";
import { subscribeStorefrontSync } from "../features/shared/api/storefrontSync";
import { Button } from "../features/shared/components/Button";
import { EmptyState } from "../features/shared/components/EmptyState";
import { ErrorState } from "../features/shared/components/ErrorState";
import { LoomCategoryCard } from "../features/shared/components/LoomCategoryCard";
import {
  buildCloudinarySrcSet,
  MediaImage,
  optimizeCloudinaryUrl,
} from "../features/shared/components/MediaImage";
import { ProductCard } from "../features/shared/components/ProductCard";
import { Skeleton } from "../features/shared/components/Skeleton";
import { useStorefrontUi } from "../features/shared/state/storefrontContext";
import { useToast } from "../features/shared/state/toastContext";

export function HomePage(): ReactElement {
  const { wishlistIds, toggleWishlist, addToCart } = useStorefrontUi();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [localErrorReset, setLocalErrorReset] = useState(false);
  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterSubmitting, setNewsletterSubmitting] = useState(false);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);
  const [products, setProducts] = useState<FabricProduct[]>([]);
  const [banners, setBanners] = useState<PublicBanner[]>([]);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [collections, setCollections] = useState<PublicCollection[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [catProgress, setCatProgress] = useState(0.35);
  const catStripRef = useRef<HTMLDivElement | null>(null);

  const updateCatProgress = useCallback((): void => {
    const el = catStripRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) {
      setCatProgress(1);
      return;
    }
    const baseRatio = Math.min(1, el.clientWidth / el.scrollWidth);
    const ratio = el.scrollLeft / maxScroll;
    setCatProgress(Math.min(1, Math.max(baseRatio, baseRatio + ratio * (1 - baseRatio))));
  }, []);

  useEffect(() => {
    updateCatProgress();
    window.addEventListener("resize", updateCatProgress, { passive: true });
    return () => {
      window.removeEventListener("resize", updateCatProgress);
    };
  }, [categories.length, updateCatProgress]);
  const [freeShippingPaise, setFreeShippingPaise] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setLoadError(false);
    void Promise.all([
      getPublicSettings(reloadKey > 0).then((s) => {
        if (active) {
          setFreeShippingPaise(s.freeShippingAbovePaise);
        }
      }),
      getPublicBanners()
        .then((items) => {
          if (active) setBanners(items);
        })
        .catch(() => {
          if (active) setBanners([]);
        }),
      getPublicCategories()
        .then((items) => {
          if (active) setCategories(items);
        })
        .catch(() => {
          if (active) setCategories([]);
        }),
      getPublicCollections()
        .then((items) => {
          if (active) setCollections(items);
        })
        .catch(() => {
          if (active) setCollections([]);
        }),
      getPublicProducts(reloadKey > 0)
        .then((items) => {
          if (active) {
            setProducts(items);
          }
        })
        .catch(() => {
          if (active) {
            setLoadError(true);
          }
        }),
    ]).finally(() => {
      if (active) {
        setLoadingProducts(false);
      }
    });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    const unsubSettings = subscribeStorefrontSync(["settings"], () => {
      void getPublicSettings(true)
        .then((s) => {
          if (active) setFreeShippingPaise(s.freeShippingAbovePaise);
        })
        .catch(() => undefined);
    });
    const unsubBanners = subscribeStorefrontSync(["banners"], () => {
      void getPublicBanners(true)
        .then((items) => {
          if (active) setBanners(items);
        })
        .catch(() => undefined);
    });
    const unsubCategories = subscribeStorefrontSync(["categories"], () => {
      void getPublicCategories()
        .then((items) => {
          if (active) setCategories(items);
        })
        .catch(() => undefined);
    });
    const unsubCollections = subscribeStorefrontSync(["collections"], () => {
      void getPublicCollections()
        .then((items) => {
          if (active) setCollections(items);
        })
        .catch(() => undefined);
    });
    const unsubProducts = subscribeStorefrontSync(["products", "sales"], () => {
      void getPublicProducts(true)
        .then((items) => {
          if (active) setProducts(items);
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
      unsubSettings();
      unsubBanners();
      unsubCategories();
      unsubCollections();
      unsubProducts();
    };
  }, []);

  const heroBanner = banners.find((b) => b.placement === "hero");
  const stripBanners = banners.filter(
    (b) => b.placement === "strip" && Boolean(b.image?.url)
  );

  const viewParam = searchParams.get("state");
  const effectiveState = localErrorReset
    ? "ready"
    : viewParam ?? (loadingProducts ? "loading" : loadError ? "error" : "ready");

  const newArrivals = products.slice(0, 4);
  const bestsellers = [...products].reverse().slice(0, 4);

  const handleToggleWishlist = (productId: string, name: string): void => {
    const saved = toggleWishlist(productId);
    showToast(
      saved ? `${name} saved to wishlist.` : `${name} removed from wishlist.`,
      saved ? "success" : "info"
    );
  };

  const handleNewsletterSubmit = async (
    event: FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault();
    if (newsletterSubmitting) {
      return;
    }

    const trimmed = newsletterEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      const msg = "Please enter a valid email address.";
      setNewsletterError(msg);
      showToast(msg, "error");
      return;
    }

    setNewsletterError(null);
    setNewsletterSubmitting(true);
    try {
      const res = await subscribeNewsletter(trimmed);
      setNewsletterEmail("");
      showToast(res.message, res.alreadySubscribed ? "info" : "success");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not subscribe right now. Please try again.";
      setNewsletterError(msg);
      showToast(msg, "error");
    } finally {
      setNewsletterSubmitting(false);
    }
  };

  const heroBannerUrl = heroBanner?.image?.url || "";
  const isCloudinaryHero = heroBannerUrl.includes("res.cloudinary.com");
  const desktopHeroSrcSet = isCloudinaryHero
    ? buildCloudinarySrcSet(heroBannerUrl, [1440, 1920, 2560], {
        quality: "auto:best",
        dprAuto: true,
      })
    : undefined;
  const mobileHeroSrcSet = isCloudinaryHero
    ? buildCloudinarySrcSet(heroBannerUrl, [768, 1200], {
        quality: "auto:good",
        dprAuto: true,
      })
    : undefined;
  const heroDefaultSrc = heroBannerUrl
    ? optimizeCloudinaryUrl(heroBannerUrl, 1920, { quality: "auto:best", dprAuto: true })
    : "/hero-desktop.webp";

  return (
    <div className="ic-home-stack">
      <section className="ic-ar-hero" aria-labelledby="home-title">
        <picture className="ic-ar-hero-picture">
          {!heroBannerUrl ? (
            <>
              <source media="(max-width: 899px)" srcSet="/hero-mobile.webp" type="image/webp" />
              <source media="(min-width: 900px)" srcSet="/hero-desktop.webp" type="image/webp" />
            </>
          ) : isCloudinaryHero ? (
            <>
              <source media="(max-width: 899px)" srcSet={mobileHeroSrcSet} sizes="100vw" />
              <source media="(min-width: 900px)" srcSet={desktopHeroSrcSet} sizes="100vw" />
            </>
          ) : null}
          <img
            src={heroDefaultSrc}
            alt={
              heroBanner?.title ||
              "Woman in handwoven ivory and crimson zari silk saree framed beside carved sandstone pillar"
            }
            className="ic-ar-hero-img"
            loading="eager"
            fetchPriority="high"
            decoding="sync"
            width={1672}
            height={941}
          />
        </picture>
        <div className="ic-ar-hero-scrim" aria-hidden="true" />
        <div className="ic-ar-hero-content">
          <div className="ic-ar-hero-copy">
            <p className="ic-ar-hero-eyebrow">
              Handloom Textiles &middot; Sold by the metre &amp; piece
            </p>
            <h1 id="home-title" className="ic-ar-hero-title">
              {heroBanner?.title || (
                <>
                  Woven Light, <em>Cut to Your Measure</em>
                </>
              )}
            </h1>
            <p className="ic-ar-hero-subtitle">
              {heroBanner?.subtitle ||
                "Heirloom Chanderi tissue, Kadhua Banarasi brocade, and breathable organic mulmul sourced directly from heritage weaving clusters — measured continuously from 1.0 metre upward."}
            </p>
            <div className="ic-ar-hero-actions">
              {heroBanner ? (
                <Button
                  variant="primary"
                  size="lg"
                  className="ic-ar-btn-light"
                  to={heroBanner.link || "/shop"}
                >
                  Explore Featured
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="lg"
                className="ic-ar-btn-ghost"
                to="/shop"
              >
                Browse All Fabrics
              </Button>
            </div>
          </div>
          <div className="ic-ar-hero-origin">
            <div>Chanderi &middot; Varanasi &middot; Bhujodi</div>
            <div className="ic-ar-scroll-cue">0.5 m Precision Cuts &middot; Pan-India Dispatch</div>
          </div>
        </div>
      </section>

      {stripBanners.length > 0 ? (
        <section className="ic-home-section" aria-label="Promotional highlights">
          <div className="ic-collections-grid">
            {stripBanners.map((banner) => (
              <article key={banner._id} className="ic-collection-card">
                {banner.image?.url ? (
                  <MediaImage
                    src={banner.image.url}
                    alt={banner.title}
                    className="ic-collection-img"
                    loading="lazy"
                  />
                ) : null}
                <div className="ic-collection-body">
                  <h2 className="ic-collection-title">{banner.title}</h2>
                  {banner.subtitle ? (
                    <p className="ic-collection-copy">{banner.subtitle}</p>
                  ) : null}
                  {banner.link ? (
                    <Button variant="primary" size="sm" to={banner.link}>
                      Explore
                    </Button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {loadingProducts || categories.length > 0 ? (
        <section className="ic-home-section" aria-labelledby="categories-title">
          <div className="ic-section-head">
            <div>
              <h2 id="categories-title" className="ic-section-title">
                Explore Our Loom Categories
              </h2>
            </div>
          </div>

          {loadingProducts ? (
            <Skeleton variant="card" count={4} />
          ) : (
            <>
              <div
                ref={catStripRef}
                className="ic-cat-strip"
                onScroll={updateCatProgress}
              >
                {categories.map((cat) => (
                  <LoomCategoryCard
                    key={cat.slug}
                    id={`loom-category-${cat.slug}`}
                    name={cat.name}
                    imageUrl={cat.image?.url || NEUTRAL_MEDIA_PLACEHOLDER}
                    to={`/shop?category=${encodeURIComponent(cat.slug)}`}
                  />
                ))}
              </div>
              {categories.length > 1 ? (
                <div className="ic-cat-progress" aria-hidden="true">
                  <span
                    className="ic-cat-progress-bar"
                    style={{ transform: `scaleX(${catProgress})` }}
                  />
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <section className="ic-home-section" aria-labelledby="new-arrivals-title">
        <div className="ic-section-head">
          <div>
            <p className="ic-eyebrow">Fresh Off the Loom</p>
            <h2 id="new-arrivals-title" className="ic-section-title">
              New Arrivals
            </h2>
          </div>
          <Button variant="secondary" size="sm" to="/shop?sort=newest">
            Shop New Arrivals
          </Button>
        </div>

        {effectiveState === "loading" ? (
          <Skeleton variant="card" count={4} />
        ) : effectiveState === "error" ? (
          <ErrorState
            title="Could not load new arrivals"
            message="Please retry to load the latest handloom fabrics."
            onRetry={() => {
              setLocalErrorReset(false);
              setReloadKey((k) => k + 1);
              setSearchParams({});
            }}
          />
        ) : effectiveState === "empty" ? (
          <EmptyState
            eyebrow="Seasonal Archive"
            title="New handloom bolts arriving soon"
            description="Explore the full catalogue or check back for fresh pit-loom releases."
            actionLabel="Browse Shop"
            actionTo="/shop"
          />
        ) : (
          <div className="ic-catalog-grid">
            {newArrivals.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                wishlisted={wishlistIds.includes(product.id)}
                onToggleWishlist={(id) => handleToggleWishlist(id, product.name)}
                actionSlot={
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={product.stockQuantity < product.minQuantity}
                    onClick={() => {
                      addToCart(product, product.minQuantity);
                      showToast(
                        `Added ${product.minQuantity.toFixed(product.unitShort === "m" ? 1 : 0)} ${product.unitShort} of ${product.name} to bag.`,
                        "success"
                      );
                    }}
                  >
                    {product.stockQuantity < product.minQuantity
                      ? "Out of Stock"
                      : "Add to Bag"}
                  </Button>
                }
              />
            ))}
          </div>
        )}
      </section>

      {loadingProducts || collections.length > 0 ? (
        <section className="ic-home-section" aria-labelledby="collections-title">
          <div className="ic-section-head">
            <div>
              <p className="ic-eyebrow">Curated Edits</p>
              <h2 id="collections-title" className="ic-section-title">
                Featured Collections
              </h2>
            </div>
          </div>

          {loadingProducts ? (
            <Skeleton variant="card" count={2} />
          ) : (
            <div className="ic-collections-grid">
              {collections.map((col) => (
                <article key={col.slug} className="ic-collection-card">
                  <MediaImage
                    src={col.banner?.url || NEUTRAL_MEDIA_PLACEHOLDER}
                    alt={col.name}
                    className="ic-collection-img"
                    loading="lazy"
                  />
                  <div className="ic-collection-body">
                    <p className="ic-eyebrow">Collection</p>
                    <h3 className="ic-collection-title">{col.name}</h3>
                    {col.description ? (
                      <p className="ic-collection-copy">{col.description}</p>
                    ) : null}
                    <Button
                      variant="primary"
                      size="sm"
                      to={`/shop?collection=${encodeURIComponent(col.slug)}`}
                    >
                      Shop {col.name}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {bestsellers.length > 0 ? (
        <section className="ic-home-section" aria-labelledby="featured-fabrics-title">
          <div className="ic-section-head">
            <div>
              <p className="ic-eyebrow">Curated Selection</p>
              <h2 id="featured-fabrics-title" className="ic-section-title">
                Featured Fabrics
              </h2>
            </div>
            <Button variant="text" to="/shop">
              View All &rarr;
            </Button>
          </div>

          <div className="ic-catalog-grid">
            {bestsellers.map((product) => (
              <ProductCard
                key={`best-${product.id}`}
                product={product}
                wishlisted={wishlistIds.includes(product.id)}
                onToggleWishlist={(id) => handleToggleWishlist(id, product.name)}
                actionSlot={
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={product.stockQuantity < product.minQuantity}
                    onClick={() => {
                      addToCart(product, product.minQuantity);
                      showToast(
                        `Added ${product.minQuantity.toFixed(product.unitShort === "m" ? 1 : 0)} ${product.unitShort} of ${product.name} to bag.`,
                        "success"
                      );
                    }}
                  >
                    {product.stockQuantity < product.minQuantity
                      ? "Out of Stock"
                      : "Add to Bag"}
                  </Button>
                }
              />
            ))}
          </div>
        </section>
      ) : null}

      <section className="ic-ar-editorial" aria-labelledby="story-title">
        <div className="ic-ar-editorial-inner">
          <div className="ic-ar-editorial-media">
            <MediaImage
              src={banarasiImg}
              alt="Handwoven Banarasi brocade loom detail"
              className="ic-ar-editorial-img"
              loading="lazy"
            />
            <MediaImage
              src={maheshwariImg}
              alt="Maheshwari cotton-silk fabric with woven temple border"
              className="ic-ar-editorial-inset"
              loading="lazy"
            />
          </div>
          <div className="ic-ar-editorial-copy">
            <p className="ic-eyebrow">Craftsmanship &amp; Provenance</p>
            <h2 id="story-title" className="ic-section-title">
              From Heritage Looms to Continuous Precision Cuts
            </h2>
            <p className="ic-story-copy">
              Every bolt at Ishani Collection is sourced directly from weaving families in
              Varanasi, Chanderi, Maheshwar, and Bhujodi. Whether you need 2.5 metres for a
              bespoke kurta or a finished bridal dupatta, we measure, inspect, and wrap each
              cut in breathable muslin before dispatch.
            </p>
            <Button variant="primary" to="/about">
              Read Our Craft Story
            </Button>
          </div>
        </div>
      </section>

      <section className="ic-trust-strip" aria-label="Store guarantees">
        <div className="ic-trust-item">
          <h3 className="ic-trust-title">Pure Certified Weaves</h3>
          <p className="ic-trust-sub">Authentic silk &amp; handloom clusters</p>
        </div>
        <div className="ic-trust-item">
          <h3 className="ic-trust-title">Custom Cut Lengths</h3>
          <p className="ic-trust-sub">0.5 m precision from 1.0 m upward</p>
        </div>
        <div className="ic-trust-item">
          <h3 className="ic-trust-title">Pan-India Dispatch</h3>
          <p className="ic-trust-sub">
            {freeShippingPaise === null
              ? "Pan-India insured shipping"
              : freeShippingPaise > 0
                ? `Free shipping above ${formatPaiseToInr(freeShippingPaise)}`
                : "Complimentary Pan-India shipping"}
          </p>
        </div>
        <div className="ic-trust-item">
          <h3 className="ic-trust-title">Easy Returns</h3>
          <p className="ic-trust-sub">7-day support on uncut pieces</p>
        </div>
      </section>

      <section className="ic-newsletter-band" aria-labelledby="newsletter-title">
        <div>
          <p className="ic-eyebrow">Loom Dispatch Updates</p>
          <h2 id="newsletter-title" className="ic-section-title">
            Get Notified on Fresh Festive Bolts
          </h2>
          <p className="ic-newsletter-sub">
            Small-batch Banarasi and Chanderi releases, seasonal sales, and tailoring guides.
          </p>
        </div>

        <form
          className="ic-newsletter-form"
          onSubmit={(event) => void handleNewsletterSubmit(event)}
          noValidate
        >
          <input
            type="email"
            value={newsletterEmail}
            disabled={newsletterSubmitting}
            onChange={(event) => {
              setNewsletterEmail(event.target.value);
              if (newsletterError) {
                setNewsletterError(null);
              }
            }}
            placeholder="Enter your email address"
            aria-label="Email address for newsletter"
            aria-invalid={newsletterError ? true : undefined}
            className="ic-newsletter-input"
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={newsletterSubmitting}
            disabled={newsletterSubmitting}
          >
            {newsletterSubmitting ? "Subscribing..." : "Subscribe"}
          </Button>
          {newsletterError ? (
            <p className="ic-field-error" role="alert">
              {newsletterError}
            </p>
          ) : null}
        </form>
      </section>
    </div>
  );
}
