import type { AppNotification, NotificationScope } from "./notification.types";

const TRACKING_NOTIFICATION_TYPES = new Set([
  "order.shipped",
  "order.tracking_updated",
  "shipment_update",
]);

/**
 * Resolves a notification's navigation target so customer order, payment,
 * tracking, and return/exchange notifications open their direct destinations
 * rather than nesting through the profile page.
 */
export function resolveNotificationLink(
  item: AppNotification,
  scope: NotificationScope
): string | null {
  const rawLink = item.link?.trim() || "";

  if (scope === "admin") {
    return rawLink || null;
  }

  if (item.type.startsWith("return_exchange_")) {
    return rawLink && rawLink !== "/account" ? rawLink : "/return-exchange";
  }

  if (item.entityType === "order" && item.entityId) {
    const wantsTracking =
      TRACKING_NOTIFICATION_TYPES.has(item.type) || rawLink.includes("#tracking");
    const directOrderPath = wantsTracking
      ? `/account/orders/${item.entityId}#tracking`
      : `/account/orders/${item.entityId}`;

    if (
      !rawLink ||
      rawLink === "/account" ||
      rawLink.startsWith("/account?tab=orders") ||
      rawLink.startsWith(`/account/orders/${item.entityId}`)
    ) {
      return directOrderPath;
    }
  }

  if (rawLink.startsWith("/account?tab=orders")) {
    const queryIndex = rawLink.indexOf("?");
    const params = new URLSearchParams(queryIndex >= 0 ? rawLink.slice(queryIndex + 1) : "");
    const orderId = params.get("orderId")?.trim();
    if (orderId) {
      return TRACKING_NOTIFICATION_TYPES.has(item.type)
        ? `/account/orders/${orderId}#tracking`
        : `/account/orders/${orderId}`;
    }
    return "/account/orders";
  }

  return rawLink || null;
}
