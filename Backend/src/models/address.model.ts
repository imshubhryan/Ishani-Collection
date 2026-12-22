import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export type AddressLabel = "Home" | "Work" | "Other";

export interface IAddress {
  userId: mongoose.Types.ObjectId;
  fullName: string;
  phone: string;
  houseNumber?: string;
  street?: string;
  locality?: string;
  postOffice?: string;
  line1: string;
  line2: string;
  landmark: string;
  city: string;
  district?: string;
  state: string;
  pincode: string;
  country?: string;
  label: AddressLabel;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type AddressDocument = HydratedDocument<IAddress>;

const addressSchema = new Schema<IAddress>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    fullName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, match: /^[6-9]\d{9}$/ },
    houseNumber: { type: String, default: "", trim: true, maxlength: 80 },
    street: { type: String, default: "", trim: true, maxlength: 120 },
    locality: { type: String, default: "", trim: true, maxlength: 120 },
    postOffice: { type: String, default: "", trim: true, maxlength: 120 },
    line1: { type: String, required: true, trim: true, maxlength: 160 },
    line2: { type: String, default: "", trim: true, maxlength: 160 },
    landmark: { type: String, default: "", trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    district: { type: String, default: "", trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: { type: String, required: true, trim: true, match: /^[1-9]\d{5}$/ },
    country: { type: String, default: "India", trim: true, maxlength: 60 },
    label: {
      type: String,
      enum: ["Home", "Work", "Other"],
      default: "Home",
      required: true,
    },
    isDefault: { type: Boolean, default: false, required: true },
  },
  { timestamps: true }
);

addressSchema.index({ userId: 1, isDefault: -1, updatedAt: -1 });

export const AddressModel: Model<IAddress> = mongoose.model<IAddress>(
  "Address",
  addressSchema
);
