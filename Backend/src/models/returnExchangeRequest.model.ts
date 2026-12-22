import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { SaleUnit } from "./product.model";

export type ReturnExchangeType = "RETURN" | "EXCHANGE";

export type ReturnExchangeInternalStatus =
  | "REQUESTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "REVERSE_PICKUP_PENDING"
  | "REVERSE_PICKUP_BOOKED"
  | "PICKED_UP"
  | "RETURN_IN_TRANSIT"
  | "RECEIVED_AT_WAREHOUSE"
  | "QUALITY_CHECK"
  | "INSPECTION_FAILED"
  | "REFUND_PENDING"
  | "REFUND_INITIATED"
  | "REFUNDED"
  | "EXCHANGE_APPROVED"
  | "EXCHANGE_SHIPMENT_PENDING"
  | "EXCHANGE_SHIPPED"
  | "EXCHANGE_DELIVERED"
  | "COMPLETED"
  | "CANCELLED";

export type ReturnExchangeShipmentStatus =
  | "NOT_STARTED"
  | "PENDING_RETRY"
  | "FAILED"
  | "BOOKED"
  | "PICKUP_SCHEDULED"
  | "PICKUP_FAILED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED"
  | "LOST"
  | "DAMAGED";

export type ReturnExchangeRefundStatus =
  | "NONE"
  | "ELIGIBLE"
  | "PENDING"
  | "INITIATED"
  | "CONFIRMED"
  | "FAILED"
  | "COD_MANUAL_PENDING"
  | "COD_MANUAL_COMPLETED";

export type ReturnExchangeInspectionStatus = "PENDING" | "PASSED" | "FAILED";

export interface IReturnExchangeItem {
  productId: mongoose.Types.ObjectId;
  variantId: mongoose.Types.ObjectId;
  name: string;
  colour: string;
  unit: SaleUnit;
  quantity: number;
  unitPricePaise: number;
  linePaise: number;
  image: string;
}

export interface IReturnExchangeImage {
  url: string;
  publicId: string;
}

export interface IExchangeVariantSelection {
  variantId: mongoose.Types.ObjectId;
  colourName: string;
  sku: string;
}

export interface IReturnExchangeAdminNote {
  note: string;
  adminId: mongoose.Types.ObjectId;
  at: Date;
}

export interface IReturnExchangeStatusHistoryEntry {
  status: ReturnExchangeInternalStatus;
  note: string;
  actorType: "customer" | "admin" | "system" | "webhook";
  actorId?: mongoose.Types.ObjectId | null;
  at: Date;
}

export interface IReturnExchangeRequest {
  requestId: string;
  customer: mongoose.Types.ObjectId;
  originalOrder: mongoose.Types.ObjectId;
  items: IReturnExchangeItem[];
  requestType: ReturnExchangeType;
  reason: string;
  description: string;
  images: IReturnExchangeImage[];
  exchangeVariant?: IExchangeVariantSelection | null;
  internalStatus: ReturnExchangeInternalStatus;
  shipmentStatus: ReturnExchangeShipmentStatus;
  refundStatus: ReturnExchangeRefundStatus;
  inspectionStatus: ReturnExchangeInspectionStatus;
  inspectionNotes: string;
  shiprocketReturnOrderId: string;
  shiprocketReturnShipmentId: string;
  returnAwb: string;
  returnCourier: string;
  returnPickupStatus: string;
  returnTrackingUrl: string;
  lastSyncedAt: Date | null;
  lastProviderError: string;
  retryCount: number;
  lastRawEvent: string;
  exchangeShiprocketOrderId: string;
  exchangeShipmentId: string;
  exchangeAwb: string;
  exchangeCourier: string;
  exchangeTrackingUrl: string;
  exchangeShipmentStatus: string;
  refundAmountPaise: number;
  razorpayRefundId: string;
  refundInitiatedAt: Date | null;
  refundConfirmedAt: Date | null;
  adminNotes: IReturnExchangeAdminNote[];
  statusHistory: IReturnExchangeStatusHistoryEntry[];
  idempotencyKey?: string;
  requestedAt: Date;
  approvedAt: Date | null;
  receivedAt: Date | null;
  inspectedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ReturnExchangeRequestDocument = HydratedDocument<IReturnExchangeRequest>;

const returnExchangeItemSchema = new Schema<IReturnExchangeItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true },
    colour: { type: String, required: true, trim: true },
    unit: { type: String, enum: ["metre", "piece"], required: true },
    quantity: { type: Number, required: true, min: 0.5 },
    unitPricePaise: { type: Number, required: true, min: 0 },
    linePaise: { type: Number, required: true, min: 0 },
    image: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const returnExchangeImageSchema = new Schema<IReturnExchangeImage>(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const exchangeVariantSchema = new Schema<IExchangeVariantSelection>(
  {
    variantId: { type: Schema.Types.ObjectId, required: true },
    colourName: { type: String, required: true, trim: true },
    sku: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const adminNoteSchema = new Schema<IReturnExchangeAdminNote>(
  {
    note: { type: String, required: true, trim: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, default: Date.now, required: true },
  },
  { _id: false }
);

const statusHistorySchema = new Schema<IReturnExchangeStatusHistoryEntry>(
  {
    status: { type: String, required: true },
    note: { type: String, default: "", trim: true },
    actorType: {
      type: String,
      enum: ["customer", "admin", "system", "webhook"],
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now, required: true },
  },
  { _id: false }
);

const returnExchangeRequestSchema = new Schema<IReturnExchangeRequest>(
  {
    requestId: { type: String, required: true, unique: true, trim: true, index: true },
    customer: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    originalOrder: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    items: {
      type: [returnExchangeItemSchema],
      required: true,
      validate: [(v: IReturnExchangeItem[]) => v.length > 0, "At least one item is required"],
    },
    requestType: { type: String, enum: ["RETURN", "EXCHANGE"], required: true, index: true },
    reason: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    images: { type: [returnExchangeImageSchema], default: [] },
    exchangeVariant: { type: exchangeVariantSchema, default: null },
    internalStatus: {
      type: String,
      enum: [
        "REQUESTED",
        "UNDER_REVIEW",
        "APPROVED",
        "REJECTED",
        "REVERSE_PICKUP_PENDING",
        "REVERSE_PICKUP_BOOKED",
        "PICKED_UP",
        "RETURN_IN_TRANSIT",
        "RECEIVED_AT_WAREHOUSE",
        "QUALITY_CHECK",
        "INSPECTION_FAILED",
        "REFUND_PENDING",
        "REFUND_INITIATED",
        "REFUNDED",
        "EXCHANGE_APPROVED",
        "EXCHANGE_SHIPMENT_PENDING",
        "EXCHANGE_SHIPPED",
        "EXCHANGE_DELIVERED",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "REQUESTED",
      index: true,
    },
    shipmentStatus: {
      type: String,
      enum: [
        "NOT_STARTED",
        "PENDING_RETRY",
        "FAILED",
        "BOOKED",
        "PICKUP_SCHEDULED",
        "PICKUP_FAILED",
        "IN_TRANSIT",
        "DELIVERED",
        "CANCELLED",
        "LOST",
        "DAMAGED",
      ],
      default: "NOT_STARTED",
      index: true,
    },
    refundStatus: {
      type: String,
      enum: [
        "NONE",
        "ELIGIBLE",
        "PENDING",
        "INITIATED",
        "CONFIRMED",
        "FAILED",
        "COD_MANUAL_PENDING",
        "COD_MANUAL_COMPLETED",
      ],
      default: "NONE",
    },
    inspectionStatus: {
      type: String,
      enum: ["PENDING", "PASSED", "FAILED"],
      default: "PENDING",
    },
    inspectionNotes: { type: String, default: "", trim: true },
    shiprocketReturnOrderId: { type: String, default: "", trim: true },
    shiprocketReturnShipmentId: { type: String, default: "", trim: true },
    returnAwb: { type: String, default: "", trim: true, index: true },
    returnCourier: { type: String, default: "", trim: true },
    returnPickupStatus: { type: String, default: "", trim: true },
    returnTrackingUrl: { type: String, default: "", trim: true },
    lastSyncedAt: { type: Date, default: null },
    lastProviderError: { type: String, default: "", trim: true },
    retryCount: { type: Number, default: 0, min: 0 },
    lastRawEvent: { type: String, default: "", trim: true },
    exchangeShiprocketOrderId: { type: String, default: "", trim: true },
    exchangeShipmentId: { type: String, default: "", trim: true },
    exchangeAwb: { type: String, default: "", trim: true, index: true },
    exchangeCourier: { type: String, default: "", trim: true },
    exchangeTrackingUrl: { type: String, default: "", trim: true },
    exchangeShipmentStatus: { type: String, default: "", trim: true },
    refundAmountPaise: { type: Number, default: 0, min: 0 },
    razorpayRefundId: { type: String, default: "", trim: true },
    refundInitiatedAt: { type: Date, default: null },
    refundConfirmedAt: { type: Date, default: null },
    adminNotes: { type: [adminNoteSchema], default: [] },
    statusHistory: { type: [statusHistorySchema], default: [] },
    idempotencyKey: { type: String, trim: true, sparse: true, unique: true },
    requestedAt: { type: Date, default: Date.now, required: true },
    approvedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    inspectedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

returnExchangeRequestSchema.index({ customer: 1, createdAt: -1 });
returnExchangeRequestSchema.index({ originalOrder: 1, internalStatus: 1 });

export const ReturnExchangeRequest: Model<IReturnExchangeRequest> =
  (mongoose.models.ReturnExchangeRequest as Model<IReturnExchangeRequest> | undefined) ??
  mongoose.model<IReturnExchangeRequest>("ReturnExchangeRequest", returnExchangeRequestSchema);
