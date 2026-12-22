import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { IStoredImage } from "./category.model";

export type WorkType = "Printed" | "Embroidered" | "Woven" | "Plain" | "Handwork";
export type SaleUnit = "metre" | "piece" | "set";

export interface IProductVariant {
  _id: mongoose.Types.ObjectId;
  colourName: string;
  colourHex: string;
  sku: string;
  stockQty: number;
  images: IStoredImage[];
}

export interface IProduct {
  name: string;
  slug: string;
  description: string;
  category: mongoose.Types.ObjectId;
  collections: mongoose.Types.ObjectId[];
  workType: WorkType;
  composition: string;
  width: string;
  care: string;
  origin: string;
  saleUnit: SaleUnit;
  minOrderQty: number;
  orderStep: number;
  pricePaise: number;
  mrpPaise?: number | null;
  gstPercent: number;
  sku: string;
  variants: IProductVariant[];
  tags: string[];
  isActive: boolean;
  isFeatured: boolean;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ProductDocument = HydratedDocument<IProduct>;

const variantImageSchema = new Schema<IStoredImage>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const productVariantSchema = new Schema<IProductVariant>(
  {
    colourName: { type: String, required: true, trim: true },
    colourHex: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    stockQty: { type: Number, required: true, min: 0, default: 0 },
    images: {
      type: [variantImageSchema],
      default: [],
      validate: {
        validator: (arr: IStoredImage[]) => arr.length <= 8,
        message: "A variant can have at most 8 images",
      },
    },
  },
  { _id: true }
);

const productSchema = new Schema<IProduct>(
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
    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },
    collections: {
      type: [{ type: Schema.Types.ObjectId, ref: "Collection" }],
      default: [],
    },
    workType: {
      type: String,
      enum: ["Printed", "Embroidered", "Woven", "Plain", "Handwork"],
      required: true,
    },
    composition: {
      type: String,
      required: true,
      trim: true,
    },
    width: {
      type: String,
      required: true,
      trim: true,
    },
    care: {
      type: String,
      default: "",
      trim: true,
    },
    origin: {
      type: String,
      default: "",
      trim: true,
    },
    saleUnit: {
      type: String,
      enum: ["metre", "piece", "set"],
      required: true,
    },
    minOrderQty: {
      type: Number,
      required: true,
      min: 0.25,
      default: 1,
    },
    orderStep: {
      type: Number,
      required: true,
      min: 0.25,
      default: 0.5,
    },
    pricePaise: {
      type: Number,
      required: true,
      min: 0,
    },
    mrpPaise: {
      type: Number,
      default: null,
    },
    gstPercent: {
      type: Number,
      required: true,
      min: 0,
      max: 28,
      default: 5,
    },
    sku: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    variants: {
      type: [productVariantSchema],
      default: [],
      validate: {
        validator: (arr: IProductVariant[]) => arr.length >= 1,
        message: "At least one product variant is required",
      },
    },
    tags: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
      index: true,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      required: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

productSchema.pre("validate", function (this: ProductDocument) {
  if (
    typeof this.mrpPaise === "number" &&
    this.mrpPaise < this.pricePaise
  ) {
    this.invalidate(
      "mrpPaise",
      "MRP must be greater than or equal to selling price"
    );
  }
});

productSchema.index({ name: "text", sku: "text", tags: "text" });
productSchema.index({ isActive: 1, isArchived: 1, isFeatured: -1, createdAt: -1 });
productSchema.index({ isActive: 1, isArchived: 1, pricePaise: 1 });

export const Product: Model<IProduct> =
  (mongoose.models.Product as Model<IProduct> | undefined) ??
  mongoose.model<IProduct>("Product", productSchema);
