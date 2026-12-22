import { useEffect, useRef, useState, type ReactElement } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { AppIcon } from "../shared/components/AppIcon";
import { Button } from "../shared/components/Button";
import { Skeleton } from "../shared/components/Skeleton";
import type {
  AppNotification,
  NotificationScope,
} from "./notification.types";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notificationSlice";
import { resolveNotificationLink } from "./notificationLinks";

interface NotificationBellProps {
  scope: NotificationScope;
  compact?: boolean;
}

const formatRelativeTime = (iso: string): string => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
};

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

export function NotificationBell({
  scope,
  compact = false,
}: NotificationBellProps): ReactElement {
  const { items, unreadCount, loading, hasLoaded, mutating, error } = useAppSelector(
    (state) => state.notifications
  );
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const viewAllPath =
    scope === "admin" ? "/admin/notifications" : "/account/notifications";

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleOutside = (event: MouseEvent): void => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleNotificationClick = async (
    item: AppNotification
  ): Promise<void> => {
    setOpen(false);
    if (!item.isRead) {
      void dispatch(markNotificationRead({ scope, id: item.id }));
    }
    const target = resolveNotificationLink(item, scope);
    if (target) {
      navigate(target);
    }
  };

  const recentItems = items.slice(0, 6);
  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div className="ic-notif-bell-wrap" ref={containerRef}>
      <button
        type="button"
        className={`ic-notif-bell-btn ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`}
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => setOpen((prev) => !prev)}
      >
        <AppIcon
          name={unreadCount > 0 ? "notification-3-fill" : "notification-3-line"}
          size={20}
        />
        {unreadCount > 0 ? (
          <span className="ic-notif-badge" aria-hidden="true">
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className="ic-notif-dropdown"
          role="dialog"
          aria-label="Recent notifications"
        >
          <div className="ic-notif-dropdown-header">
            <div>
              <h3 className="ic-notif-dropdown-title">Notifications</h3>
              <p className="ic-notif-dropdown-sub">
                {unreadCount > 0
                  ? `${unreadCount} unread update${unreadCount === 1 ? "" : "s"}`
                  : "All caught up"}
              </p>
            </div>
            {unreadCount > 0 ? (
              <Button
                type="button"
                variant="text"
                size="sm"
                loading={mutating}
                onClick={() => void dispatch(markAllNotificationsRead(scope))}
              >
                Mark all read
              </Button>
            ) : null}
          </div>

          <div className="ic-notif-dropdown-list">
            {loading && !hasLoaded && recentItems.length === 0 ? (
              <div className="ic-notif-dropdown-loading" aria-busy="true">
                <Skeleton variant="line" count={3} />
              </div>
            ) : error && recentItems.length === 0 ? (
              <div className="ic-notif-dropdown-error">
                <p>{error}</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void dispatch(fetchNotifications({ scope, page: 1, limit: 20 }))
                  }
                >
                  Retry
                </Button>
              </div>
            ) : recentItems.length === 0 ? (
              <div className="ic-notif-empty-box">
                <AppIcon name="notification-3-line" size={24} />
                <p className="ic-notif-empty-title">No notifications</p>
                <p className="ic-notif-empty-sub">You&apos;re all caught up.</p>
              </div>
            ) : (
              recentItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`ic-notif-dropdown-item ${item.isRead ? "is-read" : "is-unread"}`}
                  onClick={() => void handleNotificationClick(item)}
                >
                  <span className="ic-notif-item-icon" aria-hidden="true">
                    <AppIcon name={iconForEntity(item.entityType)} size={16} />
                  </span>
                  <span className="ic-notif-item-body">
                    <span className="ic-notif-item-top">
                      <span className="ic-notif-item-title">{item.title}</span>
                      {!item.isRead ? (
                        <span className="ic-notif-unread-dot" aria-label="Unread" />
                      ) : null}
                    </span>
                    <span className="ic-notif-item-msg">{item.message}</span>
                    <span className="ic-notif-item-time">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="ic-notif-dropdown-footer">
            <Link
              to={viewAllPath}
              className="ic-notif-view-all"
              onClick={() => setOpen(false)}
            >
              View all notifications
              <AppIcon name="arrow-right-s-line" size={16} />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
