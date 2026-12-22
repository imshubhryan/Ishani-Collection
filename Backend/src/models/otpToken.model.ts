import mongoose, {
  type HydratedDocument,
  type Model,
  Schema,
  type Types,
} from "mongoose";
import type { OtpPurpose } from "../types/auth.types";

export interface IOtpToken {
  userId: Types.ObjectId;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
}

export type OtpTokenDocument = HydratedDocument<IOtpToken>;

const otpTokenSchema = new Schema<IOtpToken>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  purpose: {
    type: String,
    enum: ["verify_email", "reset_password"],
    required: true,
  },
  otpHash: {
    type: String,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  attempts: {
    type: Number,
    default: 0,
    required: true,
  },
  lastSentAt: {
    type: Date,
    required: true,
  },
});

otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpTokenSchema.index({ userId: 1, purpose: 1 });

export const OtpTokenModel: Model<IOtpToken> = mongoose.model<IOtpToken>(
  "OtpToken",
  otpTokenSchema
);
