import mongoose from "mongoose";
import {
  Notification,
  type INotification,
  type NotificationEntityType,
  type NotificationRecipientType,
} from "../models/notification.model";

export interface NotificationScope {
  recipientType: NotificationRecipientType;
  recipientId: string | null;
}

export interface CreateNotificationInput {
  recipientId: string | null;
  recipientType: NotificationRecipientType;
  type: string;
  title: string;
  message: string;
  entityType: NotificationEntityType;
  entityId: string;
  link?: string;
  eventId: string;
}

const buildScopeFilter = (
  scope: NotificationScope
): Record<string, unknown> => {
  if (scope.recipientType === "admin") {
    return { recipientType: "admin", recipientId: null };
  }
  return {
    recipientType: "customer",
    recipientId: new mongoose.Types.ObjectId(scope.recipientId ?? ""),
  };
};

const isDuplicateKeyError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { code?: unknown }).code === 11000;
};

export const notificationDao = {
  async createIdempotent(input: CreateNotificationInput): Promise<{
    notification: INotification;
    created: boolean;
  }> {
    try {
      const created = await Notification.create({
        recipientId: input.recipientId
          ? new mongoose.Types.ObjectId(input.recipientId)
          : null,
        recipientType: input.recipientType,
        type: input.type,
        title: input.title,
        message: input.message,
        entityType: input.entityType,
        entityId: input.entityId,
        link: input.link ?? "",
        eventId: input.eventId,
      });
      return { notification: created, created: true };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const existing = await Notification.findOne({
          eventId: input.eventId,
        }).exec();
        if (existing) {
          return { notification: existing, created: false };
        }
      }
      throw error;
    }
  },

  async listPaginated(
    scope: NotificationScope,
    options: {
      page: number;
      limit: number;
      unreadOnly?: boolean;
      since?: Date;
    }
  ): Promise<{
    items: INotification[];
    total: number;
    unreadCount: number;
  }> {
    const baseFilter = buildScopeFilter(scope);
    const listFilter: Record<string, unknown> = { ...baseFilter };
    if (options.unreadOnly) {
      listFilter.isRead = false;
    }
    if (options.since) {
      listFilter.createdAt = { $gt: options.since };
    }

    const skip = (options.page - 1) * options.limit;

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(listFilter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(options.limit)
        .exec(),
      Notification.countDocuments(listFilter).exec(),
      Notification.countDocuments({ ...baseFilter, isRead: false }).exec(),
    ]);

    return { items, total, unreadCount };
  },

  async countUnread(scope: NotificationScope): Promise<number> {
    return Notification.countDocuments({
      ...buildScopeFilter(scope),
      isRead: false,
    }).exec();
  },

  async markOneRead(
    scope: NotificationScope,
    id: string
  ): Promise<INotification | null> {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }
    return Notification.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(id),
        ...buildScopeFilter(scope),
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      },
      { new: true }
    ).exec();
  },

  async markAllRead(scope: NotificationScope): Promise<number> {
    const result = await Notification.updateMany(
      {
        ...buildScopeFilter(scope),
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      }
    ).exec();
    return result.modifiedCount;
  },

  async deleteOne(
    scope: NotificationScope,
    id: string
  ): Promise<INotification | null> {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }
    return Notification.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(id),
      ...buildScopeFilter(scope),
    }).exec();
  },

  async clearRead(scope: NotificationScope): Promise<number> {
    const result = await Notification.deleteMany({
      ...buildScopeFilter(scope),
      isRead: true,
    }).exec();
    return result.deletedCount;
  },
};
