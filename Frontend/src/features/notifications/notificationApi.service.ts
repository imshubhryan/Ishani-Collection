import { apiRequest } from "../shared/api/apiClient";
import type {
  AppNotification,
  NotificationListData,
  NotificationScope,
} from "./notification.types";

const basePath = (scope: NotificationScope): string =>
  scope === "admin" ? "/api/admin/notifications" : "/api/account/notifications";

const assertValidData = <T>(
  res: { success?: boolean; data?: T } | null | undefined,
  context: string
): T => {
  if (!res || typeof res !== "object" || res.data === undefined) {
    throw new Error(`Unexpected response from ${context}.`);
  }
  return res.data;
};

export const notificationApiService = {
  async list(
    scope: NotificationScope,
    params: {
      page?: number;
      limit?: number;
      unreadOnly?: boolean;
      since?: string;
    } = {}
  ): Promise<NotificationListData> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.unreadOnly) query.set("unreadOnly", "true");
    if (params.since) query.set("since", params.since);

    const qs = query.toString();
    const res = await apiRequest<{ success: true; data: NotificationListData }>(
      `${basePath(scope)}${qs ? `?${qs}` : ""}`
    );
    const data = assertValidData(res, "notifications list");
    return {
      items: Array.isArray(data.items) ? data.items : [],
      unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
      pagination: data.pagination ?? {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        total: 0,
        totalPages: 1,
      },
    };
  },

  async getUnreadCount(scope: NotificationScope): Promise<{ unreadCount: number }> {
    const res = await apiRequest<{
      success: true;
      data: { unreadCount: number };
    }>(`${basePath(scope)}/unread-count`);
    return assertValidData(res, "unread count");
  },

  async markAsRead(
    scope: NotificationScope,
    id: string
  ): Promise<{ notification: AppNotification; unreadCount: number }> {
    const res = await apiRequest<{
      success: true;
      data: { notification: AppNotification; unreadCount: number };
    }>(`${basePath(scope)}/${id}/read`, {
      method: "PATCH",
    });
    return assertValidData(res, "mark notification read");
  },

  async markAllAsRead(
    scope: NotificationScope
  ): Promise<{ modifiedCount: number; unreadCount: number }> {
    const res = await apiRequest<{
      success: true;
      data: { modifiedCount: number; unreadCount: number };
    }>(`${basePath(scope)}/read-all`, {
      method: "PATCH",
    });
    return assertValidData(res, "mark all notifications read");
  },

  async deleteOne(
    scope: NotificationScope,
    id: string
  ): Promise<{ deletedId: string; unreadCount: number }> {
    const res = await apiRequest<{
      success: true;
      data: { deletedId: string; unreadCount: number };
    }>(`${basePath(scope)}/${id}`, {
      method: "DELETE",
    });
    return assertValidData(res, "delete notification");
  },

  async clearRead(
    scope: NotificationScope
  ): Promise<{ deletedCount: number; unreadCount: number }> {
    const res = await apiRequest<{
      success: true;
      data: { deletedCount: number; unreadCount: number };
    }>(`${basePath(scope)}/clear-read`, {
      method: "DELETE",
    });
    return assertValidData(res, "clear read notifications");
  },
};
