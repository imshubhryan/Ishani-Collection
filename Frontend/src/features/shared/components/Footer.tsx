import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import ishaniLogo from "../../../assets/ishani-logo.png";
import {
  DEFAULT_PUBLIC_SETTINGS,
  getPublicCategories,
  getPublicSettings,
  type PublicCategory,
  type PublicStoreSettings,
} from "../api/publicStore.service";
import { subscribeStorefrontSync } from "../api/storefrontSync";

export function Footer(): ReactElement {
  const [settings, setSettings] = useState<PublicStoreSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(false);

  useEffect(() => {
    let active = true;
    void getPublicSettings()
      .then((data) => {
        if (active) {
          setSettings(data);
        }
      })
      .catch(() => undefined);
    setCategoriesLoading(true);
    setCategoriesError(false);
    void getPublicCategories()
      .then((items) => {
        if (active) {
          setCategories(items);
        }
      })
      .catch(() => {
        if (active) {
          setCategoriesError(true);
        }
      })
      .finally(() => {
        if (active) {
          setCategoriesLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsubSettings = subscribeStorefrontSync(["settings"], () => {
      void getPublicSettings(true)
        .then((data) => {
          if (active) setSettings(data);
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
    return () => {
      active = false;
      unsubSettings();
      unsubCategories();
    };
  }, []);

  const whatsappDigits = settings.whatsappNumber.replace(/[^\d]/g, "");
  const whatsappUrl = whatsappDigits ? `https://wa.me/${whatsappDigits}` : "";

  return (
    <footer className="ic-footer">
      <div className="ic-footer-inner">
        <div className="ic-footer-grid">
          <div className="ic-footer-about">
            <Link to="/" className="ic-brand">
              <img
                src={ishaniLogo}
                alt="Ishani Collection monogram"
                className="ic-brand-logo"
              />
              <span className="ic-brand-text">
                <span className="ic-brand-title ic-footer-brand-title">
                  Ishani Collection
                </span>
                <span className="ic-brand-tag ic-footer-brand-tag">
                  Fine Women&apos;s Fabrics
                </span>
              </span>
            </Link>
            <p className="ic-footer-copy">
              Heirloom Indian handloom silks, organic mulmul, and designer weaves
              measured and custom-cut from 1.0 metre upward.
            </p>
            <div className="ic-footer-social">
              {settings.socialLinks.instagram ? (
                <a href={settings.socialLinks.instagram} target="_blank" rel="noreferrer" className="ic-footer-link">
                  Instagram
                </a>
              ) : null}
              {settings.socialLinks.pinterest ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <a href={settings.socialLinks.pinterest} target="_blank" rel="noreferrer" className="ic-footer-link">
                    Pinterest
                  </a>
                </>
              ) : null}
              {settings.socialLinks.facebook ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <a href={settings.socialLinks.facebook} target="_blank" rel="noreferrer" className="ic-footer-link">
                    Facebook
                  </a>
                </>
              ) : null}
              {/^https?:\/\//i.test(settings.socialLinks.youtube.trim()) ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <a href={settings.socialLinks.youtube.trim()} target="_blank" rel="noreferrer" className="ic-footer-link">
                    YouTube
                  </a>
                </>
              ) : null}
              {whatsappUrl ? (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <a href={whatsappUrl} target="_blank" rel="noreferrer" className="ic-footer-link">
                    WhatsApp Support
                  </a>
                </>
              ) : null}
            </div>
            {settings.supportEmail || settings.supportHours ? (
              <p className="ic-footer-support-meta">
                {[settings.supportEmail, settings.supportHours].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>

          <details className="ic-footer-col ic-footer-accordion">
            <summary className="ic-footer-heading ic-footer-summary">Shop</summary>
            <ul className="ic-footer-list">
              <li>
                <Link to="/shop?sort=newest" className="ic-footer-link">
                  New Arrivals
                </Link>
              </li>
              <li>
                <Link to="/shop" className="ic-footer-link">
                  Shop All Fabrics
                </Link>
              </li>
              {categoriesLoading ? (
                <li>
                  <span className="ic-helper">Loading categories...</span>
                </li>
              ) : categoriesError ? (
                <li>
                  <span className="ic-helper">Categories unavailable</span>
                </li>
              ) : (
                categories.map((cat) => (
                  <li key={cat.slug}>
                    <Link
                      to={`/shop?category=${encodeURIComponent(cat.slug)}`}
                      className="ic-footer-link"
                    >
                      {cat.name}
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </details>

          <details className="ic-footer-col ic-footer-accordion">
            <summary className="ic-footer-heading ic-footer-summary">
              Customer Care
            </summary>
            <ul className="ic-footer-list">
              <li>
                <Link to="/account/orders" className="ic-footer-link">
                  My Orders &amp; Tracking
                </Link>
              </li>
              <li>
                <Link to="/faq" className="ic-footer-link">
                  FAQs &amp; Cut Guide
                </Link>
              </li>
              <li>
                <Link to="/shipping-policy" className="ic-footer-link">
                  Shipping &amp; Dispatch
                </Link>
              </li>
              <li>
                <Link to="/return-policy" className="ic-footer-link">
                  Returns &amp; Exchanges
                </Link>
              </li>
            </ul>
          </details>

          <details className="ic-footer-col ic-footer-accordion">
            <summary className="ic-footer-heading ic-footer-summary">
              About &amp; Legal
            </summary>
            <ul className="ic-footer-list">
              <li>
                <Link to="/about" className="ic-footer-link">
                  Our Loom Story
                </Link>
              </li>
              <li>
                <Link to="/contact" className="ic-footer-link">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link to="/privacy-policy" className="ic-footer-link">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="ic-footer-link">
                  Terms of Service
                </Link>
              </li>
            </ul>
          </details>
        </div>

        <div className="ic-footer-bottom">
          <span>
            &copy; 2026 Ishani Collection. Handloom fabrics sold per metre &amp;
            per piece.
          </span>
          <span className="ic-footer-origin">
            UPI &middot; Cards &middot; COD Available across India
          </span>
        </div>
      </div>
    </footer>
  );
}
