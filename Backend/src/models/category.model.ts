import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export interface IStoredImage {
  url: string;
  publicId: string;
}

export interface ICategory {
  name: string;
  slug: string;
  image?: IStoredImage | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryDocument = HydratedDocument<ICategory>;

const storedImageSchema = new Schema<IStoredImage>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const categorySchema = new Schema<ICategory>(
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
    image: {
      type: storedImageSchema,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

categorySchema.index({ sortOrder: 1, name: 1 });

export const Category: Model<ICategory> =
  (mongoose.models.Category as Model<ICategory> | undefined) ??
  mongoose.model<ICategory>("Category", categorySchema);
