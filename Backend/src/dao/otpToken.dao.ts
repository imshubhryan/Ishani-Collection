import type { Types } from "mongoose";
import { OtpTokenModel, type OtpTokenDocument } from "../models/otpToken.model";
import type { OtpPurpose } from "../types/auth.types";

export const otpTokenDao = {
  async findByUserAndPurpose(
    userId: string | Types.ObjectId,
    purpose: OtpPurpose
  ): Promise<OtpTokenDocument | null> {
    return OtpTokenModel.findOne({ userId, purpose }).exec();
  },

  async replaceToken(data: {
    userId: string | Types.ObjectId;
    purpose: OtpPurpose;
    otpHash: string;
    expiresAt: Date;
    lastSentAt: Date;
  }): Promise<OtpTokenDocument> {
    await OtpTokenModel.deleteMany({
      userId: data.userId,
      purpose: data.purpose,
    }).exec();

    return OtpTokenModel.create({
      userId: data.userId,
      purpose: data.purpose,
      otpHash: data.otpHash,
      expiresAt: data.expiresAt,
      attempts: 0,
      lastSentAt: data.lastSentAt,
    });
  },

  async incrementAttempts(
    id: string | Types.ObjectId
  ): Promise<OtpTokenDocument | null> {
    return OtpTokenModel.findByIdAndUpdate(
      id,
      { $inc: { attempts: 1 } },
      { returnDocument: "after" }
    ).exec();
  },

  async invalidateToken(
    id: string | Types.ObjectId,
    attempts: number
  ): Promise<void> {
    await OtpTokenModel.findByIdAndUpdate(id, {
      $set: { otpHash: "invalidated", attempts },
    }).exec();
  },

  async deleteById(id: string | Types.ObjectId): Promise<void> {
    await OtpTokenModel.findByIdAndDelete(id).exec();
  },

  async deleteByUserAndPurpose(
    userId: string | Types.ObjectId,
    purpose: OtpPurpose
  ): Promise<void> {
    await OtpTokenModel.deleteMany({ userId, purpose }).exec();
  },
};
