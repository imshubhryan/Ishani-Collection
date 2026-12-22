import crypto from "node:crypto";
import type { Types } from "mongoose";
import { env } from "../config/env";
import { otpTokenDao } from "../dao/otpToken.dao";
import type { OtpPurpose } from "../types/auth.types";
import { AppError } from "../types/common";
import { mailerService } from "./mailer.service";

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const hashOtp = (
  userId: string,
  purpose: OtpPurpose,
  otp: string
): string =>
  crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(`${userId}:${purpose}:${otp}`)
    .digest("hex");

const safeCompareHex = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
};

export const otpService = {
  async generateAndSendOtp(
    userId: Types.ObjectId | string,
    email: string,
    name: string,
    purpose: OtpPurpose,
    enforceCooldown: boolean
  ): Promise<void> {
    const userIdStr = userId.toString();
    const existing = await otpTokenDao.findByUserAndPurpose(userId, purpose);
    const now = new Date();

    if (existing) {
      const elapsedMs = now.getTime() - existing.lastSentAt.getTime();
      if (elapsedMs < OTP_COOLDOWN_MS) {
        if (enforceCooldown) {
          const remainingSec = Math.ceil((OTP_COOLDOWN_MS - elapsedMs) / 1000);
          throw new AppError(
            429,
            `Please wait ${remainingSec} seconds before requesting another code.`,
            "OTP_COOLDOWN",
            undefined,
            remainingSec
          );
        }
        return;
      }
    }

    const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const otpHash = hashOtp(userIdStr, purpose, otp);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

    await otpTokenDao.replaceToken({
      userId,
      purpose,
      otpHash,
      expiresAt,
      lastSentAt: now,
    });

    if (purpose === "verify_email") {
      await mailerService.sendVerificationOtpEmail(email, name, otp);
    } else {
      await mailerService.sendPasswordResetOtpEmail(email, name, otp);
    }
  },

  async forceSendVerificationOtp(
    userId: Types.ObjectId | string,
    email: string,
    name: string
  ): Promise<void> {
    const userIdStr = userId.toString();
    const now = new Date();
    const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const otpHash = hashOtp(userIdStr, "verify_email", otp);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

    await otpTokenDao.replaceToken({
      userId,
      purpose: "verify_email",
      otpHash,
      expiresAt,
      lastSentAt: now,
    });

    await mailerService.sendVerificationOtpEmail(email, name, otp);
  },

  async verifyAndConsumeOtp(
    userId: Types.ObjectId | string,
    purpose: OtpPurpose,
    otp: string
  ): Promise<void> {
    const userIdStr = userId.toString();
    const record = await otpTokenDao.findByUserAndPurpose(userId, purpose);

    if (!record) {
      throw new AppError(400, "Invalid or expired verification code", "INVALID_OTP");
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      await otpTokenDao.deleteById(record._id);
      throw new AppError(400, "Invalid or expired verification code", "OTP_EXPIRED");
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS || record.otpHash === "invalidated") {
      throw new AppError(
        400,
        "Verification code invalidated due to too many failed attempts. Please request a new code.",
        "OTP_INVALIDATED"
      );
    }

    const candidateHash = hashOtp(userIdStr, purpose, otp);
    const isMatch = safeCompareHex(candidateHash, record.otpHash);

    if (!isMatch) {
      const updated = await otpTokenDao.incrementAttempts(record._id);
      if (updated && updated.attempts >= OTP_MAX_ATTEMPTS) {
        await otpTokenDao.invalidateToken(record._id, updated.attempts);
        throw new AppError(
          400,
          "Verification code invalidated due to too many failed attempts. Please request a new code.",
          "OTP_INVALIDATED"
        );
      }
      throw new AppError(400, "Invalid or expired verification code", "INVALID_OTP");
    }

    await otpTokenDao.deleteById(record._id);
  },
};
