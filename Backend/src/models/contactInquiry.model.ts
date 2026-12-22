import mongoose, { Schema, type Document } from "mongoose";

export type ContactInquiryStatus = "new" | "in_progress" | "resolved";

export interface IContactInquiry extends Document {
  name: string;
  email: string;
  subject: string;
  message: string;
  status: ContactInquiryStatus;
  adminNotes: string;
  createdAt: Date;
  updatedAt: Date;
}

const contactInquirySchema = new Schema<IContactInquiry>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    status: {
      type: String,
      enum: ["new", "in_progress", "resolved"],
      default: "new",
      index: true,
    },
    adminNotes: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
  },
  { timestamps: true }
);

contactInquirySchema.index({ status: 1, createdAt: -1 });

export const ContactInquiry = mongoose.model<IContactInquiry>(
  "ContactInquiry",
  contactInquirySchema
);
