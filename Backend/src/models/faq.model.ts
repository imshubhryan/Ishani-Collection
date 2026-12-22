import mongoose, { Schema, type Document } from "mongoose";

export const FAQ_CATEGORIES = [
  "Ordering & Shopping",
  "Fabric & Cut Guide",
  "Payments",
  "Shipping & Dispatch",
  "Returns & Exchanges",
  "Orders & Tracking",
] as const;

export type FaqCategory = string;

export interface IFaq extends Document {
  question: string;
  answer: string;
  category: FaqCategory;
  order: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const faqSchema = new Schema<IFaq>(
  {
    question: {
      type: String,
      required: true,
      trim: true,
      maxlength: 400,
    },
    answer: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    category: {
      type: String,
      trim: true,
      minlength: 2,
      maxlength: 80,
      default: "Ordering & Shopping",
      index: true,
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { timestamps: true }
);

faqSchema.index({ isActive: 1, category: 1, order: 1 });

export const Faq = mongoose.model<IFaq>("Faq", faqSchema);
