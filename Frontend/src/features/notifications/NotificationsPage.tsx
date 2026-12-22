import { useEffect, useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { AppIcon } from "../shared/components/AppIcon";
import { Badge } from "../shared/components/Badge";
import { Button } from "../shared/components/Button";
import { Skeleton } from "../shared/components/Skeleton";
import { useToast } from "../shared/state/toastContext";
import type {
  AppNotification,
  NotificationScope,
} from "./notification.types";
import {
  clearReadNotifications,
  deleteNotificationItem,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notificationSlice";
import { resolveNotificationLink } from "./notificationLinks";

interface NotificationsPageProps {
  scope: NotificationScope;
}

const formatTimestamp = (iso: string): string =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const iconForEntity = (type: AppNotification["entityType"]): string => {
  switch (type) {
    case "order":
      return "shopping-bag-3-line";
    case "inventory":
      return "stack-line";
    case "customer":
      return "user-add-line";
    case "product":
      return "t-shirt-2-line";
    default:
      return "notification-3-line";
  }
};

export function NotificationsPage({
  scope,
}: NotificationsPageProps): ReactElement {
  const {
    items,
    unreadCount,
    page,
    totalPages,
    loading,
    loadingMore,
    hasLoaded,
    mutating,
    error,
    socketConnected,
  } = useAppSelector((state) => state.notifications);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  useEffect(() => {
    void dispatch(
      fetchNotifications({
        scope,
        page: 1,
        limit: 20,
        unreadOnly: filter === "unread",
      })
    );
  }, [dispatch, filter, scope]);

  const handleOpenItem = async (item: AppNotification): Promise<void> => {
    if (!item.isRead) {
      await dispatch(markNotificationRead({ scope, id: item.id }));
    }
    const target = resolveNotificationLink(item, scope);
    if (target) {
      navigate(target);
    }
  };

  const handleMarkAllRead = async (): Promise<void> => {
    const res = await dispatch(markAllNotificationsRead(scope));
    if (markAllNotificationsRead.fulfilled.match(res)) {
      showToast("All notifications marked as read.", "success");
    }
  };

  const handleClearRead = async (): Promise<void> => {
    const res = await dispatch(clearReadNotifications(scope));
    if (clearReadNotifications.fulfilled.match(res)) {
      showToast("Read notifications cleared.", "success");
    }
  };

  const handleDelete = async (id: string): Promise<void> => {
    await dispatch(deleteNotificationItem({ scope, id }));
  };

  const handleLoadMore = (): void => {
    if (page < totalPages && !loading && !loadingMore) {
      void dispatch(
        fetchNotifications({
          scope,
          page: page + 1,
          limit: 20,
          unreadOnly: filter === "unread",
          append: true,
        })
      );
    }
  };

  const visibleItems =
    filter === "unread" ? items.filter((item) => !item.isRead) : items;

  return (
    <section className="ic-notif-page">
      <div className="ic-notif-page-header">
        <div>
          <div className="ic-notif-title-row">
            <h1 className="ic-notif-page-title">Notifications</h1>
            <Badge variant={socketConnected ? "success" : "neutral"}>
              {socketConnected ? "Live" : "Syncing"}
            </Badge>
          </div>
          <p className="ic-notif-page-sub">
            {unreadCount > 0
              ? `You have ${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}.`
              : "All notifications are read."}
          </p>
        </div>

        <div className="ic-notif-page-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={mutating}
            disabled={unreadCount === 0}
            onClick={() => void handleMarkAllRead()}
          >
            Mark all as read
          </Button>
          <Button
            type="button"
            variant="text"
            size="sm"
            loading={mutating}
            disabled={items.every((item) => !item.isRead)}
            onClick={() => void handleClearRead()}
          >
            Clear read
          </Button>
        </div>
      </div>

      <div className="ic-notif-tabs" role="tablist" aria-label="Filter notifications">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          className={`ic-notif-tab ${filter === "all" ? "is-active" : ""}`}
          onClick={() => setFilter("all")}
        >
          All
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "unread"}
          className={`ic-notif-tab ${filter === "unread" ? "is-active" : ""}`}
          onClick={() => setFilter("unread")}
        >
          Unread ({unreadCount})
        </button>
      </div>

      {error ? (
        <div className="ic-notif-error">
          <p>{error}</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void dispatch(
                fetchNotifications({
                  scope,
                  page: 1,
                  limit: 20,
                  unreadOnly: filter === "unread",
                })
              )
            }
          >
            Retry
          </Button>
        </div>
      ) : null}

      {loading && !hasLoaded && visibleItems.length === 0 ? (
        <div className="ic-notif-skeletons" aria-busy="true">
          <Skeleton variant="line" count={5} />
        </div>
      ) : !error && visibleItems.length === 0 ? (
        <div className="ic-notif-empty-state">
          <AppIcon name="notification-3-line" size={24} />
          <h2>No notifications</h2>
          <p>You&apos;re all caught up.</p>
        </div>
      ) : visibleItems.length > 0 ? (
        <div className="ic-notif-list">
          {visibleItems.map((item) => (
            <article
              key={item.id}
              className={`ic-notif-card ${item.isRead ? "is-read" : "is-unread"}`}
            >
              <button
                type="button"
                className="ic-notif-card-main"
                onClick={() => void handleOpenItem(item)}
              >
                <span className="ic-notif-card-icon" aria-hidden="true">
                  <AppIcon name={iconForEntity(item.entityType)} size={18} />
                </span>
                <span className="ic-notif-card-body">
                  <span className="ic-notif-card-top">
                    <span className="ic-notif-card-title">{item.title}</span>
                    {!item.isRead ? (
                      <Badge variant="accent">New</Badge>
                    ) : null}
                  </span>
                  <span className="ic-notif-card-msg">{item.message}</span>
                  <span className="ic-notif-card-time">
                    {formatTimestamp(item.createdAt)}
                  </span>
                </span>
              </button>

              <div className="ic-notif-card-actions">
                {!item.isRead ? (
                  <button
                    type="button"
                    className="ic-notif-icon-btn"
                    title="Mark as read"
                    aria-label="Mark notification as read"
                    onClick={() =>
                      void dispatch(markNotificationRead({ scope, id: item.id }))
                    }
                  >
                    <AppIcon name="check-double-line" size={16} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ic-notif-icon-btn"
                  title="Delete notification"
                  aria-label="Delete notification"
                  onClick={() => void handleDelete(item.id)}
                >
                  <AppIcon name="delete-bin-line" size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {page < totalPages ? (
        <div className="ic-notif-load-more">
          <Button
            type="button"
            variant="secondary"
            loading={loadingMore}
            onClick={handleLoadMore}
          >
            Load older notifications
          </Button>
        </div>
      ) : null}
    </section>
  );
}
