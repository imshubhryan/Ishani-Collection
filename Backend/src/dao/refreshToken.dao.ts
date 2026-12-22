import type { Types } from "mongoose";
import {
  RefreshTokenModel,
  type RefreshTokenDocument,
} from "../models/refreshToken.model";

export interface CreateRefreshTokenInput {
  userId: string | Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string;
  ip: string;
}

export const refreshTokenDao = {
  async createToken(
    data: CreateRefreshTokenInput
  ): Promise<RefreshTokenDocument> {
    return RefreshTokenModel.create({
      userId: data.userId,
      tokenHash: data.tokenHash,
      expiresAt: data.expiresAt,
      revokedAt: null,
      userAgent: data.userAgent,
      ip: data.ip,
    });
  },

  async findByTokenHash(
    tokenHash: string
  ): Promise<RefreshTokenDocument | null> {
    return RefreshTokenModel.findOne({ tokenHash }).exec();
  },

  async revokeById(
    id: string | Types.ObjectId,
    revokedAt: Date = new Date()
  ): Promise<void> {
    await RefreshTokenModel.findByIdAndUpdate(id, {
      $set: { revokedAt },
    }).exec();
  },

  async revokeAllByUserId(
    userId: string | Types.ObjectId,
    revokedAt: Date = new Date()
  ): Promise<void> {
    await RefreshTokenModel.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt } }
    ).exec();
  },

  async findActiveByUserId(
    userId: string | Types.ObjectId,
    now: Date = new Date()
  ): Promise<RefreshTokenDocument[]> {
    return RefreshTokenModel.find({
      userId,
      revokedAt: null,
      expiresAt: { $gt: now },
    })
      .sort({ updatedAt: -1 })
      .exec();
  },

  async findActiveByUserAndId(
    userId: string | Types.ObjectId,
    sessionId: string
  ): Promise<RefreshTokenDocument | null> {
    return RefreshTokenModel.findOne({
      _id: sessionId,
      userId,
      revokedAt: null,
    }).exec();
  },
};
