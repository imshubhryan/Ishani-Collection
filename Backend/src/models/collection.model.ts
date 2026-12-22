import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { IStoredImage } from "./category.model";

export interface ICollection {
  name: string;
  slug: string;
  description: string;
  banner?: IStoredImage | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CollectionDocument = HydratedDocument<ICollection>;

const bannerImageSchema = new Schema<IStoredImage>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const collectionSchema = new Schema<ICollection>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    banner: {
      type: bannerImageSchema,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

collectionSchema.index({ name: 1 });

export const CollectionModel: Model<ICollection> =
  (mongoose.models.Collection as Model<ICollection> | undefined) ??
  mongoose.model<ICollection>("Collection", collectionSchema);
