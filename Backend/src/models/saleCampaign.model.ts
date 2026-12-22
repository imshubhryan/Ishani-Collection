import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export type SaleDiscountType = "percentage" | "fixed";
export type SaleTargetType = "products" | "categories" | "collections" | "all";
export type SaleCampaignStatus =
  | "draft"
  | "scheduled"
  | "active"
  | "expired"
  | "inactive";

export interface ISaleCampaign {
  name: string;
  description: string;
  discountType: SaleDiscountType;
  discountValue: number;
  targetType: SaleTargetType;
  productIds: mongoose.Types.ObjectId[];
  categoryIds: mongoose.Types.ObjectId[];
  collectionIds: mongoose.Types.ObjectId[];
  startsAt: Date;
  endsAt: Date;
  status: SaleCampaignStatus;
  isDeleted: boolean;
  createdBy?: mongoose.Types.ObjectId | null;
  updatedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SaleCampaignDocument = HydratedDocument<ISaleCampaign>;

const saleCampaignSchema = new Schema<ISaleCampaign>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 1,
    },
    targetType: {
      type: String,
      enum: ["products", "categories", "collections", "all"],
      required: true,
      index: true,
    },
    productIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Product" }],
      default: [],
    },
    categoryIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Category" }],
      default: [],
    },
    collectionIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Collection" }],
      default: [],
    },
    startsAt: {
      type: Date,
      required: true,
    },
    endsAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["draft", "scheduled", "active", "expired", "inactive"],
      default: "draft",
      required: true,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      required: true,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

saleCampaignSchema.index({ isDeleted: 1, status: 1, startsAt: 1, endsAt: 1 });
saleCampaignSchema.index({ targetType: 1, productIds: 1 });
saleCampaignSchema.index({ targetType: 1, categoryIds: 1 });
saleCampaignSchema.index({ targetType: 1, collectionIds: 1 });

export const SaleCampaign: Model<ISaleCampaign> =
  (mongoose.models.SaleCampaign as Model<ISaleCampaign> | undefined) ??
  mongoose.model<ISaleCampaign>("SaleCampaign", saleCampaignSchema);
