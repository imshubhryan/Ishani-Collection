import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export type EmailDispatchStatus = "pending" | "sent" | "failed";

export interface IEmailDispatchLog {
  eventKey: string;
  subject: string;
  status: EmailDispatchStatus;
  providerMessageId: string;
  attempts: number;
  lastError: string;
  sentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type EmailDispatchLogDocument = HydratedDocument<IEmailDispatchLog>;

const emailDispatchLogSchema = new Schema<IEmailDispatchLog>(
  {
    eventKey: { type: String, required: true, unique: true, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 240 },
    status: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
      required: true,
    },
    providerMessageId: { type: String, default: "", trim: true },
    attempts: { type: Number, default: 1, min: 1 },
    lastError: { type: String, default: "", trim: true, maxlength: 500 },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

emailDispatchLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const EmailDispatchLog: Model<IEmailDispatchLog> =
  (mongoose.models.EmailDispatchLog as Model<IEmailDispatchLog> | undefined) ||
  mongoose.model<IEmailDispatchLog>("EmailDispatchLog", emailDispatchLogSchema);
