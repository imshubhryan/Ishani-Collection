import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const DEFAULT_DESCRIPTION =
  "Shop fine women's fabrics at Ishani Collection — silk, cotton, georgette, organza, velvet, embroidered and printed fabrics sold by the metre or piece.";

function upsertMetaTag(
  attribute: "name" | "property",
  key: string,
  content: string
): void {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attribute, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonicalLink(href: string): void {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

export function useDocumentTitle(
  title: string,
  description: string = DEFAULT_DESCRIPTION,
  options?: { noIndex?: boolean }
): void {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = title;
    const cleanDescription = description.trim() || DEFAULT_DESCRIPTION;
    const canonicalUrl = `${window.location.origin}${pathname}`;

    upsertMetaTag("name", "description", cleanDescription);
    upsertMetaTag("property", "og:title", title);
    upsertMetaTag("property", "og:description", cleanDescription);
    upsertMetaTag("property", "og:url", canonicalUrl);
    upsertMetaTag("name", "twitter:title", title);
    upsertMetaTag("name", "twitter:description", cleanDescription);
    upsertMetaTag(
      "name",
      "robots",
      options?.noIndex ? "noindex, nofollow" : "index, follow"
    );
    upsertCanonicalLink(canonicalUrl);
  }, [title, description, pathname, options?.noIndex]);
}

interface RouteSeoEntry {
  title: string;
  description?: string;
  noIndex?: boolean;
}

const EXACT_ROUTE_SEO: Record<string, RouteSeoEntry> = {
  "/": {
    title: "Ishani Collection — Fine Women's Fabrics",
    description: DEFAULT_DESCRIPTION,
  },
  "/shop": {
    title: "Shop All Fabrics — Ishani Collection",
    description:
      "Browse silk, cotton, georgette, organza, velvet, and embroidered women's fabrics by the metre or piece.",
  },
  "/search": {
    title: "Search Fabrics — Ishani Collection",
    noIndex: true,
  },
  "/wishlist": {
    title: "Your Wishlist — Ishani Collection",
    noIndex: true,
  },
  "/cart": {
    title: "Shopping Bag — Ishani Collection",
    noIndex: true,
  },
  "/checkout": {
    title: "Checkout — Ishani Collection",
    noIndex: true,
  },
  "/order-confirmation": {
    title: "Order Confirmation — Ishani Collection",
    noIndex: true,
  },
  "/about": {
    title: "About Us — Ishani Collection",
    description:
      "Learn about Ishani Collection's curated Indian handloom and fine women's fabrics.",
  },
  "/contact": {
    title: "Contact Us — Ishani Collection",
    description:
      "Get in touch with Ishani Collection for fabric guidance, custom yardage, and order support.",
  },
  "/faq": {
    title: "Frequently Asked Questions — Ishani Collection",
    description:
      "Answers to common questions about ordering fabric by the metre, shipping, and returns at Ishani Collection.",
  },
  "/shipping-policy": {
    title: "Shipping Policy — Ishani Collection",
    description: "Read Ishani Collection's dispatch timelines and shipping coverage across India.",
  },
  "/return-policy": {
    title: "Return & Refund Policy — Ishani Collection",
    description: "Review return and refund eligibility for cut-length and piece fabrics at Ishani Collection.",
  },
  "/privacy-policy": {
    title: "Privacy Policy — Ishani Collection",
  },
  "/terms": {
    title: "Terms & Conditions — Ishani Collection",
  },
  "/account": {
    title: "My Account — Ishani Collection",
    noIndex: true,
  },
  "/account/notifications": {
    title: "Notifications — Ishani Collection",
    noIndex: true,
  },
  "/login": {
    title: "Sign In — Ishani Collection",
    noIndex: true,
  },
  "/register": {
    title: "Create Account — Ishani Collection",
    noIndex: true,
  },
  "/forgot-password": {
    title: "Forgot Password — Ishani Collection",
    noIndex: true,
  },
  "/reset-password": {
    title: "Reset Password — Ishani Collection",
    noIndex: true,
  },
  "/verify-email": {
    title: "Verify Email — Ishani Collection",
    noIndex: true,
  },
};

function resolveRouteSeo(pathname: string): RouteSeoEntry {
  if (EXACT_ROUTE_SEO[pathname]) {
    return EXACT_ROUTE_SEO[pathname];
  }

  if (pathname.startsWith("/admin")) {
    const segment = pathname.replace(/^\/admin\/?/, "").split("/")[0] || "dashboard";
    const labelMap: Record<string, string> = {
      dashboard: "Dashboard",
      products: "Products",
      inventory: "Inventory",
      categories: "Categories",
      collections: "Collections",
      orders: "Orders",
      customers: "Customers",
      coupons: "Coupons",
      banners: "Banners",
      content: "Content",
      "audit-logs": "Audit Logs",
      notifications: "Notifications",
      settings: "Settings",
      profile: "Profile",
    };
    const label = labelMap[segment] ?? "Admin";
    return {
      title: `${label} · Admin — Ishani Collection`,
      noIndex: true,
    };
  }

  if (pathname.startsWith("/products/")) {
    return {
      title: "Fabric Details — Ishani Collection",
      description: DEFAULT_DESCRIPTION,
    };
  }

  return {
    title: "Page Not Found — Ishani Collection",
    noIndex: true,
  };
}

export function useRouteSeoMetadata(): void {
  const { pathname } = useLocation();
  const seo = resolveRouteSeo(pathname);
  useDocumentTitle(seo.title, seo.description, { noIndex: seo.noIndex });
}

export function useStructuredData(
  id: string,
  schema: Record<string, unknown> | null
): void {
  const serialized = schema ? JSON.stringify(schema) : null;

  useEffect(() => {
    const selector = `script[type="application/ld+json"][data-seo-id="${id}"]`;
    const existing = document.head.querySelector<HTMLScriptElement>(selector);

    if (!serialized) {
      existing?.remove();
      return;
    }

    const script = existing ?? document.createElement("script");
    script.type = "application/ld+json";
    script.setAttribute("data-seo-id", id);
    script.textContent = serialized;
    if (!existing) {
      document.head.appendChild(script);
    }

    return () => {
      script.remove();
    };
  }, [id, serialized]);
}
