import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { useNavigate } from "react-router-dom";
import { useDebouncedValue } from "../../shared/hooks/useDebounce";
import { AppIcon } from "../../shared/components/AppIcon";
import { adminService } from "../services/admin.service";
import type { AdminOrder, AdminProduct } from "../types/admin.types";

export interface AdminCommandItem {
  id: string;
  label: string;
  group: "Navigation" | "Products" | "Orders" | "Tools";
  keywords?: string;
  shortcut?: string;
  onSelect: () => void;
}

interface AdminCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
}

export function AdminCommandPalette({
  open,
  onClose,
  onOpenSettings,
  onOpenShortcuts,
}: AdminCommandPaletteProps): ReactElement | null {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim(), 250);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [productHits, setProductHits] = useState<AdminProduct[]>([]);
  const [orderHits, setOrderHits] = useState<AdminOrder[]>([]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setProductHits([]);
      setOrderHits([]);
      setActiveIndex(0);
      const prevEl = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prevEl && prevEl.isConnected) {
        prevEl.focus();
      }
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open || debouncedQuery.length < 2) {
      setProductHits([]);
      setOrderHits([]);
      setSearching(false);
      return;
    }

    let active = true;
    setSearching(true);
    void Promise.allSettled([
      adminService.getProducts({ search: debouncedQuery, limit: 4 }),
      adminService.getOrders({ search: debouncedQuery, limit: 4 }),
    ])
      .then(([prodRes, ordRes]) => {
        if (!active) return;
        setProductHits(prodRes.status === "fulfilled" ? prodRes.value.items : []);
        setOrderHits(ordRes.status === "fulfilled" ? ordRes.value.items : []);
      })
      .finally(() => {
        if (active) setSearching(false);
      });

    return () => {
      active = false;
    };
  }, [open, debouncedQuery]);

  const staticCommands: AdminCommandItem[] = useMemo(() => {
    const go = (to: string) => () => {
      onClose();
      navigate(to);
    };

    return [
      { id: "dash", label: "Go to Dashboard", group: "Navigation", keywords: "home metrics kpi", onSelect: go("/admin") },
      { id: "products", label: "Open Products", group: "Navigation", keywords: "catalogue fabrics", onSelect: go("/admin/products") },
      { id: "add-product", label: "Add Product", group: "Navigation", keywords: "new create fabric", onSelect: go("/admin/products/new") },
      { id: "inventory", label: "Open Inventory", group: "Navigation", keywords: "stock quantity", onSelect: go("/admin/inventory") },
      { id: "orders", label: "Open Orders", group: "Navigation", keywords: "fulfillment shipping", onSelect: go("/admin/orders") },
      { id: "return-exchange", label: "Open Returns & Exchanges", group: "Navigation", keywords: "refunds reverse pickup", onSelect: go("/admin/return-exchange") },
      { id: "customers", label: "Open Customers", group: "Navigation", keywords: "users accounts", onSelect: go("/admin/customers") },
      { id: "coupons", label: "Open Coupons", group: "Navigation", keywords: "discounts promo", onSelect: go("/admin/coupons") },
      { id: "sale-campaigns", label: "Open Sale Campaigns", group: "Navigation", keywords: "discounts markdowns", onSelect: go("/admin/sale-campaigns") },
      { id: "categories", label: "Open Categories", group: "Navigation", keywords: "taxonomy weave", onSelect: go("/admin/categories") },
      { id: "collections", label: "Open Collections", group: "Navigation", keywords: "bridal festive", onSelect: go("/admin/collections") },
      { id: "banners", label: "Open Banners & Announcement", group: "Navigation", keywords: "marketing hero", onSelect: go("/admin/banners") },
      { id: "content", label: "Open CMS & FAQs", group: "Navigation", keywords: "pages policy", onSelect: go("/admin/content") },
      { id: "audit", label: "Open Audit Log", group: "Navigation", keywords: "security logs", onSelect: go("/admin/audit-logs") },
      { id: "notifications", label: "Open Notifications", group: "Navigation", keywords: "alerts", onSelect: go("/admin/notifications") },
      {
        id: "settings",
        label: "Open Settings & Profile",
        group: "Tools",
        keywords: "store gst shipping password",
        onSelect: () => {
          onClose();
          onOpenSettings();
        },
      },
      {
        id: "shortcuts",
        label: "Keyboard Shortcuts Help",
        group: "Tools",
        keywords: "hotkeys keys",
        shortcut: "?",
        onSelect: () => {
          onClose();
          onOpenShortcuts();
        },
      },
    ];
  }, [navigate, onClose, onOpenSettings, onOpenShortcuts]);

  const filteredCommands = useMemo(() => {
    const term = query.trim().toLowerCase();
    const navMatches = term
      ? staticCommands.filter(
          (cmd) =>
            cmd.label.toLowerCase().includes(term) ||
            (cmd.keywords?.toLowerCase().includes(term) ?? false)
        )
      : staticCommands;

    const prodCommands: AdminCommandItem[] = productHits.map((p) => ({
      id: `prod-${p._id}`,
      label: `Edit Product: ${p.name}`,
      group: "Products",
      onSelect: () => {
        onClose();
        navigate(`/admin/products/${p._id}/edit`);
      },
    }));

    const orderCommands: AdminCommandItem[] = orderHits.map((o) => ({
      id: `order-${o._id}`,
      label: `Order #${o.orderNumber} (${o.status})`,
      group: "Orders",
      onSelect: () => {
        onClose();
        navigate(`/admin/orders/${o._id}`);
      },
    }));

    return [...navMatches, ...prodCommands, ...orderCommands];
  }, [query, staticCommands, productHits, orderHits, navigate, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [filteredCommands.length]);

  if (!open) {
    return null;
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'input, button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredCommands.length === 0 ? 0 : (prev + 1) % filteredCommands.length
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredCommands.length === 0
          ? 0
          : (prev - 1 + filteredCommands.length) % filteredCommands.length
      );
      return;
    }
    if (event.key === "Enter" && filteredCommands[activeIndex]) {
      event.preventDefault();
      filteredCommands[activeIndex].onSelect();
    }
  };

  const activeCmdId = filteredCommands[activeIndex]
    ? `cmd-opt-${filteredCommands[activeIndex].id}`
    : undefined;

  return (
    <div
      className="ic-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Admin command palette"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={panelRef}
        className="ic-cmd-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ic-cmd-input-row">
          <AppIcon name="search-line" size={18} />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="ic-cmd-listbox"
            aria-activedescendant={activeCmdId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, product name, or order number..."
            aria-label="Search admin commands, products, and orders"
            className="ic-cmd-input"
          />
          <kbd className="ic-kbd">Esc</kbd>
        </div>

        <div
          id="ic-cmd-listbox"
          className="ic-cmd-list"
          role="listbox"
          aria-label="Matching commands"
        >
          {searching ? (
            <p className="ic-helper" style={{ padding: "var(--space-3) var(--space-4)" }}>
              Searching products &amp; orders...
            </p>
          ) : null}

          {filteredCommands.length === 0 ? (
            <p className="ic-helper" style={{ padding: "var(--space-4)", textAlign: "center" }}>
              No matching commands or records found.
            </p>
          ) : (
            filteredCommands.map((cmd, idx) => (
              <button
                key={cmd.id}
                id={`cmd-opt-${cmd.id}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`ic-cmd-item ${idx === activeIndex ? "is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={cmd.onSelect}
              >
                <span>{cmd.label}</span>
                <span className="ic-cmd-meta">
                  <span>{cmd.group}</span>
                  {cmd.shortcut ? <kbd className="ic-kbd">{cmd.shortcut}</kbd> : null}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
