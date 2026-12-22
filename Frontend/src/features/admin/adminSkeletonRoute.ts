import type { SkeletonVariant } from "../shared/components/Skeleton";

export function getAdminSkeletonVariant(pathname: string): SkeletonVariant {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/admin") {
    return "dashboard";
  }
  if (clean.startsWith("/admin/banners")) {
    return "banner-grid";
  }
  if (clean.startsWith("/admin/profile") || /^\/admin\/customers\/[^/]+$/.test(clean)) {
    return "profile";
  }
  if (
    clean === "/admin/products/new" ||
    /^\/admin\/products\/[^/]+\/edit$/.test(clean) ||
    /^\/admin\/orders\/[^/]+$/.test(clean)
  ) {
    return "detail";
  }
  if (
    /^\/admin\/orders\/[^/]+\/(invoice|packing-slip)$/.test(clean) ||
    clean.startsWith("/admin/notifications")
  ) {
    return "line";
  }
  return "table";
}
