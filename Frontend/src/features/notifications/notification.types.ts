export type NotificationScope = "admin" | "customer";

export type NotificationEntityType =
  | "order"
  | "product"
  | "customer"
  | "inventory"
  | "system";

export interface AppNotification {
  id: string;
  recipientType: NotificationScope;
  type: string;
  title: string;
  message: string;
  entityType: NotificationEntityType;
  entityId: string;
  link: string;
  isRead: boolean;
  readAt: string | null;
  eventId: string;
  createdAt: string;
}

export interface NotificationListData {
  items: AppNotification[];
  unreadCount: number;
  serverTime?: string;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
