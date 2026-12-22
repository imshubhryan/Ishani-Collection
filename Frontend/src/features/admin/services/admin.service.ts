import { apiRequest, apiUpload } from "../../shared/api/apiClient";
import { notifySaleCampaignsChanged } from "../../shared/api/publicProducts.service";
import type {
  AdminAccountProfile,
  AdminBanner,
  AdminCategory,
  AdminCollection,
  AdminContactInquiry,
  AdminContentPage,
  AdminContentSection,
  AdminCoupon,
  AdminCustomer,
  AdminCustomerDetailResponse,
  AdminDashboardSummary,
  AdminFaq,
  AdminFaqCategory,
  ContactInquiryStatus,
  AdminOrder,
  AdminProduct,
  AdminSaleCampaign,
  AdminStoreSettings,
  AdminStoredImage,
  AuditLogQueryParams,
  BannerPlacement,
  CouponType,
  OrderListQueryParams,
  OrderStatus,
  PaginatedAuditLogsResponse,
  PaginatedCouponsResponse,
  PaginatedCustomersResponse,
  PaginatedInventoryResponse,
  PaginatedOrdersResponse,
  PaginatedProductsResponse,
  PaginatedSaleCampaignsResponse,
  ProductListQueryParams,
  ProductPayload,
  SaleCampaignAffectedProduct,
  SaleCampaignPayload,
  SaleCampaignStatus,
  SocialLinks,
} from "../types/admin.types";

const toQueryString = (params: Record<string, string | number | undefined>): string => {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      qs.set(key, String(value));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
};

export const adminService = {
  getDashboard(): Promise<AdminDashboardSummary> {
    return apiRequest<AdminDashboardSummary>("/api/admin/dashboard");
  },

  getAuditLogs(
    params: AuditLogQueryParams
  ): Promise<PaginatedAuditLogsResponse> {
    return apiRequest<PaginatedAuditLogsResponse>(
      `/api/admin/audit-logs${toQueryString({ ...params })}`
    );
  },

  // Categories
  getCategories(): Promise<{ items: AdminCategory[] }> {
    return apiRequest<{ items: AdminCategory[] }>("/api/admin/categories");
  },

  createCategory(body: {
    name: string;
    slug?: string;
    image?: AdminStoredImage | null;
    isActive?: boolean;
    sortOrder?: number;
  }): Promise<{ category: AdminCategory }> {
    return apiRequest<{ category: AdminCategory }>("/api/admin/categories", {
      method: "POST",
      body,
    });
  },

  updateCategory(
    id: string,
    body: Partial<{
      name: string;
      slug: string;
      image: AdminStoredImage | null;
      isActive: boolean;
      sortOrder: number;
    }>
  ): Promise<{ category: AdminCategory }> {
    return apiRequest<{ category: AdminCategory }>(`/api/admin/categories/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteCategory(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/admin/categories/${id}`, {
      method: "DELETE",
    });
  },

  // Collections
  getCollections(): Promise<{ items: AdminCollection[] }> {
    return apiRequest<{ items: AdminCollection[] }>("/api/admin/collections");
  },

  createCollection(body: {
    name: string;
    slug?: string;
    description?: string;
    banner?: AdminStoredImage | null;
    isActive?: boolean;
  }): Promise<{ collection: AdminCollection }> {
    return apiRequest<{ collection: AdminCollection }>("/api/admin/collections", {
      method: "POST",
      body,
    });
  },

  updateCollection(
    id: string,
    body: Partial<{
      name: string;
      slug: string;
      description: string;
      banner: AdminStoredImage | null;
      isActive: boolean;
    }>
  ): Promise<{ collection: AdminCollection }> {
    return apiRequest<{ collection: AdminCollection }>(
      `/api/admin/collections/${id}`,
      {
        method: "PATCH",
        body,
      }
    );
  },

  deleteCollection(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/admin/collections/${id}`, {
      method: "DELETE",
    });
  },

  // Products
  getProducts(
    params: ProductListQueryParams
  ): Promise<PaginatedProductsResponse> {
    return apiRequest<PaginatedProductsResponse>(
      `/api/admin/products${toQueryString({ ...params })}`
    );
  },

  getProduct(id: string): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(`/api/admin/products/${id}`);
  },

  createProduct(body: ProductPayload): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>("/api/admin/products", {
      method: "POST",
      body,
    });
  },

  updateProduct(
    id: string,
    body: Partial<ProductPayload>
  ): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(`/api/admin/products/${id}`, {
      method: "PATCH",
      body,
    });
  },

  toggleProductVisibility(
    id: string,
    isActive: boolean
  ): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(
      `/api/admin/products/${id}/visibility`,
      {
        method: "PATCH",
        body: { isActive },
      }
    );
  },

  archiveProduct(id: string): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(
      `/api/admin/products/${id}/archive`,
      {
        method: "PATCH",
      }
    );
  },

  deleteProduct(id: string): Promise<{
    product: AdminProduct;
    archived: boolean;
    orderReferenceCount: number;
    message: string;
  }> {
    return apiRequest<{
      product: AdminProduct;
      archived: boolean;
      orderReferenceCount: number;
      message: string;
    }>(`/api/admin/products/${id}`, {
      method: "DELETE",
    });
  },

  restoreProduct(id: string): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(
      `/api/admin/products/${id}/restore`,
      {
        method: "PATCH",
      }
    );
  },

  duplicateProduct(id: string): Promise<{ product: AdminProduct }> {
    return apiRequest<{ product: AdminProduct }>(
      `/api/admin/products/${id}/duplicate`,
      {
        method: "POST",
      }
    );
  },

  bulkProductAction(body: {
    ids: string[];
    action: "hide" | "show" | "change_category";
    categoryId?: string;
  }): Promise<{ modifiedCount: number }> {
    return apiRequest<{ modifiedCount: number }>("/api/admin/products/bulk", {
      method: "POST",
      body,
    });
  },

  // Inventory
  getInventory(params: {
    page?: number;
    limit?: number;
    search?: string;
    stock?: "all" | "low" | "out";
  }): Promise<PaginatedInventoryResponse> {
    return apiRequest<PaginatedInventoryResponse>(
      `/api/admin/inventory${toQueryString({ ...params })}`
    );
  },

  updateStock(body: {
    productId: string;
    variantId: string;
    stockQty: number;
  }): Promise<{ productId: string; variantId: string; stockQty: number }> {
    return apiRequest<{ productId: string; variantId: string; stockQty: number }>(
      "/api/admin/inventory/stock",
      {
        method: "PATCH",
        body,
      }
    );
  },

  updateLowStockThreshold(
    lowStockThreshold: number
  ): Promise<{ lowStockThreshold: number }> {
    return apiRequest<{ lowStockThreshold: number }>(
      "/api/admin/inventory/threshold",
      {
        method: "PATCH",
        body: { lowStockThreshold },
      }
    );
  },

  uploadImages(
    files: File[],
    onProgress?: (percent: number) => void
  ): Promise<{ images: AdminStoredImage[] }> {
    const formData = new FormData();
    for (const file of files) {
      formData.append("images", file);
    }
    return apiUpload<{ images: AdminStoredImage[] }>(
      "/api/admin/uploads/images",
      formData,
      onProgress
    );
  },

  // Orders
  getOrders(params: OrderListQueryParams): Promise<PaginatedOrdersResponse> {
    return apiRequest<PaginatedOrdersResponse>(
      `/api/admin/orders${toQueryString({ ...params })}`
    );
  },

  getShipments(params: {
    page?: number;
    limit?: number;
    bucket?: "all" | "delayed" | "failed" | "rto";
    status?: string;
    courier?: string;
    awb?: string;
    orderNumber?: string;
    from?: string;
    to?: string;
  }): Promise<PaginatedOrdersResponse> {
    return apiRequest<PaginatedOrdersResponse>(
      `/api/admin/shipments${toQueryString({ ...params })}`
    );
  },

  getOrdersExportUrl(params: OrderListQueryParams): string {
    return `/api/admin/orders/export${toQueryString({ ...params, page: undefined, limit: undefined })}`;
  },

  getOrder(id: string): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}`);
  },

  updateOrderStatus(
    id: string,
    body: { status: OrderStatus; note?: string }
  ): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}/status`, {
      method: "PATCH",
      body,
    });
  },

  updateOrderTracking(
    id: string,
    body: { courier: string; trackingNumber: string; trackingUrl: string }
  ): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}/tracking`, {
      method: "PATCH",
      body,
    });
  },

  updateOrderNotes(
    id: string,
    notes: string
  ): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}/notes`, {
      method: "PATCH",
      body: { notes },
    });
  },

  refundOrder(
    id: string,
    body: { amountPaise: number; reason: string }
  ): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}/refund`, {
      method: "POST",
      body,
    });
  },

  collectCodPayment(id: string, note = ""): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(`/api/admin/orders/${id}/cod-collect`, {
      method: "POST",
      body: { note },
    });
  },

  createShiprocketShipment(
    id: string
  ): Promise<{ order: AdminOrder; created: boolean }> {
    return apiRequest<{ order: AdminOrder; created: boolean }>(
      `/api/admin/orders/${id}/shiprocket`,
      { method: "POST", body: {} }
    );
  },

  syncShiprocketTracking(id: string): Promise<{ order: AdminOrder }> {
    return apiRequest<{ order: AdminOrder }>(
      `/api/admin/orders/${id}/shiprocket/sync`,
      { method: "POST", body: {} }
    );
  },

  assignShiprocketAwb(
    id: string,
    courierId?: number
  ): Promise<{ order: AdminOrder; created: boolean }> {
    return apiRequest<{ order: AdminOrder; created: boolean }>(
      `/api/admin/orders/${id}/shiprocket/awb`,
      { method: "POST", body: courierId ? { courierId } : {} }
    );
  },

  generateShiprocketLabel(
    id: string
  ): Promise<{ order: AdminOrder; labelUrl: string; created: boolean }> {
    return apiRequest<{ order: AdminOrder; labelUrl: string; created: boolean }>(
      `/api/admin/orders/${id}/shiprocket/label`,
      { method: "POST", body: {} }
    );
  },

  generateShiprocketManifest(
    id: string
  ): Promise<{ order: AdminOrder; manifestUrl: string; created: boolean }> {
    return apiRequest<{ order: AdminOrder; manifestUrl: string; created: boolean }>(
      `/api/admin/orders/${id}/shiprocket/manifest`,
      { method: "POST", body: {} }
    );
  },

  cancelShiprocketShipment(
    id: string
  ): Promise<{ order: AdminOrder; cancelled: boolean }> {
    return apiRequest<{ order: AdminOrder; cancelled: boolean }>(
      `/api/admin/orders/${id}/shiprocket/cancel`,
      { method: "POST", body: {} }
    );
  },

  getCustomers(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: "all" | "active" | "blocked";
  }): Promise<PaginatedCustomersResponse> {
    const qs = toQueryString({
      page: params.page,
      limit: params.limit,
      search: params.search,
      status: params.status,
    });
    return apiRequest<PaginatedCustomersResponse>(`/api/admin/customers${qs}`);
  },

  getCustomer(id: string): Promise<AdminCustomerDetailResponse> {
    return apiRequest<AdminCustomerDetailResponse>(`/api/admin/customers/${id}`);
  },

  setCustomerBlock(
    id: string,
    isActive: boolean
  ): Promise<{ customer: AdminCustomer }> {
    return apiRequest<{ customer: AdminCustomer }>(`/api/admin/customers/${id}/block`, {
      method: "PATCH",
      body: { isActive },
    });
  },

  getCoupons(params: {
    page?: number;
    limit?: number;
    search?: string;
    isActive?: "true" | "false" | "";
  }): Promise<PaginatedCouponsResponse> {
    const qs = toQueryString({
      page: params.page,
      limit: params.limit,
      search: params.search,
      isActive: params.isActive,
    });
    return apiRequest<PaginatedCouponsResponse>(`/api/admin/coupons${qs}`);
  },

  createCoupon(body: {
    code: string;
    type: CouponType;
    value: number;
    maxDiscountPaise?: number | null;
    minOrderPaise: number;
    startsAt?: string | null;
    endsAt?: string | null;
    usageLimit?: number | null;
    perUserLimit?: number | null;
    isActive: boolean;
  }): Promise<{ coupon: AdminCoupon }> {
    return apiRequest<{ coupon: AdminCoupon }>("/api/admin/coupons", {
      method: "POST",
      body,
    });
  },

  updateCoupon(
    id: string,
    body: Partial<{
      code: string;
      type: CouponType;
      value: number;
      maxDiscountPaise: number | null;
      minOrderPaise: number;
      startsAt: string | null;
      endsAt: string | null;
      usageLimit: number | null;
      perUserLimit: number | null;
      isActive: boolean;
    }>
  ): Promise<{ coupon: AdminCoupon }> {
    return apiRequest<{ coupon: AdminCoupon }>(`/api/admin/coupons/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteCoupon(id: string): Promise<{
    action: "deleted" | "disabled";
    coupon: AdminCoupon | null;
    message: string;
  }> {
    return apiRequest<{
      action: "deleted" | "disabled";
      coupon: AdminCoupon | null;
      message: string;
    }>(`/api/admin/coupons/${id}`, {
      method: "DELETE",
    });
  },

  getBanners(): Promise<{ items: AdminBanner[] }> {
    return apiRequest<{ items: AdminBanner[] }>("/api/admin/banners");
  },

  createBanner(body: {
    image?: { url: string; publicId: string } | null;
    title: string;
    subtitle?: string;
    link?: string;
    placement: BannerPlacement;
    sortOrder: number;
    isActive: boolean;
    startsAt?: string | null;
    endsAt?: string | null;
  }): Promise<{ banner: AdminBanner }> {
    return apiRequest<{ banner: AdminBanner }>("/api/admin/banners", {
      method: "POST",
      body,
    });
  },

  updateBanner(
    id: string,
    body: Partial<{
      image: { url: string; publicId: string } | null;
      title: string;
      subtitle: string;
      link: string;
      placement: BannerPlacement;
      sortOrder: number;
      isActive: boolean;
      startsAt: string | null;
      endsAt: string | null;
    }>
  ): Promise<{ banner: AdminBanner }> {
    return apiRequest<{ banner: AdminBanner }>(`/api/admin/banners/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteBanner(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/admin/banners/${id}`, {
      method: "DELETE",
    });
  },

  // Sale Campaigns
  getSaleCampaigns(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: SaleCampaignStatus | "";
  }): Promise<PaginatedSaleCampaignsResponse> {
    const qs = toQueryString({
      page: params.page,
      limit: params.limit,
      search: params.search,
      status: params.status || undefined,
    });
    return apiRequest<PaginatedSaleCampaignsResponse>(`/api/admin/sale-campaigns${qs}`);
  },

  getSaleCampaign(id: string): Promise<{ campaign: AdminSaleCampaign }> {
    return apiRequest<{ campaign: AdminSaleCampaign }>(`/api/admin/sale-campaigns/${id}`);
  },

  async createSaleCampaign(body: SaleCampaignPayload): Promise<{ campaign: AdminSaleCampaign }> {
    const res = await apiRequest<{ campaign: AdminSaleCampaign }>("/api/admin/sale-campaigns", {
      method: "POST",
      body,
    });
    notifySaleCampaignsChanged();
    return res;
  },

  async updateSaleCampaign(
    id: string,
    body: Partial<SaleCampaignPayload>
  ): Promise<{ campaign: AdminSaleCampaign }> {
    const res = await apiRequest<{ campaign: AdminSaleCampaign }>(`/api/admin/sale-campaigns/${id}`, {
      method: "PATCH",
      body,
    });
    notifySaleCampaignsChanged();
    return res;
  },

  async updateSaleCampaignStatus(
    id: string,
    status: "draft" | "scheduled" | "active" | "inactive"
  ): Promise<{ campaign: AdminSaleCampaign }> {
    const res = await apiRequest<{ campaign: AdminSaleCampaign }>(
      `/api/admin/sale-campaigns/${id}/status`,
      {
        method: "PATCH",
        body: { status },
      }
    );
    notifySaleCampaignsChanged();
    return res;
  },

  getSaleCampaignProducts(id: string): Promise<{
    totalCount: number;
    items: SaleCampaignAffectedProduct[];
  }> {
    return apiRequest<{
      totalCount: number;
      items: SaleCampaignAffectedProduct[];
    }>(`/api/admin/sale-campaigns/${id}/products`);
  },

  async deleteSaleCampaign(id: string): Promise<{
    action: "deleted" | "soft_deleted";
    message: string;
  }> {
    const res = await apiRequest<{ action: "deleted" | "soft_deleted"; message: string }>(
      `/api/admin/sale-campaigns/${id}`,
      { method: "DELETE" }
    );
    notifySaleCampaignsChanged();
    return res;
  },

  getAnnouncement(): Promise<{ announcementText: string }> {
    return apiRequest<{ announcementText: string }>("/api/admin/marketing/announcement");
  },

  updateAnnouncement(
    announcementText: string
  ): Promise<{ announcementText: string }> {
    return apiRequest<{ announcementText: string }>("/api/admin/marketing/announcement", {
      method: "PATCH",
      body: { announcementText },
    });
  },

  // Content Pages & FAQs
  getContentPages(): Promise<{ items: AdminContentPage[] }> {
    return apiRequest<{ items: AdminContentPage[] }>("/api/admin/content-pages");
  },

  createContentPage(body: {
    slug: string;
    title: string;
    metaTitle?: string;
    metaDescription?: string;
    body: string;
    sections?: AdminContentSection[];
    displayOrder?: number;
    isPublished: boolean;
  }): Promise<{ page: AdminContentPage }> {
    return apiRequest<{ page: AdminContentPage }>("/api/admin/content-pages", {
      method: "POST",
      body,
    });
  },

  updateContentPage(
    id: string,
    body: Partial<{
      title: string;
      metaTitle: string;
      metaDescription: string;
      body: string;
      sections: AdminContentSection[];
      displayOrder: number;
      isPublished: boolean;
    }>
  ): Promise<{ page: AdminContentPage }> {
    return apiRequest<{ page: AdminContentPage }>(`/api/admin/content-pages/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteContentPage(id: string): Promise<{ deleted: boolean }> {
    return apiRequest<{ deleted: boolean }>(`/api/admin/content-pages/${id}`, {
      method: "DELETE",
    });
  },

  getFaqs(): Promise<{ items: AdminFaq[] }> {
    return apiRequest<{ items: AdminFaq[] }>("/api/admin/faqs");
  },

  createFaq(body: {
    question: string;
    answer: string;
    category?: AdminFaqCategory;
    order: number;
    isActive: boolean;
  }): Promise<{ faq: AdminFaq }> {
    return apiRequest<{ faq: AdminFaq }>("/api/admin/faqs", {
      method: "POST",
      body,
    });
  },

  updateFaq(
    id: string,
    body: Partial<{
      question: string;
      answer: string;
      category: AdminFaqCategory;
      order: number;
      isActive: boolean;
    }>
  ): Promise<{ faq: AdminFaq }> {
    return apiRequest<{ faq: AdminFaq }>(`/api/admin/faqs/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteFaq(id: string): Promise<{ deleted: boolean }> {
    return apiRequest<{ deleted: boolean }>(`/api/admin/faqs/${id}`, {
      method: "DELETE",
    });
  },

  reorderFaqs(items: Array<{ id: string; order: number }>): Promise<{ items: AdminFaq[] }> {
    return apiRequest<{ items: AdminFaq[] }>("/api/admin/faqs/reorder", {
      method: "PATCH",
      body: { items },
    });
  },

  // Contact Inquiries
  getInquiries(params: {
    page?: number;
    limit?: number;
    status?: ContactInquiryStatus | "";
    search?: string;
  }): Promise<{
    items: AdminContactInquiry[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const qs = toQueryString({
      page: params.page,
      limit: params.limit,
      status: params.status || undefined,
      search: params.search,
    });
    return apiRequest(`/api/admin/inquiries${qs}`);
  },

  updateInquiryStatus(
    id: string,
    body: { status: ContactInquiryStatus; adminNotes?: string }
  ): Promise<{ inquiry: AdminContactInquiry }> {
    return apiRequest<{ inquiry: AdminContactInquiry }>(`/api/admin/inquiries/${id}/status`, {
      method: "PATCH",
      body,
    });
  },

  // Store Settings
  getSettings(): Promise<{ settings: AdminStoreSettings }> {
    return apiRequest<{ settings: AdminStoreSettings }>("/api/admin/settings");
  },

  updateSettings(body: {
    storeName: string;
    supportEmail: string;
    whatsappNumber: string;
    supportHours: string;
    shippingProvider?: string;
    baseCourierCostPaise?: number;
    shippingFlatRatePaise: number;
    freeShippingAbovePaise: number;
    platformFeePaise?: number;
    gstNumber: string;
    lowStockThreshold: number;
    socialLinks: SocialLinks;
  }): Promise<{ settings: AdminStoreSettings }> {
    return apiRequest<{ settings: AdminStoreSettings }>("/api/admin/settings", {
      method: "PATCH",
      body,
    });
  },

  // Admin Profile
  getAdminAccount(): Promise<{ account: AdminAccountProfile }> {
    return apiRequest<{ account: AdminAccountProfile }>("/api/admin/account");
  },

  updateAdminAccountName(
    name: string
  ): Promise<{ account: AdminAccountProfile }> {
    return apiRequest<{ account: AdminAccountProfile }>("/api/admin/account", {
      method: "PATCH",
      body: { name },
    });
  },

  uploadAdminAvatar(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ account: AdminAccountProfile }> {
    const formData = new FormData();
    formData.append("avatar", file);
    return apiUpload<{ account: AdminAccountProfile }>(
      "/api/admin/account/avatar",
      formData,
      onProgress
    );
  },

  removeAdminAvatar(): Promise<{ account: AdminAccountProfile }> {
    return apiRequest<{ account: AdminAccountProfile }>("/api/admin/account/avatar", {
      method: "DELETE",
    });
  },

  changeAdminPassword(body: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>("/api/admin/account/change-password", {
      method: "POST",
      body,
    });
  },
};
