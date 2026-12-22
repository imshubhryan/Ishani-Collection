export type AddressLabel = "Home" | "Work" | "Other";

export interface CustomerAddress {
  _id: string;
  fullName: string;
  phone: string;
  houseNumber?: string;
  street?: string;
  locality?: string;
  postOffice?: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  district?: string;
  state: string;
  pincode: string;
  country?: string;
  label: AddressLabel;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AddressPayload {
  fullName: string;
  phone: string;
  houseNumber?: string;
  street?: string;
  locality?: string;
  postOffice?: string;
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  district?: string;
  state: string;
  pincode: string;
  country?: string;
  label: AddressLabel;
  isDefault?: boolean;
}

export type CustomerOrderFilterStatus =
  | "all"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export interface CustomerOrderItem {
  productId: string;
  variantId: string;
  name: string;
  colour: string;
  image?: string;
  unit: string;
  quantity: number;
  unitPricePaise: number;
  originalUnitPricePaise?: number;
  discountPerUnitPaise?: number;
  linePaise: number;
  saleCampaignName?: string | null;
}

export interface CustomerShipmentHistoryEntry {
  status: string;
  location?: string;
  activity?: string;
  at: string;
}

export interface CustomerOrderShipment {
  provider?: string;
  awbCode?: string;
  courierName?: string;
  status?: string;
  trackingUrl?: string;
  estimatedDeliveryDate?: string;
  lastSyncedAt?: string | null;
  shipmentStatusHistory?: CustomerShipmentHistoryEntry[];
}

export interface CustomerOrderTracking {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  createdAt: string;
  shippingProvider: string;
  tracking: {
    courier: string;
    trackingNumber: string;
    trackingUrl: string;
  };
  shipment: CustomerOrderShipment;
  statusHistory: Array<{
    status: string;
    note: string;
    at: string;
  }>;
}

export interface CustomerOrder {
  _id: string;
  orderNumber: string;
  status: string;
  items: CustomerOrderItem[];
  shippingAddress: {
    fullName?: string;
    phone?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  subtotalPaise: number;
  shippingPaise: number;
  codCalculationBasePaise?: number;
  codChargePaise?: number;
  platformFeePaise?: number;
  shippingProvider?: string;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  couponCode?: string | null;
  payment: {
    method: string;
    status: string;
    currency?: string;
    gatewayOrderId?: string;
    gatewayPaymentId?: string;
    paidAt?: string | null;
    failureReason?: string;
    refundedPaise?: number;
    lastRefundId?: string;
    lastRefundStatus?: string;
  };
  tracking?: {
    courier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
  };
  shipment?: CustomerOrderShipment;
  statusHistory?: Array<{
    status: string;
    note: string;
    at: string;
  }>;
  createdAt: string;
}

export interface CustomerWishlistItem {
  _id: string;
  addedAt: string;
  variantId?: string | null;
  productId: {
    _id: string;
    name: string;
    slug: string;
    saleUnit: string;
    minOrderQty: number;
    orderStep: number;
    pricePaise: number;
    mrpPaise?: number;
    variants?: Array<{
      _id: string;
      colourName: string;
      images?: Array<{ url: string }>;
    }>;
  };
}

export interface CustomerSession {
  id: string;
  device: string;
  userAgent: string;
  ip: string;
  lastUsedAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}
