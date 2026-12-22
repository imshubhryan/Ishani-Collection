import { useEffect, useRef } from "react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { attemptRefresh } from "../shared/api/apiClient";
import {
  ALL_STOREFRONT_SYNC_SCOPES,
  emitStorefrontSyncInvalidation,
  type StorefrontSyncScope,
} from "../shared/api/storefrontSync";
import { useToast } from "../shared/state/toastContext";
import type {
  AppNotification,
  NotificationScope,
} from "./notification.types";
import {
  applyRealtimeRead,
  applyRealtimeReadAll,
  fetchNotifications,
  receiveRealtimeNotification,
  reconcileMissedNotifications,
  resetNotifications,
  setRealtimeUnreadCount,
  setSocketConnected,
} from "./notificationSlice";
import {
  connectNotificationSocket,
  disconnectNotificationSocket,
} from "./socketClient";

export function NotificationRealtimeBridge(): null {
  const userId = useAppSelector((state) => state.auth.user?.id ?? null);
  const userRole = useAppSelector((state) => state.auth.user?.role ?? null);
  const lastSyncedAt = useAppSelector((state) => state.notifications.lastSyncedAt);
  const itemIds = useAppSelector((state) => state.notifications.items.map((item) => item.id));
  const dispatch = useAppDispatch();
  const { showToast } = useToast();
  const hasConnectedOnceRef = useRef(false);
  const lastSyncedAtRef = useRef<string | null>(lastSyncedAt);
  const itemIdsRef = useRef<Set<string>>(new Set(itemIds));
  const refreshAttemptedRef = useRef(false);

  useEffect(() => {
    lastSyncedAtRef.current = lastSyncedAt;
  }, [lastSyncedAt]);

  useEffect(() => {
    itemIdsRef.current = new Set(itemIds);
  }, [itemIds]);

  useEffect(() => {
    if (!userId || !userRole) {
      hasConnectedOnceRef.current = false;
      refreshAttemptedRef.current = false;
      disconnectNotificationSocket();
      dispatch(resetNotifications());
      return;
    }

    const scope: NotificationScope = userRole === "admin" ? "admin" : "customer";
    const userKey = `${userId}:${scope}`;

    void dispatch(fetchNotifications({ scope, page: 1, limit: 20 }));

    const socket = connectNotificationSocket(userKey);

    const handleConnect = (): void => {
      refreshAttemptedRef.current = false;
      dispatch(setSocketConnected(true));
      if (hasConnectedOnceRef.current) {
        void dispatch(
          reconcileMissedNotifications({
            scope,
            since: lastSyncedAtRef.current,
          })
        );
        emitStorefrontSyncInvalidation(ALL_STOREFRONT_SYNC_SCOPES);
      }
      hasConnectedOnceRef.current = true;
    };

    const handleDisconnect = (): void => {
      dispatch(setSocketConnected(false));
    };

    const handleConnectError = (err: Error): void => {
      dispatch(setSocketConnected(false));
      if (err.message === "UNAUTHENTICATED" && !refreshAttemptedRef.current) {
        refreshAttemptedRef.current = true;
        void attemptRefresh().then((ok) => {
          if (ok && !socket.connected) {
            socket.connect();
          } else if (!ok) {
            socket.disconnect();
          }
        });
      }
    };

    const handleNewNotification = (payload: AppNotification): void => {
      const alreadySeen = itemIdsRef.current.has(payload.id);
      dispatch(receiveRealtimeNotification(payload));
      if (!alreadySeen) {
        showToast(payload.title, "info");
      }
    };

    const handleNotificationRead = (payload: {
      id: string;
      readAt: string | null;
    }): void => {
      dispatch(applyRealtimeRead(payload));
    };

    const handleNotificationReadAll = (): void => {
      dispatch(applyRealtimeReadAll());
    };

    const handleUnreadCount = (payload: { unreadCount: number }): void => {
      if (typeof payload?.unreadCount === "number") {
        dispatch(setRealtimeUnreadCount(payload.unreadCount));
      }
    };

    const handleStorefrontInvalidate = (payload: {
      scope?: StorefrontSyncScope;
    }): void => {
      if (
        payload?.scope &&
        ALL_STOREFRONT_SYNC_SCOPES.includes(payload.scope)
      ) {
        emitStorefrontSyncInvalidation(payload.scope);
      }
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.on("notification:new", handleNewNotification);
    socket.on("notification:read", handleNotificationRead);
    socket.on("notification:read-all", handleNotificationReadAll);
    socket.on("notification:unread-count", handleUnreadCount);
    socket.on("storefront:invalidate", handleStorefrontInvalidate);

    if (socket.connected) {
      dispatch(setSocketConnected(true));
      hasConnectedOnceRef.current = true;
    }

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);
      socket.off("notification:new", handleNewNotification);
      socket.off("notification:read", handleNotificationRead);
      socket.off("notification:read-all", handleNotificationReadAll);
      socket.off("notification:unread-count", handleUnreadCount);
      socket.off("storefront:invalidate", handleStorefrontInvalidate);
    };
  }, [dispatch, showToast, userId, userRole]);

  useEffect(() => {
    const handleOnline = (): void => {
      emitStorefrontSyncInvalidation(ALL_STOREFRONT_SYNC_SCOPES);
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  return null;
}
