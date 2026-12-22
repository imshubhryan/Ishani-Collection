import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export type AuditEntityType =
  | "auth"
  | "product"
  | "category"
  | "collection"
  | "inventory"
  | "order"
  | "customer"
  | "coupon"
  | "sale_campaign"
  | "banner"
  | "content"
  | "contact_inquiry"
  | "settings";

export interface IAuditLog {
  adminId: mongoose.Types.ObjectId;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
  createdAt: Date;
}

export type AuditLogDocument = HydratedDocument<IAuditLog>;

const auditLogSchema = new Schema<IAuditLog>(
  {
    adminId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    entityType: {
      type: String,
      enum: [
        "auth",
        "product",
        "category",
        "collection",
        "inventory",
        "order",
        "customer",
        "coupon",
        "sale_campaign",
        "banner",
        "content",
        "contact_inquiry",
        "settings",
      ],
      required: true,
      index: true,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    before: {
      type: Schema.Types.Mixed,
      default: null,
    },
    after: {
      type: Schema.Types.Mixed,
      default: null,
    },
    ip: {
      type: String,
      required: true,
      default: "unknown",
    },
    createdAt: {
      type: Date,
      default: Date.now,
      required: true,
      index: true,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

auditLogSchema.index({ createdAt: -1, entityType: 1 });

export const AuditLog: Model<IAuditLog> =
  (mongoose.models.AuditLog as Model<IAuditLog> | undefined) ??
  mongoose.model<IAuditLog>("AuditLog", auditLogSchema);
