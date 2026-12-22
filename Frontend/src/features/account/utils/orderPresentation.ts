import type {
  CustomerOrder,
  CustomerOrderTracking,
} from "../types/account.types";

export type OrderBadgeVariant = "neutral" | "primary" | "success" | "error";

export interface OrderDisplayStatus {
  label: string;
  variant: OrderBadgeVariant;
}

export interface TrackingTimelineStep {
  key: string;
  label: string;
  completed: boolean;
  current: boolean;
  timestamp?: string | null;
  detail?: string;
}

export function getOrderDisplayStatus(
  order: Pick<CustomerOrder, "status" | "payment" | "shipment">
): OrderDisplayStatus {
  const shipmentStatus = (order.shipment?.status || "").trim().toLowerCase();
  if (order.status === "cancelled") {
    return { label: "Cancelled", variant: "error" };
  }
  if (order.payment?.status === "failed" && order.status === "created") {
    return { label: "Failed", variant: "error" };
  }
  if (order.status === "delivered") {
    return { label: "Delivered", variant: "success" };
  }
  if (order.status === "return_requested") {
    return { label: "Return Requested", variant: "neutral" };
  }
  if (order.status === "returned") {
    return { label: "Returned", variant: "neutral" };
  }
  if (order.status === "shipped") {
    if (shipmentStatus.includes("out for delivery")) {
      return { label: "Out for Delivery", variant: "primary" };
    }
    return { label: "Shipped", variant: "primary" };
  }
  if (order.status === "packed") {
    return { label: "Processing", variant: "primary" };
  }
  if (order.status === "paid") {
    return { label: "Confirmed", variant: "primary" };
  }
  return { label: "Order Placed", variant: "neutral" };
}

export function getPaymentMethodLabel(method: string): string {
  const m = (method || "").toLowerCase();
  if (m === "cod") return "Cash on Delivery (COD)";
  if (m === "razorpay") return "Razorpay";
  if (m === "upi") return "UPI";
  if (m === "card") return "Card";
  if (m === "netbanking") return "Netbanking";
  return method ? method.toUpperCase() : "Online";
}

export function getPaymentStatusLabel(method: string, status: string): string {
  if (method === "cod") {
    if (status === "pending") return "Pending on Delivery";
    if (status === "paid") return "Collected";
    if (status === "cancelled") return "Cancelled";
  }
  return (status || "pending").replace(/_/g, " ");
}

export function hasTrackingData(
  order: Pick<CustomerOrder, "tracking" | "shipment">
): boolean {
  return Boolean(
    order.shipment?.awbCode?.trim() ||
      order.tracking?.trackingNumber?.trim() ||
      order.shipment?.status?.trim() ||
      (order.shipment?.shipmentStatusHistory?.length ?? 0) > 0
  );
}

/**
 * Builds a real order tracking timeline strictly from observed backend order
 * status, statusHistory, and Shiprocket shipment events. Never marks unreached
 * steps as completed.
 */
export function buildOrderTrackingSteps(
  order: CustomerOrder,
  trackingData?: CustomerOrderTracking | null
): TrackingTimelineStep[] {
  const history = trackingData?.statusHistory ?? order.statusHistory ?? [];
  const shipmentScans =
    trackingData?.shipment?.shipmentStatusHistory ??
    order.shipment?.shipmentStatusHistory ??
    [];
  const shipmentStatusRaw = (
    trackingData?.shipment?.status ??
    order.shipment?.status ??
    ""
  ).toLowerCase();

  const findHistoryTime = (statuses: string[]): string | null => {
    const entry = history.find((h) => statuses.includes(h.status));
    return entry?.at ?? null;
  };

  const findScanTime = (keywords: string[]): string | null => {
    const scan = shipmentScans.find((s) => {
      const text = `${s.status} ${s.activity ?? ""}`.toLowerCase();
      return keywords.some((kw) => text.includes(kw));
    });
    return scan?.at ?? null;
  };

  const placedAt = findHistoryTime(["created"]) ?? order.createdAt;
  const confirmedAt =
    findHistoryTime(["paid"]) ??
    (order.payment?.method === "cod" &&
    ["packed", "shipped", "delivered"].includes(order.status)
      ? findHistoryTime(["packed"])
      : null);
  const packedAt = findHistoryTime(["packed"]);
  const shipmentCreatedAt =
    findScanTime(["order created", "new", "manifest"]) ??
    (order.shipment?.status ? trackingData?.shipment?.lastSyncedAt ?? null : null);
  const awbAssignedAt =
    findScanTime(["awb assigned", "awb"]) ??
    (order.shipment?.awbCode || order.tracking?.trackingNumber
      ? trackingData?.shipment?.lastSyncedAt ?? null
      : null);
  const pickupScheduledAt = findScanTime(["pickup scheduled", "out for pickup"]);
  const pickedUpAt =
    findScanTime(["picked up", "shipped", "dispatched"]) ?? findHistoryTime(["shipped"]);
  const inTransitAt =
    findScanTime(["in transit"]) ??
    (shipmentStatusRaw.includes("in transit") ? trackingData?.shipment?.lastSyncedAt ?? null : null);
  const destinationHubAt = findScanTime(["reached destination hub", "destination hub", "reached"]);
  const outForDeliveryAt =
    findScanTime(["out for delivery"]) ??
    (shipmentStatusRaw.includes("out for delivery")
      ? trackingData?.shipment?.lastSyncedAt ?? null
      : null);
  const deliveredAt =
    findHistoryTime(["delivered"]) ?? findScanTime(["delivered"]);

  const isPlaced = Boolean(placedAt);
  const isConfirmed =
    Boolean(confirmedAt) ||
    order.payment?.status === "paid" ||
    ["paid", "packed", "shipped", "delivered"].includes(order.status);
  const isProcessing =
    Boolean(packedAt) || ["packed", "shipped", "delivered"].includes(order.status);
  const isShipmentCreated =
    Boolean(shipmentCreatedAt) ||
    Boolean(order.shipment?.status) ||
    Boolean(order.shipment?.awbCode) ||
    ["shipped", "delivered"].includes(order.status);
  const isAwbAssigned =
    Boolean(order.shipment?.awbCode || order.tracking?.trackingNumber) ||
    Boolean(awbAssignedAt) ||
    ["shipped", "delivered"].includes(order.status);
  const isPickupScheduled =
    Boolean(pickupScheduledAt) ||
    shipmentStatusRaw.includes("pickup scheduled") ||
    Boolean(pickedUpAt) ||
    ["shipped", "delivered"].includes(order.status);
  const isPickedUp =
    Boolean(pickedUpAt) || ["shipped", "delivered"].includes(order.status);
  const isInTransit =
    Boolean(inTransitAt) ||
    shipmentStatusRaw.includes("in transit") ||
    Boolean(destinationHubAt) ||
    Boolean(outForDeliveryAt) ||
    order.status === "delivered";
  const isDestinationHub =
    Boolean(destinationHubAt) ||
    shipmentStatusRaw.includes("destination hub") ||
    Boolean(outForDeliveryAt) ||
    order.status === "delivered";
  const isOutForDelivery =
    Boolean(outForDeliveryAt) ||
    shipmentStatusRaw.includes("out for delivery") ||
    order.status === "delivered";
  const isDelivered = order.status === "delivered" || Boolean(deliveredAt);

  const steps: TrackingTimelineStep[] = [
    {
      key: "confirmed",
      label: "Order Confirmed",
      completed: isConfirmed || isPlaced,
      current: !isProcessing && !isShipmentCreated,
      timestamp: confirmedAt ?? placedAt,
    },
    {
      key: "shipment_created",
      label: "Shipment Created",
      completed: isShipmentCreated,
      current: isShipmentCreated && !isAwbAssigned && !isPickedUp,
      timestamp: shipmentCreatedAt ?? packedAt,
    },
    {
      key: "awb_assigned",
      label: "AWB Assigned",
      completed: isAwbAssigned,
      current: isAwbAssigned && !isPickupScheduled && !isPickedUp,
      timestamp: awbAssignedAt,
    },
    {
      key: "pickup_scheduled",
      label: "Pickup Scheduled",
      completed: isPickupScheduled,
      current: isPickupScheduled && !isPickedUp,
      timestamp: pickupScheduledAt,
    },
    {
      key: "picked_up",
      label: "Picked Up",
      completed: isPickedUp,
      current: isPickedUp && !isInTransit && !isDelivered,
      timestamp: pickedUpAt,
    },
    {
      key: "in_transit",
      label: "In Transit",
      completed: isInTransit,
      current: isInTransit && !isDestinationHub && !isOutForDelivery && !isDelivered,
      timestamp: inTransitAt,
    },
    {
      key: "destination_hub",
      label: "Reached Destination Hub",
      completed: isDestinationHub,
      current: isDestinationHub && !isOutForDelivery && !isDelivered,
      timestamp: destinationHubAt,
    },
    {
      key: "out_for_delivery",
      label: "Out for Delivery",
      completed: isOutForDelivery,
      current: isOutForDelivery && !isDelivered,
      timestamp: outForDeliveryAt,
    },
    {
      key: "delivered",
      label: "Delivered",
      completed: isDelivered,
      current: isDelivered,
      timestamp: deliveredAt,
    },
  ];

  // Append real provider exception / RTO statuses if observed
  if (shipmentStatusRaw.includes("rto delivered")) {
    steps.push({
      key: "rto_delivered",
      label: "RTO Delivered",
      completed: true,
      current: true,
      timestamp: findScanTime(["rto delivered"]) ?? trackingData?.shipment?.lastSyncedAt ?? null,
    });
  } else if (shipmentStatusRaw.includes("rto in transit")) {
    steps.push({
      key: "rto_in_transit",
      label: "RTO In Transit",
      completed: true,
      current: true,
      timestamp: findScanTime(["rto in transit"]) ?? trackingData?.shipment?.lastSyncedAt ?? null,
    });
  } else if (shipmentStatusRaw.includes("rto")) {
    steps.push({
      key: "rto_initiated",
      label: "RTO Initiated",
      completed: true,
      current: true,
      timestamp: findScanTime(["rto"]) ?? trackingData?.shipment?.lastSyncedAt ?? null,
    });
  } else if (shipmentStatusRaw.includes("undelivered") || shipmentStatusRaw.includes("attempt failed")) {
    steps.push({
      key: "delivery_attempt_failed",
      label: "Delivery Attempt Failed",
      completed: true,
      current: true,
      timestamp: findScanTime(["undelivered", "failed"]) ?? trackingData?.shipment?.lastSyncedAt ?? null,
    });
  } else if (shipmentStatusRaw.includes("pickup exception")) {
    steps.push({
      key: "pickup_exception",
      label: "Pickup Exception",
      completed: true,
      current: true,
      timestamp: findScanTime(["pickup exception"]) ?? trackingData?.shipment?.lastSyncedAt ?? null,
    });
  }

  if (order.status === "cancelled" || shipmentStatusRaw === "cancelled") {
    const cancelledAt = findHistoryTime(["cancelled"]);
    return [
      steps[0]!,
      {
        key: "cancelled",
        label: "Cancelled",
        completed: true,
        current: true,
        timestamp: cancelledAt,
      },
    ];
  }

  return steps;
}
