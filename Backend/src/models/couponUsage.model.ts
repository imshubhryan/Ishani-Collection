import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export interface ICouponUsage {
  userId: mongoose.Types.ObjectId;
  couponCode: string;
  usedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CouponUsageDocument = HydratedDocument<ICouponUsage>;

const couponUsageSchema = new Schema<ICouponUsage>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    couponCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    usedCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

couponUsageSchema.index({ userId: 1, couponCode: 1 }, { unique: true });

export const CouponUsage: Model<ICouponUsage> =
  (mongoose.models.CouponUsage as Model<ICouponUsage> | undefined) ??
  mongoose.model<ICouponUsage>("CouponUsage", couponUsageSchema);
