import type { ReactElement, ReactNode } from "react";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { AppIcon } from "../../shared/components/AppIcon";

interface AuthSplitLayoutProps {
  children: ReactNode;
  ariaLabelledBy: string;
  className?: string;
}

export function AuthSplitLayout({
  children,
  ariaLabelledBy,
  className,
}: AuthSplitLayoutProps): ReactElement {
  return (
    <section
      className={className ? `ic-auth-split ${className}` : "ic-auth-split"}
      aria-labelledby={ariaLabelledBy}
    >
      <aside className="ic-auth-brand-panel">
        <div>
          <div className="ic-auth-logo-frame">
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-auth-logo-img"
            />
          </div>
          <p className="ic-eyebrow">FABRICS FOR EVERY OCCASION</p>
          <h2 className="ic-auth-story-title">
            Beautiful fabrics, cut to your length.
          </h2>
          <p className="ic-auth-story-copy">
            From silk and georgette to cotton, organza and velvet, find fabrics
            for festive wear, weddings and everyday outfits. Choose your colour,
            pick your length and order online.
          </p>
        </div>

        <div className="ic-auth-trust-list">
          <div className="ic-auth-trust-item">
            <span className="ic-auth-trust-icon" aria-hidden="true">
              <AppIcon name="checkbox-circle-line" size={16} />
            </span>
            <span className="ic-auth-trust-text">
              <span className="ic-auth-trust-heading">Wide Fabric Range</span>
              <span className="ic-auth-trust-sub">
                Silk, cotton, georgette, organza, velvet and more.
              </span>
            </span>
          </div>
          <div className="ic-auth-trust-item">
            <span className="ic-auth-trust-icon" aria-hidden="true">
              <AppIcon name="ruler-line" size={16} />
            </span>
            <span className="ic-auth-trust-text">
              <span className="ic-auth-trust-heading">Cut to Your Length</span>
              <span className="ic-auth-trust-sub">
                Order by the metre, in the length you need.
              </span>
            </span>
          </div>
          <div className="ic-auth-trust-item">
            <span className="ic-auth-trust-icon" aria-hidden="true">
              <AppIcon name="truck-line" size={16} />
            </span>
            <span className="ic-auth-trust-text">
              <span className="ic-auth-trust-heading">Tracked Delivery</span>
              <span className="ic-auth-trust-sub">
                Follow your order from dispatch to your doorstep.
              </span>
            </span>
          </div>

          <p className="ic-auth-origins">
            SILK &middot; COTTON &middot; GEORGETTE &middot; ORGANZA &middot; VELVET
          </p>
        </div>
      </aside>

      <div className="ic-auth-form-panel">
        <div className="ic-auth-form-inner">
          <div className="ic-auth-mobile-brand">
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-auth-mobile-logo"
            />
            <p className="ic-auth-mobile-tagline">FABRICS FOR EVERY OCCASION</p>
          </div>
          {children}
        </div>
      </div>
    </section>
  );
}
