import mongoose, { Schema, type Document, type Types } from "mongoose";

export type NotificationRecipientType = "admin" | "customer";
export type NotificationEntityType =
  | "order"
  | "product"
  | "customer"
  | "inventory"
  | "system";

export interface INotification extends Document {
  _id: Types.ObjectId;
  recipientId: Types.ObjectId | null;
  recipientType: NotificationRecipientType;
  type: string;
  title: string;
  message: string;
  entityType: NotificationEntityType;
  entityId: string;
  link: string;
  isRead: boolean;
  readAt: Date | null;
  eventId: string;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    recipientType: {
      type: String,
      enum: ["admin", "customer"],
      required: true,
    },
    type: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 400,
    },
    entityType: {
      type: String,
      enum: ["order", "product", "customer", "inventory", "system"],
      required: true,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    link: {
      type: String,
      default: "",
      trim: true,
      maxlength: 250,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
    eventId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ recipientId: 1, recipientType: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1 });
notificationSchema.index({ recipientType: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ eventId: 1 }, { unique: true });

export const Notification = mongoose.model<INotification>(
  "Notification",
  notificationSchema
);
