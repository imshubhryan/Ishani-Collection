import mongoose, { type HydratedDocument, type Model, Schema } from "mongoose";
import type { UserRole } from "../types/auth.types";

export interface IUser {
  name: string;
  email: string;
  passwordHash?: string;
  googleId?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  avatarPublicId?: string | null;
  role: UserRole;
  emailVerified: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockUntil: Date | null;
  lastPasswordChangedAt?: Date | null;
  notificationPreferences: {
    orderEmails: boolean;
    offerEmails: boolean;
  };
  termsAccepted: boolean;
  privacyPolicyAccepted: boolean;
  termsVersion?: string | null;
  privacyPolicyVersion?: string | null;
  consentMethod?: "EMAIL" | "GOOGLE" | null;
  consentedAt?: Date | null;
  consentSource?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: false,
      select: false,
    },
    googleId: {
      type: String,
      required: false,
      unique: true,
      sparse: true,
    },
    phone: {
      type: String,
      default: null,
      trim: true,
    },
    avatarUrl: {
      type: String,
      default: null,
    },
    avatarPublicId: {
      type: String,
      default: null,
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
      required: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      required: true,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    lastPasswordChangedAt: {
      type: Date,
      default: null,
    },
    notificationPreferences: {
      orderEmails: { type: Boolean, default: true },
      offerEmails: { type: Boolean, default: false },
    },
    termsAccepted: { type: Boolean, default: false },
    privacyPolicyAccepted: { type: Boolean, default: false },
    termsVersion: { type: String, default: null },
    privacyPolicyVersion: { type: String, default: null },
    consentMethod: {
      type: String,
      enum: ["EMAIL", "GOOGLE"],
      default: null,
    },
    consentedAt: { type: Date, default: null },
    consentSource: { type: String, default: null, trim: true },
  },
  {
    timestamps: true,
  }
);

userSchema.pre("validate", function (this: UserDocument) {
  if (
    (this.isNew ||
      this.isModified("passwordHash") ||
      this.isModified("googleId")) &&
    !this.passwordHash &&
    !this.googleId
  ) {
    this.invalidate(
      "passwordHash",
      "passwordHash is required unless googleId is present"
    );
  }
});

export const UserModel: Model<IUser> = mongoose.model<IUser>("User", userSchema);
