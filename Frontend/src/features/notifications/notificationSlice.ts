import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { ApiError } from "../shared/api/apiClient";
import type {
  AppNotification,
  NotificationScope,
} from "./notification.types";
import { notificationApiService } from "./notificationApi.service";

interface NotificationState {
  items: AppNotification[];
  unreadCount: number;
  page: number;
  totalPages: number;
  total: number;
  loading: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  hasLoaded: boolean;
  mutating: boolean;
  error: string | null;
  socketConnected: boolean;
  lastSyncedAt: string | null;
}

const initialState: NotificationState = {
  items: [],
  unreadCount: 0,
  page: 1,
  totalPages: 1,
  total: 0,
  loading: false,
  loadingMore: false,
  refreshing: false,
  hasLoaded: false,
  mutating: false,
  error: null,
  socketConnected: false,
  lastSyncedAt: null,
};

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return fallback;
};

const mergeUniqueNotifications = (
  incoming: AppNotification[],
  existing: AppNotification[]
): AppNotification[] => {
  const seen = new Set<string>();
  const merged: AppNotification[] = [];
  for (const item of [...incoming, ...existing]) {
    if (seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    merged.push(item);
  }
  merged.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return merged;
};

export const fetchNotifications = createAsyncThunk(
  "notifications/fetch",
  async (
    params: {
      scope: NotificationScope;
      page?: number;
      limit?: number;
      unreadOnly?: boolean;
      append?: boolean;
    },
    { rejectWithValue }
  ) => {
    try {
      const data = await notificationApiService.list(params.scope, {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        unreadOnly: params.unreadOnly,
      });
      return { data, append: Boolean(params.append) };
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to load notifications.")
      );
    }
  }
);

export const reconcileMissedNotifications = createAsyncThunk(
  "notifications/reconcile",
  async (
    params: { scope: NotificationScope; since?: string | null },
    { rejectWithValue }
  ) => {
    try {
      const data = await notificationApiService.list(params.scope, {
        page: 1,
        limit: 30,
        since: params.since ?? undefined,
      });
      return data;
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to reconcile notifications.")
      );
    }
  }
);

export const markNotificationRead = createAsyncThunk(
  "notifications/markRead",
  async (
    params: { scope: NotificationScope; id: string },
    { rejectWithValue }
  ) => {
    try {
      return await notificationApiService.markAsRead(params.scope, params.id);
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to mark notification as read.")
      );
    }
  }
);

export const markAllNotificationsRead = createAsyncThunk(
  "notifications/markAllRead",
  async (scope: NotificationScope, { rejectWithValue }) => {
    try {
      return await notificationApiService.markAllAsRead(scope);
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to mark all notifications as read.")
      );
    }
  }
);

export const deleteNotificationItem = createAsyncThunk(
  "notifications/deleteOne",
  async (
    params: { scope: NotificationScope; id: string },
    { rejectWithValue }
  ) => {
    try {
      return await notificationApiService.deleteOne(params.scope, params.id);
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to delete notification.")
      );
    }
  }
);

export const clearReadNotifications = createAsyncThunk(
  "notifications/clearRead",
  async (scope: NotificationScope, { rejectWithValue }) => {
    try {
      return await notificationApiService.clearRead(scope);
    } catch (error) {
      return rejectWithValue(
        getErrorMessage(error, "Unable to clear read notifications.")
      );
    }
  }
);

const notificationSlice = createSlice({
  name: "notifications",
  initialState,
  reducers: {
    receiveRealtimeNotification(state, action: PayloadAction<AppNotification>) {
      const exists = state.items.some((item) => item.id === action.payload.id);
      state.items = mergeUniqueNotifications([action.payload], state.items);
      if (!exists) {
        state.total += 1;
        if (!action.payload.isRead) {
          state.unreadCount += 1;
        }
      }
      state.lastSyncedAt = new Date().toISOString();
    },
    applyRealtimeRead(
      state,
      action: PayloadAction<{ id: string; readAt: string | null }>
    ) {
      state.items = state.items.map((item) =>
        item.id === action.payload.id
          ? { ...item, isRead: true, readAt: action.payload.readAt }
          : item
      );
    },
    applyRealtimeReadAll(state) {
      const now = new Date().toISOString();
      state.items = state.items.map((item) => ({
        ...item,
        isRead: true,
        readAt: item.readAt ?? now,
      }));
      state.unreadCount = 0;
    },
    setRealtimeUnreadCount(state, action: PayloadAction<number>) {
      state.unreadCount = Math.max(0, action.payload);
    },
    setSocketConnected(state, action: PayloadAction<boolean>) {
      state.socketConnected = action.payload;
    },
    resetNotifications() {
      return initialState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchNotifications.pending, (state, action) => {
        state.error = null;
        if (action.meta.arg.append) {
          state.loadingMore = true;
        } else if (state.hasLoaded || state.items.length > 0) {
          state.refreshing = true;
        } else {
          state.loading = true;
        }
      })
      .addCase(fetchNotifications.fulfilled, (state, action) => {
        state.loading = false;
        state.loadingMore = false;
        state.refreshing = false;
        state.hasLoaded = true;
        state.error = null;
        const { data, append } = action.payload;
        const incoming = Array.isArray(data?.items) ? data.items : [];
        state.items = append
          ? mergeUniqueNotifications(state.items, incoming)
          : incoming;
        state.unreadCount =
          typeof data?.unreadCount === "number" ? data.unreadCount : 0;
        state.page = data?.pagination?.page ?? 1;
        state.totalPages = data?.pagination?.totalPages ?? 1;
        state.total = data?.pagination?.total ?? incoming.length;
        state.lastSyncedAt =
          data?.serverTime ?? incoming[0]?.createdAt ?? state.lastSyncedAt;
      })
      .addCase(fetchNotifications.rejected, (state, action) => {
        state.loading = false;
        state.loadingMore = false;
        state.refreshing = false;
        state.hasLoaded = true;
        state.error =
          (action.payload as string) ?? "Unable to load notifications.";
      })
      .addCase(reconcileMissedNotifications.fulfilled, (state, action) => {
        const data = action.payload;
        state.items = mergeUniqueNotifications(data.items, state.items);
        state.unreadCount = data.unreadCount;
        state.lastSyncedAt =
          data.serverTime ?? data.items[0]?.createdAt ?? state.lastSyncedAt;
      })
      .addCase(markNotificationRead.pending, (state) => {
        state.mutating = true;
      })
      .addCase(markNotificationRead.fulfilled, (state, action) => {
        state.mutating = false;
        const updated = action.payload.notification;
        state.items = state.items.map((item) =>
          item.id === updated.id ? updated : item
        );
        state.unreadCount = action.payload.unreadCount;
      })
      .addCase(markNotificationRead.rejected, (state) => {
        state.mutating = false;
      })
      .addCase(markAllNotificationsRead.pending, (state) => {
        state.mutating = true;
      })
      .addCase(markAllNotificationsRead.fulfilled, (state, action) => {
        state.mutating = false;
        const now = new Date().toISOString();
        state.items = state.items.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt ?? now,
        }));
        state.unreadCount = action.payload.unreadCount;
      })
      .addCase(markAllNotificationsRead.rejected, (state) => {
        state.mutating = false;
      })
      .addCase(deleteNotificationItem.fulfilled, (state, action) => {
        state.items = state.items.filter(
          (item) => item.id !== action.payload.deletedId
        );
        state.total = Math.max(0, state.total - 1);
        state.unreadCount = action.payload.unreadCount;
      })
      .addCase(clearReadNotifications.fulfilled, (state, action) => {
        state.items = state.items.filter((item) => !item.isRead);
        state.unreadCount = action.payload.unreadCount;
        state.total = state.items.length;
      });
  },
});

export const {
  receiveRealtimeNotification,
  applyRealtimeRead,
  applyRealtimeReadAll,
  setRealtimeUnreadCount,
  setSocketConnected,
  resetNotifications,
} = notificationSlice.actions;

export const notificationReducer = notificationSlice.reducer;
