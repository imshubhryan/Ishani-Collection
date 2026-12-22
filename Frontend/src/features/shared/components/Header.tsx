import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/hooks";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { logoutUser } from "../../auth/state/authSlice";
import { NotificationBell } from "../../notifications/NotificationBell";
import {
  getPublicCategories,
  getPublicCollections,
  type PublicCategory,
  type PublicCollection,
} from "../api/publicStore.service";
import { subscribeStorefrontSync } from "../api/storefrontSync";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useStorefrontUi } from "../state/storefrontContext";
import { AppIcon } from "./AppIcon";
import { Avatar } from "./Avatar";
import { Button } from "./Button";

export function Header(): ReactElement {
  const { user, status } = useAppSelector((state) => state.auth);
  const { cartItems, wishlistIds, hasActiveSale, refreshActiveSale } = useStorefrontUi();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [categories, setCategories] = useState<PublicCategory[]>([]);
  const [collections, setCollections] = useState<PublicCollection[]>([]);
  const [navLoading, setNavLoading] = useState(true);
  const [navError, setNavError] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const megaRef = useRef<HTMLDivElement | null>(null);
  const megaTriggerRef = useRef<HTMLButtonElement | null>(null);
  const megaOpenedByHoverRef = useRef(false);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchPreviousFocusRef = useRef<HTMLElement | null>(null);
  const skipSearchFocusRestoreRef = useRef(false);

  useEffect(() => {
    let active = true;
    setNavLoading(true);
    setNavError(false);
    void Promise.all([getPublicCategories(), getPublicCollections()])
      .then(([cats, cols]) => {
        if (active) {
          setCategories(cats);
          setCollections(cols);
        }
      })
      .catch(() => {
        if (active) {
          setNavError(true);
        }
      })
      .finally(() => {
        if (active) {
          setNavLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["categories", "collections"], () => {
      void Promise.all([getPublicCategories(), getPublicCollections()])
        .then(([cats, cols]) => {
          if (active) {
            setCategories(cats);
            setCollections(cols);
          }
        })
        .catch(() => undefined);
    });
  }, []);

  useEffect(() => {
    let active = true;
    return subscribeStorefrontSync(["sales"], () => {
      if (active) {
        void refreshActiveSale();
      }
    });
  }, [refreshActiveSale]);

  useEffect(() => {
    void refreshActiveSale();
  }, [location.pathname, refreshActiveSale]);

  useEffect(() => {
    const onScroll = (): void => {
      setIsScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    skipSearchFocusRestoreRef.current = true;
    setMenuOpen(false);
    setMegaOpen(false);
    setAccountOpen(false);
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!megaOpen) {
      return;
    }
    const handleKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setMegaOpen(false);
        megaTriggerRef.current?.focus();
      }
    };
    const handleOutside = (event: MouseEvent): void => {
      if (megaRef.current && !megaRef.current.contains(event.target as Node)) {
        setMegaOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handleOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handleOutside);
    };
  }, [megaOpen]);

  useEffect(() => {
    if (!searchOpen) {
      return;
    }
    searchPreviousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    skipSearchFocusRestoreRef.current = false;
    searchInputRef.current?.focus();
    const handleKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      const prev = searchPreviousFocusRef.current;
      if (
        !skipSearchFocusRestoreRef.current &&
        prev &&
        typeof prev.focus === "function" &&
        document.contains(prev)
      ) {
        requestAnimationFrame(() => prev.focus());
      }
    };
  }, [searchOpen]);

  useEffect(() => {
    if (!accountOpen) {
      return;
    }
    const handleGlobalKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setAccountOpen(false);
      }
    };
    const handleOutsideClick = (event: MouseEvent): void => {
      if (accountRef.current && !accountRef.current.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    window.addEventListener("mousedown", handleOutsideClick);
    return () => {
      window.removeEventListener("keydown", handleGlobalKey);
      window.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [accountOpen]);

  useFocusTrap(menuOpen, drawerRef, () => setMenuOpen(false));

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  const handleLogout = async (): Promise<void> => {
    if (loggingOut) return;
    setLoggingOut(true);
    setMenuOpen(false);
    try {
      await dispatch(logoutUser());
      navigate("/login");
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    skipSearchFocusRestoreRef.current = true;
    setMenuOpen(false);
    setSearchOpen(false);
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  const isRestoring = status === "idle" || (status === "loading" && !user);
  const bagCount = cartItems.length;
  const savedCount = wishlistIds.length;

  return (
    <header className={`ic-header ${isScrolled ? "is-scrolled" : ""}`.trim()}>
      <div className="ic-header-bar">
        <div className="ic-header-inner ic-ar-nav-inner">
          <div className="ic-header-left">
            <button
              ref={toggleBtnRef}
              type="button"
              className="ic-mobile-toggle"
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? (
                <AppIcon name="close-line" size={20} />
              ) : (
                <AppIcon name="menu-line" size={20} />
              )}
            </button>

            <nav className="ic-nav-desktop" aria-label="Primary navigation">
              <NavLink to="/" end className="ic-nav-link">
                Home
              </NavLink>
              <NavLink to="/shop" end className="ic-nav-link is-primary">
                Shop
              </NavLink>
              <div
                ref={megaRef}
                className="ic-nav-mega-wrap"
                onMouseEnter={() => {
                  if (!megaOpen) {
                    megaOpenedByHoverRef.current = true;
                  }
                  setMegaOpen(true);
                }}
                onMouseLeave={() => {
                  megaOpenedByHoverRef.current = false;
                  setMegaOpen(false);
                }}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    megaOpenedByHoverRef.current = false;
                    setMegaOpen(false);
                  }
                }}
              >
                <button
                  ref={megaTriggerRef}
                  type="button"
                  className={`ic-nav-link ic-nav-mega-trigger ${megaOpen ? "is-open" : ""}`}
                  aria-expanded={megaOpen}
                  onClick={() => {
                    if (megaOpenedByHoverRef.current) {
                      megaOpenedByHoverRef.current = false;
                      setMegaOpen(true);
                      return;
                    }
                    setMegaOpen((prev) => !prev);
                  }}
                >
                  <span>Fabrics</span>
                  <AppIcon name="arrow-down-s-line" size={16} />
                </button>
                {megaOpen ? (
                  <div className="ic-megamenu ic-og-megamenu" role="region" aria-label="Fabric categories">
                    <div className="ic-megamenu-col">
                      <p className="ic-megamenu-heading">By Weave &amp; Category</p>
                      {navLoading ? (
                        <span className="ic-helper">Loading categories...</span>
                      ) : navError ? (
                        <span className="ic-helper">Could not load categories.</span>
                      ) : categories.length === 0 ? (
                        <span className="ic-helper">No categories available.</span>
                      ) : (
                        categories.map((cat) => (
                          <Link
                            key={cat.slug}
                            to={`/shop?category=${encodeURIComponent(cat.slug)}`}
                            className="ic-megamenu-link"
                            onClick={() => setMegaOpen(false)}
                          >
                            {cat.name}
                          </Link>
                        ))
                      )}
                    </div>
                    <div className="ic-megamenu-col">
                      <p className="ic-megamenu-heading">Collections &amp; Edits</p>
                      <Link to="/shop?sort=newest" className="ic-megamenu-link" onClick={() => setMegaOpen(false)}>
                        New Arrivals
                      </Link>
                      {navLoading ? (
                        <span className="ic-helper">Loading collections...</span>
                      ) : navError ? (
                        <span className="ic-helper">Could not load collections.</span>
                      ) : collections.length === 0 ? (
                        <span className="ic-helper">Explore all active fabrics.</span>
                      ) : (
                        collections.map((col) => (
                          <Link
                            key={col.slug}
                            to={`/shop?collection=${encodeURIComponent(col.slug)}`}
                            className="ic-megamenu-link"
                            onClick={() => setMegaOpen(false)}
                          >
                            {col.name}
                          </Link>
                        ))
                      )}
                    </div>
                    {categories.find((c) => c.image?.url) || collections.find((c) => c.banner?.url) ? (
                      <div className="ic-og-megamenu-feature">
                        {(() => {
                          const featCat = categories.find((c) => c.image?.url);
                          const featCol = collections.find((c) => c.banner?.url);
                          const imgUrl = featCat?.image?.url || featCol?.banner?.url || "";
                          const label = featCat?.name || featCol?.name || "Featured Edit";
                          const to = featCat
                            ? `/shop?category=${encodeURIComponent(featCat.slug)}`
                            : `/shop?collection=${encodeURIComponent(featCol?.slug ?? "")}`;
                          return (
                            <Link
                              to={to}
                              className="ic-og-megamenu-card"
                              onClick={() => setMegaOpen(false)}
                            >
                              <img src={imgUrl} alt={label} className="ic-og-megamenu-img" />
                              <span className="ic-og-megamenu-caption">{label} &rarr;</span>
                            </Link>
                          );
                        })()}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <NavLink
                to={
                  collections[0]
                    ? `/shop?collection=${encodeURIComponent(collections[0].slug)}`
                    : "/shop"
                }
                className="ic-nav-link"
              >
                Collections
              </NavLink>
              {hasActiveSale ? (
                <NavLink to="/sale" className="ic-nav-link">
                  SALE
                </NavLink>
              ) : null}
            </nav>
          </div>

          <Link to="/" className="ic-brand ic-ar-brand" onClick={() => setMenuOpen(false)}>
            <img
              src={ishaniLogo}
              alt="Ishani Collection monogram"
              className="ic-brand-logo"
            />
            <span className="ic-brand-text">
              <span className="ic-brand-title">Ishani</span>
            </span>
          </Link>

          <div className="ic-header-actions ic-header-actions-desktop">
            <button
              type="button"
              className={`ic-header-icon-link ic-nav-search-trigger ${searchOpen ? "is-open" : ""}`}
              aria-expanded={searchOpen}
              aria-controls="header-search-drawer"
              aria-label={searchOpen ? "Close search" : "Open search"}
              onClick={() => setSearchOpen((prev) => !prev)}
            >
              <AppIcon name="search-line" size={16} />
              <span>Search</span>
            </button>

            {user ? (
              <NotificationBell scope={user.role === "admin" ? "admin" : "customer"} />
            ) : null}

            <Link
              to="/wishlist"
              className="ic-header-icon-link"
              aria-label={`Wishlist with ${savedCount} items`}
              title="Wishlist"
            >
              <span className="ic-header-icon-wrap">
                <AppIcon name="heart-line" size={24} />
                {savedCount > 0 ? <span className="ic-bag-dot">{savedCount}</span> : null}
              </span>
            </Link>

            <Link
              to="/cart"
              className="ic-header-icon-link"
              aria-label={`Shopping bag with ${bagCount} items`}
              title="Shopping bag"
            >
              <span className="ic-header-icon-wrap">
                <AppIcon name="shopping-bag-3-line" size={24} />
                {bagCount > 0 ? <span className="ic-bag-dot">{bagCount}</span> : null}
              </span>
            </Link>

            {isRestoring ? (
              <span className="ic-helper">Syncing...</span>
            ) : user ? (
              <div ref={accountRef} className="ic-ar-account-wrap">
                <button
                  type="button"
                  className="ic-header-icon-link ic-ar-icon-btn"
                  aria-expanded={accountOpen}
                  aria-label="Account menu"
                  title="Account"
                  onClick={() => setAccountOpen((prev) => !prev)}
                >
                  <Avatar src={user.avatarUrl} alt={user.name} size="xs" />
                </button>
                {accountOpen ? (
                  <div className="ic-ar-account-menu" role="menu" aria-label="Account options">
                    <Link to="/account" className="ic-ar-account-item" role="menuitem" onClick={() => setAccountOpen(false)}>
                      My Profile
                    </Link>
                    <Link to="/account/orders" className="ic-ar-account-item" role="menuitem" onClick={() => setAccountOpen(false)}>
                      My Orders
                    </Link>
                    <Link to="/account/notifications" className="ic-ar-account-item" role="menuitem" onClick={() => setAccountOpen(false)}>
                      Notifications
                    </Link>
                    {user.role === "admin" ? (
                      <Link to="/admin" className="ic-ar-account-item" role="menuitem" onClick={() => setAccountOpen(false)}>
                        Admin Panel
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className="ic-ar-account-item is-danger"
                      role="menuitem"
                      disabled={loggingOut}
                      onClick={() => void handleLogout()}
                    >
                      {loggingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link
                to="/login"
                className="ic-header-icon-link"
                aria-label="Account"
                title="Account"
              >
                <AppIcon name="user-3-line" size={24} />
              </Link>
            )}
          </div>

          <div className="ic-header-mobile-right">
            <button
              type="button"
              className="ic-icon-action"
              aria-expanded={searchOpen}
              aria-controls="header-search-drawer"
              aria-label={searchOpen ? "Close search" : "Open search"}
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen((prev) => !prev);
              }}
            >
              <AppIcon name="search-line" size={24} />
            </button>
            <Link
              to="/wishlist"
              className="ic-icon-action"
              aria-label={`Wishlist with ${savedCount} items`}
              title="Wishlist"
              onClick={() => setMenuOpen(false)}
            >
              <AppIcon name="heart-line" size={24} />
              {savedCount > 0 ? <span className="ic-bag-dot">{savedCount}</span> : null}
            </Link>
            <Link
              to="/cart"
              className="ic-icon-action"
              aria-label={`Shopping bag with ${bagCount} items`}
              title="Shopping bag"
              onClick={() => setMenuOpen(false)}
            >
              <AppIcon name="shopping-bag-3-line" size={24} />
              {bagCount > 0 ? <span className="ic-bag-dot">{bagCount}</span> : null}
            </Link>
            {user ? (
              <NotificationBell scope={user.role === "admin" ? "admin" : "customer"} compact />
            ) : null}
            <Link
              to={user ? "/account" : "/login"}
              className="ic-icon-action"
              aria-label="Account"
              title="Account"
              onClick={() => setMenuOpen(false)}
            >
              {user ? (
                <Avatar src={user.avatarUrl} alt={user.name} size="xs" />
              ) : (
                <AppIcon name="user-3-line" size={24} />
              )}
            </Link>
          </div>
        </div>

        {searchOpen ? (
          <div id="header-search-drawer" className="ic-search-drawer" role="region" aria-label="Search fabrics">
            <form className="ic-search-drawer-form" role="search" onSubmit={handleSearchSubmit}>
              <AppIcon name="search-line" size={18} className="ic-nav-search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                enterKeyHint="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search silks, weaves, colours..."
                aria-label="Search products"
                className="ic-search-drawer-input"
              />
              <button type="submit" className="ic-search-drawer-submit">
                Search
              </button>
              <button
                type="button"
                className="ic-search-drawer-close"
                aria-label="Close search drawer"
                onClick={() => setSearchOpen(false)}
              >
                <AppIcon name="close-line" size={18} />
              </button>
            </form>
          </div>
        ) : null}
      </div>

      <div
        id="mobile-nav-drawer"
        ref={drawerRef}
        tabIndex={-1}
        className={`ic-mobile-drawer ${menuOpen ? "is-open" : ""}`}
        role="dialog"
        aria-modal={menuOpen || undefined}
        aria-label="Mobile navigation menu"
      >
        <nav className="ic-mobile-nav-list" aria-label="Mobile navigation">
          <NavLink to="/" end className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            Home
          </NavLink>
          <NavLink to="/shop?sort=newest" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            New Arrivals
          </NavLink>
          <NavLink to="/shop" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            Shop All Fabrics
          </NavLink>
          {hasActiveSale ? (
            <NavLink to="/sale" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
              SALE
            </NavLink>
          ) : null}

          <details className="ic-mobile-nav-accordion">
            <summary className="ic-mobile-nav-link">Fabric Types</summary>
            <div className="ic-mobile-subnav">
              {navLoading ? (
                <span className="ic-helper">Loading categories...</span>
              ) : navError ? (
                <span className="ic-helper">Could not load categories.</span>
              ) : categories.length === 0 ? (
                <span className="ic-helper">No categories available.</span>
              ) : (
                categories.map((cat) => (
                  <NavLink
                    key={cat.slug}
                    to={`/shop?category=${encodeURIComponent(cat.slug)}`}
                    className="ic-mobile-subnav-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    {cat.name}
                  </NavLink>
                ))
              )}
            </div>
          </details>

          <details className="ic-mobile-nav-accordion">
            <summary className="ic-mobile-nav-link">Collections</summary>
            <div className="ic-mobile-subnav">
              {navLoading ? (
                <span className="ic-helper">Loading collections...</span>
              ) : navError ? (
                <span className="ic-helper">Could not load collections.</span>
              ) : collections.length === 0 ? (
                <span className="ic-helper">No collections available.</span>
              ) : (
                collections.map((col) => (
                  <NavLink
                    key={col.slug}
                    to={`/shop?collection=${encodeURIComponent(col.slug)}`}
                    className="ic-mobile-subnav-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    {col.name}
                  </NavLink>
                ))
              )}
            </div>
          </details>

          <NavLink to="/about" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            About Us
          </NavLink>
          <NavLink to="/contact" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            Contact &amp; Help
          </NavLink>
          <NavLink to="/account/orders" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            My Orders &amp; Tracking
          </NavLink>
          <NavLink to="/return-policy" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
            Returns &amp; Exchanges
          </NavLink>
          {user?.role === "admin" ? (
            <NavLink to="/admin" className="ic-mobile-nav-link" onClick={() => setMenuOpen(false)}>
              Admin CMS
            </NavLink>
          ) : null}
        </nav>

        <div className="ic-mobile-auth-slot">
          {isRestoring ? (
            <span className="ic-helper">Checking session...</span>
          ) : user ? (
            <>
              <Button variant="secondary" fullWidth to="/account/orders" onClick={() => setMenuOpen(false)}>
                My Orders
              </Button>
              <Button variant="secondary" fullWidth to="/account" onClick={() => setMenuOpen(false)}>
                {user.name} (Profile)
              </Button>
              <Button variant="primary" fullWidth loading={loggingOut} onClick={() => void handleLogout()}>
                {loggingOut ? "Signing out..." : "Logout"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" fullWidth to="/login" onClick={() => setMenuOpen(false)}>
                Login
              </Button>
              <Button variant="primary" fullWidth to="/register" onClick={() => setMenuOpen(false)}>
                Register
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
