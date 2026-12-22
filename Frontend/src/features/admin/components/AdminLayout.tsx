import { useEffect, useRef, useState, type ReactElement } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/hooks";
import ishaniLogo from "../../../assets/ishani-logo.png";
import { logoutUser } from "../../auth/state/authSlice";
import { AppIcon } from "../../shared/components/AppIcon";
import { Button } from "../../shared/components/Button";
import { ErrorBoundary } from "../../shared/components/ErrorBoundary";
import { NavigationProgress } from "../../shared/components/NavigationProgress";
import { NetworkStatusBanner } from "../../shared/components/NetworkStatusBanner";
import { useDebouncedValue } from "../../shared/hooks/useDebounce";
import { useRouteSeoMetadata } from "../../shared/hooks/useDocumentTitle";
import { useFocusTrap } from "../../shared/hooks/useFocusTrap";
import { NotificationBell } from "../../notifications/NotificationBell";
import { adminService } from "../services/admin.service";
import type { AdminCustomer, AdminOrder, AdminProduct } from "../types/admin.types";
import { AdminCommandPalette } from "./AdminCommandPalette";
import { AdminProfileDrawer } from "./AdminProfileDrawer";

const SIDEBAR_COLLAPSE_KEY = "ishani_admin_sidebar_collapsed";

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
};

const ADMIN_NAV_LINKS = [
  { to: "/admin", label: "Dashboard", icon: "dashboard-3", end: true },
  { to: "/admin/products", label: "Products", icon: "t-shirt-2", end: false },
  { to: "/admin/inventory", label: "Inventory", icon: "stack", end: false },
  { to: "/admin/categories", label: "Categories", icon: "folder-3", end: false },
  { to: "/admin/collections", label: "Collections", icon: "layout-grid", end: false },
  { to: "/admin/orders", label: "Orders", icon: "shopping-bag-3", end: false },
  { to: "/admin/shipments", label: "Shipments", icon: "send-plane", end: false },
  { to: "/admin/return-exchange", label: "Returns & Exchanges", icon: "arrow-go-back", end: false },
  { to: "/admin/shipping", label: "Shipping & GST", icon: "truck", end: false },
  { to: "/admin/customers", label: "Customers", icon: "group", end: false },
  { to: "/admin/coupons", label: "Coupons", icon: "coupon-3", end: false },
  { to: "/admin/sale-campaigns", label: "Sale Campaigns", icon: "price-tag-3", end: false },
  { to: "/admin/banners", label: "Banners", icon: "image-2", end: false },
  { to: "/admin/content", label: "Content", icon: "file-text", end: false },
  { to: "/admin/audit-logs", label: "Audit log", icon: "shield-check", end: false },
] as const;

interface BreadcrumbItem {
  label: string;
  to?: string;
}

function getAdminBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/admin") {
    return [{ label: "Admin" }, { label: "Dashboard" }];
  }

  const segments = clean.replace(/^\/admin\/?/, "").split("/").filter(Boolean);
  const first = segments[0] ?? "";
  const baseMap: Record<string, string> = {
    products: "Products",
    inventory: "Inventory",
    categories: "Categories",
    collections: "Collections",
    orders: "Orders",
    shipments: "Shipments",
    "return-exchange": "Returns & Exchanges",
    shipping: "Shipping & GST",
    customers: "Customers",
    coupons: "Coupons",
    "sale-campaigns": "Sale Campaigns",
    banners: "Banners",
    content: "Content",
    settings: "Settings",
    profile: "Profile",
    notifications: "Notifications",
    "audit-logs": "Audit Log",
  };

  const sectionLabel = baseMap[first] ?? "Dashboard";
  const crumbs: BreadcrumbItem[] = [{ label: "Admin", to: "/admin" }];

  if (segments.length <= 1) {
    crumbs.push({ label: sectionLabel });
    return crumbs;
  }

  crumbs.push({ label: sectionLabel, to: `/admin/${first}` });

  if (first === "products" && segments[1] === "new") {
    crumbs.push({ label: "New Product" });
  } else if (first === "products" && segments[2] === "edit") {
    crumbs.push({ label: "Edit Product" });
  } else if (first === "orders" && segments[2] === "invoice") {
    crumbs.push({ label: "Invoice" });
  } else if (first === "orders" && segments[2] === "packing-slip") {
    crumbs.push({ label: "Packing Slip" });
  } else if (first === "orders") {
    crumbs.push({ label: "Order Detail" });
  } else if (first === "customers") {
    crumbs.push({ label: "Customer Detail" });
  } else if (first === "sale-campaigns" && segments[1] === "new") {
    crumbs.push({ label: "New Campaign" });
  } else if (first === "sale-campaigns" && segments[2] === "edit") {
    crumbs.push({ label: "Edit Campaign" });
  } else if (first === "sale-campaigns") {
    crumbs.push({ label: "Campaign Detail" });
  }

  return crumbs;
}

export function AdminLayout(): ReactElement {
  useRouteSeoMetadata();
  const { user } = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [navSearchQuery, setNavSearchQuery] = useState("");
  const debouncedNavSearch = useDebouncedValue(navSearchQuery.trim(), 250);
  const [navSearchOpen, setNavSearchOpen] = useState(false);
  const [navSearching, setNavSearching] = useState(false);
  const [navProductHits, setNavProductHits] = useState<AdminProduct[]>([]);
  const [navOrderHits, setNavOrderHits] = useState<AdminOrder[]>([]);
  const [navCustomerHits, setNavCustomerHits] = useState<AdminCustomer[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const profileBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileDrawerPanelRef = useRef<HTMLDivElement | null>(null);
  const shortcutsPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(drawerOpen, mobileDrawerPanelRef, () => setDrawerOpen(false));
  useFocusTrap(shortcutsOpen, shortcutsPanelRef, () => setShortcutsOpen(false));
  const breadcrumbs = getAdminBreadcrumbs(location.pathname);

  const toggleSidebarCollapsed = (): void => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (user?.role !== "admin") return;

    const handleGlobalShortcuts = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (commandOpen) {
          setCommandOpen(false);
          return;
        }
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShortcutsOpen(false);
        setCommandOpen((prev) => !prev);
        return;
      }

      if (
        event.key === "?" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
        setCommandOpen(false);
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => {
      window.removeEventListener("keydown", handleGlobalShortcuts);
    };
  }, [user?.role, commandOpen, shortcutsOpen]);

  useEffect(() => {
    setDrawerOpen(false);
    setNavSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navSearchOpen) return;
    const handleOutside = (event: MouseEvent): void => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) {
        setNavSearchOpen(false);
      }
    };
    const handleEsc = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setNavSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [navSearchOpen]);

  useEffect(() => {
    if (!navSearchOpen || debouncedNavSearch.length < 2) {
      setNavProductHits([]);
      setNavOrderHits([]);
      setNavCustomerHits([]);
      setNavSearching(false);
      return;
    }

    let active = true;
    setNavSearching(true);
    void Promise.allSettled([
      adminService.getProducts({ search: debouncedNavSearch, limit: 4 }),
      adminService.getOrders({ search: debouncedNavSearch, limit: 4 }),
      adminService.getCustomers({ search: debouncedNavSearch, limit: 4 }),
    ])
      .then(([prodRes, ordRes, custRes]) => {
        if (!active) return;
        setNavProductHits(prodRes.status === "fulfilled" ? prodRes.value.items : []);
        setNavOrderHits(ordRes.status === "fulfilled" ? ordRes.value.items : []);
        setNavCustomerHits(custRes.status === "fulfilled" ? custRes.value.items : []);
      })
      .finally(() => {
        if (active) setNavSearching(false);
      });

    return () => {
      active = false;
    };
  }, [navSearchOpen, debouncedNavSearch]);

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        menuBtnRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerOpen]);

  const handleLogout = async (): Promise<void> => {
    setDrawerOpen(false);
    setProfileDrawerOpen(false);
    await dispatch(logoutUser());
    navigate("/login");
  };

  const renderNavLinks = (onSelect?: () => void, collapsed = false): ReactElement => (
    <nav className="ic-admin-nav" aria-label="Admin navigation">
      {ADMIN_NAV_LINKS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          title={collapsed ? item.label : undefined}
          aria-label={item.label}
          className={({ isActive }) =>
            `ic-admin-nav-link ${isActive ? "is-active" : ""}`
          }
          onClick={onSelect}
        >
          {({ isActive }) => (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
              <AppIcon
                name={isActive ? `${item.icon}-fill` : `${item.icon}-line`}
                size={18}
              />
              {!collapsed ? <span>{item.label}</span> : null}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className={`ic-admin-shell ${sidebarCollapsed ? "is-collapsed" : ""}`}>
      <a href="#main-content" className="ic-skip-link">
        Skip to main content
      </a>
      <NavigationProgress />
      <aside className="ic-admin-sidebar" aria-label="Admin sidebar">
        <div>
          <div className="ic-admin-sidebar-head">
            <Link to="/admin" className="ic-brand" title="Ishani CMS">
              <img
                src={ishaniLogo}
                alt="Ishani Collection monogram"
                className="ic-brand-logo"
              />
              {!sidebarCollapsed ? (
                <span className="ic-brand-text">
                  <span className="ic-brand-title">ISHANI CMS</span>
                  <span className="ic-brand-tag">Store Admin</span>
                </span>
              ) : null}
            </Link>

            <button
              type="button"
              className="ic-admin-collapse-btn"
              onClick={toggleSidebarCollapsed}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <AppIcon
                name={sidebarCollapsed ? "arrow-right-s-line" : "arrow-left-s-line"}
                size={18}
              />
            </button>
          </div>

          <div className="ic-admin-sidebar-section">
            {renderNavLinks(undefined, sidebarCollapsed)}
          </div>
        </div>

        <div className="ic-admin-sidebar-foot">
          {!sidebarCollapsed && user ? (
            <div className="ic-admin-signed-in">
              <span className="ic-admin-signed-in-label">Signed in as</span>
              <strong className="ic-admin-signed-in-name">
                {user.name?.trim() || user.email}
              </strong>
            </div>
          ) : null}
          <button
            type="button"
            className="ic-admin-nav-link ic-admin-logout-btn"
            title={sidebarCollapsed ? "Logout" : undefined}
            aria-label="Logout"
            onClick={() => void handleLogout()}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
              <AppIcon name="logout-box-r-line" size={18} />
              {!sidebarCollapsed ? <span>Logout</span> : null}
            </span>
          </button>
        </div>
      </aside>

      <div className="ic-admin-content-col">
        <header className="ic-admin-topbar">
          <div className="ic-admin-topbar-mobile">
            <button
              ref={menuBtnRef}
              type="button"
              className="ic-mobile-toggle ic-admin-menu-btn"
              aria-expanded={drawerOpen}
              aria-controls="admin-mobile-drawer"
              aria-label={drawerOpen ? "Close admin menu" : "Open admin menu"}
              title="Open admin menu"
              onClick={() => setDrawerOpen(true)}
            >
              <AppIcon name="menu-line" size={20} />
            </button>
          </div>

          <div className="ic-admin-topbar-desktop">
            <nav className="ic-admin-breadcrumb" aria-label="Admin breadcrumb">
              {breadcrumbs.map((crumb, index) => (
                <span key={`${crumb.label}-${String(index)}`} className="ic-admin-breadcrumb-item">
                  {index > 0 ? (
                    <span className="ic-admin-breadcrumb-sep" aria-hidden="true">
                      /
                    </span>
                  ) : null}
                  {crumb.to ? (
                    <Link to={crumb.to} className="ic-admin-breadcrumb-link">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="ic-admin-breadcrumb-current">{crumb.label}</span>
                  )}
                </span>
              ))}
            </nav>
          </div>

          <div className="ic-admin-topbar-actions">
            <div ref={searchWrapRef} className="ic-admin-search-wrap">
              <form
                className="ic-admin-search-form"
                role="search"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (navSearchQuery.trim().length >= 2) {
                    setNavSearchOpen(true);
                  }
                }}
              >
                <AppIcon name="search-line" size={16} className="ic-nav-search-icon" />
                <input
                  type="search"
                  enterKeyHint="search"
                  value={navSearchQuery}
                  onFocus={() => setNavSearchOpen(true)}
                  onChange={(event) => {
                    setNavSearchQuery(event.target.value);
                    setNavSearchOpen(true);
                  }}
                  placeholder="Search products, orders, customers..."
                  aria-label="Search products, orders, customers"
                  className="ic-nav-search-input"
                />
              </form>

              {navSearchOpen && navSearchQuery.trim().length >= 2 ? (
                <div className="ic-admin-search-dropdown" role="region" aria-label="Admin search results">
                  {navSearching ? (
                    <p className="ic-admin-search-status">Searching...</p>
                  ) : navProductHits.length === 0 &&
                    navOrderHits.length === 0 &&
                    navCustomerHits.length === 0 ? (
                    <p className="ic-admin-search-status">
                      No matching products, orders, or customers.
                    </p>
                  ) : (
                    <>
                      {navProductHits.length > 0 ? (
                        <div className="ic-admin-search-group">
                          <span className="ic-admin-search-group-title">Products</span>
                          {navProductHits.map((p) => (
                            <button
                              key={p._id}
                              type="button"
                              className="ic-admin-search-item"
                              onClick={() => {
                                setNavSearchOpen(false);
                                navigate(`/admin/products/${p._id}/edit`);
                              }}
                            >
                              <span>{p.name}</span>
                              <span className="ic-helper">{p.sku}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {navOrderHits.length > 0 ? (
                        <div className="ic-admin-search-group">
                          <span className="ic-admin-search-group-title">Orders</span>
                          {navOrderHits.map((o) => (
                            <button
                              key={o._id}
                              type="button"
                              className="ic-admin-search-item"
                              onClick={() => {
                                setNavSearchOpen(false);
                                navigate(`/admin/orders/${o._id}`);
                              }}
                            >
                              <span>{o.orderNumber}</span>
                              <span className="ic-helper">{o.status}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {navCustomerHits.length > 0 ? (
                        <div className="ic-admin-search-group">
                          <span className="ic-admin-search-group-title">Customers</span>
                          {navCustomerHits.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className="ic-admin-search-item"
                              onClick={() => {
                                setNavSearchOpen(false);
                                navigate(`/admin/customers/${c.id}`);
                              }}
                            >
                              <span>{c.name}</span>
                              <span className="ic-helper">{c.email}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </div>

            <NotificationBell scope="admin" compact />
            <button
              ref={profileBtnRef}
              type="button"
              className={`ic-admin-profile-trigger ${profileDrawerOpen ? "is-active" : ""}`}
              aria-label="Profile & Store Settings"
              title="Profile & Store Settings"
              aria-expanded={profileDrawerOpen}
              onClick={() => setProfileDrawerOpen(true)}
            >
              <AppIcon name="user-3-line" size={20} />
            </button>
          </div>
        </header>

        <NetworkStatusBanner />

        <main id="main-content" tabIndex={-1} className="ic-admin-main">
          <ErrorBoundary
            resetKey={`${location.pathname}${location.search}`}
            fallbackTitle="Admin view failed to render"
            fallbackHomeTo="/admin"
            fallbackHomeLabel="Return to Dashboard"
          >
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {drawerOpen ? (
        <div
          id="admin-mobile-drawer"
          className="ic-drawer-backdrop ic-drawer-backdrop-left"
          role="dialog"
          aria-modal="true"
          aria-label="Admin menu"
          onClick={() => {
            setDrawerOpen(false);
            menuBtnRef.current?.focus();
          }}
        >
          <div
            ref={mobileDrawerPanelRef}
            tabIndex={-1}
            className="ic-drawer-panel ic-drawer-panel-left"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ic-admin-mobile-drawer-brand">
              <Link
                to="/admin"
                className="ic-brand"
                onClick={() => setDrawerOpen(false)}
              >
                <img
                  src={ishaniLogo}
                  alt="Ishani Collection monogram"
                  className="ic-brand-logo"
                />
                <span className="ic-brand-text">
                  <span className="ic-brand-title">ISHANI CMS</span>
                  <span className="ic-brand-tag">Store Admin</span>
                </span>
              </Link>
              <button
                type="button"
                className="ic-admin-drawer-close"
                aria-label="Close admin menu"
                onClick={() => {
                  setDrawerOpen(false);
                  menuBtnRef.current?.focus();
                }}
              >
                <AppIcon name="close-line" size={18} />
              </button>
            </div>

            <div className="ic-admin-mobile-nav-scroll">
              <NavLink
                to="/admin"
                end
                className={({ isActive }) =>
                  `ic-admin-nav-link ${isActive ? "is-active" : ""}`
                }
                onClick={() => setDrawerOpen(false)}
              >
                Dashboard
              </NavLink>

              <details className="ic-admin-nav-accordion" open>
                <summary className="ic-admin-nav-accordion-title">Catalogue</summary>
                <div className="ic-admin-nav">
                  {ADMIN_NAV_LINKS.slice(1, 5).map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        `ic-admin-nav-link ${isActive ? "is-active" : ""}`
                      }
                      onClick={() => setDrawerOpen(false)}
                    >
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              </details>

              <details className="ic-admin-nav-accordion" open>
                <summary className="ic-admin-nav-accordion-title">Orders &amp; Store</summary>
                <div className="ic-admin-nav">
                  {ADMIN_NAV_LINKS.slice(5).map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        `ic-admin-nav-link ${isActive ? "is-active" : ""}`
                      }
                      onClick={() => setDrawerOpen(false)}
                    >
                      {item.label}
                    </NavLink>
                  ))}
                </div>
              </details>
            </div>

            <div className="ic-admin-sidebar-foot" style={{ marginTop: "auto" }}>
              {user ? (
                <div className="ic-admin-signed-in">
                  <span className="ic-admin-signed-in-label">Signed in as</span>
                  <strong className="ic-admin-signed-in-name">
                    {user.name?.trim() || user.email}
                  </strong>
                </div>
              ) : null}
              <button
                type="button"
                className="ic-admin-nav-link ic-admin-logout-btn"
                aria-label="Logout"
                onClick={() => void handleLogout()}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
                  <AppIcon name="logout-box-r-line" size={18} />
                  <span>Logout</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <AdminProfileDrawer
        open={profileDrawerOpen}
        user={user}
        onClose={() => {
          setProfileDrawerOpen(false);
          profileBtnRef.current?.focus();
        }}
      />

      <AdminCommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onOpenSettings={() => setProfileDrawerOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {shortcutsOpen ? (
        <div
          className="ic-cmd-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Admin keyboard shortcuts"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            ref={shortcutsPanelRef}
            tabIndex={-1}
            className="ic-cmd-panel"
            onClick={(e) => e.stopPropagation()}
            style={{ padding: "var(--space-5)" }}
          >
            <div className="ic-row-between" style={{ marginBottom: "var(--space-4)" }}>
              <h2 className="ic-card-title" style={{ margin: 0 }}>Keyboard Shortcuts</h2>
              <Button variant="text" size="sm" onClick={() => setShortcutsOpen(false)}>
                Close
              </Button>
            </div>
            <ul className="ic-meta-list" style={{ margin: 0, borderBottom: 0 }}>
              <li className="ic-meta-item">
                <span>Open Command Palette</span>
                <kbd className="ic-kbd">Ctrl + K / Cmd + K</kbd>
              </li>
              <li className="ic-meta-item">
                <span>Navigate Command Palette</span>
                <kbd className="ic-kbd">Up / Down / Enter</kbd>
              </li>
              <li className="ic-meta-item">
                <span>Close Modal / Drawer / Palette</span>
                <kbd className="ic-kbd">Esc</kbd>
              </li>
              <li className="ic-meta-item">
                <span>Show Keyboard Shortcuts</span>
                <kbd className="ic-kbd">?</kbd>
              </li>
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
