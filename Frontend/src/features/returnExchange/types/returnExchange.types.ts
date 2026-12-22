export type ReturnExchangeType = "RETURN" | "EXCHANGE";

export interface ReturnExchangePolicySection {
  key: string;
  title: string;
  body: string;
}

export interface ReturnExchangePolicyFaq {
  question: string;
  answer: string;
}

export interface PublicReturnExchangePolicy {
  isPublished: boolean;
  returnWindowDays: number | null;
  exchangeWindowDays: number | null;
  conditionRequirements: string;
  returnShippingResponsibility: string;
  refundRules: string;
  exchangeRules: string;
  codRefundRules: string;
  policySections: ReturnExchangePolicySection[];
  faqs: ReturnExchangePolicyFaq[];
}

export interface AdminReturnExchangePolicy extends PublicReturnExchangePolicy {
  eligibleCategoryIds: string[];
  nonReturnableCategoryIds: string[];
  nonReturnableProductIds: string[];
  returnWarehouse: {
    name: string;
    phone: string;
    email: string;
    addressLine1: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };
  defaultPackage: {
    weightKg: number;
    lengthCm: number;
    breadthCm: number;
    heightCm: number;
  };
}

export interface EligibleOrderItem {
  productId: string;
  variantId: string;
  name: string;
  colour: string;
  image: string;
  unit: "metre" | "piece";
  orderedQuantity: number;
  remainingQuantity: number;
  unitPricePaise: number;
  eligibleForReturn: boolean;
  eligibleForExchange: boolean;
  availableExchangeVariants: Array<{
    variantId: string;
    colourName: string;
    sku: string;
    stockQty: number;
  }>;
}

export interface EligibleOrder {
  orderId: string;
  orderNumber: string;
  deliveredAt: string;
  paymentMethod: string;
  totalPaise: number;
  returnWindowOpen: boolean;
  exchangeWindowOpen: boolean;
  items: EligibleOrderItem[];
}

export interface ReturnExchangeRequestRecord {
  _id: string;
  requestId: string;
  customer:
    | string
    | { _id: string; name?: string; email?: string; phone?: string };
  originalOrder:
    | string
    | {
        _id: string;
        orderNumber: string;
        totalPaise: number;
        payment?: { method?: string; status?: string };
      };
  items: Array<{
    productId: string;
    variantId: string;
    name: string;
    colour: string;
    unit: "metre" | "piece";
    quantity: number;
    unitPricePaise: number;
    linePaise: number;
    image: string;
  }>;
  requestType: ReturnExchangeType;
  reason: string;
  description: string;
  images: Array<{ url: string; publicId: string }>;
  exchangeVariant?: {
    variantId: string;
    colourName: string;
    sku: string;
  } | null;
  internalStatus: string;
  shipmentStatus: string;
  refundStatus: string;
  inspectionStatus: "PENDING" | "PASSED" | "FAILED";
  inspectionNotes: string;
  shiprocketReturnOrderId: string;
  shiprocketReturnShipmentId: string;
  returnAwb: string;
  returnCourier: string;
  returnPickupStatus: string;
  returnTrackingUrl: string;
  lastSyncedAt: string | null;
  lastProviderError: string;
  retryCount: number;
  exchangeShiprocketOrderId: string;
  exchangeShipmentId: string;
  exchangeAwb: string;
  exchangeCourier: string;
  exchangeTrackingUrl: string;
  exchangeShipmentStatus: string;
  refundAmountPaise: number;
  razorpayRefundId: string;
  adminNotes: Array<{ note: string; adminId: string; at: string }>;
  statusHistory: Array<{
    status: string;
    note: string;
    actorType: string;
    at: string;
  }>;
  requestedAt: string;
  createdAt: string;
}

export interface AdminReturnExchangeStats {
  total: number;
  pendingReview: number;
  approved: number;
  reversePickupPending: number;
  itemsReceived: number;
  refundPending: number;
  exchangePending: number;
  completed: number;
}
