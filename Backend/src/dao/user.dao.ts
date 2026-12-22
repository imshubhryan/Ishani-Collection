import type { Types } from "mongoose";
import { OtpTokenModel } from "../models/otpToken.model";
import { UserModel, type UserDocument } from "../models/user.model";

export interface UserConsentRecord {
  termsAccepted: boolean;
  privacyPolicyAccepted: boolean;
  termsVersion: string | null;
  privacyPolicyVersion: string | null;
  consentMethod: "EMAIL" | "GOOGLE";
  consentedAt: Date;
  consentSource: string;
}

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash?: string;
  googleId?: string;
  emailVerified?: boolean;
  consent?: UserConsentRecord;
}

export const userDao = {
  async findByEmail(
    email: string,
    includePasswordHash = false
  ): Promise<UserDocument | null> {
    const query = UserModel.findOne({ email: email.toLowerCase() });
    if (includePasswordHash) {
      query.select("+passwordHash");
    }
    return query.exec();
  },

  async findById(
    id: string | Types.ObjectId,
    includePasswordHash = false
  ): Promise<UserDocument | null> {
    const query = UserModel.findById(id);
    if (includePasswordHash) {
      query.select("+passwordHash");
    }
    return query.exec();
  },

  async findByGoogleId(googleId: string): Promise<UserDocument | null> {
    return UserModel.findOne({ googleId }).exec();
  },

  async createUser(data: CreateUserInput): Promise<UserDocument> {
    return UserModel.create({
      name: data.name,
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      googleId: data.googleId,
      role: "user",
      emailVerified: data.emailVerified ?? false,
      isActive: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      ...(data.consent ? data.consent : {}),
    });
  },

  async recordConsent(
    userId: string | Types.ObjectId,
    consent: UserConsentRecord
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      { $set: consent },
      { returnDocument: "after" }
    ).exec();
  },

  async updateName(
    userId: string | Types.ObjectId,
    name: string
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      { $set: { name } },
      { returnDocument: "after", runValidators: true }
    ).exec();
  },

  async markEmailVerified(
    userId: string | Types.ObjectId
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          emailVerified: true,
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
      { returnDocument: "after" }
    ).exec();
  },

  async linkGoogleId(
    userId: string | Types.ObjectId,
    googleId: string
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          googleId,
          emailVerified: true,
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
      { returnDocument: "after" }
    ).exec();
  },

  async updatePasswordHash(
    userId: string | Types.ObjectId,
    passwordHash: string
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          passwordHash,
          failedLoginAttempts: 0,
          lockUntil: null,
          lastPasswordChangedAt: new Date(),
        },
      },
      { returnDocument: "after", runValidators: true }
    ).exec();
  },

  async recordFailedLogin(
    userId: string | Types.ObjectId,
    failedLoginAttempts: number,
    lockUntil: Date | null
  ): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      $set: { failedLoginAttempts, lockUntil },
    }).exec();
  },

  async resetLoginFailures(userId: string | Types.ObjectId): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      $set: { failedLoginAttempts: 0, lockUntil: null },
    }).exec();
  },

  async updateProfile(
    userId: string | Types.ObjectId,
    data: { name: string; phone: string | null }
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      { $set: { name: data.name, phone: data.phone } },
      { returnDocument: "after", runValidators: true }
    ).exec();
  },

  async updateAvatar(
    userId: string | Types.ObjectId,
    data: { avatarUrl: string | null; avatarPublicId: string | null }
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      { $set: { avatarUrl: data.avatarUrl, avatarPublicId: data.avatarPublicId } },
      { returnDocument: "after" }
    ).exec();
  },

  async updateNotificationPreferences(
    userId: string | Types.ObjectId,
    offerEmails: boolean
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          "notificationPreferences.orderEmails": true,
          "notificationPreferences.offerEmails": offerEmails,
        },
      },
      { returnDocument: "after" }
    ).exec();
  },

  async anonymizeUser(userId: string | Types.ObjectId): Promise<void> {
    const idStr = userId.toString();
    await UserModel.findByIdAndUpdate(userId, {
      $set: {
        name: "Deleted User",
        email: `deleted_${idStr}@deleted.local`,
        phone: null,
        avatarUrl: null,
        avatarPublicId: null,
        isActive: false,
        emailVerified: false,
        "notificationPreferences.orderEmails": false,
        "notificationPreferences.offerEmails": false,
      },
      $unset: {
        passwordHash: "",
        googleId: "",
      },
    }).exec();
  },

  async updateUnverifiedRegistration(
    userId: string | Types.ObjectId,
    data: { name: string; passwordHash: string; consent?: UserConsentRecord }
  ): Promise<UserDocument | null> {
    return UserModel.findOneAndUpdate(
      {
        _id: userId,
        emailVerified: false,
        $or: [{ googleId: { $exists: false } }, { googleId: null }],
      },
      {
        $set: {
          name: data.name,
          passwordHash: data.passwordHash,
          ...(data.consent ? data.consent : {}),
        },
      },
      { returnDocument: "after", runValidators: true }
    ).exec();
  },

  async cleanupExpiredUnverifiedUsers(cutoffDate: Date): Promise<number> {
    const expiredUsers = await UserModel.find({
      emailVerified: false,
      role: "user",
      $or: [{ googleId: { $exists: false } }, { googleId: null }],
      createdAt: { $lt: cutoffDate },
    })
      .select("_id")
      .lean()
      .exec();

    if (expiredUsers.length === 0) {
      return 0;
    }

    const ids = expiredUsers.map((u) => u._id);
    await OtpTokenModel.deleteMany({ userId: { $in: ids } }).exec();
    const res = await UserModel.deleteMany({
      _id: { $in: ids },
      emailVerified: false,
      role: "user",
    }).exec();
    return res.deletedCount ?? 0;
  },
};
