import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { IStoredImage } from "./category.model";

export type BannerPlacement = "hero" | "strip";

export interface IBanner {
  image?: IStoredImage | null;
  title: string;
  subtitle: string;
  link: string;
  placement: BannerPlacement;
  sortOrder: number;
  isActive: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type BannerDocument = HydratedDocument<IBanner>;

const bannerImageSchema = new Schema<IStoredImage>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const bannerSchema = new Schema<IBanner>(
  {
    image: {
      type: bannerImageSchema,
      required: false,
      default: null,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    subtitle: {
      type: String,
      default: "",
      trim: true,
    },
    link: {
      type: String,
      default: "",
      trim: true,
    },
    placement: {
      type: String,
      enum: ["hero", "strip"],
      default: "hero",
      required: true,
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
      index: true,
    },
    startsAt: {
      type: Date,
      default: null,
    },
    endsAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

bannerSchema.index({ placement: 1, sortOrder: 1 });

export const Banner: Model<IBanner> =
  (mongoose.models.Banner as Model<IBanner> | undefined) ??
  mongoose.model<IBanner>("Banner", bannerSchema);
