import { apiRequest, apiUpload } from "../../shared/api/apiClient";
import type {
  AdminReturnExchangePolicy,
  AdminReturnExchangeStats,
  EligibleOrder,
  PublicReturnExchangePolicy,
  ReturnExchangeRequestRecord,
  ReturnExchangeType,
} from "../types/returnExchange.types";

export const returnExchangeApi = {
  getPublicPolicy(): Promise<{ policy: PublicReturnExchangePolicy }> {
    return apiRequest("/api/public/return-exchange/policy");
  },

  getEligibleOrders(): Promise<{
    policyPublished: boolean;
    returnWindowDays: number | null;
    exchangeWindowDays: number | null;
    orders: EligibleOrder[];
  }> {
    return apiRequest("/api/return-exchange/eligible-orders");
  },

  uploadEvidenceImages(
    files: File[],
    onProgress?: (percent: number) => void
  ): Promise<{ images: Array<{ url: string; publicId: string }> }> {
    const formData = new FormData();
    for (const file of files) {
      formData.append("images", file);
    }
    return apiUpload("/api/return-exchange/upload-images", formData, onProgress);
  },

  createRequest(payload: {
    orderId: string;
    requestType: ReturnExchangeType;
    items: Array<{ productId: string; variantId: string; quantity: number }>;
    reason: string;
    description: string;
    images: Array<{ url: string; publicId: string }>;
    exchangeVariantId?: string;
    idempotencyKey?: string;
  }): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest("/api/return-exchange/requests", {
      method: "POST",
      body: payload,
    });
  },

  listCustomerRequests(): Promise<{ requests: ReturnExchangeRequestRecord[] }> {
    return apiRequest("/api/return-exchange/requests");
  },

  cancelCustomerRequest(id: string): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest(`/api/return-exchange/requests/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    });
  },

  // Admin
  listAdminRequests(params: Record<string, string | number | undefined>): Promise<{
    items: ReturnExchangeRequestRecord[];
    total: number;
    page: number;
    limit: number;
    stats: AdminReturnExchangeStats;
  }> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    }
    const q = qs.toString();
    return apiRequest(`/api/admin/return-exchange/requests${q ? `?${q}` : ""}`);
  },

  getAdminRequest(id: string): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest(`/api/admin/return-exchange/requests/${encodeURIComponent(id)}`);
  },

  updateAdminStatus(
    id: string,
    payload: {
      status: string;
      note?: string;
      inspectionStatus?: "PENDING" | "PASSED" | "FAILED";
      inspectionNotes?: string;
      codRefundCompleted?: boolean;
    }
  ): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest(`/api/admin/return-exchange/requests/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: payload,
    });
  },

  addAdminNote(id: string, note: string): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest(`/api/admin/return-exchange/requests/${encodeURIComponent(id)}/notes`, {
      method: "POST",
      body: { note },
    });
  },

  triggerReversePickup(id: string): Promise<{
    request: ReturnExchangeRequestRecord;
    alreadyBooked?: boolean;
  }> {
    return apiRequest(
      `/api/admin/return-exchange/requests/${encodeURIComponent(id)}/reverse-pickup`,
      { method: "POST" }
    );
  },

  triggerExchangeShipment(id: string): Promise<{
    request: ReturnExchangeRequestRecord;
    alreadyShipped?: boolean;
  }> {
    return apiRequest(
      `/api/admin/return-exchange/requests/${encodeURIComponent(id)}/exchange-shipment`,
      { method: "POST" }
    );
  },

  triggerRefund(id: string): Promise<{ request: ReturnExchangeRequestRecord }> {
    return apiRequest(`/api/admin/return-exchange/requests/${encodeURIComponent(id)}/refund`, {
      method: "POST",
    });
  },

  getAdminPolicy(): Promise<{ policy: AdminReturnExchangePolicy }> {
    return apiRequest("/api/admin/return-exchange/policy");
  },

  updateAdminPolicy(
    patch: Partial<AdminReturnExchangePolicy>
  ): Promise<{ policy: AdminReturnExchangePolicy }> {
    return apiRequest("/api/admin/return-exchange/policy", {
      method: "PATCH",
      body: patch,
    });
  },
};
