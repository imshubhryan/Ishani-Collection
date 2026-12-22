import mongoose, { Schema, type Document } from "mongoose";

export interface ISocialLinks {
  instagram: string;
  facebook: string;
  pinterest: string;
  youtube: string;
}

export interface ISettings extends Document {
  storeName: string;
  supportEmail: string;
  whatsappNumber: string;
  supportHours: string;
  shippingProvider: string;
  baseCourierCostPaise: number;
  shippingFlatRatePaise: number;
  freeShippingAbovePaise: number;
  platformFeePaise: number;
  codChargesStatus: "pending_verification" | "verified";
  gstNumber: string;
  lowStockThreshold: number;
  announcementText: string;
  socialLinks: ISocialLinks;
  createdAt: Date;
  updatedAt: Date;
}

const socialLinksSchema = new Schema<ISocialLinks>(
  {
    instagram: { type: String, trim: true, default: "" },
    facebook: { type: String, trim: true, default: "" },
    pinterest: { type: String, trim: true, default: "" },
    youtube: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const settingsSchema = new Schema<ISettings>(
  {
    storeName: { type: String, trim: true, default: "Ishani Collection" },
    supportEmail: { type: String, trim: true, default: "" },
    whatsappNumber: { type: String, trim: true, default: "" },
    supportHours: {
      type: String,
      trim: true,
      default: "Mon–Sat, 10:00 AM – 6:30 PM IST",
    },
    shippingProvider: { type: String, trim: true, default: "Shiprocket Lite" },
    baseCourierCostPaise: { type: Number, min: 0, default: 5000 },
    shippingFlatRatePaise: { type: Number, min: 0, default: 7900 },
    freeShippingAbovePaise: { type: Number, min: 0, default: 250000 },
    platformFeePaise: { type: Number, min: 0, max: 0, default: 0 },
    codChargesStatus: {
      type: String,
      enum: ["pending_verification", "verified"],
      default: "verified",
    },
    gstNumber: { type: String, trim: true, default: "" },
    lowStockThreshold: { type: Number, min: 0, default: 5 },
    announcementText: { type: String, trim: true, default: "" },
    socialLinks: {
      type: socialLinksSchema,
      default: () => ({
        instagram: "",
        facebook: "",
        pinterest: "",
        youtube: "",
      }),
    },
  },
  { timestamps: true, collection: "settings" }
);

export const Settings = mongoose.model<ISettings>("Settings", settingsSchema);
