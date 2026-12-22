import mongoose, { Schema, type Document } from "mongoose";

export type ContentSectionType =
  | "heading"
  | "rich_text"
  | "image"
  | "image_text"
  | "text_image"
  | "list"
  | "highlight";

export interface IContentSectionImage {
  url: string;
  publicId: string;
  alt?: string;
}

export interface IContentSection {
  id: string;
  type: ContentSectionType;
  heading?: string;
  body?: string;
  image?: IContentSectionImage | null;
  items?: string[];
  order: number;
}

export interface IContentPage extends Document {
  slug: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  body: string;
  sections: IContentSection[];
  displayOrder: number;
  isPublished: boolean;
  publishedAt?: Date | null;
  createdBy?: mongoose.Types.ObjectId | null;
  updatedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const sectionImageSchema = new Schema<IContentSectionImage>(
  {
    url: { type: String, required: true, trim: true, maxlength: 1000 },
    publicId: { type: String, default: "", trim: true, maxlength: 300 },
    alt: { type: String, default: "", trim: true, maxlength: 300 },
  },
  { _id: false }
);

const contentSectionSchema = new Schema<IContentSection>(
  {
    id: { type: String, required: true, trim: true, maxlength: 80 },
    type: {
      type: String,
      required: true,
      enum: ["heading", "rich_text", "image", "image_text", "text_image", "list", "highlight"],
    },
    heading: { type: String, default: "", trim: true, maxlength: 240 },
    body: { type: String, default: "", trim: true, maxlength: 20000 },
    image: { type: sectionImageSchema, default: null },
    items: { type: [String], default: [] },
    order: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const contentPageSchema = new Schema<IContentPage>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9-]+$/,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    metaTitle: {
      type: String,
      default: "",
      trim: true,
      maxlength: 180,
    },
    metaDescription: {
      type: String,
      default: "",
      trim: true,
      maxlength: 400,
    },
    body: {
      type: String,
      default: "",
      maxlength: 100000,
    },
    sections: {
      type: [contentSectionSchema],
      default: [],
    },
    displayOrder: {
      type: Number,
      default: 0,
      min: 0,
    },
    isPublished: {
      type: Boolean,
      default: false,
      index: true,
    },
    publishedAt: {
      type: Date,
      default: null,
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
  { timestamps: true }
);

export const ContentPage = mongoose.model<IContentPage>("ContentPage", contentPageSchema);
