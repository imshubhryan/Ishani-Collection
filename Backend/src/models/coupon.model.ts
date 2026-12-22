import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export type CouponType = "percent" | "flat";

export interface ICoupon {
  code: string;
  type: CouponType;
  value: number;
  maxDiscountPaise?: number | null;
  minOrderPaise: number;
  startsAt?: Date | null;
  endsAt?: Date | null;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  usedCount: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CouponDocument = HydratedDocument<ICoupon>;

const couponSchema = new Schema<ICoupon>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    type: {
      type: String,
      enum: ["percent", "flat"],
      required: true,
    },
    value: {
      type: Number,
      required: true,
      min: 1,
    },
    maxDiscountPaise: {
      type: Number,
      default: null,
      min: 0,
    },
    minOrderPaise: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    startsAt: {
      type: Date,
      default: null,
    },
    endsAt: {
      type: Date,
      default: null,
    },
    usageLimit: {
      type: Number,
      default: null,
      min: 1,
    },
    perUserLimit: {
      type: Number,
      default: null,
      min: 1,
    },
    usedCount: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

couponSchema.pre("validate", function (this: CouponDocument) {
  if (this.type === "percent" && (this.value < 1 || this.value > 100)) {
    this.invalidate("value", "Percent coupon value must be between 1 and 100");
  }
  if (this.startsAt && this.endsAt && this.endsAt < this.startsAt) {
    this.invalidate("endsAt", "End date must be after start date");
  }
});

export const Coupon: Model<ICoupon> =
  (mongoose.models.Coupon as Model<ICoupon> | undefined) ??
  mongoose.model<ICoupon>("Coupon", couponSchema);
