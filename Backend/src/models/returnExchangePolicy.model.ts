import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";

export interface IReturnWarehouseAddress {
  name: string;
  phone: string;
  email: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

export interface IReturnPackageDefaults {
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
}

export interface IReturnExchangePolicyFaq {
  question: string;
  answer: string;
}

export interface IReturnExchangePolicySection {
  key: string;
  title: string;
  body: string;
}

export interface IReturnExchangePolicy {
  key: string;
  isPublished: boolean;
  returnWindowDays: number | null;
  exchangeWindowDays: number | null;
  eligibleCategoryIds: mongoose.Types.ObjectId[];
  nonReturnableCategoryIds: mongoose.Types.ObjectId[];
  nonReturnableProductIds: mongoose.Types.ObjectId[];
  conditionRequirements: string;
  returnShippingResponsibility: string;
  refundRules: string;
  exchangeRules: string;
  codRefundRules: string;
  returnWarehouse: IReturnWarehouseAddress;
  defaultPackage: IReturnPackageDefaults;
  policySections: IReturnExchangePolicySection[];
  faqs: IReturnExchangePolicyFaq[];
  updatedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ReturnExchangePolicyDocument = HydratedDocument<IReturnExchangePolicy>;

const returnExchangePolicySchema = new Schema<IReturnExchangePolicy>(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    isPublished: { type: Boolean, default: false },
    returnWindowDays: { type: Number, default: null, min: 0 },
    exchangeWindowDays: { type: Number, default: null, min: 0 },
    eligibleCategoryIds: { type: [Schema.Types.ObjectId], ref: "Category", default: [] },
    nonReturnableCategoryIds: { type: [Schema.Types.ObjectId], ref: "Category", default: [] },
    nonReturnableProductIds: { type: [Schema.Types.ObjectId], ref: "Product", default: [] },
    conditionRequirements: { type: String, default: "", trim: true },
    returnShippingResponsibility: { type: String, default: "", trim: true },
    refundRules: { type: String, default: "", trim: true },
    exchangeRules: { type: String, default: "", trim: true },
    codRefundRules: { type: String, default: "", trim: true },
    returnWarehouse: {
      name: { type: String, default: "", trim: true },
      phone: { type: String, default: "", trim: true },
      email: { type: String, default: "", trim: true },
      addressLine1: { type: String, default: "", trim: true },
      city: { type: String, default: "", trim: true },
      state: { type: String, default: "", trim: true },
      pincode: { type: String, default: "", trim: true },
      country: { type: String, default: "India", trim: true },
    },
    defaultPackage: {
      weightKg: { type: Number, default: 0.5, min: 0.05 },
      lengthCm: { type: Number, default: 30, min: 1 },
      breadthCm: { type: Number, default: 24, min: 1 },
      heightCm: { type: Number, default: 6, min: 1 },
    },
    policySections: {
      type: [
        {
          key: { type: String, required: true, trim: true },
          title: { type: String, required: true, trim: true },
          body: { type: String, default: "", trim: true },
        },
      ],
      default: [],
    },
    faqs: {
      type: [
        {
          question: { type: String, required: true, trim: true },
          answer: { type: String, required: true, trim: true },
        },
      ],
      default: [],
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export const ReturnExchangePolicy: Model<IReturnExchangePolicy> =
  (mongoose.models.ReturnExchangePolicy as Model<IReturnExchangePolicy> | undefined) ??
  mongoose.model<IReturnExchangePolicy>("ReturnExchangePolicy", returnExchangePolicySchema);
