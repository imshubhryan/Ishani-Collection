import type { User } from "../../auth/types/auth.types";
import { apiRequest, apiUpload } from "../../shared/api/apiClient";
import type {
  AddressPayload,
  CustomerAddress,
  CustomerOrder,
  CustomerOrderFilterStatus,
  CustomerOrderTracking,
  CustomerSession,
  CustomerWishlistItem,
} from "../types/account.types";

export const accountService = {
  getProfile(): Promise<{ user: User }> {
    return apiRequest<{ user: User }>("/api/account/profile");
  },

  updateProfile(body: { name: string; phone: string | null }): Promise<{ user: User }> {
    return apiRequest<{ user: User }>("/api/account/profile", {
      method: "PATCH",
      body,
    });
  },

  uploadAvatar(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ user: User }> {
    const formData = new FormData();
    formData.append("avatar", file);
    return apiUpload<{ user: User }>(
      "/api/account/profile/avatar",
      formData,
      onProgress
    );
  },

  removeAvatar(): Promise<{ user: User }> {
    return apiRequest<{ user: User }>("/api/account/profile/avatar", {
      method: "DELETE",
    });
  },

  listAddresses(): Promise<{ items: CustomerAddress[] }> {
    return apiRequest<{ items: CustomerAddress[] }>("/api/account/addresses");
  },

  createAddress(body: AddressPayload): Promise<{ address: CustomerAddress }> {
    return apiRequest<{ address: CustomerAddress }>("/api/account/addresses", {
      method: "POST",
      body,
    });
  },

  updateAddress(
    id: string,
    body: Partial<AddressPayload>
  ): Promise<{ address: CustomerAddress }> {
    return apiRequest<{ address: CustomerAddress }>(`/api/account/addresses/${id}`, {
      method: "PATCH",
      body,
    });
  },

  deleteAddress(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/account/addresses/${id}`, {
      method: "DELETE",
    });
  },

  setDefaultAddress(id: string): Promise<{ address: CustomerAddress }> {
    return apiRequest<{ address: CustomerAddress }>(
      `/api/account/addresses/${id}/default`,
      { method: "POST" }
    );
  },

  listOrders(
    page = 1,
    limit = 10,
    options?: { status?: CustomerOrderFilterStatus; search?: string }
  ): Promise<{
    items: CustomerOrder[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (options?.status && options.status !== "all") {
      params.set("status", options.status);
    }
    if (options?.search && options.search.trim()) {
      params.set("search", options.search.trim());
    }
    return apiRequest(`/api/account/orders?${params.toString()}`);
  },

  getOrder(id: string): Promise<{ order: CustomerOrder }> {
    return apiRequest<{ order: CustomerOrder }>(`/api/account/orders/${id}`);
  },

  getOrderTracking(id: string): Promise<{ tracking: CustomerOrderTracking }> {
    return apiRequest<{ tracking: CustomerOrderTracking }>(
      `/api/account/orders/${id}/tracking`
    );
  },

  refreshOrderTracking(
    id: string
  ): Promise<{ tracking: CustomerOrderTracking; order: CustomerOrder }> {
    return apiRequest<{ tracking: CustomerOrderTracking; order: CustomerOrder }>(
      `/api/account/orders/${id}/tracking/refresh`,
      { method: "POST", body: {} }
    );
  },

  cancelOrder(id: string, reason?: string): Promise<{ order: CustomerOrder }> {
    return apiRequest<{ order: CustomerOrder }>(`/api/account/orders/${id}/cancel`, {
      method: "POST",
      body: { reason: reason ?? "" },
    });
  },

  listWishlist(): Promise<{ items: CustomerWishlistItem[] }> {
    return apiRequest<{ items: CustomerWishlistItem[] }>("/api/account/wishlist");
  },

  addWishlist(
    productId: string,
    variantId?: string | null
  ): Promise<{ item: CustomerWishlistItem }> {
    return apiRequest<{ item: CustomerWishlistItem }>("/api/account/wishlist", {
      method: "POST",
      body: variantId ? { productId, variantId } : { productId },
    });
  },

  removeWishlist(productId: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/account/wishlist/${productId}`, {
      method: "DELETE",
    });
  },

  changePassword(body: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>("/api/account/change-password", {
      method: "POST",
      body,
    });
  },

  listSessions(): Promise<{ items: CustomerSession[] }> {
    return apiRequest<{ items: CustomerSession[] }>("/api/account/sessions");
  },

  revokeSession(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/api/account/sessions/${id}`, {
      method: "DELETE",
    });
  },

  logoutAll(): Promise<{ message: string }> {
    return apiRequest<{ message: string }>("/api/account/logout-all", {
      method: "POST",
    });
  },

  updatePreferences(offerEmails: boolean): Promise<{ user: User }> {
    return apiRequest<{ user: User }>("/api/account/preferences", {
      method: "PATCH",
      body: { offerEmails },
    });
  },

  deleteAccount(body: {
    password?: string;
    googleIdToken?: string;
  }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>("/api/account/delete", {
      method: "POST",
      body,
    });
  },
};
