export interface DashboardDailyBucket {
  date: string;
  label: string;
  orders: number;
  revenuePaise: number;
}

export interface LowStockVariantRow {
  productId: string;
  name: string;
  sku: string;
  colourName: string;
  stockQty: number;
}

export interface LatestOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  totalPaise: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
}

export interface TopFabricRow {
  productId: string;
  name: string;
  unit: string;
  quantitySold: number;
  revenuePaise: number;
}

export interface AdminDashboardSummary {
  today: {
    orders: number;
    revenuePaise: number;
  };
  last7Days: {
    orders: number;
    revenuePaise: number;
    dailySeries: DashboardDailyBucket[];
  };
  last30Days: {
    orders: number;
    revenuePaise: number;
    dailySeries: DashboardDailyBucket[];
  };
  pendingOrdersCount: number;
  orderStatusCounts: Record<OrderStatus, number>;
  lowStockThreshold: number;
  lowStockProducts: LowStockVariantRow[];
  latestOrders: LatestOrderRow[];
  topSellingFabrics: TopFabricRow[];
}

export type AuditEntityType =
  | "auth"
  | "product"
  | "category"
  | "collection"
  | "inventory"
  | "order"
  | "customer"
  | "coupon"
  | "banner"
  | "content"
  | "settings";

export interface AuditLogItem {
  id: string;
  admin: {
    id: string;
    name: string;
    email: string;
  } | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
  createdAt: string;
}

export interface AuditLogQueryParams {
  page?: number;
  limit?: number;
  entityType?: string;
  action?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedAuditLogsResponse {
  items: AuditLogItem[];
  pagination: PaginationMeta;
}

export interface AdminStoredImage {
  url: string;
  publicId: string;
}

export interface AdminCategory {
  _id: string;
  name: string;
  slug: string;
  image?: AdminStoredImage | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface AdminCollection {
  _id: string;
  name: string;
  slug: string;
  description: string;
  banner?: AdminStoredImage | null;
  isActive: boolean;
  createdAt: string;
}

export type WorkType = "Printed" | "Embroidered" | "Woven" | "Plain" | "Handwork";
export type SaleUnit = "metre" | "piece" | "set";

export interface AdminProductVariant {
  _id?: string;
  colourName: string;
  colourHex: string;
  sku: string;
  stockQty: number;
  images: AdminStoredImage[];
}

export interface AdminProduct {
  _id: string;
  name: string;
  slug: string;
  description: string;
  category: { _id: string; name: string; slug: string } | string;
  collections: Array<{ _id: string; name: string; slug: string } | string>;
  workType: WorkType;
  composition: string;
  width: string;
  care: string;
  origin: string;
  saleUnit: SaleUnit;
  minOrderQty: number;
  orderStep: number;
  pricePaise: number;
  mrpPaise?: number | null;
  gstPercent: number;
  sku: string;
  variants: AdminProductVariant[];
  tags: string[];
  isActive: boolean;
  isFeatured: boolean;
  isArchived: boolean;
  createdAt: string;
}

export interface ProductListQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  status?: "all" | "active" | "hidden" | "archived";
  stock?: "all" | "low" | "out";
}

export interface PaginatedProductsResponse {
  items: AdminProduct[];
  lowStockThreshold: number;
  pagination: PaginationMeta;
}

export interface AdminInventoryRow {
  productId: string;
  productName: string;
  productSlug: string;
  saleUnit: string;
  isActive: boolean;
  variantId: string;
  colourName: string;
  colourHex: string;
  sku: string;
  stockQty: number;
}

export interface PaginatedInventoryResponse {
  items: AdminInventoryRow[];
  lowStockThreshold: number;
  pagination: PaginationMeta;
}

export interface ProductPayload {
  name: string;
  slug?: string;
  description: string;
  category: string;
  collections: string[];
  workType: WorkType;
  composition: string;
  width: string;
  care: string;
  origin: string;
  saleUnit: SaleUnit;
  minOrderQty: number;
  orderStep: number;
  pricePaise: number;
  mrpPaise?: number | null;
  gstPercent: number;
  sku: string;
  variants: AdminProductVariant[];
  tags: string[];
  isActive: boolean;
  isFeatured: boolean;
}

export type OrderStatus =
  | "created"
  | "paid"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "return_requested"
  | "returned";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "verification_pending"
  | "paid"
  | "failed"
  | "cancelled"
  | "refund_initiated"
  | "refunded"
  | "partially_refunded";

export interface AdminOrderItem {
  productId: string;
  variantId: string;
  name: string;
  colour: string;
  image: string;
  unit: SaleUnit;
  quantity: number;
  unitPricePaise: number;
  linePaise: number;
}

export interface AdminOrder {
  _id: string;
  orderNumber: string;
  userId: { _id: string; name: string; email: string } | string;
  items: AdminOrderItem[];
  shippingAddress: {
    fullName: string;
    phone: string;
    line1: string;
    line2?: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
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
    status: PaymentStatus;
    currency?: string;
    gatewayOrderId?: string;
    gatewayPaymentId?: string;
    paidAt?: string | null;
    failureReason?: string;
    refundedPaise: number;
    lastRefundId?: string;
    lastRefundStatus?: string;
  };
  status: OrderStatus;
  statusHistory: Array<{
    status: OrderStatus;
    note: string;
    adminId?: { _id: string; name: string; email: string } | string | null;
    at: string;
  }>;
  tracking: {
    courier: string;
    trackingNumber: string;
    trackingUrl: string;
  };
  shipment?: {
    provider?: string;
    shiprocketOrderId?: string;
    shipmentId?: string;
    awbCode?: string;
    courierName?: string;
    status?: string;
    trackingUrl?: string;
    labelUrl?: string;
    manifestUrl?: string;
    cancelledAt?: string | null;
    lastSyncedAt?: string | null;
    lastError?: string;
  };
  notes: string;
  createdAt: string;
}

export interface OrderListQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: OrderStatus | "";
  paymentStatus?: PaymentStatus | "";
  from?: string;
  to?: string;
}

export interface PaginatedOrdersResponse {
  items: AdminOrder[];
  pagination: PaginationMeta;
}

export interface AdminCustomer {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
  createdAt: string;
  orderCount?: number;
  totalSpentPaise?: number;
}

export interface PaginatedCustomersResponse {
  items: AdminCustomer[];
  pagination: PaginationMeta;
}

export interface AdminCustomerDetailResponse {
  customer: AdminCustomer;
  orders: AdminOrder[];
  totalSpentPaise: number;
  ordersCount: number;
}

export type CouponType = "percent" | "flat";

export interface AdminCoupon {
  _id: string;
  code: string;
  type: CouponType;
  value: number;
  maxDiscountPaise?: number;
  minOrderPaise: number;
  startsAt?: string;
  endsAt?: string;
  usageLimit?: number;
  perUserLimit?: number;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type SaleDiscountType = "percentage" | "fixed";
export type SaleTargetType = "products" | "categories" | "collections" | "all";
export type SaleCampaignStatus =
  | "draft"
  | "scheduled"
  | "active"
  | "expired"
  | "inactive";

export interface AdminSaleCampaign {
  _id: string;
  name: string;
  description: string;
  discountType: SaleDiscountType;
  discountValue: number;
  targetType: SaleTargetType;
  productIds: string[];
  categoryIds: string[];
  collectionIds: string[];
  startsAt: string;
  endsAt: string;
  status: SaleCampaignStatus;
  effectiveStatus: SaleCampaignStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SaleCampaignPayload {
  name: string;
  description?: string;
  discountType: SaleDiscountType;
  discountValue: number;
  targetType: SaleTargetType;
  productIds?: string[];
  categoryIds?: string[];
  collectionIds?: string[];
  startsAt: string;
  endsAt: string;
  status: "draft" | "scheduled" | "active" | "inactive";
}

export interface PaginatedSaleCampaignsResponse {
  items: AdminSaleCampaign[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SaleCampaignAffectedProduct {
  _id: string;
  name: string;
  sku: string;
  slug: string;
  saleUnit: SaleUnit;
  originalPricePaise: number;
  salePricePaise: number;
  discountAmountPaise: number;
  savingsPercent: number;
}

export interface PaginatedCouponsResponse {
  items: AdminCoupon[];
  pagination: PaginationMeta;
}

export type BannerPlacement = "hero" | "strip";

export interface AdminBanner {
  _id: string;
  image?: { url: string; publicId: string } | null;
  title: string;
  subtitle?: string;
  link?: string;
  placement: BannerPlacement;
  sortOrder: number;
  isActive: boolean;
  startsAt?: string;
  endsAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminContentSectionType =
  | "heading"
  | "rich_text"
  | "image"
  | "image_text"
  | "text_image"
  | "list"
  | "highlight";

export interface AdminContentSection {
  id: string;
  type: AdminContentSectionType;
  heading?: string;
  body?: string;
  image?: { url: string; publicId: string; alt?: string } | null;
  items?: string[];
  order: number;
}

export interface AdminContentPage {
  _id: string;
  slug: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  body: string;
  sections?: AdminContentSection[];
  displayOrder?: number;
  isPublished: boolean;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const ADMIN_FAQ_CATEGORIES = [
  "Ordering & Shopping",
  "Fabric & Cut Guide",
  "Payments",
  "Shipping & Dispatch",
  "Returns & Exchanges",
  "Orders & Tracking",
] as const;

export type AdminFaqCategory = string;

export interface AdminFaq {
  _id: string;
  question: string;
  answer: string;
  category?: AdminFaqCategory;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ContactInquiryStatus = "new" | "in_progress" | "resolved";

export interface AdminContactInquiry {
  _id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: ContactInquiryStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SocialLinks {
  instagram: string;
  facebook: string;
  pinterest: string;
  youtube: string;
}

export interface AdminStoreSettings {
  _id: string;
  storeName: string;
  supportEmail: string;
  whatsappNumber: string;
  supportHours: string;
  shippingProvider?: string;
  baseCourierCostPaise?: number;
  shippingFlatRatePaise: number;
  freeShippingAbovePaise: number;
  platformFeePaise?: number;
  codChargesStatus?: "pending_verification" | "verified";
  gstNumber: string;
  lowStockThreshold: number;
  announcementText: string;
  socialLinks: SocialLinks;
  updatedAt: string;
}

export interface AdminAccountProfile {
  name: string;
  email: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  role: "user" | "admin";
  lastPasswordChangedAt: string | null;
  createdAt: string;
}
