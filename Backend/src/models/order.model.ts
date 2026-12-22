import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { SaleUnit } from "./product.model";

export type OrderStatus =
  | "created"
  | "paid"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "return_requested"
  | "returned";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "verification_pending"
  | "paid"
  | "failed"
  | "cancelled"
  | "refund_initiated"
  | "refunded"
  | "partially_refunded";

export type PaymentMethod =
  | "razorpay"
  | "upi"
  | "card"
  | "netbanking"
  | "cod";

export interface IOrderItem {
  productId: mongoose.Types.ObjectId;
  variantId: mongoose.Types.ObjectId;
  name: string;
  colour: string;
  image: string;
  unit: SaleUnit;
  quantity: number;
  originalUnitPricePaise?: number;
  discountPerUnitPaise?: number;
  unitPricePaise: number;
  linePaise: number;
  saleCampaignId?: mongoose.Types.ObjectId | null;
  saleCampaignName?: string | null;
}

export interface IShippingAddress {
  fullName: string;
  phone: string;
  houseNumber?: string;
  street?: string;
  locality?: string;
  postOffice?: string;
  line1: string;
  line2?: string;
  landmark?: string;
  city: string;
  district?: string;
  state: string;
  pincode: string;
  country: string;
}

export interface IOrderStatusHistoryEntry {
  status: OrderStatus;
  note: string;
  adminId?: mongoose.Types.ObjectId | null;
  at: Date;
}

export interface IOrderTracking {
  courier: string;
  trackingNumber: string;
  trackingUrl: string;
}

export interface IShipmentStatusHistoryEntry {
  status: string;
  location?: string;
  activity?: string;
  at: Date;
}

export interface IOrderShipment {
  provider: string;
  shiprocketOrderId?: string;
  shipmentId?: string;
  awbCode?: string;
  courierName?: string;
  status?: string;
  trackingUrl?: string;
  labelUrl?: string;
  manifestUrl?: string;
  estimatedDeliveryDate?: string;
  bookedAt?: Date | null;
  pickupScheduledAt?: Date | null;
  cancelledAt?: Date | null;
  lastSyncedAt?: Date | null;
  lastError?: string;
  shipmentStatusHistory: IShipmentStatusHistoryEntry[];
}

export interface IOrderPayment {
  method: PaymentMethod;
  status: PaymentStatus;
  currency?: string;
  gatewayOrderId?: string;
  gatewayOrderIds?: string[];
  gatewayPaymentId?: string;
  gatewaySignature?: string;
  paidAt?: Date | null;
  failureReason?: string;
  refundedPaise: number;
  refundIds?: string[];
  failedRefundIds?: string[];
  refundInProgress?: boolean;
  refundLockAt?: Date | null;
  lastRefundId?: string;
  lastRefundStatus?: string;
}

export interface IOrder {
  orderNumber: string;
  userId: mongoose.Types.ObjectId;
  items: IOrderItem[];
  shippingAddress: IShippingAddress;
  subtotalPaise: number;
  shippingPaise: number;
  codCalculationBasePaise?: number;
  codChargePaise?: number;
  platformFeePaise: number;
  shippingProvider: string;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  couponCode?: string | null;
  payment: IOrderPayment;
  status: OrderStatus;
  statusHistory: IOrderStatusHistoryEntry[];
  tracking: IOrderTracking;
  shipment?: IOrderShipment;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<IOrder>;

const orderItemSchema = new Schema<IOrderItem>(
  {
    productId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true },
    colour: { type: String, required: true, trim: true },
    image: { type: String, default: "" },
    unit: { type: String, enum: ["metre", "piece", "set"], required: true },
    quantity: { type: Number, required: true, min: 0.25 },
    unitPricePaise: { type: Number, required: true, min: 0 },
    originalUnitPricePaise: { type: Number, min: 0 },
    discountPerUnitPaise: { type: Number, min: 0, default: 0 },
    linePaise: { type: Number, required: true, min: 0 },
    saleCampaignId: { type: Schema.Types.ObjectId, ref: "SaleCampaign", default: null },
    saleCampaignName: { type: String, default: null },
  },
  { _id: false }
);

const shippingAddressSchema = new Schema<IShippingAddress>(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    houseNumber: { type: String, default: "", trim: true },
    street: { type: String, default: "", trim: true },
    locality: { type: String, default: "", trim: true },
    postOffice: { type: String, default: "", trim: true },
    line1: { type: String, required: true, trim: true },
    line2: { type: String, default: "", trim: true },
    landmark: { type: String, default: "", trim: true },
    city: { type: String, required: true, trim: true },
    district: { type: String, default: "", trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    country: { type: String, default: "India", trim: true },
  },
  { _id: false }
);

const statusHistorySchema = new Schema<IOrderStatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: [
        "created",
        "paid",
        "packed",
        "shipped",
        "delivered",
        "cancelled",
        "return_requested",
        "returned",
      ],
      required: true,
    },
    note: { type: String, default: "", trim: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now, required: true },
  },
  { _id: false }
);

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    items: {
      type: [orderItemSchema],
      required: true,
    },
    shippingAddress: {
      type: shippingAddressSchema,
      required: true,
    },
    subtotalPaise: { type: Number, required: true, min: 0 },
    shippingPaise: { type: Number, required: true, min: 0, default: 0 },
    codCalculationBasePaise: { type: Number, required: true, min: 0, default: 0 },
    codChargePaise: { type: Number, required: true, min: 0, default: 0 },
    platformFeePaise: { type: Number, required: true, min: 0, max: 0, default: 0 },
    shippingProvider: { type: String, default: "Shiprocket Lite", trim: true },
    discountPaise: { type: Number, required: true, min: 0, default: 0 },
    taxPaise: { type: Number, required: true, min: 0, default: 0 },
    totalPaise: { type: Number, required: true, min: 0 },
    couponCode: { type: String, default: null, trim: true },
    payment: {
      method: {
        type: String,
        enum: ["razorpay", "upi", "card", "netbanking", "cod"],
        required: true,
      },
      status: {
        type: String,
        enum: [
          "pending",
          "processing",
          "verification_pending",
          "paid",
          "failed",
          "cancelled",
          "refund_initiated",
          "refunded",
          "partially_refunded",
        ],
        default: "pending",
        required: true,
      },
      currency: { type: String, default: "INR", trim: true },
      gatewayOrderId: { type: String, default: "", index: true },
      gatewayOrderIds: { type: [String], default: [], index: true },
      gatewayPaymentId: { type: String, default: "", index: true },
      gatewaySignature: { type: String, default: "" },
      paidAt: { type: Date, default: null },
      failureReason: { type: String, default: "", trim: true },
      refundedPaise: { type: Number, default: 0, min: 0 },
      refundIds: { type: [String], default: [] },
      failedRefundIds: { type: [String], default: [] },
      refundInProgress: { type: Boolean, default: false },
      refundLockAt: { type: Date, default: null },
      lastRefundId: { type: String, default: "", trim: true },
      lastRefundStatus: { type: String, default: "", trim: true },
    },
    status: {
      type: String,
      enum: [
        "created",
        "paid",
        "packed",
        "shipped",
        "delivered",
        "cancelled",
        "return_requested",
        "returned",
      ],
      default: "created",
      required: true,
      index: true,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    tracking: {
      courier: { type: String, default: "", trim: true },
      trackingNumber: { type: String, default: "", trim: true },
      trackingUrl: { type: String, default: "", trim: true },
    },
    shipment: {
      provider: { type: String, default: "Shiprocket Lite", trim: true },
      shiprocketOrderId: { type: String, default: "", trim: true, index: true },
      shipmentId: { type: String, default: "", trim: true, index: true },
      awbCode: { type: String, default: "", trim: true, index: true },
      courierName: { type: String, default: "", trim: true },
      status: { type: String, default: "", trim: true },
      trackingUrl: { type: String, default: "", trim: true },
      labelUrl: { type: String, default: "", trim: true },
      manifestUrl: { type: String, default: "", trim: true },
      estimatedDeliveryDate: { type: String, default: "", trim: true },
      bookedAt: { type: Date, default: null },
      pickupScheduledAt: { type: Date, default: null },
      cancelledAt: { type: Date, default: null },
      lastSyncedAt: { type: Date, default: null },
      lastError: { type: String, default: "", trim: true },
      shipmentStatusHistory: {
        type: [
          {
            status: { type: String, required: true, trim: true },
            location: { type: String, default: "", trim: true },
            activity: { type: String, default: "", trim: true },
            at: { type: Date, default: Date.now },
          },
        ],
        default: [],
      },
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

orderSchema.index({ createdAt: -1, status: 1 });

export const Order: Model<IOrder> =
  (mongoose.models.Order as Model<IOrder> | undefined) ??
  mongoose.model<IOrder>("Order", orderSchema);
